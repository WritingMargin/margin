package blog

import (
	"database/sql"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
)

const designAPIPath = "/api/settings/design"

func designCall(t *testing.T, a *App, method, endpoint string, input any, status int) Row {
	t.Helper()
	return responseRow(t, request(t, a, method, sitePath(designAPIPath+endpoint), input, true), status)
}

func prepareTestCandidate(t *testing.T, a *App, revision any, title string) Row {
	t.Helper()
	return designCall(t, a, "POST", "/prepare", Row{"revision": revision, "changes": Row{"homepage": Row{"title": title}}}, 200)
}

func TestDesignHistory(t *testing.T) {
	a, _ := coreFixture(t)
	testDesignHistory(t, a)
	testDesignConcurrentPublish(t, a)
}

func TestDesignHistoryPostgreSQL(t *testing.T) {
	db, _ := postgresTestDatabase(t)
	a, _ := postgresApp(t, db)
	testDesignHistory(t, a)
	testDesignConcurrentPublish(t, a)
	testFutureStudio(t, a)
}

func testDesignHistory(t *testing.T, a *App) {
	t.Helper()
	live := designCall(t, a, "GET", "", nil, 200)
	revision := live["revision"]
	first := prepareTestCandidate(t, a, revision, "First")
	second := prepareTestCandidate(t, a, revision, "Second")
	refined := designCall(t, a, "POST", "/prepare", Row{"revision": revision, "candidateId": first["candidateId"], "changes": Row{"accent": "#abcdef"}}, 200)
	assertPrivateCandidates(t, a, live, first, refined)
	saved := designCall(t, a, "POST", "/publish", Row{"revision": revision, "candidateId": refined["candidateId"]}, 200)
	if encode(saved["design"]) != encode(refined["design"]) {
		t.Fatal("Published design differs from the reviewed design")
	}
	for _, rev := range []any{revision, saved["revision"]} {
		conflict := designCall(t, a, "POST", "/publish", Row{"revision": rev, "candidateId": second["candidateId"]}, 409)
		if conflict["revision"] != saved["revision"] || encode(conflict["changes"]) != encode(refined["changes"]) {
			t.Fatal(conflict)
		}
	}
	designCall(t, a, "POST", "/prepare", Row{"revision": saved["revision"], "candidateId": first["candidateId"]}, 409)
	entry := assertPublishedHistory(t, a, revision)
	restored := designCall(t, a, "POST", "/restore", Row{"revision": saved["revision"], "id": entry["id"]}, 200)
	if restored["revision"] == revision || encode(restored["design"]) != encode(live["design"]) {
		t.Fatal("Restore must preserve the original design but give it a fresh revision")
	}
	designCall(t, a, "POST", "/publish", Row{"revision": revision, "candidateId": first["candidateId"]}, 409)
	designCall(t, a, "POST", "/publish", Row{"revision": restored["revision"], "candidateId": entry["id"]}, 404)
	designCall(t, a, "POST", "/restore", Row{"revision": restored["revision"], "id": second["candidateId"]}, 404)
}

func assertPrivateCandidates(t *testing.T, a *App, live, first, refined Row) {
	t.Helper()
	if encode(refined["changes"]) != `["accent","homepage.title"]` {
		t.Fatal(refined["changes"])
	}
	history := designCall(t, a, "GET", "/history?candidateId="+first.str("candidateId"), nil, 200)
	candidates := history["candidates"].([]any)
	if len(candidates) != 3 || object(candidates[0])["id"] != refined["candidateId"] || encode(history["candidate"]) != encode(first) || len(history["history"].([]any)) != 0 {
		t.Fatal("Refining a candidate must preserve the original and add no live history.")
	}
	if encode(live) != encode(designCall(t, a, "GET", "", nil, 200)) {
		t.Fatal("Preparing a candidate modified the live design")
	}
}

func assertPublishedHistory(t *testing.T, a *App, revision any) Row {
	t.Helper()
	entries := designCall(t, a, "GET", "/history", nil, 200)["history"].([]any)
	if len(entries) != 1 {
		t.Fatalf("expected exactly one archived design, got %d", len(entries))
	}
	entry := object(entries[0])
	if entry.str("kind") != "publish" || entry["revision"] != revision || object(entry["author"]).str("kind") != "api_token" {
		t.Fatal(entry)
	}
	return entry
}

func testDesignConcurrentPublish(t *testing.T, a *App) {
	t.Helper()
	revision := designCall(t, a, "GET", "", nil, 200)["revision"]
	start, statuses := make(chan struct{}), make(chan int, 2)
	for _, title := range []string{"Option A", "Option B"} {
		candidate := prepareTestCandidate(t, a, revision, title)
		go func() {
			<-start
			statuses <- tokenRequest(a, "owner", "POST", designAPIPath+"/publish", Row{"revision": revision, "candidateId": candidate["candidateId"]}).Code
		}()
	}
	close(start)
	counts := map[int]int{}
	for range 2 {
		counts[<-statuses]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatal(counts)
	}
	if len(designCall(t, a, "GET", "/history", nil, 200)["history"].([]any)) != 3 {
		t.Fatal("Expected one successful concurrent publication")
	}
}

func TestDesignCandidateRestrictionsAndRestore(t *testing.T) {
	a, _ := coreFixture(t)
	before := designCall(t, a, "GET", "", nil, 200)
	revision := before["revision"]
	for _, patch := range []Row{{"name": "forbidden"}, {"description": "new description"}, {"publicationType": "research"}, {"comments": Row{"enabled": false}}, {"comments": Row{"visible": false}}} {
		designCall(t, a, "POST", "/prepare", Row{"revision": revision, "changes": patch}, 400)
	}
	initial := request(t, a, "GET", "/api/settings", nil, true)
	theme := responseRow(t, initial, 200)
	theme["name"], theme["accent"] = "New identity", "#ff0000"
	expectStatus(t, request(t, a, "PUT", "/api/settings", theme, true), 200)
	stale := httptest.NewRequest("PUT", "http://blog.test/api/settings", strings.NewReader(encode(before["design"])))
	stale.Header.Set("Authorization", "Bearer owner")
	stale.Header.Set("If-Match", initial.Header().Get("ETag"))
	w := httptest.NewRecorder()
	a.ServeHTTP(w, stale)
	expectStatus(t, w, 409)
	entry := object(designCall(t, a, "GET", "/history", nil, 200)["history"].([]any)[0])
	if entry.str("kind") != "legacy" {
		t.Fatal(entry)
	}
	revision = designCall(t, a, "GET", "", nil, 200)["revision"]
	candidate := prepareTestCandidate(t, a, revision, "Candidate")
	expectStatus(t, request(t, a, "PUT", "/api/settings/publication", Row{"type": "research"}, true), 200)
	prefs := Row{"newsletter": false, "comments": "hidden", "questions": "closed", "notes": false, "editPolicy": "hide"}
	expectStatus(t, request(t, a, "PUT", "/api/settings/readers", prefs, true), 200)
	staleResult := designCall(t, a, "POST", "/publish", Row{"revision": revision, "candidateId": candidate["candidateId"]}, 409)
	if encode(staleResult["changes"]) != `["comments.enabled","comments.visible","publicationType"]` {
		t.Fatal(staleResult)
	}
	restored := object(designCall(t, a, "POST", "/restore", Row{"revision": staleResult["revision"], "id": entry["id"]}, 200)["design"])
	if restored["accent"] != object(before["design"])["accent"] || restored["name"] != "New identity" || restored["publicationType"] != "research" || object(restored["comments"]).yes("enabled") || object(restored["comments"]).yes("visible") {
		t.Fatal("Restoring presentation overwrote publication identity or permissions")
	}
}

func TestDesignHistoryMigrationAndRestart(t *testing.T) {
	a, _ := coreFixture(t)
	path := filepath.Join(t.TempDir(), "margin.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	raw := encode(defaultTheme())
	_, err = db.Exec("CREATE TABLE settings (id INTEGER PRIMARY KEY, theme TEXT NOT NULL)")
	if err != nil {
		t.Fatal(err)
	}
	_, err = db.Exec("INSERT INTO settings(id,theme) VALUES (1,?)", raw)
	if err != nil {
		t.Fatal(err)
	}
	must(db.Close())
	a.DB, err = OpenDatabase("", path)
	if err != nil {
		t.Fatal(err)
	}
	a.DB.Must(t.Context(), "INSERT INTO api_tokens(token_hash,name) VALUES($1,'Test')", hash("owner"))
	revision := hash(raw)
	candidate := prepareTestCandidate(t, a, revision, "Persistent")
	saved := designCall(t, a, "POST", "/publish", Row{"revision": revision, "candidateId": candidate["candidateId"]}, 200)
	must(a.DB.Close())
	a.DB, err = OpenDatabase("", path)
	if err != nil {
		t.Fatal(err)
	}
	defer a.DB.Close()
	history := designCall(t, a, "GET", "/history?candidateId="+candidate.str("candidateId"), nil, 200)
	if encode(history["candidate"]) != encode(candidate) {
		t.Fatal("Lost candidate after restart")
	}
	id := object(history["history"].([]any)[0])["id"]
	restored := designCall(t, a, "POST", "/restore", Row{"revision": saved["revision"], "id": id}, 200)
	if encode(restored["design"]) != raw {
		t.Fatal("Lost prior design after restart")
	}
}

func TestDesignPreviewGrants(t *testing.T) {
	a, _, _ := publicFixture(t)
	t.Setenv("MARGIN_BASE_PATH", "/blog")
	candidate := prepareTestCandidate(t, a, designCall(t, a, "GET", "", nil, 200)["revision"], "Unpublished draft")
	input := Row{"candidateId": candidate["candidateId"]}
	for _, path := range []string{"https://elsewhere.test", "/admin", "/post/../admin", "/post/test?secret=x"} {
		input["path"] = path
		designCall(t, a, "POST", "/preview", input, 400)
	}
	input["path"] = "/blog/post/crawlable"
	grant := designCall(t, a, "POST", "/preview", input, 200)
	u, err := url.Parse(grant.str("previewUrl"))
	if err != nil || !strings.HasPrefix(u.Path, "/blog/design-preview/") || !strings.HasSuffix(u.Path, "/post/crawlable") {
		t.Fatal(grant)
	}
	secret := strings.Split(u.Path, "/")[3]
	row := first(a.DB.Must(t.Context(), "SELECT token_hash FROM design_preview_grants WHERE id=$1", grant["id"]))
	if row["token_hash"] != hash(secret) {
		t.Fatal("Preview token must be stored hashed")
	}
	expectStatus(t, request(t, a, "GET", u.Path, nil, false), 200)
	designCall(t, a, "DELETE", "/preview/"+grant.str("id"), nil, 200)
	expectStatus(t, request(t, a, "GET", u.Path, nil, false), 404)
	delete(input, "path")
	grant = designCall(t, a, "POST", "/preview", input, 200)
	u, err = url.Parse(grant.str("previewUrl"))
	if err != nil {
		t.Fatal(err)
	}
	page := request(t, a, "GET", u.Path, nil, false)
	expectStatus(t, page, 200)
	containsHTML(t, page.Body.String(), "Unpublished draft")
	excludesHTML(t, request(t, a, "GET", "/blog/", nil, false).Body.String(), "Unpublished draft")
	a.DB.Must(t.Context(), "UPDATE design_preview_grants SET expires_at=NOW()")
	expectStatus(t, request(t, a, "GET", u.Path, nil, false), 404)
}

func TestDesignHistoryWriteIsAtomic(t *testing.T) {
	a, _ := coreFixture(t)
	live := designCall(t, a, "GET", "", nil, 200)
	candidate := prepareTestCandidate(t, a, live["revision"], "Uncommitted publication")
	a.DB.Must(t.Context(), "CREATE TRIGGER deny_archive BEFORE INSERT ON design_snapshots BEGIN SELECT RAISE(ABORT, 'history unavailable'); END")
	designCall(t, a, "POST", "/publish", Row{"revision": live["revision"], "candidateId": candidate["candidateId"]}, 500)
	if encode(live) != encode(designCall(t, a, "GET", "", nil, 200)) {
		t.Fatal("Failed history write must roll back publication")
	}
}

func TestDesignHistoryOAuthPrivacy(t *testing.T) {
	a := oauthFixture(t)
	a.DB.Must(t.Context(), "UPDATE api_tokens SET name='private-owner@example.test' WHERE token_hash=$1", hash("owner"))
	revision := designCall(t, a, "GET", "", nil, 200)["revision"]
	candidate := prepareTestCandidate(t, a, revision, "Review")
	designCall(t, a, "POST", "/publish", Row{"revision": revision, "candidateId": candidate["candidateId"]}, 200)
	_, tokens := oauthSelectedTokens(t, a, "design:draft", []string{"design:draft"}, "https://blog.test/api")
	response := tokenRequest(a, tokens.str("access_token"), "GET", designAPIPath+"/history?candidateId="+candidate.str("candidateId"), nil)
	history := responseRow(t, response, 200)
	for _, group := range []string{"candidates", "history"} {
		metadata := object(history[group].([]any)[0])
		if encode(metadata["author"]) != `{"kind":"api_token"}` || metadata["snapshot"] != nil {
			t.Fatal(metadata)
		}
	}
	if strings.Contains(encode(history), "owner@example.test") {
		t.Fatal("Private author data leaked to draft connection")
	}
}

func TestDesignFutureStudio(t *testing.T) {
	a, _ := coreFixture(t)
	testFutureStudio(t, a)
}

func testFutureStudio(t *testing.T, a *App) {
	t.Helper()
	studio := Row{"version": 1, "home": Row{"id": "archive", "kind": "feed"}}
	designCall(t, a, "PUT", "", Row{"revision": designCall(t, a, "GET", "", nil, 200)["revision"], "changes": Row{"studio": studio}}, 200)
	current := a.liveDesign(t.Context())
	future := copyDesign(current.theme)
	future["studio"] = Row{"version": 2, "unknown": "future-document"}
	future["name"] = "New name"
	// Simulate publication by a later version. The previous live design
	// remains in history. Draft candidates cannot become a public fallback.
	a.DB.Must(t.Context(), insertDesignSnapshot, uuid(), current.revision, "publish", encode(current.theme), "[]", "{}", designSchemaVersion)
	a.DB.Must(t.Context(), insertDesignSnapshot, uuid(), current.revision, "candidate", encode(defaultTheme()), "[]", "{}", designSchemaVersion)
	a.DB.Must(t.Context(), "UPDATE settings SET theme=$1 WHERE id=1", encode(future))
	live := designCall(t, a, "GET", "", nil, 200)
	if encode(live["design"]) != encode(future) {
		t.Fatal("A downgraded binary must preserve the original for export")
	}
	designCall(t, a, "PUT", "", Row{"revision": live["revision"], "changes": Row{"studio": nil}}, 409)
	expectStatus(t, request(t, a, "PUT", "/api/settings", defaultTheme(), true), 409)
	expectStatus(t, request(t, a, "PUT", "/api/settings/publication", Row{"type": "research"}, true), 200)
	rendered := responseRow(t, request(t, a, "GET", "/api/public/settings", nil, false), 200)
	if rendered["studio"] != nil || rendered["name"] != "New name" || rendered["publicationType"] != "research" {
		t.Fatal("Did not serve the last compatible layout with current settings")
	}
	page := request(t, a, "GET", "/", nil, false)
	expectStatus(t, page, 200)
	containsHTML(t, page.Body.String(), `data-studio="home"`, `data-studio-id="archive"`, `data-margin-region="feed"`)
	excludesHTML(t, page.Body.String(), "future-document")
	if encode(a.liveDesign(t.Context()).theme["studio"]) != encode(future["studio"]) {
		t.Fatal("Operational setting destroyed an unknown layout")
	}
}
