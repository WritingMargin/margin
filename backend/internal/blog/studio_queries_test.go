package blog

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"testing"
)

func queryStudio() Row {
	var doc Row
	must(json.Unmarshal([]byte(`{
		"version": 1,
		"metadata":{
			"first":{"art":"https://example.org/a.jpg"},
			"second":{"art":"https://example.org/b.jpg"},
			"private":{"art":"https://example.org/secret.jpg"}
		},
		"queries":{
			"pictures":{"limit":3,"filter":{"field":"art"},"sort":"title"},
			"papers":{"limit":3,"tag":"water","sort":"title","contentType":"article"},
			"manuals":{"limit":1,"contentType":"guide"},
			"missing":{"limit":1,"slugs":["private"]},
			"archive":{"limit":1,"slugs":["second","first"],"groupBy":"topic","paginate":true}
		},
		"header":{"id":"links","kind":"navigation","children":[
			{"id":"root-link","kind":"link","href":"/","text":"Start"},
			{"id":"guide-link","kind":"link","href":{"bind":"content.url"},"text":{"bind":"content.title"},"query":"manuals"}
		]},
		"home":{"kind":"stack","id":"front","children":[
			{"id":"plates","kind":"gallery","initial":1,"query":"pictures","children":[
				{"id":"figure","kind":"image","src":{"bind":"meta.art"},"alt":{"bind":"content.title"}}
			]},
			{"id":"samples","kind":"tabs","children":[
				{"id":"tab","kind":"link","query":"papers","text":{"bind":"content.title"},"href":{"bind":"content.url"}}
			]},
			{"id":"findings","kind":"accordion","query":"papers","children":[
				{"id":"choices","kind":"topics"}
			]},
			{"id":"none","kind":"navigation","query":"missing","empty":"No <reports>","children":[
				{"id":"target","kind":"link","text":"Empty","href":"/privacy"}
			]}
		]},
		"pages":{
			"index":{"id":"shelf","kind":"collection","query":"archive","card":"compact-link"},
			"repeated":{"id":"repeated","kind":"grid","columns":{"wide":["1fr","1fr"]},"children":[
				{"id":"entry","kind":"stack","query":"papers","children":[
					{"id":"caption","kind":"text","text":{"bind":"content.title","prefix":"Study · "}},
					{"id":"toggle","kind":"tabs","children":[
						{"id":"text","kind":"text","text":{"bind":"content.slug"}}
					]}
				]}
			]}
		},
		"article":{"id":"article","kind":"stack","children":[
			{"id":"opening","kind":"opening"},{"id":"body","kind":"body"},
			{"id":"more","kind":"text","query":"manuals","text":{"bind":"content.title","prefix":"See "}},
			{"id":"end","kind":"text","text":{"bind":"content.title","prefix":"Reading "}}
		]},
		"overrides":{
			"first":{"id":"first-layout","kind":"stack","children":[
				{"id":"first-opening","kind":"opening"},{"id":"first-body","kind":"body"},
				{"id":"image-list","kind":"text","query":"pictures","text":{"bind":"content.title","prefix":"Plate "}}
			]}
		},
		"footer":{"id":"footer","kind":"text","query":"manuals","text":{"bind":"content.title","prefix":"Guide · "}}
	}`), &doc))
	return doc
}

func TestStudioQueriesPublishedLive(t *testing.T) {
	app := studioPagesApp(t)
	theme := defaultTheme()
	theme["studio"] = queryStudio()
	expectStatus(t, request(t, app, "PUT", "/api/settings", theme, true), 200)
	t.Setenv("MARGIN_BASE_PATH", "/field")
	page := func(path string) string {
		t.Helper()
		response := request(t, app, "GET", "/field/"+path, nil, false)
		expectStatus(t, response, 200)
		body := response.Body.String()
		excludesHTML(t, body, "Private draft", "secret.jpg", `"queries":`, `"metadata":`)
		containsHTML(t, body, `href="/field/post/guide">A guide`, "Guide · A guide")
		return body
	}
	html := page("")
	containsHTML(t, html,
		`data-initial="true" aria-label="2 of 2"`,
		`<figcaption>Alpha</figcaption>`, `src="https://example.org/b.jpg" alt="Beta"`,
		`aria-controls="studio-panel-samples-2" aria-selected="false">Beta`,
		`<summary>Charlie</summary>`, `href="/field/post/first"`, `href="/field/?tag=water#posts"`,
		`No &lt;reports&gt;`)
	excludesHTML(t, html, `studio-menu-none`, `>Delta<`)
	article := page("post/second")
	containsHTML(t, article, "See A guide", "Reading Beta")
	override := page("post/first")
	containsHTML(t, override, "Plate Alpha", "Plate Beta")
	excludesHTML(t, override, "See A guide")
	page("privacy")
	page("post/guide")

	// No design change or cache flush between requests. A newly published
	// match displaces the old third row in both consumers.
	item := Row{"title": "A & B", "slug": "new", "status": "published", "content": "Text", "tags": []string{"water"}}
	expectStatus(t, request(t, app, "POST", "/field/api/posts", item, true), 201)
	updated := page("")
	containsHTML(t, updated, "<summary>A &amp; B</summary>", `href="/field/post/new">A &amp; B`)
	excludesHTML(t, updated, "<summary>Charlie</summary>")
}

func TestStudioQueriesPagingAndNestedControls(t *testing.T) {
	app := studioPagesApp(t)
	theme := defaultTheme()
	theme["studio"] = queryStudio()
	expectStatus(t, request(t, app, "PUT", "/api/settings", theme, true), 200)
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	first := request(t, app, "GET", "/journal/pages/index", nil, false)
	containsHTML(t, first.Body.String(), `href="/journal/pages/index?collection-shelf=2#collection-shelf"`, `href="/journal/post/second">Beta`, `class="studio-group-heading">water`)
	second := request(t, app, "GET", "/journal/pages/index?collection-shelf=2", nil, false)
	containsHTML(t, second.Body.String(), `href="/journal/post/first">Alpha`, `rel="prev"`)
	excludesHTML(t, second.Body.String(), `rel="next"`, `>Beta</a>`)
	page := request(t, app, "GET", "/journal/pages/repeated", nil, false).Body.String()
	if strings.Count(page, `data-studio-id="entry"`) != 3 {
		t.Fatal("expected one block for each result")
	}
	for i, name := range []string{"Alpha", "Beta", "Charlie"} {
		key := fmt.Sprintf("studio-panel-toggle_%d-1", i+1)
		containsHTML(t, page, `id="`+key+`"`, `aria-controls="`+key+`"`, "Study · "+name)
	}
}

func TestStudioQueriesBoundedAndIndependent(t *testing.T) {
	doc := queryStudio()
	plan := compiledStudio(doc)
	selections := plan.collections["home"]
	if len(selections) != 6 {
		t.Fatalf("unexpected implicit or missing query: %v", selections)
	}
	q := studioQuery{sqlite: true, metadata: object(doc["metadata"])}
	slots := q.selections(selections, nil)
	if len(slots) != 4 || len(q.tables) != 4 {
		t.Fatal("a named source must be queried once per page")
	}
	twin := plan.collections["page:index"][1]
	other := Row{"id": "other", "query": "archive", "source": twin["source"]}
	skip := Row{"id": "skip", "query": "others", "source": Row{"limit": float64(1), "duplicates": "skip"}}
	q = studioQuery{}
	slots = q.selections([]Row{twin, other, skip, skip}, url.Values{"collection-other": {"2"}})
	if len(slots) != 4 {
		t.Fatal("paginated and skip-duplicate references need their own slots")
	}
	if !strings.Contains(q.tables[3], "collection_2 WHERE ordinal<=") {
		t.Fatal("deduplication lost previous selections")
	}
}

func TestStudioQueriesValidation(t *testing.T) {
	query := Row{"limit": 4}
	leaf := Row{"id": "child", "kind": "text", "text": "Hello", "query": "posts"}
	for _, node := range []Row{
		{"id": "a", "kind": "collection", "query": "posts", "source": query},
		{"id": "a", "kind": "collection", "query": "posts", "empty": "Use fallback"},
		{"id": "a", "kind": "text", "text": "Absent", "query": "missing"},
		{"id": "a", "kind": "text", "text": "Absent", "query": false},
		{"id": "a", "kind": "text", "text": "No query", "empty": "Nothing"},
		{"id": "a", "kind": "text", "text": "Paged", "query": "pages"},
		{"id": "a", "kind": "feed", "query": "posts"},
		{"id": "a", "kind": "stack", "query": "posts", "children": []Row{leaf}},
		{"id": "a", "kind": "stack", "query": "posts", "children": []Row{{"kind": "collection", "id": "child", "source": query}}},
		{"id": "a", "kind": "stack", "query": "posts", "children": []Row{{"kind": "newsletter", "id": "child"}}},
		{"id": "a", "kind": "tabs", "query": "posts", "children": []Row{
			{"kind": "text", "id": "one", "text": "Item"}, {"kind": "text", "id": "two", "text": "Item"},
			{"kind": "text", "id": "three", "text": "Item"}, {"kind": "text", "id": "four", "text": "Item"},
		}},
	} {
		rejectStudioStyle(t, Row{"queries": Row{"posts": query, "pages": Row{"limit": 1, "paginate": true}}, "home": node})
	}
	rejectStudioStyle(t, Row{"queries": Row{"posts": query}, "cards": Row{"card": leaf}})
	for _, source := range []Row{
		{"limit": 1, "filter": Row{"field": "_bad"}},
		{"limit": 1, "filter": Row{"field": "good", "equals": false}},
		{"limit": 1, "order": "arbitrary"},
		{"limit": 13},
	} {
		rejectStudioStyle(t, Row{"queries": Row{"posts": source}})
	}
	items := []Row{}
	for i := range 8 {
		items = append(items, Row{"id": fmt.Sprintf("q%d", i), "kind": "text", "query": "posts", "text": "Text"})
	}
	rejectStudioStyle(t, Row{"queries": Row{"posts": query}, "header": leaf, "home": Row{"kind": "stack", "id": "root", "children": items}})
}

func TestStudioQuerySelectionIgnoresUnresolvedPanels(t *testing.T) {
	doc := queryStudio()
	object(doc["queries"])["pictures"] = Row{"limit": 3, "slugs": []string{"excluded", "first", "second"}}
	s := studioRenderer{plan: compiledStudio(doc), items: map[string][]Row{
		"plates": {
			{"title": "Charlie", "status": "published", "slug": "excluded"},
			{"title": "Alpha", "status": "published", "slug": "first"},
			{"title": "Beta", "status": "published", "slug": "second"},
		},
	}}
	home := object(s.plan.document["home"])
	panels := s.panels(object(home["children"].([]any)[0]), nil)
	if len(panels) != 2 || !panels[0].selected || panels[0].label != "Alpha" {
		t.Fatal("missing images should not reassign initial selection", panels)
	}
}
