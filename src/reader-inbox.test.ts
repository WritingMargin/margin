import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Comment } from "../shared/types";
import QuestionModeration from "./admin/QuestionModeration";
import AnswerOnce from "./readers/AnswerOnce";
import { answerOnce, inboxPreview, inboxSummary, inboxType, initialSelection, unansweredIds, type InboxItem } from "./readers/inbox";

const question: Comment = {
  id: "q1", kind: "question", postId: "post", createdAt: "2026-07-08T10:00:00Z",
  name: "Sam", body: "Which side?", approved: true,
  quote: "Use the longest side.", anchor_status: "active", answer: "",
};
const group: InboxItem = {
  id: "passage", postId: "post", postTitle: "Preparing photos", revision: "rev",
  kind: "questions", canPin: true, occurrence: 1, createdAt: question.createdAt,
  comments: [question, { ...question, id: "q2", name: "Mia" }],
};
const run = async () => true;
const render = (item: InboxItem) => renderToStaticMarkup(createElement(QuestionModeration, { item, run }));

test("Answer Once groups approved questions under one passage and one public composer", () => {
  const html = render(group);
  assert.match(html, /class="comment-card question-moderation"/);
  assert.match(html, /<button[^>]*class="button primary"[^>]*>/);
  assert.match(html, /<button[^>]*aria-label="Manage question from Mia"[^>]*class="text-link"[^>]*>Manage</);
  assert.equal(html.match(/<blockquote>/g)?.length, 1);
  assert.match(html, /Occurrence 2 in this article/);
  assert.equal(html.match(/type="checkbox" checked=""/g)?.length, 2);
  assert.equal(html.match(/Public answer/g)?.length, 1);
  assert.match(html, /Reply to both &amp; pin/);
  assert.deepEqual(answerOnce(group, ["q2"], "  Set the height. "), {
    postId: "post", revision: "rev", questionIds: ["q2"], answer: "Set the height.", previousPinId: "",
  });
});

test("only approved, unanswered, active questions can be selected and larger batches start unselected", () => {
  const item: InboxItem = { ...group, comments: [
    question,
    { ...question, id: "pending", approved: false },
    { ...question, id: "answered", answer: "This was answered." },
    { ...question, id: "hidden", anchor_status: "hidden" },
    { ...question, id: "detached", anchor_status: "detached" },
    { ...question, id: "note", kind: "note" },
  ] };
  assert.deepEqual(unansweredIds(item), ["q1"]);
  assert.deepEqual(unansweredIds({ ...item, canPin: false }), []);
  assert.deepEqual(initialSelection(["q1", "q2", "q3"]), []);
  const html = render({ ...group, comments: [...group.comments, { ...question, id: "q3" }] });
  assert.doesNotMatch(html, /checked=""/);
  assert.match(html, /Select the questions this answer covers/);
});

test("the inbox retains ordinary moderation without offering to pin unapproved or detached threads", () => {
  const comment = { ...question, approved: false };
  const html = render({ ...group, comments: [comment] });
  assert.match(html, /Approve/);
  assert.match(html, /Save answer/);
  assert.doesNotMatch(html, /Public answer|Pin answer/);
  const older = render({ ...group, canPin: false, comments: [{ ...question, anchor_status: "detached" }] });
  assert.match(older, /earlier version/);
  assert.doesNotMatch(older, /Public answer|Pin answer/);
});

test("a pin can be reused when the original question is no longer in the queue", () => {
  const item = { ...group, pin: { id: "q0", answer: "Use the height for portraits." } };
  const html = render(item);
  assert.match(html, /Use pinned answer/);
  assert.match(html, /Unpin/);
  assert.equal(answerOnce(item, ["q1"], item.pin.answer).previousPinId, "q0");
  const compose = (answer: string) => renderToStaticMarkup(createElement(AnswerOnce, {
    item, ids: ["q1"], answer, run, onChange: () => {}, onSaved: () => {},
  }));
  assert.match(compose("A different reply"), /replace pin/);
  assert.doesNotMatch(compose(item.pin.answer), /replace pin/);
});

test("existing answers can be pinned without hiding follow-up moderation", () => {
  const item = { ...group, comments: [{ ...question, answer: "Use the height.", followups: [
    { id: "r1", approved: false, answer: "", createdAt: question.createdAt, body: "What about square photos?" },
  ] }] };
  const html = render(item);
  assert.match(html, /Pin answer/);
  assert.match(html, /Approve follow-up/);
  assert.match(html, /Save reply/);
  assert.doesNotMatch(html, /Public answer/);
  assert.match(inboxSummary(item), /awaiting approval/);
});

test("legacy inbox links retain feedback and guide reports, including drafts", () => {
  assert.equal(inboxType({ view: "comments" }), "all");
  assert.equal(inboxType({ view: "readers", readersTab: "flags" }), "feedback");
  assert.equal(inboxType({ view: "readers", inboxKind: "guides" }), "guides");
  const item: InboxItem = {
    ...group, kind: "guide", canPin: false, comments: [],
    flag: { id: "g1", postId: group.postId, postTitle: group.postTitle, quote: "Step 2",
      kind: "step_problem", body: "Broken link", proposedText: "", status: "accepted",
      createdAt: group.createdAt, contributorName: "Sam" },
  };
  assert.equal(inboxSummary(item), "Guide report · In a draft · Private");
  assert.equal(inboxPreview(item), "Broken link");
  assert.deepEqual(unansweredIds(item), []);
});

test("collapsed inbox rows distinguish passages and messages on the same post", () => {
  assert.equal(inboxPreview(group), question.quote);
  const comment: InboxItem = { ...group, kind: "comment", comments: [{ ...question, body: "Great\n  article!" }] };
  assert.equal(inboxPreview(comment), "Great article!");
  comment.comments[0].body = "x".repeat(5000);
  assert.equal(inboxPreview(comment).length, 120);
});
