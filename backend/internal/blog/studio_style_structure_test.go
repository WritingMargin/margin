package blog

import (
	"strings"
	"testing"
)

func groupedStory(kind string, groups []Row) Row {
	opening := Row{"id": "start", "kind": "opening"}
	tools := Row{"id": "actions", "kind": "tools"}
	if kind == "tools" {
		tools["groups"] = groups
	} else {
		opening["groups"] = groups
	}
	return Row{"id": "story", "kind": "stack", "children": []Row{
		opening, {"id": "main", "kind": "body"}, tools,
	}}
}

func TestStudioGroupedAnatomy(t *testing.T) {
	a, _, _ := publicFixture(t)
	theme := defaultTheme()
	story := groupedStory("opening", []Row{
		{"layout": "grid", "style": "lead", "parts": []string{"heading", "date"}},
		{"layout": "row", "parts": []string{"tags", "readTime"}},
	})
	nodes := story["children"].([]Row)
	nodes[0]["hiddenParts"] = []string{"date"}
	nodes[2]["groups"] = []Row{{"parts": []string{"downloads", "share"}}}
	theme["studio"] = Row{
		"version": 1, "article": story, "tokens": Row{"space": 18},
		"styles": Row{"lead": Row{"gap": "$space", "compact": Row{"gap": 8}}},
		"frames": Row{"article": Row{"maxWidth": 1380}, "header": Row{"bleed": "full"}},
	}
	expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 200)
	article := request(t, a, "GET", "/post/crawlable", nil, false)
	expectStatus(t, article, 200)
	rendered, _, _ := strings.Cut(article.Body.String(), `<script id="public-data"`)
	containsHTML(t, rendered, `data-studio="article"`, `data-studio-native="date" hidden`, `<h1>`, `id="section-server-content"`,
		`[data-studio-id="start"] [data-studio-group="0"]{gap:18px;`,
		`[data-studio-id="start"] [data-studio-group="0"]{gap:8px;`,
		`[data-studio-id="start"] .article-meta time{display:none!important}`,
		`max-width:1380px;`, `width:calc(100cqi + 2 * var(--studio-gutter))`)
	_, body, _ := strings.Cut(rendered, "</head>")
	for _, region := range []string{"opening", "body", "tools"} {
		if strings.Count(body, `data-margin-region="`+region+`"`) != 1 {
			t.Errorf("Expected one region %s", region)
		}
	}
	assertPartOrder(t, body, "heading", "date", "tags", "readTime", "cover", "byline", "reviewer", "deck", "downloads", "share")
}

func assertPartOrder(t *testing.T, body string, parts ...string) {
	t.Helper()
	last := -1
	for _, name := range parts {
		token := `data-studio-native="` + name + `"`
		index := strings.Index(body, token)
		if strings.Count(body, token) != 1 || index <= last {
			t.Fatalf("Expected a single %s in declared reading order", name)
		}
		last = index
	}
}

func TestStudioFrameWithoutLayout(t *testing.T) {
	a, _, _ := publicFixture(t)
	expectStatus(t, request(t, a, "POST", "/api/posts", Row{"title": "Method", "slug": "method", "contentType": "guide", "status": "published", "content": "# Sampling\n\nResources."}, true), 201)
	theme := defaultTheme()
	theme["studio"] = Row{"version": 1, "frames": Row{"guide": Row{"maxWidth": 1170, "compact": Row{"paddingTop": 12}}}}
	expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 200)
	page := request(t, a, "GET", "/post/method", nil, false)
	expectStatus(t, page, 200)
	containsHTML(t, page.Body.String(), `data-studio="guide"`, `id="section-sampling"`, studioFrameSelectors["guide"]+`{width:100%;margin-inline:auto;max-width:1170px;`, studioFrameSelectors["guide"]+`{padding-top:12px;`)
	excludesHTML(t, request(t, a, "GET", "/post/crawlable", nil, false).Body.String(), `data-studio="article"`)
}

func TestStudioGridPlacement(t *testing.T) {
	doc := object(studioFixtureTheme(t)["studio"])
	doc["frames"] = Row{"home": Row{"display": "grid", "gridRows": 2, "gridColumns": 3}}
	object(doc["home"])["css"] = Row{
		"columnStart": 2, "rowStart": 1, "rowSpan": 2, "columnSpan": 2,
		"overlapY": -32, "overlapX": 18, "position": "relative", "zIndex": 2,
		"compact": Row{"columnStart": "auto", "rowSpan": "auto", "zIndex": "auto", "overlapY": 0},
	}
	containsHTML(t, string(compiledStudio(doc).css),
		"grid-template-rows:repeat(2,minmax(0,auto));", "grid-column-start:2;", "grid-row-start:1;",
		"grid-row-end:span 2;", "grid-column-end:span 2;", "margin-block-start:-32px;",
		"margin-inline-start:18px;", "z-index:2;", "z-index:auto;", "grid-column-start:auto;", "grid-row-end:auto;")
}

func TestStudioStructureRestrictions(t *testing.T) {
	for _, groups := range [][]Row{
		{}, {{"parts": []string{"heading", "heading"}}},
		{{"parts": []string{"cover"}}, {"parts": []string{"cover"}}},
		{{"parts": []string{"heading"}, "style": "missing"}},
		{{"parts": []string{"share"}}}, {{"parts": []string{"body"}}}, {{"parts": []string{"heading"}, "html": "<hr>"}},
		{{"parts": []string{"heading"}, "layout": "fixed"}},
	} {
		rejectStudioStyle(t, Row{"article": groupedStory("opening", groups)})
	}
	rejectStudioStyle(t, Row{"article": groupedStory("tools", []Row{{"parts": []string{"heading"}}})})
	rejectStudioStyle(t, Row{"frames": Row{"admin": Row{"color": "#112233"}}})
	for _, style := range []Row{
		{"bleed": "outside"}, {"position": "fixed"}, {"overlapX": -241}, {"zIndex": 13}, {"gridRows": 25},
		{"rowStart": 0}, {"columnStart": 13}, {"compact": Row{"gap": "$missing"}},
	} {
		rejectStudioStyle(t, Row{"frames": Row{"article": style}})
	}
}
