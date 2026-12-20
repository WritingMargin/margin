import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CheckCircle2, Paperclip, X } from "lucide-react";
import { citationTag } from "../../shared/citations";
import { uploadDocument } from "../citations/upload-document";
import type { ImportReport } from "./useImageDrop";
import "./import-summary.css";

type Props = { report: ImportReport; attach: (tag: string) => void; dismiss: () => void };

function count(n: number, noun: string) {
  return n + " " + noun + (n === 1 ? "" : "s");
}

export default function ImportSummary({ report, attach, dismiss }: Props) {
  const { name, counts, warnings, bibliographyFile, paper } = report;
  const picker = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attached, setAttached] = useState("");
  const latest = useRef(attach);
  useLayoutEffect(() => { latest.current = attach; });
  useEffect(() => () => request.current?.abort(), []);

  async function upload(getFile: (signal: AbortSignal) => Promise<File>) {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError("");
    try {
      const file = await getFile(signal);
      const { url } = await uploadDocument(file, signal);
      signal.throwIfAborted();
      latest.current(citationTag({
        url, kind: "paper", title: "Original paper", quote: "", page: "", rect: "",
      }, "View original paper (PDF)"));
      setAttached(file.name);
    } catch (cause) {
      if (!signal.aborted) setError((cause as Error).message);
    } finally {
      request.current = null;
      setBusy(false);
    }
  }

  return (
    <section className="latex-report" aria-label="LaTeX import summary">
      <button className="latex-dismiss" type="button" onClick={dismiss} disabled={busy} aria-label="Dismiss import summary">
        <X size={16} />
      </button>
      <div role="status">
        <strong><CheckCircle2 size={16} aria-hidden="true" /> Import complete</strong> · {name}
        <div>{count(counts.sections, "section")} · {count(counts.equations, "equation")} rendered
          {" · "}{count(counts.figures, "figure")} · {count(counts.references, "reference")} resolved
          {bibliographyFile && <> · Compiled bibliography from {bibliographyFile}</>}
        </div>
      </div>
      {warnings.length > 0 && <details open>
        <summary>{count(warnings.length, "item")} to review</summary>
        <ul>{warnings.map(message => <li key={message}>{message}</li>)}</ul>
      </details>}
      {attached ? <div role="status">Attached {attached} at the end of the article.</div> : <>
        <div className="latex-attach">
          {paper && <button type="button" disabled={busy} onClick={() => upload(paper.file)}>
            <Paperclip size={14} /> Attach {paper.name}
          </button>}
          <button type="button" disabled={busy} onClick={() => picker.current?.click()}>
            {!paper && <Paperclip size={14} />} {paper ? "Choose another PDF" : "Attach original PDF"}
          </button>
          <input hidden ref={picker} type="file" accept=".pdf,application/pdf" aria-label="Original paper PDF"
            onChange={event => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void upload(async () => file);
            }} />
          <span role="status">{busy ? "Attaching paper…" : "Optional · Up to 20 MB · Public when published"}</span>
        </div>
        {error && <div role="alert">{error}</div>}
      </>}
    </section>
  );
}
