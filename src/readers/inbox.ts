import type { Comment } from "../../shared/types";
import type { AdminRoute, InboxKind } from "../admin-route";

export type InboxFilter = "pending" | "all";
export type InboxType = "all" | InboxKind;

export function inboxType(route: AdminRoute): InboxType {
  return route.inboxKind ?? (route.readersTab === "flags" ? "feedback" : "all");
}

export type SectionFlag = {
  id: string;
  postId: string;
  postTitle: string;
  quote: string;
  kind: "unclear" | "outdated" | "step_problem";
  body: string;
  proposedText: string;
  status: "pending" | "accepted" | "applied" | "dismissed";
  createdAt: string;
  contributorName: string;
};

export type InboxItem = {
  id: string;
  kind: "questions" | "comment" | "flag" | "guide";
  postId: string;
  postTitle: string;
  revision: string;
  createdAt: string;
  canPin: boolean;
  occurrence?: number;
  comments: Comment[];
  flag?: SectionFlag;
  pin?: { id: string; answer: string };
};

export type InboxPage = {
  items: InboxItem[];
  hasMore: boolean;
  counts: { pending: number; total: number; selected: number };
};

export type InboxAction = (path: string, init: RequestInit, message: string) => Promise<boolean>;

const flagLabels = {
  unclear: "Unclear passage",
  outdated: "Outdated passage",
  step_problem: "Guide report",
};
const flagStates = {
  pending: "Needs review",
  accepted: "In a draft",
  applied: "Published",
  dismissed: "Dismissed",
};

function questionStatus(comments: Comment[]) {
  const messages = [...comments, ...comments.flatMap(comment => comment.followups || [])];
  const pending = messages.filter(item => !item.approved).length;
  const unanswered = messages.filter(item => item.approved && !item.answer).length;
  const label = comments.length === 1 ? "Passage question" : `${comments.length} questions on this passage`;
  return [
    label,
    pending && `${pending} awaiting approval`,
    unanswered && `${unanswered} unanswered`,
    !pending && !unanswered && "Answered",
  ].filter(Boolean).join(" · ");
}

export function inboxSummary(item: InboxItem) {
  if (item.flag) {
    const flag = item.flag;
    return [flagLabels[flag.kind], flagStates[flag.status], "Private"].join(" · ");
  }
  if (item.kind === "comment")
    return item.comments[0].approved ? "Article comment · Approved" : "Article comment · Awaiting approval";
  return questionStatus(item.comments);
}

export function inboxPreview(item: InboxItem) {
  const message = item.comments[0];
  const report = item.flag;
  const text = report
    ? report.body || report.proposedText || report.quote
    : item.kind === "questions" ? message.quote : message.body;
  const excerpt = (text || "").trim().replace(/\s+/g, " ");
  return excerpt.length > 120 ? excerpt.slice(0, 119) + "…" : excerpt;
}

export function pinnable(item: InboxItem, comment: Comment) {
  return item.kind === "questions" && item.canPin && comment.approved &&
    !!comment.quote && comment.anchor_status === "active" && comment.kind === "question";
}

export function unansweredIds(item: InboxItem) {
  return item.comments.filter(comment => pinnable(item, comment) && !comment.answer).map(comment => comment.id);
}

// Keep the common one- or two-question case quick. Larger batches need an
// explicit selection, since readers can ask unrelated things about a passage.
export function initialSelection(eligible: string[]) {
  return eligible.length <= 2 ? eligible : [];
}

export function answerOnce(item: InboxItem, questionIds: string[], answer: string) {
  return {
    postId: item.postId,
    revision: item.revision,
    questionIds,
    answer: answer.trim(),
    previousPinId: item.pin?.id || "",
  };
}
