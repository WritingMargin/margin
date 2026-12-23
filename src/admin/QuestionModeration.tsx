import { useId, useState } from "react";
import { Check, Trash2 } from "lucide-react";
import type { Comment } from "../../shared/types";
import type { PassageFollowup } from "../../shared/interactions";
import { json } from "../api";
import { Button } from "../components/Button";
import { Checkbox } from "../components/Checkbox";
import { date } from "./date";
import AnswerOnce, { PinExisting, PinnedAnswer } from "../readers/AnswerOnce";
import {
  initialSelection, pinnable, unansweredIds,
  type InboxAction, type InboxItem,
} from "../readers/inbox";

type Props = { item: InboxItem; run: InboxAction };
type CommentProps = { comment: Comment; run: InboxAction };

export default function QuestionModeration({ item, run }: Props) {
  const [selection, setSelection] = useState<string[] | null>(null);
  const [answer, setAnswer] = useState("");
  const eligible = unansweredIds(item);
  const selected = selection === null ? initialSelection(eligible) : eligible.filter(id => selection.includes(id));
  function toggle(id: string, checked: boolean) {
    setSelection(checked ? [...selected, id] : selected.filter(value => value !== id));
  }
  function edit(value: string) {
    // Keep newly arriving questions out of a reply that's already being written.
    setSelection(selected);
    setAnswer(value);
  }
  return <article className="comment-card question-moderation">
    <Passage item={item} />
    <PinnedAnswer item={item} run={run} />
    {item.comments.map(comment =>
      <Question key={comment.id} item={item} run={run} comment={comment}
        eligible={eligible.includes(comment.id)} checked={selected.includes(comment.id)} toggle={toggle} />
    )}
    {eligible.length > 0 && <AnswerOnce item={item} run={run} ids={selected} answer={answer}
      onChange={edit} onSaved={() => { setSelection(null); setAnswer(""); }} />}
  </article>;
}

function Passage({ item }: { item: InboxItem }) {
  const { quote, anchor_status } = item.comments[0];
  return <>
    <blockquote>{quote}
      {!!item.occurrence && <small className="small-text">Occurrence {item.occurrence + 1} in this article</small>}
    </blockquote>
    {anchor_status === "hidden" && <p>Hidden after an edit. Approving this question won’t make it public.</p>}
    {anchor_status === "detached" && <p>This quote is from an earlier version. Replies cannot be pinned here.</p>}
    {anchor_status === "active" && !item.canPin && <p>Pinning requires a published post with open conversations.</p>}
  </>;
}

type QuestionProps = Props & CommentProps & {
  eligible: boolean;
  checked: boolean;
  toggle: (id: string, checked: boolean) => void;
};

function Question({ comment, item, run, eligible, checked, toggle }: QuestionProps) {
  const [managing, setManaging] = useState(!!(comment.approved && !comment.answer && !item.canPin));
  const controls = useId();
  return <section className="inbox-question">
    <header>
      {eligible ? <Checkbox checked={checked} onChange={value => toggle(comment.id, value)}>
        <strong>{comment.name}</strong> · {comment.body}
      </Checkbox> : <p><strong>{comment.name}</strong> · {comment.body}</p>}
      <Button variant="text" aria-label={managing ? `Close controls for ${comment.name}’s question` : `Manage question from ${comment.name}`}
        aria-expanded={managing} aria-controls={controls} onClick={() => setManaging(!managing)}>
        {managing ? "Close" : "Manage"}
      </Button>
    </header>
    {!comment.approved && <CommentActions comment={comment} run={run} />}
    {comment.answer && <SavedAnswer comment={comment} item={item} run={run} />}
    <div id={controls} hidden={!managing}>
      {comment.approved && <CommentActions comment={comment} run={run} />}
      <AnswerForm key={comment.answer} comment={comment} run={run} />
    </div>
    {comment.followups?.map(followup => <FollowupModeration key={followup.id} questionId={comment.id}
      followup={followup} run={run} />)}
  </section>;
}

function SavedAnswer({ comment, item, run }: CommentProps & Props) {
  if (!comment.answer) return null;
  if (item.pin?.answer === comment.answer) return <small className="small-text">Answered with the pinned reply</small>;
  return <div>
    <p><strong>Your answer</strong> · {comment.answer}</p>
    {pinnable(item, comment) && <PinExisting id={comment.id} answer={comment.answer} item={item} run={run} />}
  </div>;
}

export function CommentModeration({ comment, run }: CommentProps) {
  return <article className="comment-card">
    <div>
      <span className="profile-avatar">{comment.name.charAt(0).toUpperCase()}</span>
      <div><strong>{comment.name}</strong></div>
      <span className="status-pill">{comment.approved ? "Approved" : "Pending"}</span>
    </div>
    <p>{comment.body}</p>
    <CommentActions comment={comment} run={run} />
  </article>;
}

function CommentActions({ comment, run }: CommentProps) {
  const path = `/comments/${encodeURIComponent(comment.id)}`;
  const { approved } = comment;
  function remove() {
    if (!confirm(comment.quote ? "Delete this question and its replies?" : "Delete this comment?")) return;
    void run(path, { method: "DELETE" }, "Contribution deleted.");
  }
  function moderate() {
    void run(path, json("PATCH", { approved: !approved }), approved ? "Approval removed." : "Contribution approved.");
  }
  return <footer>
    <Button variant={approved ? "secondary" : "primary"} onClick={moderate}>
      <Check size={14} aria-hidden="true" />{approved ? "Unapprove" : "Approve"}
    </Button>
    <Button className="danger" onClick={remove}>
      <Trash2 size={14} aria-hidden="true" />Delete
    </Button>
    <small className="small-text">{comment.email && `${comment.email} · `}{date(comment.createdAt)}</small>
  </footer>;
}

function AnswerForm({ comment, run }: CommentProps) {
  const [answer, setAnswer] = useState(comment.answer || "");
  function save() {
    return run(`/comments/${encodeURIComponent(comment.id)}/answer`, json("PUT", { answer }),
      answer.trim() ? "Answer saved to this thread." : "Answer removed.");
  }
  return <form onSubmit={e => { e.preventDefault(); void save(); }}>
    <label>Your answer to this question
      <textarea rows={3} maxLength={10000} value={answer} onChange={e => setAnswer(e.target.value)} />
    </label>
    <footer>
      <Button type="submit" disabled={answer.trim() === (comment.answer || "")}>Save answer</Button>
      {comment.pinned && <small className="small-text">Editing, unapproving or deleting this reply removes its pin.</small>}
      {!comment.approved && comment.anchor_status !== "hidden" && <small className="small-text">This answer appears when you approve the question.</small>}
    </footer>
  </form>;
}

function FollowupModeration({ questionId, followup, run }: {
  questionId: string;
  followup: PassageFollowup;
  run: InboxAction;
}) {
  const [answer, setAnswer] = useState(followup.answer);
  const endpoint = `/comments/${encodeURIComponent(questionId)}/followups/${encodeURIComponent(followup.id)}`;
  function moderate() {
    return run(endpoint, json("PATCH", { approved: !followup.approved }),
      followup.approved ? "Follow-up unapproved." : "Follow-up approved.");
  }
  return <div className="question-followup-moderation">
    <strong>Reader follow-up · {followup.approved ? "Approved" : "Pending"}</strong>
    <p>{followup.body}</p>
    <form onSubmit={event => { event.preventDefault(); void run(endpoint, json("PATCH", { answer }), "Reply saved."); }}>
      <label>Your reply<textarea rows={2} maxLength={10000} value={answer} onChange={event => setAnswer(event.target.value)} /></label>
      <footer>
        <Button type="submit" disabled={answer.trim() === followup.answer}>Save reply</Button>
        <Button onClick={() => void moderate()}>{followup.approved ? "Unapprove follow-up" : "Approve follow-up"}</Button>
      </footer>
    </form>
  </div>;
}
