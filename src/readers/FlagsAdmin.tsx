import { useEffect, useId, useState } from "react";
import { Check, X } from "lucide-react";
import { api, json } from "../api";
import { sitePath } from "../base-path";
import { Button } from "../components/Button";
import type { InboxAction, SectionFlag } from "./inbox";
import "./social.css";

type WorkingDraft = { revision: string; title: string; content: string; baseRevision?: string };

type Props = {
  flag: SectionFlag;
  run: InboxAction;
  notify: (message: string) => void;
  refresh: () => void;
};

export default function FlagReview({ flag, run, notify, refresh }: Props) {
  const [reviewing, setReviewing] = useState(false);
  if (reviewing) {
    return <WorkingDraftReview flag={flag} onClose={() => setReviewing(false)}
      onChanged={() => { setReviewing(false); refresh(); }} notify={notify} />;
  }
  const dismiss = () => run(`/readers/flags/${flag.id}`, json("PATCH", { action: "dismiss" }), "Report dismissed.");
  return <article className="comment-card reader-flag-card">
    <div>
      <span className="profile-avatar">{flag.contributorName?.charAt(0).toUpperCase() || "R"}</span>
      <div><strong>{flag.contributorName || "Reader"}</strong></div>
      <span className="status-pill">{flag.status}</span>
    </div>
    <a className="reader-flag-post" href={sitePath(`/admin/posts/${encodeURIComponent(flag.postId)}`)}>Open in editor</a>
    <blockquote>{flag.quote}</blockquote>
    {flag.body && <p>{flag.body}</p>}
    {flag.proposedText && <div className="reader-flag-proposal"><strong>Proposed wording</strong><p>{flag.proposedText}</p></div>}
    {flag.status === "pending" && <footer>
      <Button variant="primary" onClick={() => setReviewing(true)}><Check size={14} /> Review feedback</Button>
      <Button onClick={() => void dismiss()}><X size={14} /> Dismiss</Button>
    </footer>}
    {flag.status === "accepted" && <footer>
      <Button variant="primary" onClick={() => setReviewing(true)}>Review working draft</Button>
      <small className="small-text">Publishing the reviewed fix will credit this reader.</small>
    </footer>}
    {flag.status === "applied" && <p>Published with contributor credit.</p>}
  </article>;
}

function WorkingDraftReview({ flag, onClose, onChanged, notify }: { flag: SectionFlag; onClose: () => void; onChanged: () => void; notify: (message: string) => void }) {
  const draftId = useId();
  const [draft, setDraft] = useState<WorkingDraft | null>(null);
  const [content, setContent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<WorkingDraft>(`/posts/${flag.postId}/draft`).then((result) => { if (active) { setDraft(result); setContent(result.content); } }).catch((cause) => { if (active) setError((cause as Error).message); });
    return () => { active = false; };
  }, [flag.postId]);
  async function save() {
    if (!draft || busy) return;
    setBusy(true); setError("");
    try {
      const result = await api<WorkingDraft>(`/posts/${flag.postId}/draft`, json("PUT", { revision: draft.revision, content }));
      setDraft(result); setContent(result.content); notify("Working draft saved. The live article is unchanged.");
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  async function publish() {
    if (!draft || busy || content !== draft.content) return;
    setBusy(true); setError("");
    try {
      await api(`/posts/${flag.postId}/draft/publish`, json("POST", { revision: draft.revision }));
      notify("Reviewed draft published with contributor credit."); onChanged();
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  async function accept() {
    if (!draft || busy || content === draft.content) return;
    setBusy(true); setError("");
    try {
      await api(`/readers/flags/${flag.id}`, json("PATCH", { action: "accept", reviewedContent: content, revision: draft.revision }));
      notify("Reviewed fix saved to the working draft. Publish it to credit this contributor."); onChanged();
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  return <section className="reader-draft-review" aria-label="Review working draft">
    <div className="reader-draft-heading"><div><span className="eyebrow">WORKING DRAFT</span><h3>Review reader feedback</h3><p>Check the full article and edit the wording before publishing. The live article stays unchanged until you publish.</p></div><Button disabled={busy} onClick={onClose}>Close</Button></div>
    {error && <p role="alert" className="error-box">{error}</p>}
    {!draft ? !error && <p role="status">Loading working draft…</p> : <>
      {flag.status === "pending" && <div className="reader-draft-proposal"><strong>Reader’s suggestion</strong><blockquote>{flag.quote}</blockquote><p>{flag.body}</p>{flag.proposedText && <p>{flag.proposedText}</p>}</div>}
      <label htmlFor={draftId}>{draft.title} · Markdown</label>
      <textarea id={draftId} value={content} onChange={(event) => setContent(event.target.value)} rows={14} spellCheck={false} />
      <div className="reader-draft-actions">{flag.status === "pending" ? <Button variant="primary" disabled={busy || content === draft.content} onClick={() => void accept()}>Accept into draft</Button> : <><Button disabled={busy || content === draft.content} onClick={() => void save()}>Save draft</Button><Button variant="primary" disabled={busy || content !== draft.content} onClick={() => void publish()}>Publish reviewed draft</Button></>}</div>
    </>}
  </section>;
}
