package blog

import (
	"fmt"
	"regexp"
	"slices"
)

// Documents are data. Even a preview must pass these checks before any of its
// values are used in selectors, element names, queries or reader placements.
type studioValidation struct {
	ids                map[string]bool
	styles, cards, doc Row
	collections        int
	newsletterInPage   bool
}

func studioObject(row Row, key string) Row {
	switch row[key].(type) {
	case Row, map[string]any:
		return object(row[key])
	}
	fail(400, key+": expected an object")
	return nil
}

func studioMap(row Row, key string, limit int) Row {
	if _, ok := row[key]; !ok {
		return nil
	}
	m := studioObject(row, key)
	if len(m) > limit {
		fail(400, fmt.Sprintf("%s: at most %d definitions", key, limit))
	}
	for k := range m {
		if !templateID.MatchString(k) {
			fail(400, key+": use lowercase names with letters, digits and hyphens")
		}
	}
	return m
}

func validStudio(theme Row) {
	if _, ok := theme["studio"]; !ok {
		return
	}
	doc := studioObject(theme, "studio")
	doc = studioWithComponents(doc, true)
	strict(doc, "version", "styles", "cards", "header", "footer", "home", "article", "guide", "overrides", "pages", "reader", "tokens", "breakpoints", "customCSS", "frames", "metadata", "parameters", "queries")
	if doc["version"] != float64(1) {
		fail(400, "studio.version: expected 1")
	}
	validateStudioReader(doc)
	v := studioValidation{doc: doc, ids: map[string]bool{}, styles: studioMap(doc, "styles", 32), cards: studioMap(doc, "cards", 16)}
	for name := range v.styles {
		validateStudioStyle(studioObject(v.styles, name), true, doc)
	}
	for name := range v.cards {
		v.node(studioObject(v.cards, name), "cards."+name, "card", 1, map[string]bool{})
	}
	v.overrides(doc)
	v.pages(doc)
	for _, surface := range []string{"home", "article", "guide", "header", "footer"} {
		if _, ok := doc[surface]; !ok {
			continue
		}
		regions := map[string]bool{}
		v.node(studioObject(doc, surface), surface, surface, 1, regions)
		v.checkRegions(surface, regions)
	}
	validateStudioStyleFields(doc, v.ids)
	validateStudioDynamic(doc)
	validateStudioQueries(doc)
}

func (v *studioValidation) pages(doc Row) {
	if _, ok := doc["pages"]; !ok {
		return
	}
	pages := studioObject(doc, "pages")
	if len(pages) > 12 {
		fail(400, "studio.pages: use at most 12 public pages")
	}
	for slug := range pages {
		if !validStudioPageSlug(slug) {
			fail(400, "studio.pages: use a lowercase page slug")
		}
		regions := map[string]bool{}
		v.node(studioObject(pages, slug), "pages."+slug, "page", 1, regions)
		v.checkRegions("page", regions)
	}
}

func (v *studioValidation) overrides(doc Row) {
	if _, ok := doc["overrides"]; !ok {
		return
	}
	overrides := studioObject(doc, "overrides")
	if len(overrides) > 10 {
		fail(400, "studio.overrides: use at most 10 custom article layouts")
	}
	for slug := range overrides {
		if len(slug) > 180 || !slugRE.MatchString(slug) {
			fail(400, "studio.overrides: expected a post slug")
		}
		regions := map[string]bool{}
		v.node(studioObject(overrides, slug), "overrides."+slug, "article", 1, regions)
		v.checkRegions("article", regions)
	}
}

func (v *studioValidation) checkRegions(surface string, regions map[string]bool) {
	switch surface {
	case "article", "guide":
		if !regions["body"] || !regions["opening"] {
			fail(400, "studio."+surface+": keep one opening and one body")
		}
	case "footer":
		if regions["newsletter"] && v.newsletterInPage {
			fail(400, "studio.footer: newsletter is already placed in a page")
		}
	}
	v.newsletterInPage = v.newsletterInPage || regions["newsletter"]
	v.collections = 0
}

var studioNodeFields = map[string][]string{
	"stack": {"children", "gap"}, "grid": {"children", "gap", "columns"}, "rule": {}, "topics": {},
	"text": {"text", "as"}, "link": {"text", "href"}, "image": {"src", "alt"}, "collection": {"card", "source", "fallback", "linkCard", "params", "searchable", "filterable"},
	"tabs": {"children", "initial"}, "gallery": {"children", "initial"}, "navigation": {"children"}, "accordion": {"children", "initial"},
	"feed": {}, "opening": {"groups"}, "body": {"contents"}, "tools": {"groups"}, "comments": {}, "related": {}, "newsletter": {},
}

var studioCommonFields = []string{"id", "kind", "css", "style", "parts", "hiddenParts", "label", "when", "variants", "query", "empty"}

func (v *studioValidation) checkNode(node Row, depth int) {
	id, kind := node.str("id"), node.str("kind")
	if !templateID.MatchString(id) || v.ids[id] {
		fail(400, "use a unique lowercase node id")
	}
	if depth > 8 || len(v.ids) >= 160 {
		fail(400, "maximum depth 8 and 160 nodes per design")
	}
	v.ids[id] = true
	fields, ok := studioNodeFields[kind]
	if !ok {
		fail(400, "unknown node kind")
	}
	strict(node, append(slices.Clone(studioCommonFields), fields...)...)
	v.appearance(node)
}

func (v *studioValidation) node(node Row, path, surface string, depth int, regions map[string]bool) {
	// Report a path once, at the deepest failing node.
	defer studioValidationPath(path)
	v.checkNode(node, depth)
	kind := node.str("kind")
	if studioInteractiveKind(kind) && surface == "card" {
		fail(400, "Interactive controls cannot be nested in a card.")
	}
	if kind == "stack" || kind == "grid" || studioInteractiveKind(kind) {
		for i, child := range studioChildren(node) {
			v.node(object(child), fmt.Sprintf("%s.children[%d]", path, i), surface, depth+1, regions)
		}
	} else {
		v.leaf(node, surface, regions)
	}
	validateStudioInteractive(node)
}

func studioInteractiveKind(kind string) bool {
	switch kind {
	case "tabs", "accordion", "navigation", "gallery":
		return true
	}
	return false
}

func studioValidationPath(path string) {
	if err := recover(); err != nil {
		if issue, ok := err.(*HTTPError); ok && issue.Code == "" {
			coded(400, "studio."+path+": "+issue.Message, "INVALID_DESIGN_NODE")
		}
		panic(err)
	}
}

func (v *studioValidation) appearance(node Row) {
	if _, ok := node["css"]; ok {
		validateStudioStyle(studioObject(node, "css"), true, v.doc)
	}
	if _, ok := node["style"]; ok && v.styles[node.str("style")] == nil {
		fail(400, "unknown style")
	}
	validateStudioParts(node, v.styles)
	if _, ok := node["parts"]; ok {
		parts := studioObject(node, "parts")
		for key := range parts {
			if v.styles[parts.str(key)] == nil {
				fail(400, "parts: choose a supported part and shared style")
			}
		}
	}
}

func (v *studioValidation) leaf(node Row, surface string, regions map[string]bool) {
	kind := node.str("kind")
	if node["text"] == "" || node["src"] == "" || node["href"] == "" {
		fail(400, "text, href and src must not be empty")
	}
	switch kind {
	case "text", "link":
		validStudioValue(node["text"], studioTextVariables, 2000, "text")
		optionalEnum(node, "as", "h1", "h2", "h3", "p", "span")
		if kind == "link" {
			validStudioValue(node["href"], templateLinkVariables, 2048, "link")
		}
	case "image":
		validStudioValue(node["src"], templateImageVariables, 2048, "image")
		if alt, ok := node["alt"]; ok {
			validStudioValue(alt, studioTextVariables, 500, "text")
		}
	case "topics", "rule":
	case "collection":
		v.collection(node, surface)
	default:
		studioRegion(node, surface, regions)
	}
}

var studioTextVariables = append(slices.Clone(templateTextVariables), "content.date", "content.topics", "content.slug", "content.type", "content.featured", "content.updated")
var studioPageRegions = map[string][]string{
	"home": {"feed", "newsletter"}, "page": {"newsletter"}, "footer": {"newsletter"},
	"article": {"opening", "body", "tools", "related", "comments", "newsletter"},
	"guide":   {"opening", "body", "tools", "related", "comments", "newsletter"},
}

func studioRegion(node Row, surface string, regions map[string]bool) {
	kind := node.str("kind")
	if !slices.Contains(studioPageRegions[surface], kind) || regions[kind] {
		fail(400, "invalid or duplicate "+kind+" region")
	}
	regions[kind] = true
	optionalEnum(node, "contents", "off", "left", "right", "top")
}

func studioList(row Row, key string, max int) []any {
	items, ok := row[key].([]any)
	if !ok || len(items) < 1 || len(items) > max {
		fail(400, fmt.Sprintf("%s: expected 1 to %d items", key, max))
	}
	return items
}

var studioTrack = regexp.MustCompile(`^[1-9]fr$`)

func studioChildren(node Row) []any {
	if _, ok := node["gap"].(string); ok {
		enumField(node, "gap", "space.small", "space.medium", "space.large")
	} else {
		validContentsNumber(node, "gap", 0, 120)
	}
	if node.str("kind") == "grid" {
		columns := studioObject(node, "columns")
		strict(columns, "wide", "compact")
		studioTracks(columns, "wide")
		if _, ok := columns["compact"]; ok {
			studioTracks(columns, "compact")
		}
	}
	return studioList(node, "children", 32)
}

func studioTracks(columns Row, key string) {
	for _, track := range studioList(columns, key, 4) {
		if s, ok := track.(string); !ok || !studioTrack.MatchString(s) {
			fail(400, "columns."+key+": use tracks from 1fr to 9fr")
		}
	}
}

func (v *studioValidation) collection(node Row, surface string) {
	v.collections++
	if (surface != "home" && surface != "page") || v.collections > 8 {
		fail(400, "use at most eight collections on the homepage or each custom page")
	}
	if _, ok := node["card"]; ok {
		v.cardReference(node.str("card"))
	}
	if _, ok := node["fallback"]; ok {
		stringField(node, "fallback", 0, 500, false)
	}
	if _, ok := node["linkCard"]; ok {
		booleanField(node, "linkCard")
	}
	validateCollectionSource(node)
}

func validateStudioSource(source Row) {
	strict(source, "tag", "limit", "featured", "slugs", "duplicates", "sort", "groupBy", "contentType", "paginate", "offset", "exclude", "filter")
	optionalEnum(source, "sort", "newest", "oldest", "title", "updated")
	optionalEnum(source, "contentType", "article", "guide")
	optionalEnum(source, "groupBy", "year", "month", "topic")
	validContentsNumber(source, "offset", 0, 1000)
	if _, ok := source["paginate"]; ok {
		booleanField(source, "paginate")
	}
	if source["limit"] == nil {
		fail(400, "source.limit is required")
	}
	validContentsNumber(source, "limit", 1, 12)
	optionalEnum(source, "duplicates", "allow", "skip")
	if _, ok := source["featured"]; ok {
		booleanField(source, "featured")
	}
	if _, ok := source["tag"]; ok {
		stringField(source, "tag", 1, 50, true)
	}
	for _, key := range []string{"slugs", "exclude"} {
		if _, ok := source[key]; ok {
			studioSlugs(source, key)
		}
	}
}

func (v *studioValidation) cardReference(name string) {
	if name != "cover-story" && name != "compact-link" && v.cards[name] == nil {
		fail(400, "unknown collection card")
	}
}

func studioSlugs(source Row, key string) {
	seen := map[string]bool{}
	for _, slug := range studioList(source, key, 12) {
		s, ok := slug.(string)
		if !ok || len(s) > 180 || !slugRE.MatchString(s) || seen[s] {
			fail(400, "use unique post slugs")
		}
		seen[s] = true
	}
}
