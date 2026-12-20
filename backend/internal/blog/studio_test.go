package blog

import (
	"encoding/json"
	"strings"
	"testing"
)

const studioFixtureDocument = `{
 "version":1,
 "styles":{"lead":{"color":"#442222","font":"playfair","fontSize":32,"compact":{"fontSize":22},"dark":{"color":"#eeeeee"}}},
 "cards":{"feature":{"id":"story-card","kind":"stack","children":[
  {"id":"photo","kind":"image","src":{"bind":"content.cover"}},
  {"id":"headline","kind":"link","style":"lead","href":{"bind":"content.url"},"text":{"bind":"content.title"}},
  {"id":"date","kind":"text","text":{"bind":"content.date"}}
 ]}},
 "header":{"id":"name","kind":"link","href":{"bind":"blog.url"},"text":{"bind":"blog.title"}},
 "home":{"id":"front","kind":"stack","children":[
  {"id":"masthead","kind":"text","as":"h1","text":"<Field journal>"},
  {"id":"top","kind":"grid","gap":"space.large","columns":{"wide":["2fr","1fr"],"compact":["1fr"]},"children":[
   {"id":"lead","kind":"collection","card":"feature","source":{"tag":"study","limit":1}},
   {"id":"notes","kind":"collection","card":"compact-link","source":{"limit":4,"duplicates":"skip","slugs":["crawlable","paper"]}},
   {"id":"missing","kind":"collection","source":{"tag":"other","limit":2},"fallback":"Nothing here yet"}
  ]},
  {"id":"archive","kind":"feed"}
 ]},
 "article":{"id":"paper","kind":"stack","children":[
  {"id":"intro","kind":"opening","parts":{"heading":"lead"}},{"id":"reader","kind":"body","contents":"left","parts":{"caption":"lead"}},{"id":"connections","kind":"related"}
 ]},
 "guide":{"id":"lesson","kind":"stack","children":[{"id":"first","kind":"opening"},{"id":"main","kind":"body","contents":"right"}]},
 "footer":{"id":"end","kind":"text","text":"Thank you for reading"}
}`

func studioFixtureTheme(t testing.TB) Row {
	t.Helper()
	var doc map[string]any
	must(json.Unmarshal([]byte(studioFixtureDocument), &doc))
	theme := defaultTheme()
	theme["studio"] = doc
	return theme
}

func TestStudioPublishedCollectionsAndMountedPaths(t *testing.T) {
	a, _, _ := publicFixture(t)
	for _, item := range []Row{
		{"title": "<Published paper>", "slug": "paper", "status": "published", "featured": true},
		{"title": "Studio private title", "slug": "private", "status": "draft"},
	} {
		item["content"] = "Text"
		item["tags"] = []string{"study"}
		expectStatus(t, request(t, a, "POST", "/api/posts", item, true), 201)
	}
	expectStatus(t, request(t, a, "PUT", "/api/settings", studioFixtureTheme(t), true), 200)
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	page := request(t, a, "GET", "/journal/?tag=missing", nil, false)
	excludesHTML(t, page.Body.String(), `"studio":`)
	expectStatus(t, page, 200)
	initial, _, _ := strings.Cut(page.Body.String(), `<script id="public-data"`)
	containsHTML(t, initial, `data-studio="home"`, `data-margin-region="feed"`, `href="/journal/post/paper"`, `href="/journal/post/crawlable"`, `data-studio-id="front"`, "&lt;Field journal&gt;", "&lt;Published paper&gt;", "Nothing here yet", "No matching", "minmax(0,2fr)", "font-size:22px", "Thank you for reading")
	excludesHTML(t, initial, "Studio private title", "<Field journal>", `data-studio-kind="image"`)
	if strings.Count(initial, "&lt;Published paper&gt;") != 1 {
		t.Error("curated duplicates not skipped")
	}
	all := request(t, a, "GET", "/journal/", nil, false)
	expectStatus(t, all, 200)
	_, feed, _ := strings.Cut(all.Body.String(), `data-margin-region="feed"`)
	containsHTML(t, feed, `href="/journal/post/paper"`)
}

func TestStudioArticleAndGuideProtectedRegions(t *testing.T) {
	a, _, _ := publicFixture(t)
	expectStatus(t, request(t, a, "POST", "/api/posts", Row{"title": "Method", "slug": "method", "contentType": "guide", "status": "published", "content": "# Sampling\n\nResources."}, true), 201)
	expectStatus(t, request(t, a, "PUT", "/api/settings", studioFixtureTheme(t), true), 200)
	for _, item := range []struct{ slug, surface, placement, heading string }{{"crawlable", "article", "left", "server-content"}, {"method", "guide", "right", "sampling"}} {
		page := request(t, a, "GET", "/post/"+item.slug, nil, false)
		expectStatus(t, page, 200)
		initial, _, _ := strings.Cut(page.Body.String(), `<script id="public-data"`)
		containsHTML(t, initial, `<details class="studio-contents"`, `<summary>Contents</summary>`, `[data-studio-id="reader"] .markdown-body figcaption{color:#442222`, `data-studio="`+item.surface+`"`, `data-contents="`+item.placement+`"`, "article-toc-"+item.placement, `id="section-`+item.heading+`"`)
		for _, kind := range []string{"opening", "body", "tools", "comments", "related", "newsletter"} {
			if strings.Count(initial, `data-margin-region="`+kind+`"`) != 1 {
				t.Errorf("expected exactly one %s on %s", kind, item.slug)
			}
		}
	}
}

func TestStudioValidationRejectsInvalidLayouts(t *testing.T) {
	for _, invalid := range []string{
		`{"version":2}`,
		`{"version":1,"overrides":{"my-entry":{"kind":"body","id":"only-body"}}}`,
		`{"version":1,"overrides":{"bad/slug":{"kind":"body","id":"only-body"}}}`,
		`{"version":1,"header":{"kind":"text","id":"blank","text":""}}`,
		`{"version":1,"article":{"kind":"stack","id":"paper","children":[{"kind":"opening","id":"intro","parts":{"heading":"missing"}},{"kind":"body","id":"body"}]}}`,
		`{"version":1,"article":{"kind":"stack","id":"paper","children":[{"kind":"opening","id":"intro","parts":{"body *":"lead"}},{"kind":"body","id":"body"}]},"styles":{"lead":{}}}`,
		`{"version":1,"home":{"kind":"stack","id":"front","children":[{"kind":"feed","id":"feed"},{"kind":"feed","id":"other"}]}}`,
		`{"version":1,"home":{"kind":"feed","id":"bad-id!"}}`,
		`{"version":1,"home":{"kind":"feed","id":"front","style":"missing"}}`,
		`{"version":1,"home":{"kind":"feed","id":"front","css":{"hover":{"dark":{"color":"#aaaaaa"}}}}}`,
		`{"version":1,"article":{"kind":"body","id":"only-body"}}`,
		`{"version":1,"article":{"kind":"stack","id":"paper","children":[{"kind":"opening","id":"intro"},{"kind":"body","id":"body"},{"kind":"body","id":"duplicate"}]}}`,
		`{"version":1,"styles":{"lead":{"background":"url(https://example.org)"}}}`,
		`{"version":1,"header":{"kind":"link","id":"nav","text":"x","href":"javascript:alert(1)"}}`,
		`{"version":1,"footer":{"kind":"text","id":"foot","text":{"bind":"reader.email"}}}`,
		`{"version":1,"cards":{"x":{"id":"x","kind":"collection","card":"x","source":{"limit":2}}}}`,
		`{"version":1,"header":{"kind":"grid","columns":{"wide":["1fr;display:none"]},"id":"grid","children":[{"id":"ok","kind":"rule"}]}}`,
	} {
		t.Run(invalid, func(t *testing.T) {
			defer func() {
				if problem, ok := recover().(*HTTPError); !ok || problem.Status != 400 {
					t.Errorf("invalid design passed or crashed: %v", problem)
				}
			}()
			theme := defaultTheme()
			must(json.Unmarshal([]byte(`{"studio":`+invalid+"}"), &theme))
			validTheme(theme)
		})
	}
}

func TestStudioFallbackAndProtectedPages(t *testing.T) {
	a, _, _ := publicFixture(t)
	theme := studioFixtureTheme(t)
	doc := object(theme["studio"])
	for _, key := range []string{"home", "article", "guide"} {
		delete(doc, key)
	}
	expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 200)
	for _, test := range []struct {
		path, marker string
		status       int
	}{
		{"/", `data-margin-region="home"`, 200},
		{"/post/crawlable", `data-margin-region="body"`, 200},
		{"/privacy", `data-studio="privacy"`, 200},
		{"/post/nothing", `data-studio="missing"`, 404},
	} {
		page := request(t, a, "GET", test.path, nil, false)
		expectStatus(t, page, test.status)
		containsHTML(t, page.Body.String(), test.marker, `data-studio-id="name"`, "Thank you for reading")
	}
	for _, page := range []publicPage{{Preview: true, Post: Row{"slug": "crawlable"}}, {Action: "reader"}, {Action: "review"}, {Action: "comment"}, {Action: "confirm"}} {
		page.Theme = theme
		if activeStudio(page) != "" {
			t.Errorf("protected page activated studio: %q", page.Action)
		}
	}
}

func TestStudioPostOverride(t *testing.T) {
	a, _, _ := publicFixture(t)
	theme := studioFixtureTheme(t)
	doc := object(theme["studio"])
	doc["overrides"] = Row{"crawlable": Row{"kind": "stack", "id": "adapted", "children": []Row{{"kind": "opening", "id": "custom-title"}, {"kind": "body", "id": "custom-body", "contents": "top"}}}}
	expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 200)
	page := request(t, a, "GET", "/post/crawlable", nil, false)
	expectStatus(t, page, 200)
	initial, _, _ := strings.Cut(page.Body.String(), `<script id="public-data"`)
	containsHTML(t, initial, `data-studio-id="adapted"`, `data-contents="top"`, `id="section-server-content"`)
	if strings.Count(initial, `data-margin-region="body"`) != 1 {
		t.Error("expected exactly one protected article body")
	}
}

func TestStudioFutureVersionPreserved(t *testing.T) {
	theme := studioFixtureTheme(t)
	doc := object(theme["studio"])
	doc["version"] = float64(27)
	doc["not-in-v1"] = []string{"newer feature"}
	before := encode(doc)
	parsed := parseTheme(map[string]any(theme))
	if encode(parsed["studio"]) != before || studioHomeEnabled(parsed) || activeStudio(publicPage{Theme: parsed, Home: &homepageResult{}}) != "" {
		t.Error("unknown layout versions must remain untouched and inactive")
	}
}

func TestStudioEmptyHomeBindingsAndPrivateDocument(t *testing.T) {
	app, _ := coreFixture(t)
	theme := studioFixtureTheme(t)
	doc := object(theme["studio"])
	doc["header"] = Row{"id": "first-story", "kind": "text", "text": Row{"bind": "content.title", "fallback": "New work is on the way"}}
	doc["overrides"] = Row{"unpublished-topic": doc["guide"]}
	delete(doc, "guide")
	expectStatus(t, request(t, app, "PUT", "/api/settings", theme, true), 200)
	empty := request(t, app, "GET", "/", nil, false)
	expectStatus(t, empty, 200)
	containsHTML(t, empty.Body.String(), "New work is on the way", "Nothing here yet", "A BLANK PAGE IS A BEGINNING")
	excludesHTML(t, empty.Body.String(), "unpublished-topic")
	settings := request(t, app, "GET", "/api/public/settings", nil, false)
	expectStatus(t, settings, 200)
	excludesHTML(t, settings.Body.String(), `"studio":`, "unpublished-topic")
	title := strings.Repeat("Field", 30)
	expectStatus(t, request(t, app, "POST", "/api/posts", Row{"slug": "field", "title": title, "content": "Paper", "status": "published"}, true), 201)
	page := request(t, app, "GET", "/?tag=missing", nil, false)
	expectStatus(t, page, 200)
	containsHTML(t, page.Body.String(), `data-studio-id="first-story" data-studio-kind="text">`+title)
}

func TestStudioMastheadAndArchiveDefaults(t *testing.T) {
	app, _, _ := publicFixture(t)
	theme := defaultTheme()
	theme["name"] = "Field Notes"
	theme["studio"] = Row{
		"version": 1,
		"home": Row{"id": "journal", "kind": "stack", "css": Row{"maxWidth": 840}, "children": []Row{
			{"id": "name", "kind": "text", "as": "h1", "text": Row{"bind": "blog.title"}},
			{"id": "archive", "kind": "feed"},
		}},
	}
	render := func() string {
		t.Helper()
		expectStatus(t, request(t, app, "PUT", "/api/settings", theme, true), 200)
		page := request(t, app, "GET", "/", nil, false)
		expectStatus(t, page, 200)
		return page.Body.String()
	}
	markup := render()
	containsHTML(t, markup, `--studio-width:840px`, `data-show-numbers="false"`, `"showNumbers":false`, `"showFeedHeading":false`, `data-studio-kind="text">Field Notes</h1>`, `class="rss-link"`)
	excludesHTML(t, markup, `class="public-brand"`, `class="journal-section-title"`, `ZgotmplZ`)

	home := object(theme["homepage"])
	home["showNumbers"], home["showFeedHeading"], home["showPostCount"] = true, true, true
	home["font"], home["headingFont"], home["accent"] = "serif", "plex-mono", "#43583a"
	home["feedHeader"] = Row{"title": "Our essays"}
	object(theme["studio"])["home"].(Row)["children"].([]Row)[0]["text"] = "Notebook"
	markup = render()
	containsHTML(t, markup, "--article-font:&#39;Lora&#39;", "--heading-font:&#39;IBM Plex Mono&#39;", "--accent:#43583a")
	containsHTML(t, markup, `class="public-brand"`, `data-show-numbers="true"`, `"showNumbers":true`, `class="journal-section-title"`, "Our essays", `class="journal-feed-count"`)
}
