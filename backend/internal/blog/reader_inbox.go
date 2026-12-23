package blog

import (
	"fmt"
	"net/http"
)

// The queue consists of actions, not individual messages. Keep only the
// grouping and ordering keys here, loading bodies only after pagination.
const inboxEntries = `WITH followups AS (
 SELECT question_id,MAX(created_at) AS latest,
        MAX(CASE WHEN approved=FALSE OR answer='' THEN 1 ELSE 0 END) AS needs
 FROM passage_followups GROUP BY question_id
), entries AS (
 SELECT c.id,c.post_id,c.created_at,COALESCE(f.latest,c.created_at) AS activity,
        CASE WHEN q.comment_id IS NULL THEN 'comment' ELSE 'questions' END AS kind,
        CASE WHEN c.approved=FALSE OR f.needs=1 OR (q.answer='' AND q.anchor_status<>'hidden')
             THEN 1 ELSE 0 END AS needs,
        q.quote,sa.occurrence,
        CASE WHEN c.approved=TRUE AND q.answer<>'' THEN pin.comment_id END AS pinned_id
 FROM comments c
 LEFT JOIN passage_questions q ON q.comment_id=c.id
 LEFT JOIN section_anchors sa ON sa.id=c.id AND ` + pinnableAnchor + `
 LEFT JOIN passage_answer_pins pin ON pin.comment_id=c.id
 LEFT JOIN followups f ON f.question_id=c.id
 WHERE NOT EXISTS (SELECT 1 FROM public_notes n WHERE n.comment_id=c.id)
   AND NOT EXISTS (SELECT 1 FROM comment_submissions s WHERE s.comment_id=c.id
                   AND s.email_required=TRUE AND s.verified_at IS NULL)
 UNION ALL
 SELECT f.id,f.post_id,f.created_at,f.updated_at,
        CASE WHEN g.flag_id IS NULL THEN 'flag' ELSE 'guide' END,
        CASE WHEN f.status IN ('pending','accepted') THEN 1 ELSE 0 END,NULL,NULL,NULL
 FROM section_flags f LEFT JOIN guide_step_flags g ON g.flag_id=f.id
)`

// Only current anchors share a group. Separate repeated phrases by occurrence
// and leave earlier versions, comments and private reports individually actionable.
// A busy passage is split at the batch limit. Its pin remains visible to all
// batches even if the pin's own question has left Needs attention.
const inboxGroups = `, members AS (
 SELECT id,post_id,kind,activity,needs,occurrence,
        FIRST_VALUE(id) OVER (passage ORDER BY created_at,id) AS thread_id,MAX(pinned_id) OVER passage AS pin_id,
        (ROW_NUMBER() OVER (passage ORDER BY created_at,id)-1)/100 AS batch
 FROM entries
 WINDOW passage AS (PARTITION BY kind,post_id,quote,occurrence,CASE WHEN occurrence IS NULL THEN id END)
), threads AS (
 SELECT thread_id,kind,batch,MAX(needs) AS needs,
        MAX(CASE WHEN $1='all' OR needs=1 THEN activity END) AS activity
 FROM members GROUP BY thread_id,kind,batch
), filtered AS (
 SELECT * FROM threads WHERE $2='all' OR kind=$2 OR ($2='feedback' AND kind IN ('guide','flag'))
), counts AS (
 SELECT COUNT(*) AS total,COUNT(CASE WHEN needs=1 THEN 1 END) AS pending,
        COUNT(CASE WHEN $1='all' OR needs=1 THEN 1 END) AS selected FROM filtered
), page AS (
 SELECT * FROM filtered WHERE $1='all' OR needs=1
 ORDER BY activity DESC,thread_id,kind,batch LIMIT 20 OFFSET $3
)`

// The counts row survives an empty selection or a now-empty last page.
const inboxPage = `
 SELECT counts.*,t.thread_id,t.kind AS item_kind,t.batch,t.activity,
        m.id,m.post_id,m.occurrence,p.title AS post_title,p.revision,p.status AS post_status,
        m.pin_id,pinned.answer AS pin_answer,c.name,c.email,c.approved,
        COALESCE(c.body,f.body) AS body,COALESCE(c.created_at,f.created_at) AS created_at,
        COALESCE(q.quote,f.quote,'') AS quote,q.answer,
        CASE WHEN q.anchor_status='hidden' THEN 'hidden'
             WHEN q.comment_id IS NOT NULL AND m.occurrence IS NULL THEN 'detached' ELSE 'active' END AS anchor_status,
        f.kind,f.proposed_text,f.status,f.display_name,f.accepted_draft_revision,f.applied_revision,g.section AS guide_section,
        r.id AS reply_id,r.body AS reply_body,r.approved AS reply_approved,r.answer AS reply_answer,r.created_at AS reply_date
 FROM counts LEFT JOIN page t ON TRUE
 LEFT JOIN members m ON m.thread_id=t.thread_id AND m.kind=t.kind AND m.batch=t.batch AND ($1='all' OR m.needs=1)
 LEFT JOIN posts p ON p.id=m.post_id
 LEFT JOIN comments c ON c.id=m.id AND m.kind IN ('comment','questions')
 LEFT JOIN passage_questions q ON q.comment_id=c.id
 LEFT JOIN passage_questions pinned ON pinned.comment_id=m.pin_id
 LEFT JOIN passage_followups r ON r.question_id=q.comment_id
 LEFT JOIN section_flags f ON f.id=m.id AND m.kind IN ('flag','guide')
 LEFT JOIN guide_step_flags g ON g.flag_id=f.id
 ORDER BY t.activity DESC,t.thread_id,t.kind,t.batch,m.activity DESC,m.id,r.created_at,r.id`

func (a *App) readerInbox(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	status := moderationChoice(q.Get("status"), "pending", "Invalid inbox status.", "pending", "all")
	kind := moderationChoice(q.Get("kind"), "all", "Invalid inbox type.", "all", "questions", "comments", "flags", "guides", "feedback")
	if itemKind, ok := map[string]string{"comments": "comment", "flags": "flag", "guides": "guide"}[kind]; ok {
		kind = itemKind
	}
	offset := moderationOffset(q.Get("offset"), "Invalid inbox offset.")
	rows := a.DB.Must(r.Context(), inboxEntries+inboxGroups+inboxPage, status, kind, offset)
	counts := first(rows)
	open := a.publicInteractionSettings(r.Context()).str("questions") == "open"
	w.Header().Set("Cache-Control", "no-store")
	send(w, 200, Row{
		"items": inboxItems(rows, open), "hasMore": counts["selected"].(int64)-int64(offset) > 20,
		"counts": Row{"pending": counts["pending"], "total": counts["total"], "selected": counts["selected"]},
	})
}

func inboxItems(rows []Row, open bool) []Row {
	items := []Row{}
	var item, entry, previous Row
	for _, row := range rows {
		if row["thread_id"] == nil {
			continue
		}
		if row["thread_id"] != previous["thread_id"] || row["batch"] != previous["batch"] || row["item_kind"] != previous["item_kind"] {
			item = inboxItem(row, open)
			items = append(items, item)
			entry = nil
		}
		previous = row
		if item["flag"] != nil {
			continue
		}
		if entry["id"] != row["id"] {
			entry = inboxComment(row)
			item["comments"] = append(item["comments"].([]Row), entry)
		}
		if row["reply_id"] != nil {
			entry["followups"] = append(entry["followups"].([]Row), Row{
				"id": row["reply_id"], "body": row["reply_body"], "answer": row["reply_answer"],
				"approved": decodeColumn("approved", row["reply_approved"]), "createdAt": row["reply_date"],
			})
		}
	}
	return items
}

func inboxItem(row Row, open bool) Row {
	item := Row{
		"id": row["id"], "kind": row["item_kind"], "postId": row["post_id"], "postTitle": row["post_title"],
		"revision": row["revision"], "createdAt": row["activity"], "comments": []Row{},
		"canPin": open && row["occurrence"] != nil && row.str("post_status") == "published",
	}
	if row["status"] != nil {
		item["flag"] = sectionFlagPublic(row)
	}
	if row["occurrence"] != nil {
		item["id"] = fmt.Sprintf("%s:%d", row.str("thread_id"), row["batch"])
		item["occurrence"] = row["occurrence"]
	}
	if row["pin_id"] != nil {
		item["pin"] = Row{"id": row["pin_id"], "answer": row["pin_answer"]}
	}
	return item
}

func inboxComment(row Row) Row {
	entry := comment(row, true)
	entry["kind"] = "comment"
	if row.str("item_kind") == "questions" {
		entry["kind"] = "question"
		entry["followups"] = []Row{}
		entry["pinned"] = row["id"] == row["pin_id"]
	}
	return entry
}
