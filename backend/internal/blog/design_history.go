package blog

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"slices"
	"sort"
)

const designSchemaVersion = 1

// The version distinguishes successive releases with identical JSON, including
// A -> B -> restore A. Preserve pre-migration revisions until the first write.
func (d *Database) migrateDesignVersion() error {
	rows, err := d.SQL.Query("SELECT * FROM settings LIMIT 0")
	if err != nil {
		return err
	}
	columns, err := rows.Columns()
	closeErr := rows.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	if slices.Contains(columns, "design_version") {
		return nil
	}
	statement := "ALTER TABLE settings ADD COLUMN design_version TEXT NOT NULL DEFAULT ''"
	if d.Kind == "postgres" {
		statement = "ALTER TABLE settings ADD COLUMN IF NOT EXISTS design_version TEXT NOT NULL DEFAULT ''"
	}
	_, err = d.SQL.Exec(statement)
	return err
}

type designState struct {
	theme                  Row
	raw, version, revision string
}

func designMetadata(row Row) designState {
	state := designState{raw: row.str("raw"), version: row.str("design_version")}
	state.revision = hash(state.raw)
	if state.version != "" {
		state.revision = hash(state.version + ":" + state.raw)
	}
	return state
}

func readDesignState(row Row) designState {
	state := designMetadata(row)
	state.theme = parseTheme(row["theme"])
	return state
}

func (a *App) designRow(ctx context.Context) Row {
	return first(a.DB.Must(ctx, "SELECT theme,CAST(theme AS TEXT) AS raw,design_version FROM settings WHERE id=1"))
}

func (a *App) liveDesign(ctx context.Context) designState {
	return readDesignState(a.designRow(ctx))
}

// A complete settings replacement can repair an invalid saved theme. Keep
// the same concurrency check, but never offer the invalid row for restore.
func (a *App) replacementBase(ctx context.Context) (base designState) {
	row := a.designRow(ctx)
	requireEditableDesign(object(row["theme"]))
	defer func() {
		if problem := recover(); problem != nil {
			if _, ok := problem.(*HTTPError); !ok {
				panic(problem)
			}
			base = designMetadata(row)
		}
	}()
	return readDesignState(row)
}

func (d designState) result() Row { return Row{"revision": d.revision, "design": d.theme} }

func copyDesign(source Row) Row {
	var result Row
	must(json.Unmarshal([]byte(encode(source)), &result))
	return result
}

// Arrays are atomic under the existing merge patch contract. Only path names
// leave the diff so candidate listings stay small even for large layouts.
func changedDesignPaths(before, after Row) []string {
	paths := []string{}
	collectDesignPaths("", before, after, &paths)
	sort.Strings(paths)
	return paths
}

func collectDesignPaths(prefix string, before, after Row, paths *[]string) {
	for key, old := range before {
		next, ok := after[key]
		oldMap, wasMap := old.(map[string]any)
		newMap, isMap := next.(map[string]any)
		if wasMap && isMap {
			collectDesignPaths(prefix+key+".", oldMap, newMap, paths)
		} else if !ok || encode(old) != encode(next) {
			*paths = append(*paths, prefix+key)
		}
	}
	for key := range after {
		if _, ok := before[key]; !ok {
			*paths = append(*paths, prefix+key)
		}
	}
}

func (a *App) designConflict(w http.ResponseWriter, r *http.Request, stale string) {
	base := a.liveDesign(r.Context())
	row := first(a.DB.Must(r.Context(), "SELECT snapshot FROM design_snapshots WHERE revision=$1 AND kind<>'candidate' ORDER BY sequence DESC LIMIT 1", stale))
	changes := []string{}
	if row != nil {
		changes = changedDesignPaths(object(row["snapshot"]), base.theme)
	}
	send(w, http.StatusConflict, Row{"error": "The blog design changed. Read it again and reconcile your changes.", "code": "REVISION_CONFLICT", "revision": base.revision, "changes": changes})
}

func (a *App) expectedDesign(w http.ResponseWriter, r *http.Request, input Row) (designState, bool) {
	if _, present := input["revision"]; !present {
		coded(428, "Read the current design and supply its revision.", "REVISION_REQUIRED")
	}
	revision := stringField(input, "revision", 1, 64, false)
	base := a.liveDesign(r.Context())
	if base.revision != revision {
		a.designConflict(w, r, revision)
		return designState{}, false
	}
	requireEditableDesign(base.theme)
	return base, true
}

const insertDesignSnapshot = "INSERT INTO design_snapshots(id,revision,kind,snapshot,changes,author,schema_version) VALUES($1,$2,$3,$4,$5,$6,$7)"

func (a *App) writeDesignTx(ctx context.Context, tx *sql.Tx, base designState, next, author Row, kind string) (designState, bool) {
	const returning = " RETURNING theme,CAST(theme AS TEXT) AS raw,design_version"
	var row Row
	if base.raw == "" {
		row = a.queryPostTransaction(ctx, tx, "INSERT INTO settings(id,theme,design_version) VALUES(1,$1,$2) ON CONFLICT(id) DO NOTHING"+returning, encode(next), uuid())
	} else {
		row = a.queryPostTransaction(ctx, tx, "UPDATE settings SET theme=$1,design_version=$2 WHERE id=1 AND design_version=$3 AND CAST(theme AS TEXT)=$4"+returning, encode(next), uuid(), base.version, base.raw)
	}
	if row == nil {
		return designState{}, false
	}
	saved := readDesignState(row)
	if base.theme == nil {
		return saved, true
	}
	changes := changedDesignPaths(base.theme, saved.theme)
	a.execInteraction(ctx, tx, insertDesignSnapshot, uuid(), base.revision, kind, encode(base.theme), encode(changes), encode(author), designSchemaVersion)
	return saved, true
}

func (a *App) commitDesign(w http.ResponseWriter, r *http.Request, base designState, next Row, kind string) {
	ctx := r.Context()
	a.requireDesignAssets(ctx, next)
	author := a.revisionAuthor(r)
	tx, err := a.DB.SQL.BeginTx(ctx, nil)
	must(err)
	defer tx.Rollback()
	saved, ok := a.writeDesignTx(ctx, tx, base, next, author, kind)
	if !ok {
		must(tx.Rollback())
		a.designConflict(w, r, base.revision)
		return
	}
	must(tx.Commit())
	w.Header().Set("ETag", `"`+saved.revision+`"`)
	if kind == "publication" {
		send(w, 200, Row{"type": saved.theme["publicationType"]})
		return
	}
	if kind == "legacy" {
		send(w, 200, saved.theme)
		return
	}
	send(w, 200, saved.result())
}

func (a *App) designSnapshot(ctx context.Context, id string, candidate bool) Row {
	if !uuidRE.MatchString(id) {
		fail(400, "Invalid design snapshot ID.")
	}
	row := first(a.DB.Must(ctx, "SELECT id,revision,kind,snapshot,changes,schema_version FROM design_snapshots WHERE id=$1", id))
	if row == nil || candidate != (row.str("kind") == "candidate") || !restorableKind(row.str("kind")) {
		fail(404, "Design snapshot not found.")
	}
	if row["schema_version"] != int64(designSchemaVersion) {
		coded(409, "This design uses an unsupported schema version.", "DESIGN_SCHEMA_UNSUPPORTED")
	}
	return row
}

func restorableKind(kind string) bool { return kind != "publication" && kind != "readers" }

func candidateResponse(row Row) Row {
	return Row{"candidateId": row["id"], "revision": row["revision"], "design": row["snapshot"], "changes": decodeJSONColumn(row["changes"])}
}

func (a *App) listDesignSnapshots(ctx context.Context, candidate bool) []Row {
	const columns = "SELECT id, revision, kind, changes, author, schema_version, created_at FROM design_snapshots WHERE "
	query := columns + "kind IN ('publish','restore','update','legacy') ORDER BY sequence DESC LIMIT 50"
	if candidate {
		query = columns + "kind='candidate' ORDER BY sequence DESC LIMIT 50"
	}
	entries := []Row{}
	for _, row := range a.DB.Must(ctx, query) {
		// The UI only needs the actor category. Never expose owner emails
		// or credential labels through the design-only connection.
		entries = append(entries, Row{"id": row["id"], "revision": row["revision"], "kind": row["kind"], "schemaVersion": row["schema_version"], "changes": decodeJSONColumn(row["changes"]), "author": Row{"kind": object(row["author"])["kind"]}, "createdAt": row["created_at"]})
	}
	return entries
}

// @Summary List recent design history and private candidates
// @ID listDesignHistory
// @Description Lists the latest 50 prior live designs and 50 immutable candidates, newest first. Changes are dotted field paths. Each history ID restores the design immediately before that action. Optionally include a candidate's full design by ID.
// @Tags Design
// @Security BearerAuth
// @Produce json
// @Param candidateId query string false "Include this private candidate"
// @Success 200 {object} APIDesignHistory
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 404 {object} APIError
// @Failure 409 {object} APIError
// @Router /api/settings/design/history [get]
func (a *App) readDesignHistory(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	result := Row{"history": a.listDesignSnapshots(r.Context(), false), "candidates": a.listDesignSnapshots(r.Context(), true)}
	if id := r.URL.Query().Get("candidateId"); id != "" {
		result["candidate"] = candidateResponse(a.designSnapshot(r.Context(), id, true))
	}
	send(w, 200, result)
}

// @Summary Restore a prior public design
// @ID restoreDesign
// @Description Owner-authorized live change. Given a history ID and current live revision, restore that presentation as a new revision. Keep the current publication name, description, type and reader permissions. Returns a conflict if another writer has changed the current design.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Produce json
// @Param input body APIRestoreDesign true "Current revision and history ID"
// @Success 200 {object} APIBlogDesign
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 404 {object} APIError
// @Failure 409 {object} APIError
// @Failure 428 {object} APIError
// @Router /api/settings/design/restore [post]
func (a *App) restoreDesign(w http.ResponseWriter, r *http.Request) {
	input := body(w, r)
	strict(input, "revision", "id")
	base, ok := a.expectedDesign(w, r, input)
	if !ok {
		return
	}
	snapshot := a.designSnapshot(r.Context(), stringField(input, "id", 1, 36, false), false)
	theme := object(snapshot["snapshot"])
	preserveDesignIdentity(theme, base.theme)
	a.commitDesign(w, r, base, validTheme(theme), "restore")
}

func futureStudio(theme Row) bool {
	version, _ := object(theme["studio"])["version"].(float64)
	return version > 1
}

func requireEditableDesign(theme Row) {
	if futureStudio(theme) {
		coded(409, "This design was saved by a newer version of Margin. Upgrade before changing it.", "DESIGN_SCHEMA_UNSUPPORTED")
	}
}

// A downgraded binary retains the full document for export via liveDesign.
// Only public reads substitute an earlier, validated layout. Keep current
// branding, reader permissions and other settings, even on a downgrade.
func (a *App) compatibleDesign(ctx context.Context, theme Row) Row {
	if !futureStudio(theme) {
		return theme
	}
	previous := first(a.DB.Must(ctx, `SELECT snapshot FROM design_snapshots
WHERE kind<>'candidate' AND schema_version=$1
AND COALESCE(CAST(snapshot->'studio'->>'version' AS TEXT),'1')='1'
ORDER BY sequence DESC LIMIT 1`, designSchemaVersion))
	delete(theme, "studio")
	if studio := object(previous["snapshot"])["studio"]; studio != nil {
		theme["studio"] = studio
		validStudio(theme)
	}
	return theme
}
