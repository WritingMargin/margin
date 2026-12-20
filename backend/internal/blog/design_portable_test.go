package blog

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/net/html"
)

const themeAPI = "/api/settings/design"

func themePNG(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}
func uploadTestDesignFile(t *testing.T, a *App, name, kind string, data []byte) Row {
	t.Helper()
	return responseRow(t, request(t, a, "POST", sitePath(themeAPI+"/assets"), Row{"name": name, "contentType": kind, "data": base64.StdEncoding.EncodeToString(data)}, true), 201)
}
func themeRequest(t *testing.T, a *App, path string, body Row) Row {
	t.Helper()
	if body == nil {
		return responseRow(t, request(t, a, "GET", sitePath(themeAPI+path), nil, true), 200)
	}
	return responseRow(t, request(t, a, "POST", sitePath(themeAPI+path), body, true), 200)
}

func TestDesignLibraryPrivacyAndReview(t *testing.T) {
	a, _ := coreFixture(t)
	writer := roleToken(t, a, "writer")
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	data := themePNG(t)
	uploaded := uploadTestDesignFile(t, a, "Canopy.png", "image/png", data)
	path := uploaded.str("url")
	expectStatus(t, request(t, a, "GET", sitePath(path), nil, false), 404)
	expectStatus(t, tokenRequest(a, writer, "GET", sitePath(path), nil), 404)
	expectStatus(t, request(t, a, "GET", sitePath(themeAPI+"/assets"), nil, false), 401)
	if !strings.Contains(encode(themeRequest(t, a, "/assets", nil)), path) {
		t.Fatal("Missing library item")
	}
	response := request(t, a, "GET", sitePath(path), nil, true)
	expectStatus(t, response, 200)
	if !bytes.Equal(response.Body.Bytes(), data) {
		t.Fatal("Asset bytes changed")
	}
	base := themeRequest(t, a, "", nil)
	home := Row{"kind": "stack", "id": "home", "css": Row{"backgroundImage": path}, "children": []Row{{"id": "cover", "kind": "image", "src": path}, {"id": "posts", "kind": "feed"}}}
	draft := themeRequest(t, a, "/prepare", Row{"revision": base["revision"], "changes": Row{"studio": Row{"version": 1, "home": home}}})
	preview := themeRequest(t, a, "/preview", Row{"candidateId": draft["candidateId"]})
	page, err := url.Parse(preview.str("previewUrl"))
	if err != nil {
		t.Fatal(err)
	}
	review := request(t, a, "GET", page.Path, nil, false)
	expectStatus(t, review, 200)
	grant := strings.TrimSuffix(strings.TrimPrefix(page.Path, sitePath("/design-preview/")), "/")
	authenticated := sitePath(path) + "?design_preview=" + grant
	if strings.Count(review.Body.String(), authenticated) < 2 {
		t.Fatal("Both CSS and image URLs must carry the candidate grant")
	}
	expectStatus(t, request(t, a, "GET", sitePath(path), nil, false), 404)
	expectStatus(t, request(t, a, "GET", authenticated, nil, false), 200)
	other := uploadTestDesignFile(t, a, "Other.png", "image/png", data)
	expectStatus(t, request(t, a, "GET", sitePath(other.str("url"))+"?design_preview="+grant, nil, false), 404)
	expectStatus(t, request(t, a, "DELETE", sitePath(themeAPI+"/preview/"+preview.str("id")), nil, true), 200)
	expectStatus(t, request(t, a, "GET", authenticated, nil, false), 404)
	published := themeRequest(t, a, "/publish", Row{"revision": base["revision"], "candidateId": draft["candidateId"]})
	expectStatus(t, request(t, a, "GET", sitePath(path), nil, false), 200)
	history := arrayValue(themeRequest(t, a, "/history", nil), "history")
	themeRequest(t, a, "/restore", Row{"revision": published["revision"], "id": object(history[0])["id"]})
	expectStatus(t, request(t, a, "GET", sitePath(path), nil, false), 404)
	expectStatus(t, request(t, a, "GET", sitePath(path), nil, true), 200)
}

func TestPortableThemeRoundTrip(t *testing.T) {
	a, _ := coreFixture(t)
	data := themePNG(t)
	logo := a.storeUploadedImage(t.Context(), data, "image/png", "blog_logos", "logos/", "/api/public/logos/")
	path := uploadTestDesignFile(t, a, "Forest.png", "image/png", data).str("url")
	base := themeRequest(t, a, "", nil)
	home := Row{"kind": "stack", "id": "home", "children": []Row{
		{"kind": "image", "id": "cover", "src": Row{"bind": "blog.logo", "fallback": path}},
		{"kind": "text", "id": "title", "text": path, "css": Row{"backgroundImage": path}},
		{"kind": "image", "id": "remote", "src": "https://example.org/image.png"},
		{"kind": "feed", "id": "posts"},
	}}
	changes := Row{"logo": logo, "studio": Row{"version": 1, "home": home}}
	pack := themeRequest(t, a, "/export", Row{"revision": base["revision"], "changes": changes})
	assertPackageCounts(t, pack)
	target, storage := coreFixture(t)
	before := themeRequest(t, target, "", nil)
	object(pack["design"])["name"] = "Wrong publication"
	imported := themeRequest(t, target, "/import", Row{"revision": before["revision"], "theme": pack})
	design := object(imported["design"])
	if len(storage.objects) != 2 || design.str("name") != object(before["design"]).str("name") {
		t.Fatal("Publication or storage mismatch")
	}
	remapped := assertDesignRemap(t, design, path)
	expectStatus(t, request(t, target, "GET", remapped, nil, false), 404)
	if themeRequest(t, target, "", nil)["revision"] != before["revision"] {
		t.Fatal("Import changed the live publication")
	}
	themeRequest(t, target, "/publish", Row{"revision": before["revision"], "candidateId": imported["candidateId"]})
	for _, address := range []string{remapped, design.str("logo")} {
		got := request(t, target, "GET", address, nil, false)
		expectStatus(t, got, 200)
		if !bytes.Equal(data, got.Body.Bytes()) {
			t.Fatal("File bytes differ")
		}
	}
	expectStatus(t, request(t, target, "POST", themeAPI+"/import", Row{"revision": before["revision"], "theme": pack}, true), 409)
	if len(storage.objects) != 2 {
		t.Fatal("Stale import stored files")
	}
}

func assertPackageCounts(t *testing.T, pack Row) {
	t.Helper()
	if pack.str("format") != "margin-theme" || len(arrayValue(pack, "assets")) != 2 || len(arrayValue(pack, "external")) != 1 {
		t.Fatal("Missing deduplicated package files")
	}
	if object(pack["design"])["name"] != nil {
		t.Fatal("Export contains publication identity")
	}
}

func assertDesignRemap(t *testing.T, design Row, path string) string {
	t.Helper()
	children := arrayValue(object(object(design["studio"])["home"]), "children")
	remapped := object(object(children[0])["src"]).str("fallback")
	if !designAssetRE.MatchString(remapped) || remapped == path || object(object(children[1])["css"]).str("backgroundImage") != remapped || object(children[1]).str("text") != path {
		t.Fatal("Incorrect reference remap")
	}
	return remapped
}

func TestRejectUnsafeDesignFiles(t *testing.T) {
	a, storage := coreFixture(t)
	data := themePNG(t)
	raw := base64.StdEncoding.EncodeToString(data)
	for _, input := range []Row{
		{"name": "../untitled.png", "contentType": "image/png", "data": raw},
		{"name": "art.png", "contentType": "image/jpeg", "data": raw},
		{"name": "font.woff2", "contentType": "font/woff2", "data": raw},
		{"name": "art.png", "contentType": "image/png", "data": base64.StdEncoding.EncodeToString(data[:24])},
		{"name": "x.svg", "contentType": "image/svg+xml", "data": raw},
		{"name": "x.png", "contentType": "image/png", "data": "data:image/png;base64," + raw},
	} {
		expectStatus(t, request(t, a, "POST", themeAPI+"/assets", input, true), 400)
	}
	if len(storage.objects) != 0 {
		t.Fatal("Invalid uploads saved files")
	}
	path := uploadTestDesignFile(t, a, "Test.png", "image/png", data).str("url")
	base := themeRequest(t, a, "", nil)
	pack := themeRequest(t, a, "/export", Row{"revision": base["revision"], "changes": Row{"logo": path}})
	for _, key := range []string{"url", "name", "contentType", "data"} {
		bad := copyDesign(pack)
		object(arrayValue(bad, "assets")[0])[key] = "../bad"
		expectStatus(t, request(t, a, "POST", themeAPI+"/import", Row{"revision": base["revision"], "theme": bad}, true), 400)
	}
	files := arrayValue(pack, "assets")
	for _, bad := range [][]any{{}, {files[0], files[0]}} {
		pack["assets"] = bad
		expectStatus(t, request(t, a, "POST", themeAPI+"/import", Row{"revision": base["revision"], "theme": pack}, true), 400)
	}
	expectStatus(t, request(t, a, "POST", themeAPI+"/prepare", Row{"revision": base["revision"], "changes": Row{"logo": designAssetPrefix + uuid()}}, true), 400)
	if len(storage.objects) != 1 || len(arrayValue(themeRequest(t, a, "/history", nil), "candidates")) != 0 {
		t.Fatal("Bad import stored files or candidates")
	}
}

func TestThemeWithBundledFont(t *testing.T) {
	paths, err := filepath.Glob("../../assets/web/public-assets/*.woff2")
	if err != nil {
		t.Fatal(err)
	}
	if len(paths) == 0 {
		t.Skip("No frontend assets in source-only build")
	}
	data, err := os.ReadFile(paths[0])
	if err != nil {
		t.Fatal(err)
	}
	a, _ := coreFixture(t)
	path := uploadTestDesignFile(t, a, "Display.woff2", "font/woff2", data).str("url")
	base := themeRequest(t, a, "", nil)
	expectStatus(t, request(t, a, "POST", themeAPI+"/prepare", Row{"revision": base["revision"], "changes": Row{"logo": path}}, true), 400)
	changes := Row{"studio": Row{"version": 1, "home": Row{"id": "posts", "kind": "feed", "css": Row{"fontAsset": path}}}}
	pack := themeRequest(t, a, "/export", Row{"revision": base["revision"], "changes": changes})
	imported := themeRequest(t, a, "/import", Row{"revision": base["revision"], "theme": pack})
	mapped := object(object(object(object(imported["design"])["studio"])["home"])["css"]).str("fontAsset")
	if mapped == path || !designAssetRE.MatchString(mapped) {
		t.Fatal("Font not remapped")
	}
	got := request(t, a, "GET", mapped, nil, true)
	expectStatus(t, got, 200)
	if got.Header().Get("Content-Type") != "font/woff2" || !bytes.Equal(data, got.Body.Bytes()) {
		t.Fatal("Invalid font response")
	}
}

func TestDesignLibraryPermissions(t *testing.T) {
	a := oauthFixture(t)
	_, allowed := oauthSelectedTokens(t, a, "design:draft", []string{"design:draft"}, "https://blog.test/api")
	_, other := oauthSelectedTokens(t, a, "content:read media:write", []string{"content:read", "media:write"}, "https://blog.test/api")
	key := allowed.str("access_token")
	source := Row{"name": "photo.png", "contentType": "image/png", "data": base64.StdEncoding.EncodeToString(themePNG(t))}
	item := responseRow(t, tokenRequest(a, key, "POST", themeAPI+"/assets", source), 201)
	expectStatus(t, tokenRequest(a, key, "GET", item.str("url"), nil), 200)
	expectStatus(t, tokenRequest(a, key, "GET", themeAPI+"/assets", nil), 200)
	base := responseRow(t, tokenRequest(a, key, "GET", themeAPI, nil), 200)
	export := Row{"revision": base["revision"], "changes": Row{"logo": item["url"]}}
	pack := responseRow(t, tokenRequest(a, key, "POST", themeAPI+"/export", export), 200)
	input := Row{"revision": base["revision"], "theme": pack}
	draft := responseRow(t, tokenRequest(a, key, "POST", themeAPI+"/import", input), 200)
	expectStatus(t, tokenRequest(a, key, "POST", themeAPI+"/publish", Row{"revision": base["revision"], "candidateId": draft["candidateId"]}), 403)
	for _, token := range []string{other.str("access_token"), roleToken(t, a, "publisher")} {
		expectStatus(t, tokenRequest(a, token, "POST", themeAPI+"/assets", source), 403)
		expectStatus(t, tokenRequest(a, token, "GET", themeAPI+"/assets", nil), 403)
		expectStatus(t, tokenRequest(a, token, "POST", themeAPI+"/import", input), 403)
		expectStatus(t, tokenRequest(a, token, "POST", themeAPI+"/export", export), 403)
		expectStatus(t, tokenRequest(a, token, "GET", item.str("url"), nil), 404)
	}
}

func TestDesignLibraryMountedHero(t *testing.T) {
	a, _, _ := publicFixture(t)
	t.Setenv("MARGIN_BASE_PATH", "/lab")
	path := uploadTestDesignFile(t, a, "Logo.png", "image/png", themePNG(t)).str("url")
	hero := Row{"showHero": true, "showArtwork": true, "artworkImage": path, "artworkType": "image"}
	assertMountedDesignImage(t, a, Row{"homepage": hero}, path)
	hero["showHero"] = false
	custom := Row{"id": "front", "kind": "stack", "children": []Row{
		{"kind": "image", "id": "photo", "src": Row{"bind": "homepage.image"}},
		{"kind": "feed", "id": "posts"},
	}}
	assertMountedDesignImage(t, a, Row{"homepage": hero, "studio": Row{"version": 1, "home": custom}}, path)
	custom["css"] = Row{"backgroundImage": path}
	markup := assertMountedDesignImage(t, a, Row{"studio": Row{"home": custom}}, path)
	containsHTML(t, markup, `url("`+sitePath(path)+`")`)
}

func assertMountedDesignImage(t *testing.T, a *App, changes Row, path string) string {
	t.Helper()
	base := themeRequest(t, a, "", nil)
	expectStatus(t, request(t, a, "PUT", sitePath(themeAPI), Row{"revision": base["revision"], "changes": changes}, true), 200)
	page := request(t, a, "GET", sitePath("/"), nil, false)
	expectStatus(t, page, 200)
	containsHTML(t, page.Body.String(), `src="`+sitePath(path)+`"`)
	expectStatus(t, request(t, a, "GET", sitePath(path), nil, false), 200)
	return page.Body.String()
}

func TestThemePackageKeepsVideosSeparate(t *testing.T) {
	a, _ := coreFixture(t)
	data := videoFixtureBytes("video/mp4")
	address := a.storeUploadedVideo(t.Context(), data, "video/mp4", "Welcome").str("url")
	base := themeRequest(t, a, "", nil)
	home := Row{"showHero": true, "showArtwork": true, "artworkType": "video", "artworkVideo": address}
	pack := themeRequest(t, a, "/export", Row{"revision": base["revision"], "changes": Row{"homepage": home}})
	target, _ := coreFixture(t)
	targetBase := themeRequest(t, target, "", nil)
	draft := themeRequest(t, target, "/import", Row{"revision": targetBase["revision"], "theme": pack})
	video := object(object(draft["design"])["homepage"]).str("artworkVideo")
	if !designVideoRE.MatchString(video) {
		t.Fatal(video)
	}
	if len(target.DB.Must(t.Context(), "SELECT id FROM uploaded_videos")) != 0 {
		t.Fatal("Theme import touched the post video library")
	}
	expectStatus(t, request(t, target, "GET", video, nil, false), 404)
	themeRequest(t, target, "/publish", Row{"revision": targetBase["revision"], "candidateId": draft["candidateId"]})
	response := request(t, target, "GET", video, nil, false)
	expectStatus(t, response, 200)
	if !bytes.Equal(response.Body.Bytes(), data) || response.Header().Get("Accept-Ranges") != "bytes" {
		t.Fatal("Video delivery failed")
	}
}

func TestDesignLibraryPreviewTokenOnlyOnLocalMedia(t *testing.T) {
	t.Setenv("MARGIN_BASE_PATH", "/journal")
	local := sitePath(designAssetPrefix + uuid())
	external := "https://example.org" + local
	source := `<style>body{background:url("` + external + `")}</style><img src="` + external + `"><img src="` + local + `"><img src="` + local + `?alternate=1">`
	doc, err := html.Parse(strings.NewReader(source))
	if err != nil {
		t.Fatal(err)
	}
	(&App{}).rewritePreviewAssets(doc, "private-grant")
	var result bytes.Buffer
	if err = html.Render(&result, doc); err != nil {
		t.Fatal(err)
	}
	if strings.Count(result.String(), "private-grant") != 1 {
		t.Fatal("Grant attached outside exact local path")
	}
	containsHTML(t, result.String(), `src="`+local+`?design_preview=private-grant"`)
}

func TestDesignLibraryUploadLimit(t *testing.T) {
	a, storage := coreFixture(t)
	input := Row{"name": "image.png", "contentType": "image/png", "data": base64.StdEncoding.EncodeToString(make([]byte, maxDesignAssetBytes+1))}
	expectStatus(t, request(t, a, "POST", themeAPI+"/assets", input, true), 413)
	if len(storage.objects) > 0 {
		t.Fatal("Large upload stored data")
	}
}

func TestDesignLibraryRechecksWithdrawal(t *testing.T) {
	a, storage := coreFixture(t)
	asset := uploadTestDesignFile(t, a, "Photo.png", "image/png", themePNG(t)).str("url")
	first := themeRequest(t, a, "", nil)
	current := responseRow(t, request(t, a, "PUT", themeAPI, Row{"revision": first["revision"], "changes": Row{"logo": asset}}, true), 200)
	storage.onGet = func(string) {
		storage.onGet = nil
		expectStatus(t, request(t, a, "PUT", themeAPI, Row{"revision": current["revision"], "changes": Row{"logo": ""}}, true), 200)
	}
	expectStatus(t, request(t, a, "GET", asset, nil, false), 404)
}
