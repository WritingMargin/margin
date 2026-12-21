import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ChevronDown, ChevronUp, History, ScanEye, FileWarning } from "lucide-react";
import type { Theme } from "../../shared/types";
import { sitePath } from "../base-path";
import "../blog-design.css";
import Empty from "../components/Empty";
import { Button, IconButton } from "../components/Button";
import Select from "../components/Select";
import { ArticleThemeLink } from "./ArticleTheme";
import ArticleControls from "./ArticleControls";
import CommentControls from "./CommentControls";
import DesignPresets from "./DesignPresets";
import HomepageControls from "./HomepageControls";
import FooterControls from "./FooterControls";
import { useDesigner, type DesignerController } from "./useDesigner";
import DesignConfig, { activeMode, DesignMode } from "./DesignConfig";
import DesignVersions, { downloadDesign } from "./DesignVersions";
import LayoutEditor, { layoutSurface } from "./LayoutEditor";
import type { LayoutArea } from "./layout-model";
import PublicationCanvas from "./PublicationCanvas";
import "./studio.css";

type Props = { state: DesignerController };
type Exit = { onExit?: () => void };

export function Designer(props: Parameters<typeof useDesigner>[0] & Exit) {
  const state = useDesigner(props);
  const { error, base, local } = state;
  if (!base || (local.studio && local.studio.version !== 1)) return <section className="page-content editor-button-surface" role="status">
    {props.onExit && <Button variant="text" onClick={props.onExit}><ArrowLeft size={16} />Back to workspace</Button>}
    {base ? <Empty icon={<FileWarning />} title="Newer design format"
      text="This layout needs a newer version of Margin. Export it for recovery before upgrading. The standard theme stays available to readers."
      action={<Button onClick={() => downloadDesign(local)}>Export design</Button>} />
      : error ? <Empty icon={<FileWarning />} title="Couldn’t load design" text={error} action={<Button onClick={state.reload}>Retry</Button>} />
      : <p>Loading design…</p>}
  </section>;
  return <section className="designer-page expanded-designer proof-desk" aria-label="Publication designer">
    <DeskHeader state={state} onExit={props.onExit} />
    {error && <div className="error-box" role="alert">{error} <Button variant="text" onClick={state.reload}>Reload published design</Button></div>}
    <DesignWorkspace key={state.section} state={state} />
    {state.dialog && <DesignVersions state={state} />}
  </section>;
}

function DeskHeader({ state, onExit }: Props & Exit) {
  const { section, config, changed, busy, saving } = state;
  const disabled = busy || !changed;
  return <header className="topbar proof-header editor-button-surface">
    {onExit && <IconButton label="Back to workspace" onClick={onExit}><ArrowLeft size={19} /></IconButton>}
    <Select className="proof-surface" aria-label="Design section" aria-controls="design-controls-panel" value={section} disabled={config.pending} onChange={event => {
      const next = event.target.value as typeof section;
      if (next === "comments" && config.mode === "layout") config.setMode("controls");
      state.setSection(next);
    }}>
      <option value="homepage">Homepage</option>
      <option value="article">Articles</option>
      <option value="guide">Guides</option>
      <option value="comments">Comments</option>
      <option value="footer">Footer</option>
    </Select>
    <a className="visit-blog proof-view" title="View blog" aria-label="View blog" href={sitePath("/")} rel="noreferrer" target="_blank">View blog <ArrowUpRight size={16} /></a>
    <span role="status" className="proof-status muted" data-dirty={changed}>{changed ? "Unsaved changes" : "All changes saved"}</span>
    <IconButton label="Versions" disabled={busy} onClick={() => state.setDialog("history")}><History size={18} /></IconButton>
    <Button className="proof-review" title="Review draft" aria-label="Review draft" disabled={disabled} onClick={() => state.setDialog("review")}><ScanEye size={17} /><span>Review draft</span></Button>
    <Button variant="primary" aria-label="Save design" disabled={disabled} onClick={state.saveDesign}>{saving ? "Saving…" : <span>Save<span className="proof-long"> design</span></span>}</Button>
  </header>;
}

function DesignWorkspace({ state }: Props) {
  const mode = activeMode(state);
  const [area, setArea] = useState<LayoutArea>(layoutSurface(state.section));
  const [selectedId, select] = useState<string>();
  const [theme, setTheme] = useState<Theme>();
  const [expanded, expand] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const layout = mode === "layout";
  useEffect(() => { scroll.current?.scrollTo(0, 0); }, [selectedId, mode, area]);
  useEffect(() => { if (mode !== "templates") setTheme(undefined); }, [mode]);
  return <div className="proof-workspace" data-mode={mode} data-expanded={expanded}>
    <aside className="proof-inspector editor-button-surface" aria-label="Inspector">
      <div className="proof-navigation">
        <DesignMode state={state} />
        <IconButton label={expanded ? "Collapse inspector" : "Expand inspector"} className="proof-resize" onClick={() => expand(!expanded)}>
          {expanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </IconButton>
      </div>
      <div id="design-controls-panel" ref={scroll} className="proof-scroll" role="tabpanel" aria-labelledby={`designer-tab-${mode}`} tabIndex={0}>
        <ArticleThemeLink state={state} />
        {layout ? <div className="design-controls">
          <LayoutEditor state={state} area={area} setArea={value => { setArea(value); select(undefined); }}
            selectedId={selectedId} select={select} />
        </div> : <DesignSettings state={state} preview={setTheme} />}
      </div>
    </aside>
    <div className="proof-canvas">
      <PublicationCanvas state={state} area={layout ? area : undefined} selectedId={layout ? selectedId : undefined}
        onSelect={layout ? select : undefined} theme={mode === "templates" ? theme : undefined} />
    </div>
  </div>;
}

function DesignSettings({ state, preview }: Props & { preview: (value?: Theme) => void }) {
  const { section, config } = state;
  if (config.mode === "templates" && section !== "comments" && section !== "footer")
    return <DesignPresets state={state} section={section} onPreview={preview} />;
  if (config.mode === "json") return <DesignConfig state={state} />;
  return <div className="design-controls"><DesignControls state={state} /></div>;
}

function DesignControls({ state }: Props) {
  if (state.section === "homepage") return <HomepageControls state={state} />;
  if (state.section === "footer") return <FooterControls theme={state.local} onChange={state.update} />;
  if (state.section !== "comments") return <ArticleControls state={state} />;
  return <CommentControls state={state} />;
}
