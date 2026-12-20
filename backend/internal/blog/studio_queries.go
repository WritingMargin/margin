package blog

import (
	"html"
	"maps"
	"strings"
)

// A named query is an ordinary collection source. References, and never the
// resulting posts, belong to the immutable plan.
func validateCollectionSource(node Row) {
	_, reference := node["query"]
	_, inline := node["source"]
	if inline == reference {
		fail(400, "choose exactly one source or named query for a collection")
	}
	if inline {
		validateStudioSource(studioObject(node, "source"))
	}
}

func validateStudioQueries(doc Row) {
	queries := studioMap(doc, "queries", 16)
	for name := range queries {
		validateNamedQuery(queries, name)
	}
	studioDynamicTrees(doc, func(node Row, card string) {
		validateQueryUse(node, queries, card)
	})
	if len(queries) == 0 {
		return
	}
	studioQuerySurfaces(doc, func(key string, nodes []Row, _ bool) {
		if len(nodes) > 8 {
			fail(400, "studio."+key+": use up to eight queries or collections including the header and footer")
		}
	})
}

func validateNamedQuery(queries Row, name string) {
	defer studioValidationPath("queries." + name)
	source := studioObject(queries, name)
	validateStudioSource(source)
	validateSourceFilter(source)
}

func validateQueryUse(node, queries Row, card string) {
	defer studioValidationPath(node.str("id"))
	if studioInteractiveKind(node.str("kind")) {
		validatePanelCapacity(node, queries)
	}
	if _, ok := node["empty"]; ok {
		if !repeatsStudioQuery(node) {
			fail(400, "empty: select a query on a presentation block or use fallback on a collection")
		}
		stringField(node, "empty", 0, 500, false)
	}
	if _, ok := node["query"]; !ok {
		return
	}
	name := node.str("query")
	if queries[name] == nil || card != "" {
		fail(400, "query: choose an existing query outside a collection card")
	}
	if node.str("kind") != "collection" {
		validateRepeat(node, object(queries[name]))
	}
}

func validateRepeat(node, source Row) {
	if source["groupBy"] != nil || source.yes("paginate") {
		fail(400, "query: use a collection for groups and pagination")
	}
	var nodes []Row
	walkStudio(node, &nodes)
	for i, item := range nodes {
		if i > 0 && item["query"] != nil {
			fail(400, "query: a repeated block cannot contain another query")
		}
		switch item.str("kind") {
		case "collection", "feed", "newsletter", "opening", "body", "tools", "related", "comments":
			fail(400, "query: do not repeat collections or native reader regions")
		}
	}
}

func queryLimit(queries, node Row) int {
	if repeatsStudioQuery(node) {
		if n, ok := object(queries[node.str("query")])["limit"].(float64); ok {
			return int(n)
		}
	}
	return 1
}

func validatePanelCapacity(node, queries Row) {
	total := 0
	for _, child := range node["children"].([]any) {
		total += queryLimit(queries, object(child))
	}
	total *= queryLimit(queries, node)
	if total > 12 {
		fail(400, "children: up to 12 items after query expansion")
	}
	validContentsNumber(node, "initial", 0, float64(total-1))
}

// Preserve display order for duplicates:skip. Evaluate only the selected
// layout, including an individual post override in place of its template.
func studioQuerySurfaces(doc Row, visit func(string, []Row, bool)) {
	var header, footer studioSelection
	header.add(object(doc["header"]))
	footer.add(object(doc["footer"]))
	collect := func(key string, root Row) {
		var local studioSelection
		local.add(root)
		nodes := append([]Row{}, header.nodes...)
		nodes = append(nodes, local.nodes...)
		latest := (key == "home" || strings.HasPrefix(key, "page:")) && (header.latest || local.latest || footer.latest)
		visit(key, append(nodes, footer.nodes...), latest)
	}
	for _, surface := range []string{"home", "article", "guide", "privacy", "missing"} {
		collect(surface, object(doc[surface]))
	}
	for slug, root := range object(doc["pages"]) {
		collect("page:"+slug, object(root))
	}
	for slug, root := range object(doc["overrides"]) {
		collect("override:"+slug, object(root))
	}
}

type studioSelection struct {
	nodes  []Row
	latest bool
}

// Descendants of a query bind to a result row. Only standalone bindings
// need the implicit latest post on home and custom pages.
func (s *studioSelection) add(node Row) {
	if !repeatsStudioQuery(node) && studioUsesLatest(node) {
		s.latest = true
	}
	if node.str("kind") == "collection" || node["query"] != nil {
		s.nodes = append(s.nodes, node)
		return
	}
	children, _ := node["children"].([]any)
	for _, raw := range children {
		s.add(object(raw))
	}
}

func (plan *studioPlan) resolveSource(node Row) Row {
	if name := node.str("query"); name != "" {
		node = maps.Clone(node)
		node["source"] = object(plan.document["queries"])[name]
	}
	return node
}

func (plan *studioPlan) indexQueries() {
	studioQuerySurfaces(plan.document, func(key string, nodes []Row, latest bool) {
		for i, node := range nodes {
			nodes[i] = plan.resolveSource(node)
		}
		if latest {
			nodes = append(nodes, Row{"id": "@latest", "source": Row{"limit": float64(1)}})
		}
		if len(nodes) > 0 {
			plan.collections[key] = nodes
		}
	})
}

func (s *studioRenderer) selections() []Row {
	key := s.surface
	if key == "page" {
		key += ":" + s.page.CustomSlug
	} else if slug := s.page.Post.str("slug"); object(s.plan.document["overrides"])[slug] != nil {
		key = "override:" + slug
	}
	return s.plan.collections[key]
}

func repeatsStudioQuery(node Row) bool {
	return node.str("query") != "" && node.str("kind") != "collection"
}

func queryTemplate(node Row) Row {
	template := maps.Clone(node)
	delete(template, "query")
	return template
}

func queryEmpty(node Row) string {
	return studioWrap("p", ` data-studio-empty data-studio-id="`+node.str("id")+`"`, html.EscapeString(node.str("empty")))
}

// A block is repeated whole. Interactive lists keep one set of controls
// around all their result items. Render each occurrence with a private
// context so its post cannot change another block's bindings.
func (s studioRenderer) repeat(node Row) string {
	items := s.items[node.str("id")]
	if len(items) == 0 {
		return queryEmpty(node)
	}
	if studioInteractiveKind(node.str("kind")) {
		return s.interactive(s.dynamicNode(node, items[0]), items[0])
	}
	var out strings.Builder
	template := queryTemplate(node)
	for i, post := range items {
		s.repeatIndex = i + 1
		out.WriteString(s.node(template, post))
	}
	if out.Len() == 0 {
		return queryEmpty(node)
	}
	return out.String()
}
