package blog

import (
	"context"
	"net/http"
	"strings"
	"time"
)

func designGrantPath(input Row) string {
	if _, ok := input["path"]; !ok {
		return "/"
	}
	path := stringField(input, "path", 1, 420, false)
	if prefix := BasePath(); prefix != "" && strings.HasPrefix(path, prefix+"/") {
		path = strings.TrimPrefix(path, prefix)
	}
	if !reviewPath(path) {
		fail(400, "Use /, /privacy, /pages/{slug} or /post/{slug} for design previews.")
	}
	return path
}

func reviewPath(path string) bool {
	if path == "/" || path == "/privacy" {
		return true
	}
	for _, prefix := range []string{"/post/", "/pages/"} {
		if slug, ok := strings.CutPrefix(path, prefix); ok {
			return len(slug) <= 180 && slugRE.MatchString(slug)
		}
	}
	return false
}

// @Summary Create a private candidate preview
// @ID previewDesign
// @Description Return a revocable preview link valid for 30 minutes. Anyone with the link can see this design with public content. The optional path selects /, /privacy, /pages/{slug} or /post/{slug}. Navigation may visit other public pages of the same candidate. This does not publish or grant access to drafts or private reader data.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Produce json
// @Param input body APIPreviewDesign true "Prepared candidate and optional page path"
// @Success 200 {object} APIDesignPreview
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 404 {object} APIError
// @Failure 409 {object} APIError
// @Router /api/settings/design/preview [post]
func (a *App) createDesignPreview(w http.ResponseWriter, r *http.Request) {
	input := body(w, r)
	strict(input, "candidateId", "path")
	path := designGrantPath(input)
	candidate := a.designSnapshot(r.Context(), stringField(input, "candidateId", 1, 36, false), true)
	id, secret := uuid(), token()
	expires := time.Now().UTC().Add(30 * time.Minute).Format("2006-01-02T15:04:05.000Z")
	url := a.origin(r) + sitePath("/design-preview/"+secret+path)
	a.DB.Must(r.Context(), "DELETE FROM design_preview_grants WHERE expires_at<=NOW()")
	a.DB.Must(r.Context(), "INSERT INTO design_preview_grants(id,candidate_id,token_hash,expires_at) VALUES($1,$2,$3,$4)", id, candidate["id"], hash(secret), expires)
	w.Header().Set("Cache-Control", "private, no-store")
	send(w, 200, Row{"id": id, "previewUrl": url, "expiresAt": expires})
}

func (a *App) designPreviewTheme(ctx context.Context, secret string) Row {
	if len(secret) != 43 {
		fail(404, "This design preview is unavailable.")
	}
	row := first(a.DB.Must(ctx, `SELECT s.snapshot FROM design_preview_grants g
JOIN design_snapshots s ON s.id=g.candidate_id
WHERE g.token_hash=$1 AND g.expires_at>NOW() AND s.kind='candidate' AND s.schema_version=$2`, hash(secret), designSchemaVersion))
	if row == nil {
		fail(404, "This design preview is unavailable.")
	}
	theme := object(row["snapshot"])
	preserveDesignIdentity(theme, a.settings(ctx))
	return validTheme(theme)
}

// @Summary Revoke a design preview link
// @ID revokeDesignPreview
// @Description Invalidate one link by preview ID. Other links for the same candidate remain active. Does not remove the candidate or change any live settings.
// @Tags Design
// @Security BearerAuth
// @Produce json
// @Param id path string true "Preview ID, not the access token"
// @Success 200 {object} APIRevokedDesignPreview
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 404 {object} APIError
// @Router /api/settings/design/preview/{id} [delete]
func (a *App) revokeDesignPreview(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !uuidRE.MatchString(id) {
		fail(400, "Invalid preview ID.")
	}
	if first(a.DB.Must(r.Context(), "DELETE FROM design_preview_grants WHERE id=$1 RETURNING id", id)) == nil {
		fail(404, "Preview not found.")
	}
	send(w, 200, Row{"revoked": true})
}
