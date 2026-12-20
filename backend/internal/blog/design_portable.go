package blog

import (
	"context"
	"database/sql"
	"encoding/base64"
	"net/http"
	"slices"
	"strings"
)

// Only media fields participate. Plain text containing a path must not publish
// an asset, and a binding retains its expression when its fallback is remapped.
func visitThemeRefs(value any, visit func(parent Row, key, field, ref string)) {
	if items, ok := value.([]any); ok {
		for _, item := range items {
			visitThemeRefs(item, visit)
		}
		return
	}
	row := object(value)
	for field, item := range row {
		if field == "studio" {
			visitDynamicAssets(object(item), visit)
		}
		// Names in these maps are user-defined. Only a typed image binding
		// can turn a field named "src" (or any other name) into an asset.
		if studioDataField(row, field) {
			continue
		}
		switch field {
		case "logo", "artworkImage", "artworkVideo", "image", "video", "src", "fontAsset", "backgroundImage":
			visitThemeMedia(row, field, visit)
		}
		visitThemeRefs(item, visit)
	}
}

func visitThemeMedia(row Row, field string, visit func(parent Row, key, field, ref string)) {
	item := row[field]
	parent, key := row, field
	if _, ok := item.(string); !ok {
		parent, key = object(item), "fallback"
	}
	ref := parent.str(key)
	if strings.HasPrefix(ref, "/api/") || strings.HasPrefix(ref, "https://") || strings.HasPrefix(ref, "http://") {
		visit(parent, key, field, ref)
	}
}

func requireThemeFileType(field, kind string) {
	if (field == "fontAsset") != (kind == "font/woff2") || (field == "artworkVideo" || field == "video") != strings.HasPrefix(kind, "video/") {
		fail(400, field+": choose a design asset of the correct type.")
	}
}
func (a *App) requireDesignAssets(ctx context.Context, theme Row) {
	known := map[string]string{}
	visitThemeRefs(theme, func(_ Row, _, field, ref string) {
		if !libraryRef(ref) {
			return
		}
		if known[ref] == "" {
			if len(known) >= maxThemeFiles {
				fail(400, "Use at most 32 distinct design assets.")
			}
			row := first(a.DB.Must(ctx, "SELECT content_type FROM design_assets WHERE id=$1", strings.TrimPrefix(ref, designAssetPrefix)))
			if row == nil {
				fail(400, field+": upload this file to the design library first.")
			}
			known[ref] = row.str("content_type")
		}
		requireThemeFileType(field, known[ref])
	})
}

// @Summary Export a portable Margin theme
// @ID exportDesignTheme
// @Description Export the current presentation or a prepared candidate, optionally patched with changes. Save the returned JSON object as a .margin-theme file. Embeds local design files up to 4 MiB each, 8 MiB total and 32 files. External links are retained without network access.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Param input body APIExportDesignTheme true "Export a portable Margin theme"
// @Produce json
// @Success 200 {object} APIDesignTheme
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 409 {object} APIError
// @Failure 428 {object} APIError
// @Failure 413 {object} APIError
// @Router /api/settings/design/export [post]
func (a *App) exportDesignTheme(w http.ResponseWriter, r *http.Request) {
	input := body(w, r)
	strict(input, "revision", "changes", "candidateId")
	base, ok := a.expectedDesign(w, r, input)
	if !ok {
		return
	}
	theme := a.candidateSource(w, r, input, base)
	if theme == nil {
		return
	}
	theme = applyCandidateChanges(theme, input)
	a.requireDesignAssets(r.Context(), theme)
	packed := portableDesign(theme)
	files, external := []Row{}, []string{}
	size := 0
	for _, ref := range packed["assets"].([]string) {
		if !strings.HasPrefix(ref, "/api/") {
			external = append(external, ref)
			continue
		}
		if len(files) >= maxThemeFiles {
			fail(413, "A theme package can contain up to 32 files.")
		}
		file := a.themeFileForExport(r, ref)
		size += len(file.data)
		if size > maxThemeBytes {
			fail(413, "Theme assets must total at most 8 MiB.")
		}
		files = append(files, Row{"url": ref, "name": file.name, "contentType": file.kind, "data": base64.StdEncoding.EncodeToString(file.data)})
	}
	w.Header().Set("Cache-Control", "private, no-store")
	send(w, 200, Row{"format": "margin-theme", "version": 1, "design": packed["design"], "assets": files, "external": external})
}

// Local legacy media pass through the same permission and publication checks
// as ordinary reads. Never fetch a URL from a theme or a manifest over HTTP.
func (a *App) themeFileForExport(r *http.Request, ref string) themeFile {
	if libraryRef(ref) {
		row := first(a.DB.Must(r.Context(), "SELECT name,content_type,object_key FROM design_assets WHERE id=$1", strings.TrimPrefix(ref, designAssetPrefix)))
		if row == nil {
			assetMissing()
		}
		data, err := a.Storage.Get(r.Context(), row.str("object_key"))
		must(err)
		validateThemeFile(data, row.str("content_type"), designVideoRE.MatchString(ref))
		return themeFile{name: row.str("name"), kind: row.str("content_type"), data: data}
	}
	return a.exportLegacyFile(r, ref)
}
func (a *App) exportLegacyFile(r *http.Request, ref string) themeFile {
	req := r.Clone(r.Context())
	req.Method, req.URL.Path, req.URL.RawQuery = "GET", ref, ""
	req.Header = make(http.Header)
	for _, k := range []string{"Cookie", "Authorization"} {
		req.Header.Set(k, r.Header.Get(k))
	}
	name := ref[strings.LastIndexByte(ref, '/')+1:]
	req.SetPathValue("id", name)
	w := &mcpAPIResponse{header: make(http.Header), status: 200}
	switch {
	case logoRE.MatchString(ref):
		a.readLogo(w, req)
	case coverRE.MatchString(ref):
		a.readCover(w, req)
	case ref == "/api/assets/"+name && generatedName.MatchString(name):
		req.SetPathValue("filename", name)
		a.generatedAsset(w, req)
	case videoUploadRE.MatchString(ref):
		a.readVideo(w, req)
	default:
		fail(400, "Unsupported local asset reference.")
	}
	if w.status != 200 {
		fail(400, "A local design file is unavailable.")
	}
	data, kind := w.body.Bytes(), w.Header().Get("Content-Type")
	validateThemeFile(data, kind, videoUploadRE.MatchString(ref))
	return themeFile{name: name, kind: kind, data: data}
}

func unpackTheme(input, live Row) (Row, []themeFile) {
	strict(input, "format", "version", "design", "assets", "external")
	if input.str("format") != "margin-theme" || input["version"] != float64(1) {
		fail(400, "Unsupported Margin theme package version.")
	}
	theme := objectField(input, "design")
	preserveDesignIdentity(theme, live)
	validTheme(theme)
	refs, external := map[string]bool{}, []string{}
	visitThemeRefs(theme, func(_ Row, _, _, ref string) {
		if strings.HasPrefix(ref, "/api/") {
			refs[ref] = true
		} else {
			external = append(external, ref)
		}
	})
	slices.Sort(external)
	if encode(input["external"]) != encode(slices.Compact(external)) {
		fail(400, "The external references do not match this theme.")
	}
	files := unpackThemeFiles(input, refs)
	mapped := make([]themeFile, 0, len(files))
	for _, file := range files {
		mapped = append(mapped, file)
	}
	visitThemeRefs(theme, func(parent Row, key, field, ref string) {
		if file, ok := files[ref]; ok {
			requireThemeFileType(field, file.kind)
			parent[key] = file.address()
		}
	})
	return validTheme(theme), mapped
}

func knownThemeURL(ref string) bool {
	if libraryRef(ref) || logoRE.MatchString(ref) || coverRE.MatchString(ref) || videoUploadRE.MatchString(ref) {
		return true
	}
	name, ok := strings.CutPrefix(ref, "/api/assets/")
	return ok && generatedName.MatchString(name)
}
func unpackThemeFiles(input Row, refs map[string]bool) map[string]themeFile {
	entries, ok := input["assets"].([]any)
	if !ok || len(entries) > maxThemeFiles || len(entries) != len(refs) {
		fail(400, "Include every local asset exactly once, up to 32 files.")
	}
	files := map[string]themeFile{}
	size := 0
	for _, entry := range entries {
		item := object(entry)
		strict(item, "url", "name", "contentType", "data")
		ref := item.str("url")
		if !knownThemeURL(ref) || !refs[ref] {
			fail(400, "Invalid or repeated asset reference.")
		}
		delete(refs, ref)
		file := decodeThemeFile(item, videoUploadRE.MatchString(ref) || designVideoRE.MatchString(ref))
		size += len(file.data)
		if size > maxThemeBytes {
			fail(413, "Theme assets must total at most 8 MiB.")
		}
		files[ref] = file
	}
	return files
}

// @Summary Import a Margin theme as a private candidate
// @ID importDesignTheme
// @Description Pass a complete exported .margin-theme JSON object with the current revision. Validates local files and remaps their references. Preserves publication identity and reader permissions. Review the candidate before publishing.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Param input body APIImportDesignTheme true "Import a Margin theme as a private candidate"
// @Produce json
// @Success 200 {object} APIDesignCandidate
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 409 {object} APIError
// @Failure 428 {object} APIError
// @Failure 413 {object} APIError
// @Router /api/settings/design/import [post]
func (a *App) importDesignTheme(w http.ResponseWriter, r *http.Request) {
	input := themeBody(w, r, 14<<20)
	strict(input, "revision", "theme")
	base, ok := a.expectedDesign(w, r, input)
	if !ok {
		return
	}
	theme, files := unpackTheme(objectField(input, "theme"), base.theme)
	requirePresentationOnly(theme, base.theme)
	changes := changedDesignPaths(base.theme, theme)
	id, author := uuid(), a.revisionAuthor(r)
	a.commitThemeFiles(r.Context(), files, func(tx *sql.Tx) {
		a.execInteraction(r.Context(), tx, insertDesignSnapshot, id, base.revision, "candidate", encode(theme), encode(changes), encode(author), designSchemaVersion)
	})
	w.Header().Set("Cache-Control", "private, no-store")
	send(w, 200, Row{"candidateId": id, "revision": base.revision, "design": theme, "changes": changes})
}
