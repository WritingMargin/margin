package blog

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestStudioSingleBorder(t *testing.T) {
	compiler := studioCompiler{}
	css, _ := compiler.declarations(Row{"borderTopWidth": float64(1)})
	if css != "border-top-style:solid;border-top-width:1px;" {
		t.Fatal(css)
	}
}

func TestStudioStyleCompiler(t *testing.T) {
	studio := object(studioFixtureTheme(t)["studio"])
	studio["tokens"] = Row{"ink": "#354731", "measure": "65ch", "space": 12}
	studio["breakpoints"] = Row{"compact": 545, "tablet": 915, "wide": 1440}
	object(studio["styles"])["lead"] = Row{
		"color": "$ink", "fontWeight": 650, "letterSpacing": -0.2, "fontSize": "clamp(16px, 4vw, 48px)",
		"transition": 240, "hover": Row{"lift": 2}, "focus": Row{"scale": 1.02},
		"compact": Row{"fontSize": 24}, "tablet": Row{"fontSize": 30}, "wide": Row{"fontSize": 60},
	}
	object(studio["home"])["css"] = Row{
		"marginTop": "$space", "maxWidth": "$measure", "borderWidth": 2, "borderTopWidth": 0,
		"display": "grid", "gridColumns": 3, "columnGap": "$space", "alignItems": "start",
		"shadow": "0px 4px 12px #12345633", "gradient": "linear-gradient(45deg, #eeeeee, #ffffff)",
		"compact": Row{"display": "flex", "flexDirection": "column", "flexWrap": "wrap"},
	}
	studio["customCSS"] = "#masthead { color: var(--ink); padding-bottom: 8px; } #masthead:hover { text-decoration-line: underline; }"
	css := string(compiledStudio(studio).css)
	containsHTML(t, css,
		`[data-studio-id="reader"] .markdown-body figcaption{color:#354731`,
		"font-weight:650;", "letter-spacing:-0.2px;", "font-size:clamp(16px, 4vw, 48px);",
		"max-width:65ch;", "margin-top:12px;", "border-width:2px;", "border-top-width:0px;",
		"grid-template-columns:repeat(3,minmax(0,1fr));", "column-gap:12px;", "flex-wrap:wrap;",
		"box-shadow:0px 4px 12px #12345633;", "background-image:linear-gradient(45deg, #eeeeee, #ffffff);",
		"@media(max-width:545px)", "@media(max-width:915px)", "@media(min-width:1440px)",
		`#public-root[data-studio] [data-studio-id="masthead"]{color:#354731`,
		`[data-studio-id="masthead"]:hover{text-decoration-line:underline;}`,
		`@media screen and (prefers-reduced-motion:no-preference){#public-root[data-studio] [data-studio-id="headline"]:hover{translate:0 -2px;}}`)
	excludesHTML(t, css, "$ink", "var(--ink)", "#masthead:hover")
	if strings.Index(css, "border-top-width:0px;") < strings.Index(css, "border-width:2px;") {
		t.Error("border shorthand overrode a chosen edge")
	}
}

func TestStudioStyleAssetScope(t *testing.T) {
	font, image := "/api/public/design-assets/"+uuid(), "/api/public/design-assets/"+uuid()
	doc := object(studioFixtureTheme(t)["studio"])
	object(doc["styles"])["lead"] = Row{"fontAsset": font, "backgroundImage": image}
	for _, base := range []string{"", "/publication"} {
		t.Setenv("MARGIN_BASE_PATH", base)
		css := string(compiledStudio(doc).css)
		containsHTML(t, css, `src:url("`+base+font+`")`, `background-image:url("`+base+image+`");`)
		if strings.Count(css, "@font-face") != 1 {
			t.Fatal("Reused fonts should load once")
		}
	}
}

func TestStudioStyleRejectsUnsafeRules(t *testing.T) {
	for _, rule := range []string{
		"#archive,body{color:#000000}", "#archive *{color:#111111}", "body{font-size:16px}",
		"#archive:visited{color:#ffffff}", "#missing{gap:1px}", "#archive{position:fixed}",
		"#archive{background-image:url(https://outside.test/)}", "#archive{content:'x'}",
		"#archive{font-size:2px}", "#archive{color:var(--reader-state)}", "#archive{gap:12px!important}",
		"#archive{line-height:1;line-height:2}", "#archive{color:#000000;} trailing",
		"#archive{width:100vw} @import 'https://outside.test';", "#archive{display:none}",
		"#archive{color:#000000}</style><script>alert(1)</script>", "#archive{}",
		strings.Repeat("#archive{padding:4px}", 65),
	} {
		rejectStudioStyle(t, Row{"customCSS": rule})
	}
	for _, style := range []Row{
		{"fontSize": "clamp(4px, 4vw, 72px)"}, {"fontSize": "clamp(48px, 4vw, 16px)"},
		{"position": "absolute"}, {"display": "none"}, {"width": "145%"}, {"marginTop": -35},
		{"shadow": "0px 2px 4px #555555;position:fixed"}, {"fontAsset": "https://example.org/font.woff2"},
		{"backgroundImage": "url(/admin)"}, {"fontAsset": "$asset"}, {"padding": "$ink"},
		{"hover": Row{"dark": Row{"color": "#111111"}}}, {"gradient": "radial-gradient(circle, red, url(x))"},
	} {
		rejectStudioStyle(t, Row{"tokens": Row{"ink": "#666666"}, "styles": Row{"feature": style}})
	}
	rejectStudioStyle(t, Row{"breakpoints": Row{"wide": 700}})
	rejectStudioStyle(t, Row{"tokens": Row{"a": "$b", "b": "$a"}})
}

func rejectStudioStyle(t *testing.T, doc Row) {
	t.Helper()
	doc["version"] = 1
	if doc["home"] == nil {
		doc["home"] = Row{"kind": "feed", "id": "archive"}
	}
	var decoded Row
	must(json.Unmarshal([]byte(encode(doc)), &decoded))
	defer func() {
		if err, ok := recover().(*HTTPError); !ok || err.Status != 400 {
			t.Errorf("Expected validation error for %s, got %v", encode(doc), err)
		}
	}()
	validStudio(Row{"studio": decoded})
}

func TestStudioNativeParts(t *testing.T) {
	a, _, _ := publicFixture(t)
	theme := studioFixtureTheme(t)
	doc := object(theme["studio"])
	doc["tokens"] = Row{"leaf": "#344332"}
	object(doc["styles"])["label"] = Row{"color": "$leaf", "order": 2, "compact": Row{"fontSize": 18}}
	doc["home"] = Row{"id": "archive", "kind": "feed", "parts": Row{"postTitle": "label", "search": "label"}, "hiddenParts": []string{"postMeta"}}
	doc["article"] = Row{"id": "story", "kind": "stack", "children": []Row{
		{"id": "opening", "kind": "opening", "parts": Row{"deck": "label"}, "hiddenParts": []string{"metadata"}},
		{"id": "reader", "kind": "body", "parts": Row{"quote": "label", "tableCell": "label"}},
		{"id": "actions", "kind": "tools", "hiddenParts": []string{"share"}},
	}}
	doc["reader"] = Row{"guideStart": "collapsed", "guidePosition": "left"}
	expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 200)
	site := request(t, a, "GET", "/", nil, false)
	expectStatus(t, site, 200)
	containsHTML(t, site.Body.String(),
		`[data-studio-id="archive"] .journal-post-body h2{color:#344332`,
		`[data-studio-id="archive"] .journal-search input{color:#344332`,
		`[data-studio-id="archive"] .journal-post-meta{display:none!important}`,
		`[data-studio-id="archive"] .journal-post-body h2{font-size:18px`,
		"order:2;", "class=\"journal-post-body")
	article := request(t, a, "GET", "/post/crawlable", nil, false)
	expectStatus(t, article, 200)
	containsHTML(t, article.Body.String(),
		`[data-studio-id="opening"] .article-deck{color:#344332`,
		`[data-studio-id="reader"] .markdown-body blockquote{color:#344332`,
		`[data-studio-id="reader"] .markdown-body td{color:#344332`,
		`[data-studio-id="actions"] .article-share{display:none!important}`,
		`data-margin-region="body"`, `--guide-start:collapsed`, `.guide-companion{left:`)
}

func TestStudioNativePartsRestrictions(t *testing.T) {
	for _, node := range []Row{
		{"kind": "feed", "hiddenParts": []string{"count", "count"}},
		{"kind": "feed", "hiddenParts": []string{"search"}},
		{"kind": "feed", "hiddenParts": []string{"deck"}},
		{"kind": "feed", "hiddenParts": "postDate"},
		{"kind": "feed", "parts": Row{"postDate": "missing"}},
		{"kind": "feed", "parts": Row{"caption": "base"}},
		{"kind": "feed", "parts": Row{"*": "base"}},
		{"kind": "feed", "parts": Row{"#public-root": "base"}},
	} {
		node["id"] = "archive"
		rejectStudioStyle(t, Row{"home": node, "styles": Row{"base": Row{"color": "#333333"}}})
	}
	for _, part := range []string{"paragraph", "prose", "citation", "contentsLink", "reference"} {
		rejectStudioStyle(t, Row{"article": Row{"kind": "stack", "id": "paper", "children": []Row{
			{"id": "opening", "kind": "opening"}, {"id": "body", "kind": "body", "hiddenParts": []string{part}},
		}}})
	}
}
