package blog

import (
	"encoding/json"
	"maps"
	"net/http"
	"slices"
	"strings"

	"golang.org/x/net/html"
)

func designCapabilitiesResource() ([]byte, error) {
	fields := maps.Clone(studioNodeFields)
	fields["component"] = []string{"component", "props", "slots"}
	fields["slot"] = []string{"slot", "children"}
	return json.Marshal(Row{
		"version": 1, "field": "studio", "surfaces": []string{"header", "home", "article", "guide", "footer"},
		"parts": slices.Sorted(maps.Keys(studioPartSelectors)), "overrides": "Up to 10 post slugs mapped to complete article or guide layouts.",
		"components": Row{"define": "studio.components[name] = {root, props?}. Each prop has type text, link or image and optional default or required.", "place": "{id, kind: component, component: name, props?, slots?}. Bind prop.name inside a definition. A slot node has id, kind slot, slot name and optional single fallback child. Instance slots map names to one node each.", "inspect": "The instance ID replaces the root ID. Descendants have scoped IDs. Use operations on components.NAME to edit a definition."},
		"queries":    Row{"define": "studio.queries[name] holds a collection source. Only published posts are selected.", "use": "Set query on a presentation node or component to repeat it with each post. On galleries, tabs, navigation and accordions this repeats their children. Optional empty text handles no results. A collection accepts query instead of source and retains fallback.", "limits": "Keep pagination and grouping on collections. Avoid nested queries, native regions and collection cards inside repeats."},
		"nodeFields": fields, "commonFields": studioCommonFields,
		"frames":          slices.Sorted(maps.Keys(studioFrameSelectors)),
		"groups":          Row{"parts": studioGroupParts, "layouts": []string{"stack", "row", "grid"}, "usage": "Group opening or tools parts in order. Each group has parts, optional layout and a named style. Remaining parts appear once."},
		"bindings":        Row{"metadata": "studio.metadata[postSlug][field] is a string. Bind meta.field. Optional fallback, prefix and suffix for text.", "parameters": "Declare studio.parameters[card][name] as text, image or link. Pass collection.params[name] as literal or binding. Bind param.name inside that card.", "when": "Combine contentType, featured, tag and field with optional equals. Set not to negate. Only presentation blocks can be conditional.", "variants": "Up to six {when, style} rules per block. The first match applies its shared style."},
		"interactions":    Row{"tabs": "Label child panels. Set optional zero-based initial.", "accordion": "Label child sections. Set initial to expand one.", "navigation": "Use link children. The menu collapses at compact width.", "gallery": "Use images or captioned stacks. Set initial to choose the first visible slide.", "collection": "Set searchable or filterable to refine the current page."},
		"required":        Row{"home": "zero or one feed", "article": "one opening and one body", "guide": "one opening and one body"},
		"optionalRegions": studioPageRegions, "cards": []string{"cover-story", "compact-link"},
		"textBindings": studioTextVariables, "urlBindings": templateLinkVariables, "imageBindings": templateImageVariables,
		"nativeParts": studioParts, "declarations": studioDeclarations,
		"breakpoints": studioBreakpointDefaults, "tokens": "Use $name for a literal from studio.tokens. Choose local assets directly.",
		"customCSS":       "Up to 64 rules for #block-id with optional :hover, :focus or :focus-within. Use supported declarations and var(--token-name).",
		"assets":          Row{"maxFiles": maxThemeFiles, "maxBytes": maxThemeBytes, "maxFileBytes": maxDesignAssetBytes, "formats": []string{"png", "jpeg", "gif", "webp", "woff2"}},
		"pages":           "Up to 12 named layouts under studio.pages, linked as /pages/{slug}. Operations target pages.slug.",
		"reader":          Row{"guideStart": []string{"open", "collapsed"}, "guidePosition": []string{"left", "right"}},
		"collection":      Row{"filter": "Use source.filter with a metadata field and optional equals.", "filters": []string{"filter", "contentType", "featured", "slugs", "exclude", "tag", "duplicates", "offset", "limit", "paginate"}, "sort": []string{"newest", "oldest", "title", "updated"}, "groupBy": []string{"year", "month", "topic"}, "linkCard": "Wrap one non-interactive card in a post link"},
		"styleProperties": studioCSSProperties, "variants": studioVariants, "dimensions": studioDimensions,
		"limits":     Row{"pages": 12, "tokens": 64, "nodes": 160, "components": 24, "componentProps": 12, "slots": 12, "queries": 16, "depth": 8, "cards": 16, "namedStyles": 32, "collections": 8, "postsPerCollection": 12, "operations": 64, "overrides": 10},
		"operations": Row{"replace": "surface, id, node (replace whole subtree, including root)", "set": "surface, id, changes (properties only)", "insert": "surface, parent, node, optional index", "move": "surface, id, parent, optional index after removal", "duplicate": "surface, id, parent, newId, optional index", "remove": "surface, id"},
		"example":    Row{"changes": Row{"studio": Row{"version": 1, "home": Row{"id": "front", "kind": "stack", "children": []Row{{"id": "latest", "kind": "collection", "source": Row{"limit": 3}, "card": "compact-link"}, {"id": "archive", "kind": "feed"}}}}}},
		"workflow":   []string{"get_blog_design", "prepare_design", "inspect_design", "render_design", "explain_design_style", "audit_design", "audit_responsive_design", "test_design_interactions", "compare_designs", "preview_design", "publish_design", "revoke_design_preview"},
		"preview":    "Private bearer URL for 30 minutes. Opens a non-writing HTML view with published content only. Check layout and mobile widths with a browser before publishing.",
	})
}

// @Summary Inspect the rendered design and public content inventory
// @ID inspectBlogDesign
// @Description Inspect live or candidate public HTML without creating a link. Returns headings, links, layout CSS, structural warnings, available public topics and recent published article paths. Optional portable export omits identity and reader permissions. Use a browser for visual and interaction checks.
// @Tags Design
// @Security BearerAuth
// @Produce json
// @Param candidateId query string false "Prepared candidate ID. Defaults to live design"
// @Param path query string false "Publication path /, /privacy or /post/{slug}"
// @Param portable query boolean false "Include portable design data and asset references"
// @Success 200 {object} map[string]interface{}
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 404 {object} APIError
// @Router /api/settings/design/inspect [get]
func (a *App) inspectDesign(w http.ResponseWriter, r *http.Request) {
	base := a.liveDesign(r.Context())
	theme := base.theme
	params := r.URL.Query()
	if id := params.Get("candidateId"); id != "" {
		row := a.designSnapshot(r.Context(), id, true)
		theme = object(row["snapshot"])
		preserveDesignIdentity(theme, base.theme)
		validTheme(theme)
	}
	path := "/"
	if params.Has("path") {
		path = designGrantPath(Row{"path": params.Get("path")})
	}
	r = r.Clone(r.Context())
	r.URL.RawQuery = ""
	doc := a.designReviewPage(r, copyDesign(theme), path)
	result := inspectReviewHTML(doc)
	result["path"], result["revision"], result["candidateId"] = path, base.revision, params.Get("candidateId")
	tags, _, _ := a.homepageTags(r)
	result["topics"] = tags[:min(100, len(tags))]
	articles := a.DB.Must(r.Context(), "SELECT title, slug, content_type FROM posts WHERE status='published' ORDER BY created_at DESC,id ASC LIMIT 30")
	for _, post := range articles {
		post["path"] = "/post/" + post.str("slug")
		post["contentType"] = post["content_type"]
		delete(post, "content_type")
	}
	result["published"] = articles
	if params.Get("portable") == "true" {
		result["portable"] = portableDesign(theme)
	}
	w.Header().Set("Cache-Control", "private, no-store")
	send(w, 200, result)
}

func inspectReviewHTML(doc *html.Node) Row {
	headings, links := []Row{}, []Row{}
	css := []string{}
	for n := range doc.Descendants() {
		if n.Type != html.ElementNode {
			continue
		}
		switch n.Data {
		case "h1", "h2", "h3", "h4", "h5", "h6":
			if len(headings) < 100 {
				headings = append(headings, Row{"tag": n.Data, "text": strings.TrimSpace(contentsText(n))})
			}
		case "a":
			if len(links) < 100 {
				links = append(links, Row{"text": strings.TrimSpace(contentsText(n)), "href": reviewAttr(n, "href")})
			}
		case "style":
			if text := contentsText(n); strings.Contains(text, "data-studio") {
				css = append(css, text)
			}
		}
	}
	regions, warnings := reviewRegions(doc)
	if len(headings) == 0 {
		warnings = append(warnings, "This page has no headings.")
	}
	return Row{"headings": headings, "links": links, "regions": regions, "layoutCSS": css, "warnings": warnings, "visualChecks": "Not run. Call render_design and audit_design or review the private preview in a browser."}
}

func portableDesign(theme Row) Row {
	design := copyDesign(theme)
	for _, key := range []string{"name", "description", "publicationType"} {
		delete(design, key)
	}
	comments := object(design["comments"])
	delete(comments, "enabled")
	delete(comments, "visible")
	assets := []string{}
	designAssetRefs(map[string]any(design), &assets)
	slices.Sort(assets)
	return Row{"format": "margin-design", "version": 1, "design": design, "assets": slices.Compact(assets)}
}

func designAssetRefs(value any, out *[]string) {
	visitThemeRefs(value, func(_ Row, _, _ string, ref string) { *out = append(*out, ref) })
}

func reviewRegions(doc *html.Node) ([]string, []string) {
	regions, warnings := []string{}, []string{}
	for n := range doc.Descendants() {
		if region := reviewAttr(n, "data-margin-region"); region != "" {
			regions = append(regions, region)
		}
		if reviewAttr(n, "data-studio-kind") == "collection" && n.FirstChild == nil {
			warnings = append(warnings, "Empty collection: "+reviewAttr(n, "data-studio-id"))
		}
	}
	return regions, warnings
}
