package blog

import (
	"strings"
	"testing"
)

func reusableTestDocument() Row {
	return copyDesign(Row{"version": 1, "components": Row{
		"stamp": Row{
			"props": Row{"copy": Row{"type": "text", "required": true}},
			"root":  Row{"id": "stamp-root", "kind": "text", "as": "h2", "text": Row{"bind": "prop.copy", "prefix": "By "}},
		},
		"story": Row{
			"props": Row{"author": Row{"type": "text", "default": "Staff"}, "url": Row{"type": "link", "default": "/privacy"}, "illustration": Row{"type": "image"}},
			"root": Row{"id": "box", "kind": "stack", "css": Row{"color": "#103040", "compact": Row{"gap": 8, "padding": 5}}, "children": []any{
				Row{"id": "heading", "kind": "component", "component": "stamp", "props": Row{"copy": Row{"bind": "prop.author", "suffix": "."}}},
				Row{"id": "pic", "kind": "image", "src": Row{"bind": "prop.illustration"}, "alt": "Study"},
				Row{"id": "action", "kind": "slot", "slot": "more", "children": []any{
					Row{"id": "cta", "kind": "link", "text": "More", "href": Row{"bind": "prop.url"}},
				}},
				Row{"id": "after", "kind": "slot", "slot": "footer"},
			}},
		},
	}, "home": Row{"kind": "stack", "id": "front", "children": []any{
		Row{"kind": "component", "id": "first", "component": "story", "props": Row{"author": "<A>", "illustration": "https://example.com/gauge.png"},
			"css": Row{"compact": Row{"gap": 16}}, "slots": Row{"more": Row{"id": "more", "kind": "text", "text": "Opening night"}}},
		Row{"kind": "component", "id": "second", "component": "story"},
	}}})
}

func TestStudioReusableInstances(t *testing.T) {
	doc := reusableTestDocument()
	initial := encode(doc)
	validStudio(Row{"studio": doc})
	plan := compiledStudio(doc)
	renderer := studioRenderer{plan: plan}
	output := renderer.node(object(plan.document["home"]), nil)
	containsHTML(t, output, `data-studio-id="first--heading"`, `By &lt;A&gt;.`, `data-studio-id="first--action--more"`, `Opening night`, `data-studio-id="second--action--cta"`, `By Staff.`, `href="/privacy"`, `https://example.com/gauge.png`)
	excludesHTML(t, output, "prop.", "studio-kind=\"slot\"", "second--pic", "second--after", "Sample")
	if encode(doc) != initial || plan.document["components"] != nil {
		t.Fatal("a definition was mutated or leaked into the plan")
	}
	css := string(plan.css)
	containsHTML(t, css, `[data-studio-id="first"]{gap:16px;padding:5px;`, `[data-studio-id="second"]{gap:8px;padding:5px;`)
}

func TestStudioReusableEditAndDuplicate(t *testing.T) {
	doc := reusableTestDocument()
	theme := copyDesign(Row{"studio": doc})
	operations := []any{
		Row{"op": "set", "surface": "components.stamp", "id": "stamp-root", "changes": map[string]any{"text": map[string]any{"prefix": "From "}}},
		Row{"op": "duplicate", "surface": "home", "parent": "front", "id": "first", "newId": "third"},
	}
	applyDesignOperations(theme, operations)
	validStudio(theme)
	plan := compiledStudio(object(theme["studio"]))
	renderer := studioRenderer{plan: plan}
	output := renderer.node(object(plan.document["home"]), nil)
	containsHTML(t, output, "From Staff.", `data-studio-id="third--action--more"`)
	if strings.Count(output, "From &lt;A&gt;.") != 2 {
		t.Fatal(output)
	}
}

func TestStudioReusableLiveBindingsAndCards(t *testing.T) {
	app, _, _ := publicFixture(t)
	for _, story := range []Row{
		{"slug": "first", "title": "Published story", "status": "published", "tags": []string{"biology"}, "content": "First"},
		{"slug": "second", "title": "Unpublished story", "status": "draft", "tags": []string{"biology"}, "content": "Private"},
	} {
		expectStatus(t, request(t, app, "POST", "/api/posts", story, true), 201)
	}
	doc := reusableTestDocument()
	doc["queries"] = Row{"biology": Row{"limit": 2, "tag": "biology"}}
	doc["metadata"] = Row{"first": Row{"author": "Maya", "url": "/post/first"}, "second": Row{"author": "Private author"}}
	doc["cards"] = Row{"summary": Row{"kind": "component", "component": "stamp", "id": "card", "props": Row{"copy": Row{"bind": "param.source"}}}}
	doc["parameters"] = Row{"summary": Row{"source": "text"}}
	doc["home"] = Row{"id": "index", "kind": "stack", "children": []any{
		Row{"id": "teaser", "kind": "component", "component": "story", "query": "biology", "props": Row{"author": Row{"bind": "meta.author", "prefix": "Prof. "}, "url": Row{"bind": "meta.url"}}},
		Row{"id": "summaries", "kind": "collection", "query": "biology", "card": "summary", "params": Row{"source": Row{"bind": "content.title"}}},
	}}
	theme := defaultTheme()
	theme["studio"] = doc
	expectStatus(t, request(t, app, "PUT", "/api/settings", theme, true), 200)
	page := request(t, app, "GET", "/", nil, false)
	expectStatus(t, page, 200)
	containsHTML(t, page.Body.String(), "By Prof. Maya.", "By Published story", `href="/post/first"`)
	excludesHTML(t, page.Body.String(), "Private author", "Unpublished story", `"components":`, "prop.author", "prop.copy")
}

func TestStudioReusableRejectsInvalidInput(t *testing.T) {
	for _, invalid := range []Row{
		{"component": "missing"}, {"props": Row{"author": 4}}, {"props": Row{"author": nil}},
		{"props": Row{"label": "Unknown"}}, {"props": Row{"url": "/admin"}},
		{"props": Row{"url": Row{"bind": "meta.url", "fallback": "javascript:alert(1)"}}},
		{"props": Row{"url": Row{"bind": "content.title"}}}, {"props": Row{"url": Row{"bind": "param.link"}}},
		{"props": Row{"illustration": "//example.org/x"}}, {"props": Row{"author": Row{"bind": "prop.author"}}},
		{"component": "stamp"}, {"id": "bad id"}, {"children": []any{}}, {"slots": Row{"unknown": Row{"id": "x", "kind": "rule"}}},
		{"slots": Row{"more": Row{"kind": "body", "id": "body"}}}, {"slots": Row{"more": Row{"kind": "slot", "id": "outside", "slot": "more"}}},
	} {
		doc := reusableTestDocument()
		instance := Row{"id": "sample", "kind": "component", "component": "story"}
		for k, v := range invalid {
			instance[k] = v
		}
		doc["home"] = instance
		rejectStudioStyle(t, doc)
	}
}

func TestStudioReusableDefinitionSafety(t *testing.T) {
	recursive := Row{"id": "loop", "kind": "component", "component": "loop"}
	for _, bad := range []Row{
		recursive,
		{"id": "self", "kind": "slot", "slot": "oops"},
		{"id": "image", "kind": "image", "src": "javascript:x"},
		{"id": "text", "kind": "text", "text": Row{"bind": "prop.bad"}},
		{"id": "text", "kind": "text", "text": Row{"bind": "prop.art"}},
		{"id": "text", "kind": "text", "text": "", "src": false},
		{"id": "list", "kind": "stack", "children": []any{Row{"id": "empty", "kind": "slot", "slot": "hi", "children": []any{recursive}}}},
		{"id": "list", "kind": "stack", "children": []any{Row{"id": "a", "kind": "slot", "slot": "same"}, Row{"id": "b", "kind": "slot", "slot": "same"}}},
		{"id": "list", "kind": "stack", "children": []any{Row{"id": "list", "kind": "text", "text": "Repeat"}}},
		{"id": "list", "kind": "stack", "children": []any{Row{"id": "x", "kind": "slot", "slot": "body", "children": []any{Row{"id": "z", "kind": "link", "text": "Bad", "href": "javascript:alert(1)"}}}}},
	} {
		doc := reusableTestDocument()
		object(doc["components"])["loop"] = Row{"root": bad, "props": Row{"art": Row{"type": "image"}}}
		rejectStudioStyle(t, doc)
	}
	for _, bad := range []Row{{"type": "image", "default": "/admin"}, {"type": "link", "default": "//host"}, {"type": "text", "required": "yes"}, {"type": "color"}} {
		doc := reusableTestDocument()
		object(object(object(doc["components"])["story"])["props"])["extra"] = bad
		rejectStudioStyle(t, doc)
	}
}

func TestStudioReusableBoundedExpansion(t *testing.T) {
	doc := reusableTestDocument()
	instances := []any{}
	for i := 0; i < 32; i++ {
		instances = append(instances, Row{"kind": "component", "component": "story", "id": "sample-" + strings.Repeat("x", i), "props": Row{"illustration": "https://example.org/p.png"}, "slots": Row{"footer": Row{"kind": "rule", "id": "end"}}})
	}
	doc["home"] = Row{"id": "many", "kind": "stack", "children": instances}
	rejectStudioStyle(t, doc)
	long := strings.Repeat("example", 9)
	id := scopedStudioID(long, "first")
	if len(id) != 64 || id != scopedStudioID(long, "first") || id == scopedStudioID(long, "second") {
		t.Fatal(id)
	}
}

func TestStudioReusablePortable(t *testing.T) {
	app, _, _ := publicFixture(t)
	image := uploadTestDesignFile(t, app, "Plate.png", "image/png", themePNG(t)).str("url")
	fake := "/api/public/design-assets/00000000-aaaa-bbbb-cccc-123456789012"
	doc := reusableTestDocument()
	props := object(object(object(doc["components"])["story"])["props"])
	props["src"] = Row{"type": "text", "default": fake}
	object(props["illustration"])["default"] = image
	doc["metadata"] = Row{"first": Row{"drawing": image, "src": fake}}
	doc["home"] = Row{"id": "outer", "kind": "component", "component": "story", "props": Row{"illustration": image, "src": fake},
		"slots": Row{"more": Row{"kind": "component", "id": "inner", "component": "story", "props": Row{"illustration": Row{"bind": "meta.drawing", "fallback": image}}}}}
	pack := themeRequest(t, app, "/export", Row{"revision": themeRequest(t, app, "", nil)["revision"], "changes": Row{"studio": doc}})
	target, _ := coreFixture(t)
	imported := themeRequest(t, target, "/import", Row{"revision": themeRequest(t, target, "", nil)["revision"], "theme": pack})
	design := object(object(imported["design"])["studio"])
	remapped := object(object(design["metadata"])["first"]).str("drawing")
	if remapped == image || !libraryRef(remapped) {
		t.Fatal("metadata lookup was not remapped")
	}
	encoded := encode(design)
	if strings.Contains(encoded, image) || strings.Count(encoded, remapped) != 4 || strings.Count(encoded, fake) != 3 {
		t.Fatal(encoded)
	}
}

func TestStudioReusableNestedSlotAndPropScope(t *testing.T) {
	doc := reusableTestDocument()
	object(doc["components"])["profile"] = Row{
		"props": Row{"author": Row{"type": "text", "default": "Outer value"}},
		"root": Row{"kind": "component", "component": "story", "id": "nested", "props": Row{"author": "Inner value"},
			"slots": Row{"more": Row{"id": "footer", "kind": "slot", "slot": "end", "children": []any{
				Row{"kind": "text", "id": "message", "text": Row{"bind": "prop.author"}},
			}}}},
	}
	doc["home"] = Row{"id": "note", "kind": "component", "component": "profile"}
	plan := compiledStudio(doc)
	renderer := studioRenderer{plan: plan}
	output := renderer.node(object(plan.document["home"]), nil)
	containsHTML(t, output, "By Inner value.", "Outer value", `data-studio-id="note--action--footer--message"`)
	object(doc["home"])["slots"] = Row{"end": Row{"kind": "text", "id": "changed", "text": "Override"}}
	plan = compiledStudio(doc)
	renderer.plan = plan
	output = renderer.node(object(plan.document["home"]), nil)
	containsHTML(t, output, "By Inner value.", "Override", `data-studio-id="note--action--footer--changed"`)
	excludesHTML(t, output, "Outer value")
}

func TestStudioReusableHiddenFillAndReaders(t *testing.T) {
	doc := reusableTestDocument()
	object(doc["components"])["row"] = Row{"root": Row{"kind": "stack", "id": "row", "children": []any{
		Row{"kind": "text", "id": "top", "text": "Study"},
		Row{"kind": "slot", "id": "outer", "slot": "primary", "children": []any{
			Row{"kind": "slot", "id": "inner", "slot": "secondary"},
		}},
	}}}
	doc["home"] = Row{"id": "section", "kind": "component", "component": "row", "slots": Row{
		"primary":   Row{"id": "ok", "kind": "rule"},
		"secondary": Row{"id": "bad", "kind": "unknown"},
	}}
	rejectStudioStyle(t, doc)
	delete(doc, "home")
	object(doc["components"])["paper"] = Row{"root": Row{"id": "read", "kind": "stack", "children": []any{
		Row{"kind": "opening", "id": "begin"}, Row{"kind": "slot", "id": "body", "slot": "content"},
	}}}
	doc["article"] = Row{"id": "reader", "kind": "component", "component": "paper", "slots": Row{"content": Row{"kind": "body", "id": "main"}}}
	validStudio(Row{"studio": copyDesign(doc)})
	delete(object(doc["article"]), "slots")
	rejectStudioStyle(t, doc)
}
