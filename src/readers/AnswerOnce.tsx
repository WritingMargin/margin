import { Pin, PinOff } from "lucide-react";
import { json } from "../api";
import { Button } from "../components/Button";
import { answerOnce, type InboxAction, type InboxItem } from "./inbox";

type Props = { item: InboxItem; run: InboxAction };

export function PinnedAnswer({ item, run }: Props) {
  const pin = item.pin;
  if (!pin) return null;
  function unpin(id: string) {
    return run(`/readers/answer-once/${encodeURIComponent(id)}`, { method: "DELETE" },
      "Answer unpinned. Replies remain in their conversations.");
  }
  return <aside className="reader-flag-proposal" aria-label="Pinned answer">
    <strong>Pinned answer</strong>
    <p>{pin.answer}</p>
    <Button variant="text" onClick={() => void unpin(pin.id)}><PinOff size={13} aria-hidden="true" />Unpin</Button>
  </aside>;
}

function savePin({ item, run }: Props, ids: string[], answer: string) {
  return run("/readers/answer-once", json("PUT", answerOnce(item, ids, answer)),
    "Answer pinned to the highlighted passage. Open All to manage it.");
}

export function PinExisting(props: Props & { id: string; answer: string }) {
  const { item, id, answer } = props;
  if (item.pin?.answer === answer) return null;
  function pin() {
    if (item.pin && !confirm("Replace the pinned answer on this passage? Existing replies will stay in their threads.")) return;
    void savePin(props, [id], answer);
  }
  return <Button variant="text" onClick={pin}>
    <Pin size={14} aria-hidden="true" />{item.pin ? "Replace pin" : "Pin answer"}
  </Button>;
}

type ReplyProps = Props & {
  ids: string[];
  answer: string;
  onChange: (answer: string) => void;
  onSaved: () => void;
};

function actionLabel(count: number, total: number, replacing: boolean) {
  const reply = count === 2 && total === 2 ? "Reply to both" : count > 1 ? `Reply to ${count}` : "Reply";
  return replacing ? `${reply} & replace pin` : `${reply} & pin`;
}

export default function AnswerOnce(props: ReplyProps) {
  const { item, ids, answer, onChange, onSaved } = props;
  const pinned = item.pin?.answer;
  const replacing = Boolean(pinned && answer.trim() && pinned !== answer.trim());
  const canSend = !!answer.trim() && ids.length > 0 && ids.length <= 100;
  async function send() {
    if (canSend && await savePin(props, ids, answer)) onSaved();
  }
  return <form onSubmit={event => { event.preventDefault(); void send(); }}>
    <label>Public answer
      <textarea rows={3} maxLength={10000} required value={answer}
        placeholder="Write one answer for the selected questions…"
        onChange={event => onChange(event.target.value)} />
    </label>
    <footer>
      <Button type="submit" variant="primary" disabled={!canSend}>
        <Pin size={14} aria-hidden="true" />{actionLabel(ids.length, item.comments.length, replacing)}
      </Button>
      {pinned && !answer && <Button onClick={() => onChange(pinned)}>
        Use pinned answer
      </Button>}
      <small className="small-text">{answerHint(ids.length, replacing)}</small>
    </footer>
  </form>;
}

function answerHint(count: number, replacing: boolean) {
  if (!count) return "Select the questions this answer covers.";
  if (count > 100) return "Select up to 100 questions at a time.";
  if (replacing) return "Replaces the public pin. Earlier replies stay in their threads.";
  return "Readers see this answer when they open the highlighted passage.";
}
