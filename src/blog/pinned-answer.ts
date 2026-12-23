import type { PassageQuestion } from "../../shared/interactions";

export function currentQuestion(question: PassageQuestion) {
  return question.anchor_status === "active" &&
    (question.section_anchor_status ?? "active") === "active";
}

/** A pin belongs to one instance of a quote, even when the article repeats it. */
export function pinnedAnswer(questions: PassageQuestion[], quote: string, occurrence = 0) {
  return questions.find(question =>
    question.pinned && question.answer.trim() && currentQuestion(question) &&
    question.quote === quote && (question.occurrence ?? 0) === occurrence
  );
}
