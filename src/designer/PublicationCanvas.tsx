import enhanceStudioInteractions from "../../backend/internal/blog/studio_interactions.js";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Expand, X } from "lucide-react";
import { Button, IconButton } from "../components/Button";
import PreviewDevices from "../components/PreviewDevices";
import type { Theme } from "../../shared/types";
import { designRequest } from "./design-api";
import { componentPreview, readerComponent, canvasSelection } from "./component-preview";
import { componentName, freshIds, type LayoutArea } from "./layout-model";
import type { DesignerController } from "./useDesigner";
import PublicationPreview, { PreviewPostChoice } from "./PublicationPreview";
import PublicationFrame from "./PublicationFrame";
import "./publication-canvas.css";

type Props = {
  state: DesignerController;
  theme?: Theme;
  area?: LayoutArea;
  selectedId?: string;
  onSelect?: (id: string) => void;
};

function areaPage(area: LayoutArea, theme: Theme) {
  if (componentName(area)) return readerComponent(theme.studio,area) ? {sample:"article" as const} : {path:"/"};
  if (area.startsWith("card:")) return { path: "/" };
  if (area.startsWith("page:")) return { path: "/pages/" + area.slice(5) };
  if (area.startsWith("post:")) return { path: "/post/" + area.slice(5) };
}
function canvasPage({ state, area }: Props) {
  const { previewContent, section } = state;
  const specific = area && areaPage(area,state.local);
  if (specific) return { posts: undefined, selected: undefined, ...specific };
  if (section !== "article" && section !== "guide") return { path: "/" };
  const posts = previewContent.posts.filter(p => (p.contentType || "article") === section);
  const selected = posts.find(p => p.slug === previewContent.selectedSlug) || posts[0];
  if (!selected) return { sample: section };
  return { posts, selected, path: "/post/" + selected.slug };
}

// Show a card with live data even before it is attached to a collection.
// This synthetic homepage only exists in the preview request.
function canvasTheme({ state, theme = state.local, area }: Props) {
  if (!area || !theme.studio) return theme;
  if (componentName(area)) return { ...theme, studio: componentPreview(theme.studio,area) };
  if (!area.startsWith("card:")) return theme;
  const home = freshIds({ kind: "stack", id: "example", css: {maxWidth: 540}, children: [
    {kind: "collection", id: "example-card", card: area.slice(5), source: {limit: 1}, fallback: "Publish a post to see this card."},
    {kind: "feed", id: "example-feed"},
  ] }, theme.studio);
  return { ...theme, studio: { ...theme.studio, home } };
}

function useDocument(request: string) {
  const [html, setHtml] = useState("");
  const [error, fail] = useState("");
  const [attempt, retry] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      first.current = false;
      try {
        const result = await designRequest<{html: string}>("/canvas", JSON.parse(request), "POST", signal);
        if (!signal.aborted) {
          setHtml(result.html);
          fail("");
        }
      } catch (e) {
        if (!signal.aborted) fail((e as Error).message);
      }
    }, first.current ? 0 : 230);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [request, attempt]);
  return { html, error, retry: () => retry(n => n + 1) };
}

function usePageSize(phone: boolean) {
  const stage = useRef<HTMLDivElement>(null);
  const [size, resize] = useState({width: 0, height: 0});
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);
  // Change the frame viewport, not just its surrounding padding. This lets
  // the publication run its own breakpoints even in a narrow workspace.
  const width = phone ? 390 : Math.max(840, Math.floor(size.width));
  const scale = Math.min(1, size.width / width);
  const height = Math.ceil(size.height / (scale || 1));
  const style = { width, height, transform: "scale(" + scale + ")" };
  return { stage, style, outer: {width: width * scale, height: size.height} };
}

function editorStyles(doc: Document) {
  const css = doc.createElement("style");
  const focus = getComputedStyle(document.documentElement).getPropertyValue("--workspace-focus");
  css.textContent = `
    html { scrollbar-width: thin; scroll-behavior: auto; }
    [data-selectable] { cursor: pointer; }
    [data-selectable]:hover:not(:has([data-selectable]:hover)) {
      outline: 1px dashed ${focus}; outline-offset: 3px;
    }
    [data-picked] { outline: 2px solid ${focus}; outline-offset: 3px; }
    [data-selectable] a { cursor: pointer; }
    a:not([data-selectable]) { cursor: default; }
  `;
  doc.head.append(css);
}

function targetBlocks(props: Props) {
  const { area, state, onSelect } = props;
  if (!area || !onSelect || !state.local.studio) return "";
  return JSON.stringify([...canvasSelection(state.local.studio,area)]);
}

function enableSelection(doc: Document, ids: string, selectedId?: string) {
  const choices = new Map<string,string>(JSON.parse(ids || "[]"));
  let selected: HTMLElement | undefined;
  for (const el of doc.querySelectorAll<HTMLElement>("[data-studio-id]")) {
    const id = choices.get(el.dataset.studioId!);
    if (id) el.dataset.selectable = id;
    else delete el.dataset.selectable;
    el.toggleAttribute("data-picked", !!id && id === selectedId);
    if (!selected && el.hasAttribute("data-picked")) selected = el;
  }
  return selected;
}

function useSelection(doc: Document | null, props: Props, scroll: {current: number}) {
  const ids = targetBlocks(props);
  const pick = useRef(props.onSelect);
  const { selectedId, area } = props;
  useLayoutEffect(() => { pick.current = props.onSelect; });
  useLayoutEffect(() => {
    if (!doc) return;
    const block = enableSelection(doc, ids, selectedId);
    if (block) {
      block.dispatchEvent(new Event("margin:reveal", { bubbles: true }));
      block.scrollIntoView({ block: "nearest" });
    }
  }, [doc, ids, selectedId]);
  useEffect(() => {
    if (!doc) return;
    const click = (event: MouseEvent) => {
      const source = event.target as Element;
      if (source.closest("[data-collection-tools]") || (!ids && source.closest("summary"))) return;
      if (!source.closest("[data-studio-control], [data-studio-kind=accordion] > details > summary")) event.preventDefault();
      const target = source.closest<HTMLElement>("[data-selectable]");
      if (target?.dataset.selectable) pick.current?.(target.dataset.selectable);
    };
    const moved = () => { scroll.current = doc.documentElement.scrollTop; };
    doc.addEventListener("click", click, true);
    doc.addEventListener("scroll", moved);
    return () => {
      doc.removeEventListener("click", click, true);
      doc.removeEventListener("scroll", moved);
    };
  }, [doc, ids, area, scroll]);
}

function PageFrame({ props, html }: { props: Props; html: string }) {
  const [doc, setDoc] = useState<Document | null>(null);
  const scroll = useRef(0);
  const footer = props.area === "footer" || (!props.area && props.state.section === "footer");
  useSelection(doc, props, scroll);
  const load = (current: Document) => {
    editorStyles(current);
    // The server disables forms in this script-free frame. Re-enable only
    // the built-in controls that operate on publication content in memory.
    for (const control of current.querySelectorAll("[data-studio-control]")) {
      if (!control.closest("[data-margin-region], form")) control.removeAttribute("disabled");
    }
    enhanceStudioInteractions(current);
    current.documentElement.scrollTop = footer && !doc ? current.documentElement.scrollHeight : scroll.current;
    setDoc(current);
  };
  return <PublicationFrame title="Publication preview" srcDoc={html} onDocument={load} />;
}

function PreviewBody({ props, phone }: { props: Props; phone: boolean }) {
  const { stage, style, outer } = usePageSize(phone);
  const { state, area } = props;
  const { sample, path } = canvasPage(props);
  const comments = state.section === "comments";
  const request = comments ? "" : JSON.stringify({ design: canvasTheme(props), path, sample });
  const { html, error, retry } = useDocument(request);
  return <div ref={stage} className="publication-stage">
    <div className="publication-sheet" style={outer}>
      <div className="publication-paper" style={style}>
        {comments && <div className="is-design-preview"><PublicationPreview theme={state.local} section="comments" content={state.previewContent} /></div>}
        {!comments && html && <PageFrame key={path + ":" + area} props={props} html={html} />}
      </div>
    </div>
    {error ? <div className="error-box canvas-error" role="alert">{error} <Button variant="text" onClick={retry}>Retry</Button></div>
      : !comments && !html && <span className="canvas-loading" role="status">Loading preview…</span>}
  </div>;
}

function PageChoice({ props }: { props: Props }) {
  const { posts, selected, sample } = canvasPage(props);
  if (sample) return <span>Sample {sample}</span>;
  if (!posts) return null;
  return <PreviewPostChoice compact content={{ posts, selectedSlug: selected.slug, select: props.state.previewContent.select }} />;
}

export default function PublicationCanvas(props: Props) {
  const { device, setDevice } = props.state;
  const [full, setFull] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    if (full) dialog.current?.showModal();
    else dialog.current?.close();
  }, [full]);
  const workspace = <>
    <div className="publication-tools">
      <div className="publication-choice"><PageChoice props={props} /></div>
      <PreviewDevices value={device} onChange={setDevice} />
      <IconButton label={full ? "Close preview" : "Expand preview"} onClick={() => setFull(!full)}>
        {full ? <X size={18} /> : <Expand size={16} />}
      </IconButton>
    </div>
    <PreviewBody props={full ? {...props, onSelect: undefined, selectedId: undefined} : props} phone={device === "mobile"} />
  </>;
  return <>
    {full ? null : <div className="publication-canvas" id="design-preview-panel">{workspace}</div>}
    <dialog aria-label="Expanded page preview" className="publication-expanded" ref={dialog} onCancel={() => setFull(false)}>
      {full && <div className="publication-canvas">{workspace}</div>}
    </dialog>
  </>;
}
