package blog

import (
	"encoding/json"
	"html"
	"html/template"
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
)

type studioPage struct {
	Masthead                     bool
	Measure                      int
	Surface                      string
	Header, Footer, Main, Signup template.HTML
	CSS                          template.CSS
}

type studioPlan struct {
	document    Row
	collections map[string][]Row
	css         template.CSS
}

// Only immutable structure and styles are cached. No reader, publication
// records, resolved media or search results survive the request.
var studioCache = struct {
	sync.Mutex
	plans map[string]*studioPlan
	order []string
}{plans: map[string]*studioPlan{}}

func compiledStudio(doc Row) *studioPlan {
	raw := encode(doc)
	key := hash(BasePath() + "\x00" + raw)
	studioCache.Lock()
	defer studioCache.Unlock()
	if plan := studioCache.plans[key]; plan != nil {
		return plan
	}
	plan := &studioPlan{collections: map[string][]Row{}}
	must(json.Unmarshal([]byte(raw), &plan.document))
	// Validate the detached copy too. A preview and a live request must never
	// generate different markup from the same revision.
	validStudio(Row{"studio": plan.document})
	plan.document = expandedStudio(plan.document)
	nodes := plan.layoutNodes()
	plan.css = studioSheet(nodes, plan.document) + studioDynamicCSS(nodes, plan.document) + studioInteractionCSS
	if len(studioCache.order) >= 16 {
		delete(studioCache.plans, studioCache.order[0])
		studioCache.order = studioCache.order[1:]
	}
	studioCache.order = append(studioCache.order, key)
	studioCache.plans[key] = plan
	return plan
}

func studioUsesLatest(node Row) bool {
	for _, field := range []string{"text", "alt", "href", "src"} {
		if strings.HasPrefix(object(node[field]).str("bind"), "content.") {
			return true
		}
	}
	return studioDynamicUsesLatest(node)
}

// Only the server interprets the design document. Keep unused templates,
// per-post overrides and unpublished selections out of public JSON.
func readerTheme(theme Row) Row {
	if _, ok := theme["studio"]; !ok {
		return theme
	}
	visible := maps.Clone(theme)
	if studioHomeEnabled(theme) {
		visible["homepage"] = studioFeedDefaults(object(theme["homepage"]))
	}
	delete(visible, "studio")
	return visible
}

// A studio page has its own headings. Preserve an explicit archive header,
// count or numbered list, including when the page is enhanced in the browser.
func studioFeedDefaults(home Row) map[string]any {
	feed := maps.Clone(home)
	if feed["showNumbers"] == nil {
		feed["showNumbers"] = false
	}
	if feed["feedHeader"] == nil && feed["showFeedHeading"] == nil && feed["showPostCount"] == nil {
		feed["showFeedHeading"], feed["showPostCount"] = false, false
	}
	return feed
}

func studioMasthead(node, theme Row) bool {
	if node.str("as") == "h1" && strings.EqualFold(strings.TrimSpace(resolveTemplateValue(node["text"], theme, nil)), theme.str("name")) {
		return true
	}
	children, _ := node["children"].([]any)
	for _, child := range children {
		if studioMasthead(object(child), theme) {
			return true
		}
	}
	return false
}

func (plan *studioPlan) layoutNodes() []Row {
	nodes := []Row{}
	for _, surface := range []string{"header", "footer", "home"} {
		walkStudio(object(plan.document[surface]), &nodes)
	}
	pages := object(plan.document["pages"])
	for _, slug := range slices.Sorted(maps.Keys(pages)) {
		walkStudio(object(pages[slug]), &nodes)
	}
	for _, surface := range []string{"article", "guide"} {
		walkStudio(object(plan.document[surface]), &nodes)
	}
	for _, field := range []string{"cards", "overrides"} {
		items := object(plan.document[field])
		for _, key := range slices.Sorted(maps.Keys(items)) {
			walkStudio(object(items[key]), &nodes)
		}
	}
	plan.indexQueries()
	return nodes
}

func walkStudio(node Row, nodes *[]Row) {
	if len(node) == 0 {
		return
	}
	*nodes = append(*nodes, node)
	children, _ := node["children"].([]any)
	for _, child := range children {
		walkStudio(object(child), nodes)
	}
}

type studioRenderer struct {
	repeatIndex int
	page        publicPage
	surface     string
	plan        *studioPlan
	items       map[string][]Row
	placed      map[string]bool
	query       url.Values
	wholeCard   bool
	params      Row
}

func studioSurface(page publicPage) string {
	if page.Preview {
		return ""
	}
	if page.Action == "privacy" || page.Action == "missing" || page.Action == "page" {
		return page.Action
	}
	if page.Action != "" {
		return ""
	}
	if page.Home != nil {
		return "home"
	}
	if page.Post == nil {
		return ""
	}
	if page.Post.str("contentType") == "guide" {
		return "guide"
	}
	return "article"
}

func studioLayout(doc Row, surface string, page publicPage) Row {
	if surface == "page" {
		return object(object(doc["pages"])[page.CustomSlug])
	}
	post := page.Post
	if custom := object(doc["overrides"])[post.str("slug")]; custom != nil {
		return object(custom)
	}
	return object(doc[surface])
}

func activeStudio(page publicPage) string {
	surface := studioSurface(page)
	doc := object(page.Theme["studio"])
	if surface == "" || doc["version"] != float64(1) {
		return ""
	}
	if studioFrameActive(doc, surface) || page.Post != nil && doc["reader"] != nil {
		return surface
	}
	if len(studioLayout(doc, surface, page)) == 0 && doc["header"] == nil && doc["footer"] == nil {
		return ""
	}
	return surface
}

func (a *App) applyStudio(r *http.Request, page *publicPage) {
	surface := activeStudio(*page)
	if surface == "" {
		return
	}
	plan := compiledStudio(object(page.Theme["studio"]))
	sr := studioRenderer{page: *page, plan: plan, surface: surface, placed: map[string]bool{}, query: r.URL.Query()}
	selections := sr.selections()
	if studioHomeEnabled(page.Theme) && surface == "home" {
		page.Theme = readerTheme(page.Theme)
		sr.page.Theme = page.Theme
		page.Home.collectionPages = studioQueryPages(sr.query, selections)
	}
	sr.items = a.studioCollections(r, selections, plan.document)
	page.Studio = sr.compose()
	if surface == "page" || (surface == "home" && plan.document["home"] != nil) {
		page.Studio.homeAppearance(plan.document, page.Theme, studioLayout(plan.document, surface, *page))
	} else if page.Post != nil {
		page.Studio.CSS += studioReadingCSS
	}
}

func (p *studioPage) homeAppearance(doc, theme, home Row) {
	p.Masthead = p.Surface == "home" && p.Header == "" && studioMasthead(home, theme)
	// Align the built-in navigation and footer with the owner's reading column.
	style := object(object(doc["styles"])[home.str("style")])
	width, _ := style["maxWidth"].(float64)
	if local, ok := object(home["css"])["maxWidth"].(float64); ok {
		width = local
	}
	p.Measure = int(width)
	p.CSS += studioArchiveCSS
}

func (s *studioRenderer) compose() studioPage {
	doc := s.plan.document
	post := s.page.Post

	header := s.node(object(doc["header"]), post)
	main := s.mainContent(doc, post)
	footer := s.node(object(doc["footer"]), post)
	if s.surface == "article" || s.surface == "guide" {
		for _, kind := range []string{"opening", "body", "tools", "related", "comments"} {
			if !s.placed[kind] {
				main += s.region(Row{"kind": kind})
			}
		}
	}
	signup := ""
	if !s.placed["newsletter"] && (s.page.Action == "" || s.surface == "page") {
		signup = s.region(Row{"kind": "newsletter"})
	}
	return studioPage{
		Surface: s.surface, CSS: s.plan.css + studioReaderCSS(s.plan.document),
		Signup: template.HTML(signup), Header: template.HTML(header), Main: template.HTML(main), Footer: template.HTML(footer), // #nosec G203 -- closed renderer escapes all dynamic content.
	}
}

func (s *studioRenderer) mainContent(doc, post Row) string {
	root := studioLayout(doc, s.surface, s.page)
	main := s.node(root, post)
	if s.surface != "home" || len(root) == 0 {
		return main
	}
	// Keep incoming search, topic and archive links usable on a curated-only
	// homepage, without adding a feed on an ordinary visit.
	home := s.page.Home
	if !s.placed["feed"] && (home.Query != "" || len(home.SelectedTags) > 0 || home.Page > 1) {
		main += s.region(Row{"kind": "feed"})
	}
	if main == "" {
		return "<div></div>"
	}
	return main
}

func studioAttrs(node Row) string {
	if node.str("id") == "" {
		return ""
	}
	return ` data-studio-id="` + node.str("id") + `" data-studio-kind="` + node.str("kind") + `"` + studioDynamicAttr(node)
}

func (s *studioRenderer) node(node, post Row) string {
	if repeatsStudioQuery(node) {
		return s.repeat(node)
	}
	node = s.dynamicNode(node, post)
	if studioInteractiveKind(node.str("kind")) {
		return s.interactive(node, post)
	}
	attrs := studioAttrs(node)
	switch node.str("kind") {
	case "":
		return ""
	case "stack", "grid":
		var b strings.Builder
		for _, child := range node["children"].([]any) {
			b.WriteString(s.node(object(child), post))
		}
		return studioWrap("div", attrs, b.String())
	case "collection":
		return s.collection(node)
	case "topics":
		return s.topics(node, post)
	case "rule":
		return "<hr" + attrs + ">"
	case "text", "link", "image":
		return s.leaf(node, post)
	default:
		return s.region(node)
	}
}

func studioWrap(tag, attrs, content string) string {
	if content == "" {
		return ""
	}
	return "<" + tag + attrs + ">" + content + "</" + tag + ">"
}

func studioValue(value any, theme, post Row) string {
	bind := object(value)
	if post.str("status") == "published" {
		switch bind.str("bind") {
		case "content.date":
			if post.str("createdAt") != "" {
				return publicDate(post.str("createdAt"))
			}
		case "content.topics":
			if tags := rssTags(post["tags"]); len(tags) > 0 {
				return strings.Join(tags, " / ")
			}
		}
	}
	return resolveTemplateValue(value, theme, post)
}

func (s *studioRenderer) leaf(node, post Row) string {
	if s.page.Home != nil && post == nil {
		post = selectTemplatePost(s.items["@latest"], "latest")
	}
	attrs := studioAttrs(node)
	value := func(key string) string { return s.dynamicValue(node[key], post, key) }
	switch node.str("kind") {
	case "text":
		return studioWrap(lookString(node, "as", "p"), attrs, html.EscapeString(value("text")))
	case "image":
		return studioImage(attrs, value("src"), value("alt"))
	default:
		if s.wholeCard {
			return studioWrap("span", attrs, html.EscapeString(value("text")))
		}
		href := value("href")
		if href == "" || !safeTemplateURL(href, false) {
			return ""
		}
		if strings.HasPrefix(href, "/") {
			href = sitePath(href)
		}
		return studioWrap("a", attrs+` href="`+html.EscapeString(href)+`"`, html.EscapeString(value("text")))
	}
}

func studioImage(attrs, src, alt string) string {
	if src == "" || !safeTemplateURL(src, true) {
		return ""
	}
	return `<img` + attrs + ` src="` + html.EscapeString(mediaPath(src)) + `" alt="` + html.EscapeString(alt) + `" loading="lazy">`
}

func (s *studioRenderer) region(node Row) string {
	kind := node.str("kind")
	s.placed[kind] = true
	attrs := studioAttrs(node) + ` data-margin-region="` + kind + `"`
	if node["groups"] != nil {
		return studioGroupedRegion(s.page, node, attrs)
	}
	if kind == "body" {
		placement := lookString(node, "contents", lookString(s.page.Post, "tableOfContents", "off"))
		attrs += ` data-contents="` + html.EscapeString(placement) + `"`
		if !s.page.Post.yes("simplified") {
			body := markdownMarkup(s.page.Post.str("content"), s.page.Canonical, true, true)
			s.page.Body = template.HTML(layoutArticleContents(body, placement, contentsDesign(s.page.Theme), "", true)) // #nosec G203 -- same sanitized article renderer as public.go.
		}
	}
	var b strings.Builder
	if kind == "body" {
		must(publicTemplate.ExecuteTemplate(&b, "article-update", s.page))
	}
	b.WriteString("<div" + attrs + ">")
	if kind == "feed" {
		must(publicTemplate.ExecuteTemplate(&b, "home-feed", s.page))
	} else if kind != "newsletter" {
		must(publicTemplate.ExecuteTemplate(&b, "article-"+kind, s.page))
	}
	b.WriteString("</div>")
	if kind == "body" {
		must(publicTemplate.ExecuteTemplate(&b, "article-contributors", s.page))
	}
	return b.String()
}

// Preserve the original, dependency-free error page if settings are unavailable.
// Do not load publication settings for missing static assets or private routes.
func (a *App) studioMissingPage(w http.ResponseWriter, r *http.Request) (rendered bool) {
	defer func() {
		if recover() != nil {
			rendered = false
		}
	}()
	area, _, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/"), "/")
	switch area {
	case "api", "admin", "draft", "auth", "design-preview", "assets", "newsletter":
		return false
	}
	if strings.Contains(r.URL.Path, ".") {
		return false
	}
	page := publicPage{Theme: a.publicTheme(r), Action: "missing", Status: http.StatusNotFound, Title: "Page not found"}
	if activeStudio(page) == "" {
		return false
	}
	a.renderPublic(w, r, page)
	return true
}
