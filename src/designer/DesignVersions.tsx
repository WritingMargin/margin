import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Upload } from "lucide-react";
import AdminModal from "../components/AdminModal";
import PublicationFrame from "./PublicationFrame";
import { Button } from "../components/Button";
import Select from "../components/Select";
import Accordion from "../Accordion";
import { designAssets, publicAssetPath } from "../../shared/design-portable";
import type { Theme } from "../../shared/types";
import { sitePath } from "../base-path";
import { DesignConflict, designRequest, type DesignEntry, type DesignSnapshot, type Draft, type Preview, type Timeline } from "./design-api";
import type { DesignerController } from "./useDesigner";

import { DesignAssetLibrary } from "./DesignAssetField";
import { downloadDesign, downloadTheme, importThemeFile } from "./theme-files";

export { downloadDesign };

function Assets({ design }: { design: Theme }) {
  const [report, setReport] = useState<string[]>([]);
  const assets = designAssets(design);
  useEffect(() => {
    const controller = new AbortController();
    const check = async (asset: string) => {
      if (asset.startsWith("/api/public/design-assets/") && publicAssetPath(asset)) return "Available · Design library · " + asset;
      if (!publicAssetPath(asset)) return "External or unverified · " + asset;
      try {
        const response = await fetch(sitePath(asset), { method: "HEAD", credentials: "omit", mode: "same-origin", cache: "no-store", signal: controller.signal, redirect: "error" });
        return (response.ok ? "Available · " : "Missing or not public · ") + asset;
      } catch { return "Unavailable · " + asset; }
    };
    Promise.all(designAssets(design).map(check)).then(results => { if (!controller.signal.aborted) setReport(results); });
    return () => controller.abort();
  }, [design]);
  if (!assets.length) return null;
  return <Accordion open={report.some(item => !item.startsWith("Available"))} title={`Asset references (${assets.length})`}>
    <p>Theme packages include local assets. Check any external links before publishing.</p>
    {report.map(item => <div key={item}>{item}</div>)}
  </Accordion>;
}

function useVersions(state: DesignerController) {
  const [error, setError] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const [timeline, setTimeline] = useState<Timeline>();
  const [draft, setDraft] = useState<Draft>();
  const [fromEditor, setFromEditor] = useState(false);
  const base = state.base!;
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try { await action(); }
    catch (error) { setError(error as Error); }
    finally { setBusy(false); }
  }
  const history = () => run(async () => {
    setTimeline(await designRequest<Timeline>("/history"));
    setDraft(undefined);
  });
  const prepare = async (changes: object, editor: boolean) => {
    setDraft(await designRequest<Draft>("/prepare", { revision: base.revision, changes }));
    setFromEditor(editor);
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (state.dialog === "review") void run(() => prepare(state.changes, true));
    else void history();
  }, []);
  const upload = (file: File) => run(async () => {
    setDraft(await importThemeFile(file, base));
    setFromEditor(false);
  });
  const pack = () => run(() => downloadTheme(base.revision, draft ? { candidateId: draft.candidateId } : { changes: state.changes }));
  const open = (id: string) => run(async () => {
    const response = await designRequest<{ candidate: Draft }>("/history?candidateId=" + encodeURIComponent(id));
    setDraft(response.candidate);
    setFromEditor(false);
  });
  const publish = (candidateId: string) => run(async () => {
    if (state.changed && !fromEditor && !confirm("Replace your unsaved edits and publish this draft?")) return;
    state.acceptPublished(await designRequest<DesignSnapshot>("/publish", { revision: base.revision, candidateId }));
    state.notify("Draft published.");
  });
  const restore = (id: string) => run(async () => {
    if (!confirm("Publish this earlier design and discard any unsaved changes? Posts, reader permissions and publication details will stay as they are.")) return;
    state.acceptPublished(await designRequest<DesignSnapshot>("/restore", { revision: base.revision, id }));
    state.notify("Design restored as a new version.");
  });
  const edit = (draft: Draft) => {
    if (state.changed && !fromEditor && !confirm("Replace unsaved edits with this draft?")) return;
    state.setLocal(draft.design);
    state.config.setMode(draft.design.studio && state.section !== "comments" ? "layout" : "controls");
    state.setDialog(null);
  };
  return { busy, error, timeline, draft, history, open, edit, restore, publish, upload, pack, run };
}
type Versions = ReturnType<typeof useVersions>;

export default function DesignVersions({ state }: { state: DesignerController }) {
  const versions = useVersions(state);
  const { busy, error, draft } = versions;
  return <AdminModal className="studio-dialog" title={draft ? "Review draft" : "Design drafts & history"}
    closeLabel="Close versions" busy={busy} onClose={() => state.setDialog(null)}>
    {error && <div role="alert" className="error-box">{error.message} {error instanceof DesignConflict && <Button variant="text" onClick={state.reload}>Reload published design</Button>}</div>}
    {busy && <p role="status">Updating…</p>}
    <fieldset disabled={busy}>
      {draft ? <DraftReview key={draft.candidateId} state={state} draft={draft} versions={versions} />
        : <VersionList state={state} versions={versions} />}
    </fieldset>
  </AdminModal>;
}

function VersionList({ state, versions }: { state: DesignerController; versions: Versions }) {
  const input = useRef<HTMLInputElement>(null);
  const { timeline, upload, open, restore } = versions;
  return <>
    <p>Export a theme with its local files or save a JSON design with links. Import either format as a private draft.</p>
    <div className="studio-buttons">
      <Button onClick={versions.pack}><Download size={15} />Export theme</Button>
      <Button onClick={() => input.current?.click()}><Upload size={15} />Import design</Button>
      <input hidden ref={input} type="file" accept=".margin-theme,.json,application/json" aria-label="Import design" onChange={e => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (file) void upload(file);
      }} />
    </div>
    <div className="studio-buttons design-file-actions">
      <Button variant="text" onClick={() => downloadDesign(state.local)} title="Download JSON without files">Export design</Button>
      <DesignAssetLibrary />
    </div>
    {timeline && <>
      <Entries title="Saved drafts" entries={timeline.candidates} action="Review" onClick={open} />
      <Entries title="Published history" entries={timeline.history} action="Restore" onClick={restore} />
    </>}
  </>;
}
function changeLabel(path: string) {
  const terms: Record<string,string> = {
    studio: "Page layout", home: "Homepage", css: "appearance", children: "sections",
    article: "Articles", guide: "Guides", parts: "component parts", overrides: "individual posts",
    customCSS: "Scoped CSS", hiddenParts: "hidden parts", reader: "Guide companion", pages: "Custom pages",
  };
  const words = path.replace(/^studio\./, "").split(".").map(term => {
    if (Object.hasOwn(terms, term)) return terms[term];
    return term.replace(/[A-Z]/g, letter => " " + letter.toLowerCase());
  }).join(" / ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
function authorLabel(kind: string) {
  if (kind === "owner") return "Owner";
  if (kind === "api_token") return "API token";
  return kind?.replaceAll("_", " ");
}
function Entries({ title, entries, action, onClick }: { title: string; entries: DesignEntry[]; action: string; onClick: (id: string) => void }) {
  return <section className="studio-list"><h3>{title}</h3>
    {!entries.length && <p>No versions yet.</p>}
    {entries.map(item => <div key={item.id} className="studio-row" data-version-id={item.id}>
      <div><strong>{new Date(item.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}</strong> <small>{authorLabel(item.author.kind)}</small>
        <p title={item.changes.join(", ")}>{item.changes.map(changeLabel).join(", ") || "No visual changes"}</p>
      </div>
      <Button onClick={() => onClick(item.id)}>{action}</Button>
    </div>)}
  </section>;
}

function DraftReview({ state, draft, versions }: { state: DesignerController; draft: Draft; versions: Versions }) {
  const { candidateId, design } = draft;
  const stale = draft.revision !== state.base!.revision;
  const post = state.previewContent.posts.find(post => (post.contentType || "article") === state.section);
  const [path, setPath] = useState(post ? "/post/" + post.slug : "/");
  const preview = state.previews[candidateId];
  const update = (grant?: Preview) => state.setPreviews(current => ({ ...current, [candidateId]: grant }));
  const create = () => versions.run(async () => update(await designRequest<Preview>("/preview", { candidateId, path })));
  const revoke = () => versions.run(async () => {
    await designRequest("/preview/" + preview!.id, undefined, "DELETE");
    update();
  });
  return <div className="proof-review-grid">
    <div className="proof-review-meta">
    <div className="studio-draft-actions">
      <Button variant="text" onClick={versions.history}>All versions</Button>
      <Button variant="text" onClick={() => downloadDesign(design)}>Export draft</Button>
      <Button disabled={stale} onClick={() => versions.edit(draft)}>Edit draft</Button>
      <Button variant="primary" disabled={stale || !draft.changes.length} onClick={() => versions.publish(candidateId)}>Publish draft</Button>
    </div>
    {!stale && <Button variant="text" onClick={versions.pack}><Download size={14} />Export theme</Button>}
    <Accordion open title={`Changes (${draft.changes.length})`}>
      {draft.changes.map(path => <p key={path} title={path}>{changeLabel(path)}</p>)}
    </Accordion>
    <Assets design={design} />
    {stale && <p role="alert">The published design has changed since this draft was prepared. Export it to reconcile your changes.</p>}
    </div>
    <div className="proof-review-page">
    {preview ? <>
      <PublicationFrame title="Private draft preview" src={preview.previewUrl} />
      <div className="studio-draft-actions">
        <span>Anyone with this link can view the draft until {new Date(preview.expiresAt).toLocaleTimeString()}.</span>
        <a className="text-link" href={preview.previewUrl} target="_blank" rel="noreferrer">Open preview <ExternalLink size={14} /></a>
        <Button variant="text" onClick={revoke}>Revoke preview</Button>
      </div>
    </> : <div className="studio-row">
      <label>Preview page<Select value={path} onChange={e => setPath(e.target.value)}>
        <option value="/">Homepage</option>
        {state.previewContent.posts.map(post => <option key={post.id} value={"/post/" + post.slug}>{post.title}</option>)}
        <option value="/privacy">Privacy</option>
      </Select></label>
      <Button onClick={create}>Preview draft</Button>
    </div>}
    </div>
  </div>;
}
