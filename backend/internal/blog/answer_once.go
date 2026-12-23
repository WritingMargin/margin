package blog

import (
	"context"
	"database/sql"
	"net/http"
	"slices"
)

// Older questions may lack a mapped section. They still support ordinary
// replies, but a public pin must have an unambiguous, current location.
const pinnableAnchor = `sa.kind='question' AND sa.post_id=c.post_id AND sa.quote=q.quote AND q.quote<>''
	AND sa.anchor_status='active' AND q.anchor_status='active'`

func answerQuestionIDs(value any) []string {
	items, ok := value.([]any)
	if !ok || len(items) == 0 || len(items) > 100 {
		fail(400, "Select between 1 and 100 passage questions.")
	}
	ids := make([]string, 0, len(items))
	seen := map[string]bool{}
	for _, item := range items {
		id, _ := item.(string)
		if len(id) > 100 || !keyRE.MatchString(id) || seen[id] {
			fail(400, "Select each question only once, using a valid question ID.")
		}
		seen[id] = true
		ids = append(ids, id)
	}
	return ids
}

func (a *App) answerOnce(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	input := body(w, r)
	strict(input, "postId", "revision", "questionIds", "answer", "previousPinId")
	post := Row{"id": stringField(input, "postId", 1, 100, false), "revision": stringField(input, "revision", 1, 100, false)}
	ids := answerQuestionIDs(input["questionIds"])
	answer := stringField(input, "answer", 1, 10000, true)
	previous := stringField(input, "previousPinId", 0, 100, false)
	if a.publicInteractionSettings(ctx).str("questions") != "open" {
		fail(409, "Open conversations before pinning an answer.")
	}
	tx, err := a.DB.SQL.BeginTx(ctx, nil)
	must(err)
	defer tx.Rollback()
	// Serialize competing pins with each other and with published revisions.
	a.lockInteractionPost(ctx, tx, post)
	questions := a.selectedQuestions(ctx, tx, post.str("id"), ids, answer)
	a.pinQuestion(ctx, tx, questions, previous, answer)
	for _, question := range questions {
		a.saveQuestionAnswer(ctx, tx, question, answer)
	}
	must(tx.Commit())
	send(w, 200, Row{"ok": true})
}

func (a *App) questionForAnswer(ctx context.Context, tx *sql.Tx, id, postID string) Row {
	query := `SELECT c.id,c.post_id,c.approved,q.answer,q.quote,q.anchor_status,ca.reader_id,sa.occurrence,p.status
		FROM comments c JOIN passage_questions q ON q.comment_id=c.id
		JOIN posts p ON p.id=c.post_id
		LEFT JOIN comment_authors ca ON ca.comment_id=c.id
		LEFT JOIN section_anchors sa ON sa.id=c.id AND ` + pinnableAnchor + `
		WHERE c.id=$1 AND ($2='' OR c.post_id=$2)
		AND NOT EXISTS (SELECT 1 FROM public_notes n WHERE n.comment_id=c.id)
		AND NOT EXISTS (SELECT 1 FROM comment_submissions s WHERE s.comment_id=c.id AND s.email_required=TRUE AND s.verified_at IS NULL)`
	if a.DB.Kind == "postgres" {
		query += " FOR UPDATE OF c,q"
	}
	return a.queryPostTransaction(ctx, tx, query, id, postID)
}

func (a *App) selectedQuestions(ctx context.Context, tx *sql.Tx, postID string, ids []string, answer string) []Row {
	questions := make([]Row, 0, len(ids))
	for _, id := range ids {
		q := a.questionForAnswer(ctx, tx, id, postID)
		if !q.yes("approved") || q["occurrence"] == nil {
			fail(409, "Choose approved questions on a current passage of this article.")
		}
		if len(questions) > 0 && (q["quote"] != questions[0]["quote"] || q["occurrence"] != questions[0]["occurrence"]) {
			fail(409, "Choose questions on the same passage.")
		}
		if q.str("answer") != "" && q.str("answer") != answer {
			fail(409, "A selected question already has a different answer. Refresh the inbox and review it.")
		}
		questions = append(questions, q)
	}
	return questions
}

// The representative owns only the pin. Each selected thread gets its own
// reply and follow-up history, even if the representative is later removed.
func (a *App) pinQuestion(ctx context.Context, tx *sql.Tx, questions []Row, previous, answer string) {
	source := questions[0]
	query := `SELECT pin.comment_id,q.answer FROM passage_answer_pins pin
		JOIN passage_questions q ON q.comment_id=pin.comment_id
		JOIN section_anchors sa ON sa.id=pin.comment_id
		WHERE sa.post_id=$1 AND sa.quote=$2 AND sa.occurrence=$3`
	if a.DB.Kind == "postgres" {
		query += " FOR UPDATE OF pin"
	}
	current := a.queryPostTransaction(ctx, tx, query, source["post_id"], source["quote"], source["occurrence"])
	if current.str("comment_id") != previous {
		if current.str("comment_id") == source.str("id") && !slices.ContainsFunc(questions, func(q Row) bool { return q.str("answer") == "" }) {
			return // Safe retry only if every selected thread already has that reply.
		}
		fail(409, "The pinned answer changed. Refresh the inbox and review the new answer.")
	}
	if current.str("answer") == answer {
		return
	}
	if current != nil {
		a.execInteraction(ctx, tx, "DELETE FROM passage_answer_pins WHERE comment_id=$1", previous)
	}
	a.execInteraction(ctx, tx, "INSERT INTO passage_answer_pins(comment_id) VALUES($1)", source["id"])
}

func (a *App) unpinAnswer(w http.ResponseWriter, r *http.Request) {
	a.DB.Must(r.Context(), "DELETE FROM passage_answer_pins WHERE comment_id=$1", r.PathValue("id"))
	send(w, 200, Row{"ok": true})
}

func (a *App) saveQuestionAnswer(ctx context.Context, tx *sql.Tx, question Row, answer string) {
	if question.str("answer") == answer {
		return
	}
	id := question.str("id")
	a.execInteraction(ctx, tx, "UPDATE passage_questions SET answer=$1 WHERE comment_id=$2", answer, id)
	if question.str("answer") != "" {
		// Editing one thread cannot silently replace a shared clarification.
		a.execInteraction(ctx, tx, "DELETE FROM passage_answer_pins WHERE comment_id=$1", id)
	} else {
		a.alertQuestionReply(ctx, tx, question, question.str("reader_id"), "question-answer:"+id)
	}
}

func (a *App) alertQuestionReply(ctx context.Context, tx *sql.Tx, question Row, readerID, eventKey string) {
	if readerID == "" || !question.yes("approved") || question.str("anchor_status") == "hidden" || question.str("status") != "published" {
		return
	}
	a.insertReaderAlertTx(ctx, tx, readerID, "author_answered", question.str("post_id"), question.str("id"), eventKey, "The author answered you")
}
