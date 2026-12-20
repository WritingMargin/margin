package blog

import (
	"maps"
	"net/http"
	"slices"
	"strings"
)

func validStudioPageSlug(slug string) bool {
	return len(slug) <= 180 && slugRE.MatchString(slug)
}

func studioPageSlugs(theme Row) []string {
	doc := object(theme["studio"])
	if doc["version"] != float64(1) {
		return nil
	}
	return slices.Sorted(maps.Keys(object(doc["pages"])))
}

// Pages live in a reserved namespace. Their slugs never become file names,
// templates or arbitrary routes. The preview dispatcher supplies the same slug.
func (a *App) studioPageHTML(w http.ResponseWriter, r *http.Request) {
	slug := r.PathValue("slug")
	if !validStudioPageSlug(slug) {
		a.publicError(w, r, http.StatusNotFound)
		return
	}
	theme := a.publicTheme(r)
	if !slices.Contains(studioPageSlugs(theme), slug) {
		a.publicError(w, r, http.StatusNotFound)
		return
	}
	doc := compiledStudio(object(theme["studio"])).document
	root := object(object(doc["pages"])[slug])
	title := studioPageTitle(root, theme, slug)
	page := publicPage{Theme: theme, Action: "page", CustomSlug: slug, Title: title + " — " + theme.str("name"),
		Canonical: a.publicationOrigin(r) + "/pages/" + slug, Description: theme.str("description"), Status: http.StatusOK}
	page.Home = a.studioPageBasics(r, doc, root)
	page.Data = publicJSON(Row{"theme": theme})
	a.renderPublic(w, r, page)
}

func studioPageTitle(root, theme Row, slug string) string {
	var nodes []Row
	walkStudio(root, &nodes)
	for _, node := range nodes {
		if node.str("as") == "h1" {
			if title := resolveTemplateValue(node["text"], theme, nil); title != "" {
				return title
			}
		}
	}
	return strings.ReplaceAll(slug, "-", " ")
}

// A curated-only page needs neither the first page of posts nor a second
// copy of those posts in the bootstrap. Resolve topic links only when present.
func (a *App) studioPageBasics(r *http.Request, doc, root Row) *homepageResult {
	var nodes []Row
	for _, tree := range []Row{object(doc["header"]), root, object(doc["footer"])} {
		walkStudio(tree, &nodes)
	}
	home := &homepageResult{Page: 1}
	if slices.ContainsFunc(nodes, func(node Row) bool { return node.str("kind") == "topics" }) {
		_, home.TopTags, _ = a.homepageTags(r)
	}
	return home
}

func (a *App) studioHomepageData(r *http.Request, theme Row) (*homepageResult, Row) {
	doc := object(theme["studio"])
	if studioHomeEnabled(theme) && doc["components"] != nil {
		doc = compiledStudio(doc).document
	}
	root := object(doc["home"])
	if studioHomeEnabled(theme) && !studioNeedsFeed(r, root) {
		return a.studioPageBasics(r, doc, root), Row{"theme": theme}
	}
	home := a.homepageData(r, theme)
	return &home, Row{"theme": theme, "homepage": home}
}

func studioNeedsFeed(r *http.Request, root Row) bool {
	q := r.URL.Query()
	if q.Has("q") || q.Has("tag") || q.Has("page") {
		return true
	}
	var nodes []Row
	walkStudio(root, &nodes)
	return slices.ContainsFunc(nodes, func(node Row) bool { return node.str("kind") == "feed" })
}
