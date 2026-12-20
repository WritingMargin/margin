package blog

import (
	"net/url"
	"strings"
	"testing"
)

func TestDesignReviewMCP(t *testing.T) {
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	app, _ := coreFixture(t)
	agent := mcpTestSession(t, app, roleToken(t, app, "owner"))
	live := mcpCall(t, agent, "get_blog_design", nil, 200)
	home := Row{"kind": "stack", "id": "front", "children": []Row{{"id": "intro", "kind": "text", "as": "h1", "text": "Introduction"}, {"id": "feed", "kind": "feed"}}}
	draft := mcpCall(t, agent, "prepare_design", Row{"input": Row{"revision": live["revision"], "changes": Row{"studio": Row{"version": 1, "home": home}}}}, 200)
	refine := Row{"candidateId": draft["candidateId"], "revision": live["revision"], "operations": []Row{
		{"surface": "home", "op": "duplicate", "id": "intro", "parent": "front", "newId": "subtitle"},
		{"surface": "home", "op": "set", "id": "subtitle", "changes": Row{"as": "h2", "text": "Research highlights"}},
		{"surface": "home", "op": "move", "id": "subtitle", "parent": "front", "index": 0},
		{"surface": "home", "op": "remove", "id": "intro"},
		{"surface": "home", "op": "insert", "parent": "front", "node": Row{"kind": "link", "id": "legal", "text": "Details", "href": "/privacy"}},
	}}
	candidate := mcpCall(t, agent, "prepare_design", Row{"input": refine}, 200)
	inspection := mcpCall(t, agent, "inspect_design", Row{"candidateId": candidate["candidateId"], "portable": true}, 200)
	if !strings.Contains(encode(inspection["headings"]), "Research highlights") || inspection["visualChecks"] == nil {
		t.Fatal(inspection)
	}
	portable := object(object(inspection["portable"])["design"])
	if portable["name"] != nil || object(portable["comments"])["enabled"] != nil || portable["studio"] == nil {
		t.Fatal("Invalid export")
	}
	preview := mcpCall(t, agent, "preview_design", Row{"input": Row{"candidateId": candidate["candidateId"]}}, 200)
	path, err := url.Parse(preview.str("previewUrl"))
	if err != nil {
		t.Fatal(err)
	}
	page := request(t, app, "GET", path.Path, nil, false)
	expectStatus(t, page, 200)
	assertReviewPage(t, page.Body.String(), path.Path)
	if !strings.Contains(page.Header().Get("Cache-Control"), "no-store") || !strings.Contains(page.Header().Get("X-Robots-Tag"), "noindex") {
		t.Fatal(page.Header())
	}
	mcpCall(t, agent, "revoke_design_preview", Row{"id": preview["id"]}, 200)
	expectStatus(t, request(t, app, "GET", path.Path, nil, false), 404)
	if mcpCall(t, agent, "get_blog_design", nil, 200).str("revision") != live.str("revision") {
		t.Fatal("preview changed live design")
	}
}

func assertReviewPage(t *testing.T, markup, path string) {
	t.Helper()
	if !strings.Contains(markup, "Research highlights") || !strings.Contains(markup, path+"privacy") || strings.Contains(markup, "<script") || strings.Contains(markup, "Introduction") {
		t.Fatalf("incorrect private HTML: %.1000s", markup)
	}
}

func TestDraftDesignOAuth(t *testing.T) {
	app := oauthFixture(t)
	_, tokens := oauthSelectedTokens(t, app, "design:draft design:publish", []string{"design:draft"}, "https://blog.test/mcp")
	session := mcpTestSession(t, app, tokens.str("access_token"))
	listed, err := session.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	allowed := map[string]bool{"get_blog_design": true, "validate_blog_design": true, "prepare_design": true, "inspect_design": true, "list_design_history": true, "preview_design": true, "revoke_design_preview": true,
		"test_design_interactions": true, "audit_responsive_design": true, "explain_design_style": true,
		"audit_design": true, "compare_designs": true, "render_design": true, "inspect_element": true,
		"list_design_components": true, "list_design_assets": true, "upload_design_asset": true,
		"export_design_theme": true, "import_design_theme": true,
	}
	for _, tool := range listed.Tools {
		if !allowed[tool.Name] {
			t.Errorf("unexpected design draft tool %s", tool.Name)
		}
		delete(allowed, tool.Name)
	}
	if len(allowed) != 0 {
		t.Fatal("missing draft tools", allowed)
	}
	live := mcpCall(t, session, "get_blog_design", nil, 200)
	mcpCall(t, session, "prepare_design", Row{"input": Row{"revision": live["revision"], "changes": Row{"accent": "#012345"}}}, 200)
	_, api := oauthSelectedTokens(t, app, "design:draft", []string{"design:draft"}, "https://blog.test/api")
	for _, route := range []string{"PUT /api/settings/design", "PUT /api/settings", "POST /api/settings/design/publish", "POST /api/settings/design/restore", "GET /api/posts", "GET /api/settings/seo"} {
		method, path, _ := strings.Cut(route, " ")
		expectStatus(t, tokenRequest(app, api.str("access_token"), method, path, Row{}), 403)
	}
}
