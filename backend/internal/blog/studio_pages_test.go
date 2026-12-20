package blog

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"
)

const studioPagesFixture = `{
 "version":1,
 "home":{"id":"welcome","kind":"stack","children":[
  {"id":"heading","kind":"text","as":"h1","text":"The field journal"},
  {"id":"about","kind":"link","text":"Browse methods","href":"/pages/methods"},
  {"id":"topics","kind":"topics"}
 ]},
 "cards":{"card":{"id":"story","kind":"stack","children":[
  {"id":"story-title","kind":"link","text":{"bind":"content.title"},"href":{"bind":"content.url"}},
  {"id":"story-topics","kind":"topics"}
 ]}},
 "pages":{
  "methods":{"id":"methods","kind":"stack","children":[
   {"id":"label","kind":"text","as":"h1","text":"Field methods"},
   {"id":"head","kind":"collection","source":{"limit":1,"tag":"water","sort":"title","contentType":"article"}},
   {"id":"papers","kind":"collection","linkCard":true,"card":"card","source":{"limit":1,"tag":"water","sort":"title","contentType":"article","exclude":["excluded"],"duplicates":"skip","groupBy":"topic","paginate":true}},
   {"id":"books","kind":"collection","linkCard":true,"source":{"limit":1,"contentType":"guide","sort":"updated","groupBy":"year"}},
   {"id":"more","kind":"collection","source":{"limit":1,"slugs":["final","first","excluded"],"offset":1,"groupBy":"month"}}
  ]},
  "home":{"id":"also-home","kind":"collection","source":{"limit":1,"tag":"does-not-exist"},"fallback":"No findings"}
 }
}`

func studioPagesApp(t *testing.T) *App {
	t.Helper()
	app, _, _ := publicFixture(t)
	seedStudioPages(t, app)
	return app
}

func seedStudioPages(t *testing.T, app *App) {
	t.Helper()
	for _, item := range []Row{
		{"title": "Alpha", "slug": "first"},
		{"title": "Beta", "slug": "second"},
		{"title": "Charlie", "slug": "excluded"},
		{"title": "Delta", "slug": "final"},
		{"title": "A guide", "slug": "guide", "contentType": "guide"},
		{"title": "Private draft", "slug": "private", "status": "draft"},
	} {
		if item["status"] == nil {
			item["status"] = "published"
		}
		item["content"] = "A note."
		item["tags"] = []string{"water", "case studies"}
		expectStatus(t, request(t, app, "POST", "/api/posts", item, true), 201)
	}
	var doc Row
	must(json.Unmarshal([]byte(studioPagesFixture), &doc))
	theme := defaultTheme()
	theme["studio"] = doc
	expectStatus(t, request(t, app, "PUT", "/api/settings", theme, true), 200)
}

func TestStudioCustomPageCollections(t *testing.T) {
	testStudioCustomPageCollections(t, studioPagesApp(t))
}

func TestStudioCustomPageCollectionsPostgreSQL(t *testing.T) {
	db, _ := postgresTestDatabase(t)
	app, _ := postgresApp(t, db)
	seedStudioPages(t, app)
	testStudioCustomPageCollections(t, app)
}

func testStudioCustomPageCollections(t *testing.T, app *App) {
	t.Helper()
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	first := request(t, app, "GET", "/journal/pages/methods", nil, false)
	expectStatus(t, first, 200)
	initial, _, _ := strings.Cut(first.Body.String(), `<script id="public-data"`)
	containsHTML(t, initial, `data-studio="page"`, `<title>Field methods`, `/journal/pages/methods"`, `class="studio-group-heading">water</h2>`, `href="/journal/post/guide"`, `href="/journal/pages/methods?collection-papers=2#collection-papers"`)
	excludesHTML(t, initial, "Private draft", "Charlie", "Delta", `data-margin-region="feed"`)
	if strings.Count(initial, `href="/journal/post/first"`) != 2 {
		t.Error("manual order and offset did not select Alpha")
	}
	_, papers, _ := strings.Cut(initial, `id="collection-papers"`)
	papers, _, _ = strings.Cut(papers, `<nav class="homepage-pagination"`)
	containsHTML(t, papers, `href="/journal/post/second"`, `aria-label="Beta"`, `water / case studies`)
	if strings.Count(papers, "<a ") != 1 {
		t.Errorf("expected one keyboard target in card: %s", papers)
	}
	next := request(t, app, "GET", "/journal/pages/methods?collection-papers=2", nil, false)
	expectStatus(t, next, 200)
	containsHTML(t, next.Body.String(), `href="/journal/post/final"`, `rel="prev"`, "Page 2")
	excludesHTML(t, next.Body.String(), `rel="next"`, "Private draft", "Charlie", "Beta")
}

func TestStudioOptionalFeedAndNamespacedPages(t *testing.T) {
	app := studioPagesApp(t)
	home := request(t, app, "GET", "/", nil, false)
	expectStatus(t, home, 200)
	containsHTML(t, home.Body.String(), "The field journal", `href="/pages/methods"`, `href="/?tag=water#posts"`)
	excludesHTML(t, home.Body.String(), `data-margin-region="feed"`, `data-margin-region="home"`, `id="collection-papers"`, "Public introduction", "Crawlable story")
	for _, route := range []string{"/?tag=water", "/?q=Beta"} {
		result := request(t, app, "GET", route, nil, false)
		expectStatus(t, result, 200)
		containsHTML(t, result.Body.String(), `data-margin-region="feed"`, `href="/post/second"`)
	}
	other := request(t, app, "GET", "/pages/home", nil, false)
	expectStatus(t, other, 200)
	containsHTML(t, other.Body.String(), "No findings")
	excludesHTML(t, other.Body.String(), "The field journal")
	for _, route := range []string{"/pages/unknown", "/pages/Methods", "/pages/a%2Fb", "/pages/invalid.py"} {
		expectStatus(t, request(t, app, "GET", route, nil, false), 404)
	}
}

func TestStudioInvalidPagesAndQueries(t *testing.T) {
	for _, raw := range []string{
		`{"pages":{"../admin":{"id":"error","kind":"rule"}}}`,
		`{"pages":{"page":{"id":"feed","kind":"feed"}}}`,
		`{"pages":{"page":{"id":"unsafe","kind":"body"}}}`,
		`{"home":{"id":"a","kind":"collection","source":{"sort":"random()","limit":2}}}`,
		`{"home":{"id":"a","kind":"collection","source":{"offset":-5,"limit":2}}}`,
		`{"home":{"id":"a","kind":"collection","source":{"exclude":["one","one"],"limit":2}}}`,
		`{"home":{"id":"a","kind":"collection","source":{"groupBy":"user","limit":2}}}`,
		`{"home":{"id":"a","kind":"collection","linkCard":"unsafe","source":{"limit":2}}}`,
	} {
		t.Run(raw, func(t *testing.T) {
			defer func() {
				if problem, ok := recover().(*HTTPError); !ok || problem.Status != 400 {
					t.Errorf("accepted or crashed: %v", problem)
				}
			}()
			var doc Row
			must(json.Unmarshal([]byte(raw), &doc))
			doc["version"] = float64(1)
			validStudio(Row{"studio": doc})
		})
	}
}

func TestStudioPrivatePageNavigation(t *testing.T) {
	app := studioPagesApp(t)
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	base := designCall(t, app, "GET", "", nil, 200)
	shared := Row{
		"header": Row{"id": "all", "kind": "link", "href": "/#posts", "text": "All posts"},
		"footer": Row{"id": "privacy", "kind": "link", "href": "/privacy", "text": "Privacy"},
	}
	candidate := designCall(t, app, "POST", "/prepare", Row{"revision": base["revision"], "changes": Row{"studio": shared}}, 200)
	grant := designCall(t, app, "POST", "/preview", Row{"candidateId": candidate["candidateId"], "path": "/pages/methods"}, 200)
	target, err := url.Parse(grant.str("previewUrl"))
	if err != nil {
		t.Fatal(err)
	}
	prefix := strings.TrimSuffix(target.Path, "/pages/methods")
	response := request(t, app, "GET", target.Path, nil, false)
	expectStatus(t, response, 200)
	markup := response.Body.String()
	containsHTML(t, markup, `href="`+prefix+`/privacy"`, `href="`+prefix+`/#posts"`, `href="`+prefix+`/pages/methods?collection-papers=2#collection-papers"`)
	excludesHTML(t, markup, "<script", `data-margin-region="feed"`, `class="public-footer"`, `class="public-nav"`)
	next := request(t, app, "GET", target.Path+"?collection-papers=2", nil, false)
	expectStatus(t, next, 200)
	containsHTML(t, next.Body.String(), "Delta", `href="`+prefix+`/post/final"`)
	privacy := request(t, app, "GET", prefix+"/privacy", nil, false)
	expectStatus(t, privacy, 200)
	containsHTML(t, privacy.Body.String(), `href="`+prefix+`/#posts"`)
	home := request(t, app, "GET", prefix+"/?tag=water", nil, false)
	expectStatus(t, home, 200)
	containsHTML(t, home.Body.String(), `href="`+target.Path+`"`, `data-margin-region="feed"`)
}
