package blog

import (
	"fmt"
	"os"
	"strings"
	"testing"
)

func interactiveTestStudio() Row {
	return Row{
		"version": 1,
		"header": Row{"kind": "navigation", "id": "links", "label": "Field & lab", "children": []Row{
			{"id": "go-home", "kind": "link", "text": "Start", "href": "/"},
			{"id": "go-privacy", "kind": "link", "text": "Policy", "href": "/privacy"},
		}},
		"home": Row{"kind": "stack", "id": "root", "children": []Row{
			{"id": "places", "kind": "tabs", "initial": 1, "children": []Row{
				{"id": "first", "kind": "text", "label": "<East>", "text": "A sunrise"},
				{"id": "second", "kind": "text", "label": "West", "text": "A sunset"},
			}},
			{"id": "methods", "kind": "accordion", "initial": 0, "children": []Row{
				{"id": "equipment", "kind": "text", "label": "Equipment", "text": "Rain gauge"},
			}},
			{"id": "pictures", "kind": "gallery", "children": []Row{
				{"id": "photo", "kind": "image", "label": "<Figure>", "src": "https://example.org/photo.png", "alt": "Instrument"},
				{"id": "detail", "kind": "stack", "children": []Row{{"id": "close-up", "kind": "image", "src": "https://example.org/detail.png", "alt": "Dial"}}},
			}},
			{"id": "articles", "kind": "collection", "searchable": true, "filterable": true, "source": Row{"limit": 1, "paginate": true, "sort": "title"}},
		}},
	}
}

func TestStudioInteractiveServerMarkup(t *testing.T) {
	a, _, _ := publicFixture(t)
	for _, post := range []Row{
		{"status": "published", "title": "A study", "slug": "first-paper", "tags": []string{"research", "field & lab"}},
		{"status": "published", "title": "Z study", "slug": "second-paper", "tags": []string{"later-page"}},
		{"status": "draft", "title": "A draft", "slug": "private-paper", "tags": []string{"secret-topic"}},
	} {
		post["content"] = "Notes"
		expectStatus(t, request(t, a, "POST", "/api/posts", post, true), 201)
	}
	theme := defaultTheme()
	theme["studio"] = interactiveTestStudio()
	expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 200)
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	response := request(t, a, "GET", "/journal/", nil, false)
	expectStatus(t, response, 200)
	initial, _, _ := strings.Cut(response.Body.String(), `<script id="public-data"`)
	containsHTML(t, initial,
		`aria-label="Field &amp; lab"`, `data-compact="760"`, `href="/journal/privacy"`,
		`role="tablist" aria-label="Sections" hidden`, `aria-selected="true">West`, `<h3 data-tab-heading>&lt;East&gt;</h3>`,
		"A sunrise", "A sunset", `<details open><summary>Equipment</summary>`, "Rain gauge",
		`<figcaption>&lt;Figure&gt;</figcaption>`, `alt="Instrument"`, `alt="Dial"`,
		`data-collection-tools hidden`, `data-collection-title="A study"`, `<option value="field &amp; lab">`,
	)
	excludesHTML(t, initial, `<East>`, `<Figure>`, "secret-topic", "private-paper", "A draft", "later-page", "data-tab-panel hidden", "onclick=")
	if strings.Count(initial, "<figure data-gallery-slide") != 2 {
		t.Fatal("Script-free gallery must render all slides")
	}
}
func TestStudioInteractiveRejectsInvalidContent(t *testing.T) {
	a, _ := coreFixture(t)
	child := Row{"kind": "text", "id": "a", "text": "Test"}
	tooMany := []Row{}
	for i := range 13 {
		tooMany = append(tooMany, Row{"id": fmt.Sprintf("item-%d", i), "kind": "text", "text": "Item"})
	}
	for _, node := range []Row{
		{"kind": "tabs", "children": []Row{child}, "initial": 1},
		{"kind": "tabs", "children": []Row{child}, "label": " "},
		{"kind": "accordion", "children": tooMany},
		{"kind": "gallery", "children": []Row{child}},
		{"kind": "navigation", "children": []Row{child}},
		{"kind": "accordion", "children": []Row{{"kind": "stack", "id": "nested", "children": []Row{{"kind": "feed", "id": "hidden-feed"}}}}},
		{"kind": "collection", "source": Row{"limit": 2}, "searchable": "yes"},
		{"kind": "text", "text": "Example", "filterable": true},
		{"kind": "navigation", "children": []Row{{"kind": "link", "id": "target", "text": "Go", "href": "javascript:void(0)"}}},
	} {
		node["id"] = "invalid"
		theme := defaultTheme()
		theme["studio"] = Row{"version": 1, "home": node}
		expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 400)
	}
}
func TestStudioInteractiveCollectionWithoutTopics(t *testing.T) {
	rows := []Row{{"title": "Sample"}}
	if controls := studioCollectionControls(Row{"filterable": true}, rows); controls != "" {
		t.Fatal("Empty topic selector should be omitted")
	}
	if controls := studioCollectionControls(Row{"searchable": true}, nil); controls != "" {
		t.Fatal("Empty collection should not have filters")
	}
	if attrs := studioCollectionMeta(Row{}, rows[0]); attrs != "" {
		t.Fatal("Plain collections must not include filter metadata")
	}
}

func TestStudioInteractiveMCPBrowser(t *testing.T) {
	if os.Getenv("MARGIN_DESIGN_BROWSER") == "" {
		t.Skip("Set MARGIN_DESIGN_BROWSER to exercise the isolated browser")
	}
	a, _, _ := publicFixture(t)
	session := mcpTestSession(t, a, "owner")
	live := mcpCall(t, session, "get_blog_design", nil, 200)
	changes := Row{"studio": interactiveTestStudio()}
	candidate := mcpCall(t, session, "prepare_design", Row{"input": Row{"revision": live["revision"], "changes": changes}}, 200)
	steps := []Row{
		{"nodeId": "places", "selector": "[role=tab]", "index": 1, "action": "key", "key": "ArrowLeft"},
		{"nodeId": "places", "selector": "[role=tab]", "action": "check", "expect": Row{"selected": true, "focused": true}},
		{"nodeId": "places", "selector": "[role=tabpanel]:not([hidden])", "action": "check", "expect": Row{"text": "A sunrise", "count": 1}},
		{"nodeId": "links", "selector": "[data-nav-toggle]", "action": "click", "expect": Row{"expanded": true}},
		{"nodeId": "links", "selector": "[data-nav-toggle]", "action": "key", "key": "Escape", "expect": Row{"expanded": false}},
		{"nodeId": "methods", "selector": "summary", "action": "click", "expect": Row{"open": false}},
		{"nodeId": "pictures", "selector": "[data-gallery-next]", "action": "click"},
		{"nodeId": "pictures", "selector": "[data-gallery-position]", "action": "check", "expect": Row{"text": "2 of 2"}},
		{"nodeId": "articles", "selector": "[data-collection-search]", "action": "fill", "value": "no matching title"},
		{"nodeId": "articles", "selector": ".studio-card:not([hidden])", "action": "check", "expect": Row{"count": 0}},
	}
	result := mcpCall(t, session, "test_design_interactions", Row{"steps": steps, "width": 390, "height": 844, "candidateId": candidate["candidateId"]}, 200)
	if result["passed"] != true {
		t.Fatalf("Interaction results: %s", encode(result["steps"]))
	}
	if a.liveDesign(t.Context()).revision != live["revision"] {
		t.Fatal("Inspection changed the live state")
	}
}
