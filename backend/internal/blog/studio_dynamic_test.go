package blog

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"
)

func studioDynamicFixture() Row {
	var doc Row
	must(json.Unmarshal([]byte(`{
   "version":1,
   "metadata":{
     "first":{"station":"North","credit":"<River>","drawing":"https://example.org/river.jpg","url":"/pages/map"},
     "second":{"station":"North","drawing":"/api/settings","url":"javascript:alert(1)"},
     "excluded":{"station":"South"},
     "private":{"station":"North","credit":"Do not publish"}
   },
   "styles":{"highlight":{"fontSize":27,"compact":{"fontSize":18}},"other":{"fontSize":23}},
   "parameters":{"illustration":{"credit":"text","drawing":"image","destination":"link"}},
   "cards":{"illustration":{"id":"portrait","kind":"stack","children":[
       {"id":"caption","kind":"text","text":{"bind":"param.credit","prefix":"By ","suffix":"."},
           "variants":[{"when":{"contentType":"article","featured":false,"tag":"water","field":"station","equals":"North"},"style":"highlight"},
                       {"when":{"tag":"water"},"style":"other"}]},
       {"id":"drawing","kind":"image","src":{"bind":"param.drawing","fallback":"https://example.org/missing.jpg"},"alt":{"bind":"content.slug"}},
       {"id":"map","kind":"link","text":{"bind":"content.title"},"href":{"bind":"param.destination","fallback":"/privacy"}},
       {"id":"missing","kind":"text","when":{"field":"credit","not":true},"text":"Awaiting credit"},
       {"id":"summary","kind":"text","text":{"bind":"content.type"}}
   ]}},
   "home":{"id":"atlas","kind":"collection","card":"illustration","params":{
       "drawing":{"bind":"meta.drawing"},"credit":{"bind":"meta.credit","fallback":"Unknown"},"destination":{"bind":"meta.url"}
     },"source":{"limit":1,"filter":{"field":"station","equals":"North"},"sort":"title","paginate":true}}
 }`), &doc))
	return doc
}

func TestStudioDynamicCollection(t *testing.T) {
	app := studioPagesApp(t)
	theme := defaultTheme()
	theme["studio"] = studioDynamicFixture()
	expectStatus(t, request(t, app, "PUT", "/api/settings", theme, true), 200)
	t.Setenv("MARGIN_BASE_PATH", "/field")
	first := request(t, app, "GET", "/field/", nil, false)
	expectStatus(t, first, 200)
	html := first.Body.String()
	containsHTML(t, html, `data-studio-variant="highlight">By &lt;River&gt;.`, `href="/field/pages/map"`, `src="https://example.org/river.jpg"`, `alt="first"`, `font-size:27px`, `font-size:18px`, `rel="next"`, `>article</p>`)
	excludesHTML(t, html, "Awaiting credit", "Do not publish", "javascript:alert", `"metadata":`, "Beta")
	second := request(t, app, "GET", "/field/?collection-atlas=2", nil, false)
	expectStatus(t, second, 200)
	containsHTML(t, second.Body.String(), "By Unknown.", "Awaiting credit", `src="https://example.org/missing.jpg"`, `href="/field/privacy"`, `>Beta</a>`)
	excludesHTML(t, second.Body.String(), "Do not publish", "javascript:alert", `src="/field/api/settings"`, `rel="next"`, "Charlie")
}

func TestStudioDynamicRestrictions(t *testing.T) {
	for _, doc := range []Row{
		{"metadata": Row{"unsafe slug": Row{"author": "name"}}},
		{"metadata": Row{"first": Row{"author": false}}},
		{"parameters": Row{"unknown": Row{"name": "text"}}},
		{"home": Row{"kind": "text", "id": "a", "text": Row{"bind": "param.name"}}},
		{"home": Row{"kind": "image", "id": "a", "src": Row{"bind": "meta.art", "prefix": "/"}}},
		{"home": Row{"kind": "link", "id": "a", "text": "Go", "href": Row{"bind": "meta.url", "fallback": "/admin"}}},
		{"home": Row{"kind": "text", "id": "a", "text": "Caption", "when": Row{"not": true}}},
		{"home": Row{"kind": "text", "id": "a", "text": "Caption", "when": Row{"equals": "North"}}},
		{"home": Row{"kind": "stack", "id": "a", "when": Row{"tag": "water"}, "children": []any{Row{"kind": "feed", "id": "b"}}}},
	} {
		rejectStudioStyle(t, doc)
	}
	for _, arg := range []any{"/api/settings", Row{"bind": "param.drawing"}, Row{"bind": "content.title"}, Row{"bind": "meta.drawing", "fallback": "//evil"}} {
		doc := studioDynamicFixture()
		object(object(doc["home"])["params"])["drawing"] = arg
		rejectStudioStyle(t, doc)
	}
}

func TestStudioDynamicPublicOnly(t *testing.T) {
	doc := studioDynamicFixture()
	plan := compiledStudio(doc)
	s := studioRenderer{plan: plan}
	post := Row{"slug": "private", "status": "draft", "featured": true}
	for _, bind := range []string{"meta.credit", "content.featured", "content.slug"} {
		if value := s.dynamicValue(Row{"bind": bind, "fallback": "empty"}, post, "text"); value != "empty" {
			t.Errorf("exposed draft %s", value)
		}
	}
	s.items = map[string][]Row{"@latest": {{"slug": "first", "status": "published", "featured": true, "updatedAt": "2024-01-02T00:00:00Z"}}}
	for _, bind := range []string{"meta.credit", "content.featured", "content.slug", "content.updated"} {
		if value := s.dynamicValue(Row{"bind": bind}, nil, "text"); value == "" {
			t.Errorf("missing latest %s", bind)
		}
	}
}

func TestStudioDynamicPortable(t *testing.T) {
	doc := studioDynamicFixture()
	asset := "/api/public/design-assets/12345678-aaaa-bbbb-cccc-123456789012"
	other := strings.Replace(asset, "aaaa", "bbbb", 1)
	fields := object(object(doc["metadata"])["first"])
	fields["drawing"], fields["src"] = asset, other
	theme := Row{"studio": doc}
	if !usesDesignFile(theme, asset) || usesDesignFile(theme, other) {
		t.Fatal("only typed image fields should publish assets")
	}
	visitThemeRefs(theme, func(row Row, key, field, ref string) {
		if ref == asset {
			row[key] = "remapped"
		}
	})
	if fields.str("drawing") != "remapped" || fields.str("src") != other {
		t.Fatal("remap must target only typed field")
	}
}

func TestStudioDynamicLibraryPreviewAndRemap(t *testing.T) {
	app, _, _ := publicFixture(t)
	expectStatus(t, request(t, app, "POST", "/api/posts", Row{"slug": "first", "title": "North marsh", "status": "published", "content": "Notes"}, true), 201)
	image := uploadTestDesignFile(t, app, "Drawing.png", "image/png", themePNG(t)).str("url")
	fallback := uploadTestDesignFile(t, app, "Fallback.png", "image/png", themePNG(t)).str("url")
	doc := studioDynamicFixture()
	object(object(doc["metadata"])["first"])["drawing"] = image
	object(object(object(doc["home"])["params"])["drawing"])["fallback"] = fallback
	base := themeRequest(t, app, "", nil)
	candidate := themeRequest(t, app, "/prepare", Row{"revision": base["revision"], "changes": Row{"studio": doc}})
	preview := themeRequest(t, app, "/preview", Row{"candidateId": candidate["candidateId"]})
	page, err := url.Parse(preview.str("previewUrl"))
	if err != nil {
		t.Fatal(err)
	}
	grant := strings.TrimSuffix(strings.TrimPrefix(page.Path, sitePath("/design-preview/")), "/")
	review := request(t, app, "GET", page.Path, nil, false)
	expectStatus(t, review, 200)
	signed := sitePath(image) + "?design_preview=" + grant
	containsHTML(t, review.Body.String(), signed)
	expectStatus(t, request(t, app, "GET", sitePath(image), nil, false), 404)
	expectStatus(t, request(t, app, "GET", signed, nil, false), 200)
	pack := themeRequest(t, app, "/export", Row{"revision": base["revision"], "candidateId": candidate["candidateId"]})
	target, _ := coreFixture(t)
	imported := themeRequest(t, target, "/import", Row{"revision": themeRequest(t, target, "", nil)["revision"], "theme": pack})
	design := object(object(imported["design"])["studio"])
	art := object(object(design["metadata"])["first"]).str("drawing")
	param := object(object(object(design["home"])["params"])["drawing"])
	if art == image || !libraryRef(art) || param.str("fallback") == fallback || !libraryRef(param.str("fallback")) || param.str("bind") != "meta.drawing" {
		t.Fatal("portable theme did not remap image and card fallback independently")
	}
}
