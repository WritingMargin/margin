import assert from "node:assert/strict";
import test from "node:test";
import { availableInteractions, type PassageQuestion } from "../shared/interactions";
import { defaultTheme } from "../shared/types";
import { pinnedAnswer } from "./blog/pinned-answer";

const pin: PassageQuestion = {
  id: "q1", quote: "Resize each photo.", occurrence: 1, pinned: true,
  name: "Mia", body: "Which side?", answer: "Use the longest side.",
  anchor_status: "active", section_anchor_status: "active", createdAt: "2026-12-22",
};

test("a pinned answer belongs to one instance of the exact selected passage", () => {
  const questions = [{ ...pin, id: "q2", pinned: false }, pin];
  assert.equal(pinnedAnswer(questions, pin.quote, 1), pin);
  assert.equal(pinnedAnswer(questions, pin.quote), undefined);
  assert.equal(pinnedAnswer(questions, "Resize", 1), undefined);
  const first = { ...pin, occurrence: undefined };
  assert.equal(pinnedAnswer([first], pin.quote), first);
});

test("earlier, detached, empty and unpinned answers stay out of the article", () => {
  const questions: PassageQuestion[] = [
    { ...pin, anchor_status: "detached" },
    { ...pin, anchor_status: "earlier" },
    { ...pin, section_anchor_status: "earlier" },
    { ...pin, answer: "  " },
    { ...pin, pinned: undefined },
  ];
  assert.equal(pinnedAnswer(questions, pin.quote, 1), undefined);
});

test("closed or hidden conversations never expose author pins", () => {
  const base = { enabled: true, notesEnabled: true, subscriber: true, questions: [pin] };
  const theme = { comments: { ...defaultTheme.comments, enabled: true, visible: true } };
  for (const questionMode of ["closed", "hidden"] as const) {
    const data = availableInteractions({ ...base, questionMode }, theme);
    assert.equal(pinnedAnswer(data.questions, pin.quote, 1), undefined);
  }
  theme.comments.visible = false;
  const hidden = availableInteractions({ ...base, questionMode: "open" }, theme);
  assert.equal(pinnedAnswer(hidden.questions, pin.quote, 1), undefined);
});
