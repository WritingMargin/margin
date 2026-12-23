package blog

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
)

func getInbox(t *testing.T, a *App, query string, selected int) []any {
	t.Helper()
	w := request(t, a, "GET", "/api/readers/inbox"+query, nil, true)
	page := responseRow(t, w, 200)
	if w.Header().Get("Cache-Control") != "no-store" || object(page["counts"])["selected"] != float64(selected) {
		t.Fatal(w.Header(), page)
	}
	return page["items"].([]any)
}

func TestReaderInbox(t *testing.T) {
	a, _ := coreFixture(t)
	checkReaderInbox(t, a)
}

func TestPostgreSQLReaderInbox(t *testing.T) {
	db, _ := postgresTestDatabase(t)
	a, _ := postgresApp(t, db)
	checkReaderInbox(t, a)
}

func checkReaderInbox(t *testing.T, a *App) {
	t.Helper()
	post := responseRow(t, request(t, a, "POST", "/api/posts", Row{
		"title": "Photo guide", "slug": "photos", "contentType": "guide",
		"status": "published", "content": "## Start\n\nChoose the long edge.\n\n## Finish\n\nChoose the long edge.",
	}, true), 201)
	base := "/api/public/posts/" + post.str("id")
	reader := commentCookie(t, a, "photographer", "email", "reader@example.test")
	create := func(route string, input Row) Row {
		input["revision"] = post["revision"]
		return responseRow(t, commentAuthRequest(a, "POST", base+route, input, reader, "http://blog.test"), 201)
	}
	create("/comments", Row{"body": "Thanks!", "name": "Reader"})
	ids := []string{}
	for i, occurrence := range []int{0, 0, 1} {
		question := create("/questions", Row{"name": "Reader", "body": fmt.Sprintf("Question %d", i), "quote": "Choose the long edge.", "occurrence": occurrence})
		id := question.str("submissionId")
		ids = append(ids, id)
		expectStatus(t, request(t, a, "PATCH", "/api/comments/"+id, Row{"approved": true}, true), 200)
	}
	create("/flags", Row{"quote": "Choose the long edge.", "kind": "unclear", "body": "Private suggestion."})
	create("/guide-reports", Row{"section": "section-finish", "body": "Private report."})
	checkInboxReports(t, a)
	questions := getInbox(t, a, "?kind=questions", 2)
	group := object(questions[0])
	if len(group["comments"].([]any)) != 2 {
		group = object(questions[1])
	}
	if len(group["comments"].([]any)) != 2 || !group.yes("canPin") || group.str("revision") != post.str("revision") {
		t.Fatal(questions)
	}
	// Leave one matching question open, then use the pin on that passage.
	input := Row{"postId": post["id"], "revision": group["revision"], "questionIds": ids[:1], "answer": "Use the height for portraits.", "previousPinId": ""}
	expectStatus(t, request(t, a, "PUT", "/api/readers/answer-once", input, true), 200)
	items := getInbox(t, a, "?kind=questions", 2)
	checkInboxPin(t, items, ids)
	input["previousPinId"], input["questionIds"] = ids[0], ids[1:2]
	expectStatus(t, request(t, a, "PUT", "/api/readers/answer-once", input, true), 200)
	getInbox(t, a, "?kind=questions", 1)
	history := getInbox(t, a, "?status=all&kind=questions", 2)
	containsHTML(t, encode(history), `"pinned":true`, "Use the height for portraits.")
	create("/questions/"+ids[1]+"/followups", Row{"body": "What about panoramas?"})
	checkInboxFollowup(t, a, ids[1])
}

func checkInboxReports(t *testing.T, a *App) {
	t.Helper()
	getInbox(t, a, "", 5)
	getInbox(t, a, "?kind=feedback", 2)
	getInbox(t, a, "?kind=comments", 1)
	report := object(getInbox(t, a, "?kind=guides", 1)[0])
	issue := object(report["flag"])
	if report.str("kind") != "guide" || issue.str("kind") != "step_problem" || issue.str("section") != "section-finish" || issue.str("body") != "Private report." {
		t.Fatal(report)
	}
	flag := object(getInbox(t, a, "?kind=flags", 1)[0])
	if flag.str("postTitle") != "Photo guide" || object(flag["flag"]).str("kind") != "unclear" {
		t.Fatal(flag)
	}
	a.DB.Must(context.Background(), "UPDATE section_flags SET status='accepted' WHERE id=$1", issue["id"])
	getInbox(t, a, "?kind=feedback", 2)
	a.DB.Must(context.Background(), "UPDATE section_flags SET status='applied' WHERE id=$1", issue["id"])
	expectStatus(t, request(t, a, "PATCH", "/api/readers/flags/"+flag.str("id"), Row{"action": "dismiss"}, true), 200)
	getInbox(t, a, "?kind=feedback", 0)
	getInbox(t, a, "?kind=feedback&status=all", 2)
}

func checkInboxPin(t *testing.T, items []any, ids []string) {
	t.Helper()
	for _, raw := range items {
		item := object(raw)
		comments := item["comments"].([]any)
		if len(comments) != 1 || !item.yes("canPin") {
			t.Fatal("expected one remaining question per occurrence", item)
		}
		if object(comments[0]).str("id") == ids[1] {
			if object(item["pin"]).str("id") != ids[0] {
				t.Fatal("missing reusable pin", item)
			}
		} else if item["pin"] != nil {
			t.Fatal("a different occurrence inherited the pin", item)
		}
	}
}

func checkInboxFollowup(t *testing.T, a *App, id string) {
	t.Helper()
	history := getInbox(t, a, "?kind=questions", 2)
	containsHTML(t, encode(history), "What about panoramas?", `"approved":false`)
	followup := first(a.DB.Must(context.Background(), "SELECT id FROM passage_followups WHERE question_id=$1", id))
	path := "/api/comments/" + id + "/followups/" + followup.str("id")
	expectStatus(t, request(t, a, "PATCH", path, Row{"approved": true}, true), 200)
	containsHTML(t, encode(getInbox(t, a, "?kind=questions", 2)), "What about panoramas?")
	expectStatus(t, request(t, a, "PATCH", path, Row{"answer": "Use the width."}, true), 200)
	getInbox(t, a, "?kind=questions", 1)
}

func TestReaderInboxAccessAndPrivacy(t *testing.T) {
	a, post := interactionFixture(t)
	const path = "/api/readers/inbox"
	expectStatus(t, request(t, a, "GET", path, nil, false), 401)
	for _, role := range []string{"reader", "writer", "publisher"} {
		expectStatus(t, tokenRequest(a, roleToken(t, a, role), "GET", path, nil), 403)
	}
	for _, query := range []string{"?kind=notes", "?offset=-1", "?status=bad"} {
		expectStatus(t, request(t, a, "GET", path+query, nil, true), 400)
	}
	ctx := context.Background()
	a.DB.Must(ctx, "INSERT INTO comments(id,post_id,name,email,body) VALUES('legacy',$1,'A','a@example.test','Retired note'),('unverified',$1,'B','b@example.test','Unverified')", post["id"])
	a.DB.Must(ctx, "INSERT INTO public_notes(comment_id) VALUES('legacy')")
	a.DB.Must(ctx, "INSERT INTO comment_submissions(comment_id,payload_hash,email_required,approval_required) VALUES('unverified','hash',TRUE,TRUE)")
	a.DB.Must(ctx, "INSERT INTO reader_notes(id,post_id,email,quote,body,revision) VALUES('secret',$1,'c@example.test','','Private note',$2)", post["id"], post["revision"])
	getInbox(t, a, "?status=all", 0)
	a.DB.Must(ctx, "UPDATE comment_submissions SET verified_at=NOW() WHERE comment_id='unverified'")
	items := getInbox(t, a, "", 1)
	excludesHTML(t, encode(items), "Retired note", "Private note", "payload_hash")
}

func TestReaderInboxPagesGroupsBeforeLoadingMessages(t *testing.T) {
	a, post := interactionFixture(t)
	ctx := context.Background()
	for i := 0; i < 122; i++ {
		id := fmt.Sprintf("entry-%03d", i)
		a.DB.Must(ctx, "INSERT INTO comments(id,post_id,name,email,body) VALUES($1,$2,'A','a@example.test','Hello')", id, post["id"])
		if i < 101 {
			a.DB.Must(ctx, "INSERT INTO passage_questions(comment_id,quote,revision) VALUES($1,'Before.',$2)", id, post["revision"])
			a.DB.Must(ctx, "INSERT INTO section_anchors(id,post_id,kind,quote,revision) VALUES($1,$2,'question','Before.',$3)", id, post["id"], post["revision"])
		}
	}
	groups := getInbox(t, a, "?kind=questions", 2)
	large, small := len(object(groups[0])["comments"].([]any)), len(object(groups[1])["comments"].([]any))
	if max(large, small) != 100 || min(large, small) != 1 {
		t.Fatal("bad batch size", large, small)
	}
	firstPage := responseRow(t, request(t, a, "GET", "/api/readers/inbox", nil, true), 200)
	if len(firstPage["items"].([]any)) != 20 || !firstPage.yes("hasMore") || object(firstPage["counts"])["pending"] != float64(23) {
		t.Fatal(firstPage["counts"])
	}
	if len(getInbox(t, a, "?offset=20", 23)) != 3 || len(getInbox(t, a, "?offset=23", 23)) != 0 {
		t.Fatal("bad page boundary")
	}
}

func TestReplyLinkPreservesViewPreference(t *testing.T) {
	for _, path := range []string{"/post/photos", "/post/photos?thread=question"} {
		r := httptest.NewRequest("GET", path, nil)
		r.AddCookie(&http.Cookie{Name: "margin_reading_view", Value: "simplified"})
		w := httptest.NewRecorder()
		redirect := usePreferredArticleView(w, r, "photos", false, true)
		if redirect != (r.URL.RawQuery == "") || w.Header().Get("Set-Cookie") != "" {
			t.Fatal("reply link should open the full passage without changing the saved preference", path, w.Header())
		}
	}
}
