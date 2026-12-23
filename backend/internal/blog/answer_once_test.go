package blog

import (
	"context"
	"net/url"
	"strings"
	"testing"
)

const answerOncePath = "/api/readers/answer-once"
const answerOnceQuote = "A little room for ideas."

func approvedAnswerQuestion(t *testing.T, a *App, post Row, quote string, occurrence int) string {
	t.Helper()
	id := uuid()
	cookie := commentCookie(t, a, "reader-"+id, "email", id+"@example.test")
	input := Row{"submissionId": id, "name": "Reader", "body": "What does this mean?", "quote": quote, "occurrence": occurrence, "revision": post["revision"]}
	endpoint := "/api/public/posts/" + post.str("id") + "/questions"
	expectStatus(t, commentAuthRequest(a, "POST", endpoint, input, cookie, "http://blog.test"), 201)
	expectStatus(t, request(t, a, "PATCH", "/api/comments/"+id, Row{"approved": true}, true), 200)
	return id
}

func pinInput(post Row, ids ...string) Row {
	return Row{"postId": post["id"], "revision": post["revision"], "questionIds": ids, "answer": "Start with a sentence.", "previousPinId": ""}
}

func checkPublicPin(t *testing.T, a *App, post Row, expected string) {
	t.Helper()
	base := "/api/public/posts/" + post.str("id")
	for _, path := range []string{"/interactions", "/sections?quote=" + url.QueryEscape(answerOnceQuote)} {
		page := responseRow(t, request(t, a, "GET", base+path, nil, false), 200)
		excludesHTML(t, encode(page), "@example.test", "reader_id", "readerId")
		var ids []string
		for _, question := range page["questions"].([]any) {
			if q := object(question); q.yes("pinned") {
				ids = append(ids, q.str("id"))
			}
		}
		if strings.Join(ids, ",") != expected {
			t.Fatalf("expected one pin %q at %s, got %v", expected, path, ids)
		}
	}
}

func TestAnswerOnce(t *testing.T) {
	a, _ := coreFixture(t)
	testAnswerOnce(t, a)
}

func TestPostgreSQLAnswerOnce(t *testing.T) {
	db, _ := postgresTestDatabase(t)
	a, _ := postgresApp(t, db)
	testAnswerOnce(t, a)
}

func testAnswerOnce(t *testing.T, a *App) {
	t.Helper()
	post := responseRow(t, request(t, a, "POST", "/api/posts", Row{"title": "Room", "slug": "room", "content": answerOnceQuote, "status": "published"}, true), 201)
	one := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	two := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	three := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	input := pinInput(post, one, two)
	ctx := context.Background()
	a.DB.Must(ctx, "INSERT INTO reader_alert_settings(reader_id,email_enabled) SELECT id,TRUE FROM comment_readers")
	for range 2 {
		expectStatus(t, request(t, a, "PUT", answerOncePath, input, true), 200)
	}
	checkPublicPin(t, a, post, one)
	if rows := a.DB.Must(ctx, "SELECT comment_id FROM passage_questions WHERE answer=$1", input["answer"]); len(rows) != 2 {
		t.Fatal("only the selected questions should be answered", rows)
	}
	// A later question can use this pin, but only after reviewing it.
	next := pinInput(post, three)
	expectStatus(t, request(t, a, "PUT", answerOncePath, next, true), 409)
	expectStatus(t, request(t, a, "PUT", answerOncePath, pinInput(post, one, three), true), 409)
	next["previousPinId"] = one
	expectStatus(t, request(t, a, "PUT", answerOncePath, next, true), 200)
	checkPublicPin(t, a, post, one)
	expectStatus(t, request(t, a, "DELETE", answerOncePath+"/"+one, nil, true), 200)
	checkPublicPin(t, a, post, "")
	if rows := a.DB.Must(ctx, "SELECT comment_id FROM passage_questions WHERE answer=$1", input["answer"]); len(rows) != 3 {
		t.Fatal("unpinning should preserve replies", rows)
	}
	expectStatus(t, request(t, a, "PUT", answerOncePath, pinInput(post, two), true), 200)
	checkPublicPin(t, a, post, two)
	alerts := a.DB.Must(ctx, `SELECT a.target_id FROM reader_alerts a JOIN reader_alert_deliveries d ON d.alert_id=a.id
		JOIN comment_authors ca ON ca.reader_id=a.reader_id AND ca.comment_id=a.target_id WHERE a.kind='author_answered'`)
	if len(alerts) != 3 {
		t.Fatal("expected one alert and email delivery for each reader", alerts)
	}
	testConcurrentPins(t, a)
}

func testConcurrentPins(t *testing.T, a *App) {
	t.Helper()
	post := responseRow(t, request(t, a, "POST", "/api/posts", Row{"title": "Another", "slug": "another", "content": answerOnceQuote, "status": "published"}, true), 201)
	ids := []string{approvedAnswerQuestion(t, a, post, answerOnceQuote, 0), approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)}
	start := make(chan struct{})
	outcome := make(chan int, 2)
	for _, id := range ids {
		go func() {
			input := pinInput(post, id)
			input["answer"] = "Answer for " + id
			<-start
			outcome <- request(t, a, "PUT", answerOncePath, input, true).Code
		}()
	}
	close(start)
	left, right := <-outcome, <-outcome
	if min(left, right) != 200 || max(left, right) != 409 {
		t.Fatal("expected one successful writer and one stale pin", left, right)
	}
	if len(a.DB.Must(t.Context(), "SELECT id FROM reader_alerts WHERE post_id=$1", post["id"])) != 1 {
		t.Fatal("conflicting batch alerted a reader")
	}
}

func TestAnswerOnceValidatesRequestAndAccess(t *testing.T) {
	a, post := interactionFixture(t)
	id := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	input := pinInput(post, id)
	expectStatus(t, request(t, a, "PUT", answerOncePath, input, false), 401)
	expectStatus(t, request(t, a, "DELETE", answerOncePath+"/"+id, nil, false), 401)
	for _, role := range []string{"reader", "writer", "publisher"} {
		key := roleToken(t, a, role)
		expectStatus(t, tokenRequest(a, key, "PUT", answerOncePath, input), 403)
		expectStatus(t, tokenRequest(a, key, "DELETE", answerOncePath+"/"+id, nil), 403)
	}
	for _, fields := range []Row{
		{"questionIds": []string{}}, {"questionIds": []string{id, id}}, {"questionIds": []any{id, 2}},
		{"questionIds": make([]string, 101)}, {"answer": "   "}, {"answer": strings.Repeat("x", 10001)},
		{"previousPinId": nil}, {"approved": true},
	} {
		invalid := pinInput(post, id)
		for key, value := range fields {
			invalid[key] = value
		}
		expectStatus(t, request(t, a, "PUT", answerOncePath, invalid, true), 400)
	}
	input["revision"] = "stale"
	expectStatus(t, request(t, a, "PUT", answerOncePath, input, true), 409)
}

func TestAnswerOnceRejectsIneligibleBatchWithoutChanges(t *testing.T) {
	a, post := interactionFixture(t)
	one := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	two := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	other := approvedAnswerQuestion(t, a, post, "Before.", 0)
	otherPost := responseRow(t, request(t, a, "POST", "/api/posts", Row{"title": "Other", "slug": "other", "content": answerOnceQuote, "status": "published"}, true), 201)
	elsewhere := approvedAnswerQuestion(t, a, otherPost, answerOnceQuote, 0)
	ctx := context.Background()
	for _, id := range []string{other, elsewhere, "missing"} {
		expectStatus(t, request(t, a, "PUT", answerOncePath, pinInput(post, one, id), true), 409)
	}
	for _, update := range []string{
		"UPDATE comments SET approved=FALSE WHERE id=$1",
		"UPDATE passage_questions SET anchor_status='hidden' WHERE comment_id=$1",
		"UPDATE section_anchors SET anchor_status='earlier' WHERE id=$1",
		"UPDATE section_anchors SET occurrence=1 WHERE id=$1",
		"UPDATE section_anchors SET kind='private_note' WHERE id=$1",
		"UPDATE comment_submissions SET email_required=TRUE,verified_at=NULL WHERE comment_id=$1",
		"INSERT INTO public_notes(comment_id) VALUES($1)",
	} {
		a.DB.Must(ctx, update, two)
		expectStatus(t, request(t, a, "PUT", answerOncePath, pinInput(post, one, two), true), 409)
		a.DB.Must(ctx, "UPDATE comments SET approved=TRUE WHERE id=$1", two)
		a.DB.Must(ctx, "UPDATE passage_questions SET anchor_status='active' WHERE comment_id=$1", two)
		a.DB.Must(ctx, "UPDATE section_anchors SET anchor_status='active',occurrence=0,kind='question' WHERE id=$1", two)
		a.DB.Must(ctx, "UPDATE comment_submissions SET email_required=FALSE WHERE comment_id=$1", two)
	}
	for _, query := range []string{"SELECT id FROM reader_alerts", "SELECT comment_id FROM passage_answer_pins", "SELECT comment_id FROM passage_questions WHERE answer<>''"} {
		if len(a.DB.Must(ctx, query)) != 0 {
			t.Fatal("rejected batch changed state", query)
		}
	}
}

func TestAnswerOncePinLifecycle(t *testing.T) {
	a, post := interactionFixture(t)
	one := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	two := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	expectStatus(t, request(t, a, "PUT", answerOncePath, pinInput(post, one), true), 200)
	next := pinInput(post, two)
	next["previousPinId"], next["answer"] = one, "Different answer."
	expectStatus(t, request(t, a, "PUT", answerOncePath, next, true), 200)
	checkPublicPin(t, a, post, two)
	expectStatus(t, request(t, a, "PUT", answerOncePath, pinInput(post, two), true), 409)
	endpoint := "/api/comments/" + two
	expectStatus(t, request(t, a, "PUT", endpoint+"/answer", Row{"answer": "Edited."}, true), 200)
	checkPublicPin(t, a, post, "")
	next["previousPinId"], next["answer"] = "", "Edited."
	expectStatus(t, request(t, a, "PUT", answerOncePath, next, true), 200)
	for _, approved := range []bool{false, true} {
		expectStatus(t, request(t, a, "PATCH", endpoint, Row{"approved": approved}, true), 200)
		checkPublicPin(t, a, post, "")
	}
	expectStatus(t, request(t, a, "PUT", answerOncePath, next, true), 200)
	expectStatus(t, request(t, a, "DELETE", endpoint, nil, true), 200)
	if len(a.DB.Must(t.Context(), "SELECT comment_id FROM passage_answer_pins")) != 0 {
		t.Fatal("pin survived question deletion")
	}
}

func TestAnswerOnceUnpinsChangedOrAmbiguousPassages(t *testing.T) {
	for _, content := range []string{"A different thought.", answerOnceQuote + " Again. " + answerOnceQuote} {
		a, post := interactionFixture(t)
		id := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
		expectStatus(t, request(t, a, "PUT", answerOncePath, pinInput(post, id), true), 200)
		path := "/api/posts/" + post.str("id")
		moved := responseRow(t, request(t, a, "PUT", path, Row{"revision": post["revision"], "content": "New introduction. " + answerOnceQuote}, true), 200)
		checkPublicPin(t, a, moved, id)
		edited := responseRow(t, request(t, a, "PUT", path, Row{"revision": moved["revision"], "content": content}, true), 200)
		checkPublicPin(t, a, edited, "")
		if len(a.DB.Must(t.Context(), "SELECT comment_id FROM passage_answer_pins")) != 0 {
			t.Fatal("pin survived an ambiguous edit")
		}
	}
}

func TestAnswerOnceHiddenConversations(t *testing.T) {
	a, post := interactionFixture(t)
	id := approvedAnswerQuestion(t, a, post, answerOnceQuote, 0)
	input := pinInput(post, id)
	expectStatus(t, request(t, a, "PUT", answerOncePath, input, true), 200)
	for _, mode := range []string{"closed", "hidden"} {
		prefs := Row{"newsletter": false, "comments": mode, "notes": true, "editPolicy": "keep"}
		expectStatus(t, request(t, a, "PUT", "/api/settings/readers", prefs, true), 200)
		checkPublicPin(t, a, post, "")
		base := "/api/public/posts/" + post.str("id")
		excludesHTML(t, request(t, a, "GET", base+"/interactions", nil, false).Body.String(), input.str("answer"))
		expectStatus(t, request(t, a, "PUT", answerOncePath, input, true), 409)
	}
}

func TestAnswerOnceAlertsWaitForApproval(t *testing.T) {
	a, post := interactionFixture(t)
	id := askPassage(t, a, post).str("id")
	path := "/api/comments/" + id
	checkCount := func(want int) {
		t.Helper()
		if got := len(a.DB.Must(t.Context(), "SELECT id FROM reader_alerts")); got != want {
			t.Fatalf("got %d alerts, want %d", got, want)
		}
	}
	expectStatus(t, request(t, a, "PUT", path+"/answer", Row{"answer": "First reply."}, true), 200)
	checkCount(0)
	expectStatus(t, request(t, a, "PATCH", path, Row{"approved": true}, true), 200)
	checkCount(1)
	base := "/api/public/posts/" + post.str("id")
	reader := commentCookie(t, a, "test-reader", "email", "reader@example.com")
	followups := base + "/questions/" + id + "/followups"
	expectStatus(t, commentAuthRequest(a, "POST", followups, Row{"body": "What else?"}, reader, "http://blog.test"), 201)
	f := first(a.DB.Must(t.Context(), "SELECT id FROM passage_followups"))
	update := path + "/followups/" + f.str("id")
	expectStatus(t, request(t, a, "PATCH", update, Row{"answer": "Second reply."}, true), 200)
	checkCount(1)
	excludesHTML(t, commentAuthRequest(a, "GET", base+"/interactions", nil, reader, "").Body.String(), "Second reply.")
	expectStatus(t, commentAuthRequest(a, "POST", followups, Row{"body": "Already visible?"}, reader, "http://blog.test"), 409)
	for _, approved := range []bool{true, false, true} {
		expectStatus(t, request(t, a, "PATCH", update, Row{"approved": approved}, true), 200)
		checkCount(2)
	}
	containsHTML(t, commentAuthRequest(a, "GET", base+"/interactions", nil, reader, "").Body.String(), "Second reply.")
}
