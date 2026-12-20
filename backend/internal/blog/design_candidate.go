package blog

import (
	"net/http"
)

// Restore only presentation. These fields belong to the publication's
// identity or reader configuration, even though they share the theme row.
func preserveDesignIdentity(theme, current Row) {
	for _, key := range []string{"name", "description", "publicationType"} {
		theme[key] = current[key]
	}
	comments, live := object(theme["comments"]), object(current["comments"])
	for _, key := range []string{"enabled", "visible"} {
		comments[key] = live[key]
	}
}

func requirePresentationOnly(theme, current Row) {
	checked := copyDesign(theme)
	preserveDesignIdentity(checked, current)
	if encode(checked) != encode(theme) {
		fail(400, "Only presentation can change. Keep name, description, publicationType, comments.enabled and comments.visible unchanged.")
	}
}

// A portable document replaces the presentation. Recompute all asset references
// on the receiving site. The sender's manifest never drives a network request.
func importedDesign(live, input Row) Row {
	if input["candidateId"] != nil {
		fail(400, "Import into a fresh candidate.")
	}
	portable := objectField(input, "portable")
	strict(portable, "format", "version", "design", "assets")
	if portable.str("format") != "margin-design" || portable["version"] != float64(1) {
		fail(400, "Unsupported portable design version.")
	}
	theme := objectField(portable, "design")
	preserveDesignIdentity(theme, live)
	return theme
}

func applyCandidateChanges(theme, input Row) Row {
	if _, ok := input["portable"]; ok {
		theme = importedDesign(theme, input)
	}
	if _, ok := input["changes"]; ok {
		mergeDesignPatch(theme, objectField(input, "changes"))
	}
	if data, ok := input["operations"]; ok {
		operations, ok := data.([]any)
		if !ok {
			fail(400, "operations: expected an array of layout edits.")
		}
		if len(operations) > 0 {
			applyDesignOperations(theme, operations)
		}
	}
	return validTheme(theme)
}

func (a *App) candidateSource(w http.ResponseWriter, r *http.Request, input Row, base designState) Row {
	if _, ok := input["candidateId"]; !ok {
		return copyDesign(base.theme)
	}
	source := a.designSnapshot(r.Context(), stringField(input, "candidateId", 1, 36, false), true)
	if source.str("revision") != base.revision {
		a.designConflict(w, r, source.str("revision"))
		return nil
	}
	return object(source["snapshot"])
}

// @Summary Prepare an immutable design candidate
// @ID prepareDesign
// @Description Save a private candidate based on the current revision, optionally refining a candidate from the same base. Changes are an object merge patch, with null removing overrides and arrays replacing in full. Supply portable from inspectBlogDesign to import a presentation into a new draft. Apply ordered layout operations after the patch. Do not change name, description, publicationType or reader permissions. This never publishes.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Produce json
// @Param input body APIPrepareDesign true "Base revision and proposed changes"
// @Success 200 {object} APIDesignCandidate
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 404 {object} APIError
// @Failure 409 {object} APIError
// @Failure 428 {object} APIError
// @Router /api/settings/design/prepare [post]
func (a *App) prepareDesign(w http.ResponseWriter, r *http.Request) {
	input := body(w, r)
	strict(input, "revision", "candidateId", "changes", "operations", "portable")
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
	requirePresentationOnly(theme, base.theme)
	id := uuid()
	changes := changedDesignPaths(base.theme, theme)
	a.DB.Must(r.Context(), insertDesignSnapshot, id, base.revision, "candidate", encode(theme), encode(changes), encode(a.revisionAuthor(r)), designSchemaVersion)
	w.Header().Set("Cache-Control", "private, no-store")
	send(w, 200, Row{"candidateId": id, "revision": base.revision, "design": theme, "changes": changes})
}

// @Summary Publish a prepared design
// @ID publishDesign
// @Description Live change requiring owner approval. Activate exactly the reviewed candidate on its original live revision. Revalidate the saved snapshot and atomically archive the previous presentation. A conflict requires rereading the current design and preparing a new candidate.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Produce json
// @Param input body APIPublishDesign true "Candidate ID and current live revision"
// @Success 200 {object} APIBlogDesign
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 404 {object} APIError
// @Failure 409 {object} APIError
// @Failure 428 {object} APIError
// @Router /api/settings/design/publish [post]
func (a *App) publishDesign(w http.ResponseWriter, r *http.Request) {
	input := body(w, r)
	strict(input, "revision", "candidateId")
	stringField(input, "candidateId", 1, 36, false)
	base, ok := a.expectedDesign(w, r, input)
	if !ok {
		return
	}
	theme := a.candidateSource(w, r, input, base)
	if theme == nil {
		return
	}
	original := encode(theme)
	theme = validTheme(theme)
	if original != encode(theme) {
		coded(409, "The candidate no longer validates unchanged. Prepare a new candidate.", "DESIGN_CANDIDATE_CHANGED")
	}
	requirePresentationOnly(theme, base.theme)
	a.commitDesign(w, r, base, theme, "publish")
}
