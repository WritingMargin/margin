package blog

import (
	"strings"
	"testing"
)

func TestDesignCanvas(t *testing.T) {
	a, _ := coreFixture(t)
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	path := "/journal/api/settings/design/canvas"
	live := a.liveDesign(t.Context())
	input := Row{"design": defaultTheme(), "path": "/"}
	expectStatus(t, request(t, a, "POST", path, input, false), 401)
	theme := defaultTheme()
	theme["studio"] = Row{"version": 1, "home": Row{"kind": "stack", "id": "front", "children": []Row{
		{"id": "greeting", "kind": "text", "text": "Unpublished layout"},
		{"id": "archive", "kind": "feed"},
	}}}
	input["design"] = theme
	rec := request(t, a, "POST", path, input, true)
	page := responseRow(t, rec, 200).str("html")
	containsHTML(t, page, "Unpublished layout", "data-studio-id=\"greeting\"", "Content-Security-Policy", "form-action")
	if !strings.Contains(rec.Header().Get("Cache-Control"), "no-store") || strings.Contains(page, "<script") || strings.Contains(page, "Private design preview") {
		t.Fatal("Canvas must be private, script-free and free of link-preview chrome")
	}
	for _, sample := range []string{"article", "guide"} {
		doc := designCall(t, a, "POST", "/canvas", Row{"design": theme, "sample": sample}, 200)
		containsHTML(t, doc.str("html"), "<h1>", "markdown-body")
	}
	designCall(t, a, "POST", "/canvas", Row{"design": theme, "path": "/admin"}, 400)
	designCall(t, a, "POST", "/canvas", Row{"design": theme, "path": "/post/unpublished"}, 404)
	designCall(t, a, "POST", "/canvas", Row{"design": Row{"name": "partial"}}, 400)
	if a.liveDesign(t.Context()).revision != live.revision || len(a.listDesignSnapshots(t.Context(), true)) != 0 {
		t.Fatal("Canvas changed the publication")
	}
}
