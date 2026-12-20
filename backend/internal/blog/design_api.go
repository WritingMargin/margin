package blog

import (
	"net/http"
)

func (a *App) designRoutes() {
	a.mux.HandleFunc("POST /api/settings/design/import", a.importDesignTheme)
	a.mux.HandleFunc("POST /api/settings/design/export", a.exportDesignTheme)
	a.mux.HandleFunc("POST /api/settings/design/assets", a.uploadDesignAsset)
	a.mux.HandleFunc("GET /api/settings/design/assets", a.listDesignAssets)
	a.mux.HandleFunc("GET /api/settings/design/history", a.readDesignHistory)
	a.mux.HandleFunc("POST /api/settings/design/prepare", a.prepareDesign)
	a.mux.HandleFunc("POST /api/settings/design/publish", a.publishDesign)
	a.mux.HandleFunc("POST /api/settings/design/restore", a.restoreDesign)
	a.mux.HandleFunc("POST /api/settings/design/preview", a.createDesignPreview)
	a.mux.HandleFunc("DELETE /api/settings/design/preview/{id}", a.revokeDesignPreview)
	a.mux.HandleFunc("GET /api/settings/design", a.readBlogDesign)
	a.mux.HandleFunc("PUT /api/settings/design", a.updateBlogDesign)
	a.mux.HandleFunc("POST /api/settings/design/validate", a.validateBlogDesign)
}

// @Summary Read the blog design
// @ID getBlogDesign
// @Description Owner only. Returns the current design JSON and revision. Homepage, article, guide, comments, publication branding and footer are independent fields. Read the native MCP resources margin://design/guide and margin://design/schema before editing. This uses the storage/API JSON format, not the grouped editor export format. Does not fetch the central template catalog.
// @Tags Design
// @Security BearerAuth
// @Produce json
// @Success 200 {object} APIBlogDesign
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Router /api/settings/design [get]
func (a *App) readBlogDesign(w http.ResponseWriter, r *http.Request) {
	base := a.liveDesign(r.Context())
	send(w, 200, base.result())
}

// @Summary Update selected blog design fields
// @ID updateBlogDesign
// @Description Owner only. Applies changes as a JSON merge patch: omitted fields stay unchanged, nested objects merge, arrays replace in full, and null removes an optional override. Requires the revision from getBlogDesign. The complete merged design is validated before an atomic save; a concurrent editor/API change returns 409. Saves affect the live blog immediately. Use validateBlogDesign first to check without saving; it is not a visual preview. No central template fetch occurs.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Produce json
// @Param input body APIUpdateBlogDesign true "Revision and partial design changes"
// @Success 200 {object} APIBlogDesign
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 409 {object} APIError
// @Failure 428 {object} APIError
// @Router /api/settings/design [put]
func (a *App) updateBlogDesign(w http.ResponseWriter, r *http.Request) {
	input := body(w, r)
	strict(input, "revision", "changes")
	base, ok := a.expectedDesign(w, r, input)
	if !ok {
		return
	}
	merged := validTheme(mergeDesignPatch(copyDesign(base.theme), objectField(input, "changes")))
	a.commitDesign(w, r, base, merged, "update")
}

// @Summary Validate blog design changes without saving
// @ID validateBlogDesign
// @Description Owner only. Merges partial changes with the current saved design and validates the complete result, including hero bindings and section rules. Returns the candidate design and current saved revision. Does not save, render a visual preview, fetch central templates, or change the live blog. Arrays replace in full; null removes an optional override. Use the returned revision when saving the same changes.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Produce json
// @Param input body APIValidateBlogDesign true "Partial design changes"
// @Success 200 {object} APIBlogDesign
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Router /api/settings/design/validate [post]
func (a *App) validateBlogDesign(w http.ResponseWriter, r *http.Request) {
	input := body(w, r)
	strict(input, "changes")
	base := a.liveDesign(r.Context())
	base.theme = validTheme(mergeDesignPatch(base.theme, objectField(input, "changes")))
	a.requireDesignAssets(r.Context(), base.theme)
	send(w, 200, base.result())
}

// RFC 7396 object merge semantics. Validation below this layer rejects removal
// of required fields and unknown keys. Arrays intentionally replace as a unit.
func mergeDesignPatch(current, changes Row) Row {
	for key, value := range changes {
		if value == nil {
			delete(current, key)
			continue
		}
		if nested, ok := value.(map[string]any); ok {
			previous, _ := current[key].(map[string]any)
			if previous == nil {
				previous = map[string]any{}
			}
			current[key] = map[string]any(mergeDesignPatch(Row(previous), Row(nested)))
		} else {
			current[key] = value
		}
	}
	return current
}

type APIBlogDesign struct {
	Revision string                 `json:"revision" binding:"required"`
	Design   map[string]interface{} `json:"design" binding:"required"`
}
type APIUpdateBlogDesign struct {
	Revision string                 `json:"revision" binding:"required" minLength:"1" maxLength:"64"`
	Changes  map[string]interface{} `json:"changes" binding:"required"`
}
type APIValidateBlogDesign struct {
	Changes map[string]interface{} `json:"changes" binding:"required"`
}
