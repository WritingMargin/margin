import { ComponentFields, ComponentLibrary, ExtractComponent, QueryField, QueryLibrary } from "./StudioLibrary";
import StudioFrameControls from "./StudioFrameControls";
import { DynamicLibrary } from "./StudioDynamicFields";
import { interactiveKinds } from "../../shared/studio-interactive";
import { Component, SquareDashed, PanelsTopLeft, GalleryHorizontal, ListCollapse, Menu, ArrowDown, ArrowUp, ArrowLeft, ChevronRight, Columns2, Copy, Heading, Image, Layers, Link2, List, Mail, MessageCircle, Minus, Newspaper, Plus, Text, Trash2, Undo2 } from "lucide-react";

import Accordion from "../Accordion";
import { useEffect, useState } from "react";
import { allowedKinds, buildingBlocks, studioSchema, type Studio, type StudioKind, type StudioNode } from "../../shared/design-studio";
import { cardInUse, componentName, flatten, freshIds, homeStarters, newBlock, replaceRoot, rootFor, starter, starterInfo, uniqueName, type LayoutArea } from "./layout-model";
import { Button, IconButton } from "../components/Button";
import Select from "../components/Select";
import DesignChoice from "./DesignChoice";
import SelectField from "./SelectField";
import type { DesignerController } from "./useDesigner";
import { BlockFields, StyleFields } from "./StudioFields";

export function layoutSurface(section: DesignerController["section"]) {
  return section === "homepage" || section === "comments" ? "home" : section;
}
function layoutScope(area: LayoutArea) {
  if (componentName(area)) return "component";
  if (area.startsWith("page:")) return "page";
  if (area.startsWith("card:")) return "card";
  return area.startsWith("post:") ? "article" : area as keyof typeof allowedKinds;
}
function LayoutOptions({ page, studio, state }: { page: string; studio: Studio; state: DesignerController }) {
  const posts = state.previewContent.posts.filter(item => (item.contentType ?? "article") === page);
  return <>
    <option value={page}>{page === "footer" ? "Shared footer" : "This page"}</option>
    <option value="header">Shared header</option>
    {page !== "footer" && <option value="footer">Shared footer</option>}
    {studio.components && <optgroup label="Components">{Object.keys(studio.components).map(name =>
      <option key={name} value={"component:" + name}>{name}</option>
    )}</optgroup>}
    {studio.pages && <optgroup label="Pages">{Object.keys(studio.pages).map(slug =>
      <option key={slug} value={"page:" + slug}>/pages/{slug}</option>
    )}</optgroup>}
    {Object.keys(studio.cards ?? {}).map(key => <option key={key} value={"card:" + key}>Card · {key}</option>)}
    {!!posts.length && <optgroup label="Individual layouts">{posts.map(post =>
      <option key={post.slug} value={"post:" + post.slug}>{post.title}</option>
    )}</optgroup>}
  </>;
}
type Selection = { selectedId?: string; select: (id?: string) => void };
type Props = Selection & { state: DesignerController; area: LayoutArea; setArea: (area: LayoutArea) => void };
function currentStudio(studio?: Studio): Studio {
  return studio ?? { version: 1 };
}
export default function LayoutEditor({ state, area, setArea, selectedId, select }: Props) {
  const { local, section } = state;
  const page = layoutSurface(section);

  const [choosing, setChoosing] = useState(false);
  useEffect(() => { if (selectedId) setChoosing(false); }, [selectedId]);
  const [undo, setUndo] = useState<{ previous?: Studio; current?: Studio }>();
  const studio = currentStudio(local.studio);
  const root = rootFor(studio, area);
  const save = (next?: Studio) => {
    setChoosing(false);
    setUndo({ previous: local.studio, current: next });
    state.update({ studio: next });
  };
  const addCard = () => {
    const name = uniqueName(Object.keys(studio.cards ?? {}), "story-card");
    const destination = `card:${name}` as const;
    save(replaceRoot(studio, destination, starter(destination, local, 0)));
    setArea(destination);
  };
  const reset = () => {
    save(replaceRoot(studio, area));
    setArea(page);
  };
  const editing = !!root && !!selectedId;
  const outline = !editing && !choosing;
  const restore = () => {
    state.update({ studio: undo?.previous });
    setUndo(undefined);
    setArea(page);
    setChoosing(false);
  };
  const showUndo = undo && undo.current === local.studio;
  return <section className="studio-editor" aria-label={section + " design"}>
    <LayoutToolbar editing={editing} state={state} area={area} studio={studio} restore={showUndo ? restore : undefined}
      select={select} setArea={next => { setChoosing(false); setArea(next); }} />
    {outline && <LayoutLibrary studio={studio} area={area} save={save} open={setArea} remove={reset} state={state} />}
    {root && !choosing
      ? <BlockTree open={setArea} root={root} area={area} studio={studio} save={save} state={state} select={select} selectedId={selectedId} />
      : <Starters area={area} active={!!root} reset={reset} select={index => save(replaceRoot(studio, area, starter(area, local, index)))} />}
    {!editing && <>
      <LayoutActions used={cardInUse(studio, area)} active={!!root} area={area} choosing={choosing} toggle={() => setChoosing(!choosing)} reset={reset} addCard={addCard} />

      <NewPage page={page} studio={studio} add={slug => {
        const destination = `page:${slug}` as const;
        save(replaceRoot(studio, destination, starter(destination, local, 0)));
        setArea(destination);
      }} />
    </>}
  </section>;
}

type LibraryProps = { studio: Studio; area: LayoutArea; state: DesignerController; save: (studio: Studio) => void;
  open: (area: LayoutArea) => void; remove: () => void };
function LayoutLibrary(props: LibraryProps) {
  const { studio, area, save, state } = props;
  if (componentName(area)) return <ComponentLibrary {...props} />;
  return <>
    <StudioFrameControls studio={studio} area={area} save={save} theme={state.local} />
    <Accordion title="Library">
      <ComponentLibrary {...props} />
      <QueryLibrary studio={studio} save={save} posts={state.previewContent.posts} />
    </Accordion>
    <DynamicLibrary studio={studio} save={save} posts={state.previewContent.posts} />
  </>;
}

function LayoutToolbar({ editing, state, area, studio, restore, select, setArea }: Props & {
  editing: boolean; studio: Studio; restore?: () => void;
}) {
  return (
    <div className="studio-toolbar">
      {editing ? <Button variant="text" className="proof-back" onClick={() => select()} aria-label="Back to outline"><ArrowLeft size={15} />Outline</Button> :
      <Select aria-label="Edit layout" value={area} onChange={e => { setArea(e.target.value as LayoutArea); }}>
        <LayoutOptions page={layoutSurface(state.section)} studio={studio} state={state} />
      </Select>}
      {restore && <IconButton label="Undo" onClick={restore}><Undo2 size={16} /></IconButton>}
    </div>
  );
}

function NewPage({ page, studio, add }: { page: string; studio: Studio; add: (slug: string) => void }) {
  const pages = Object.keys(studio.pages ?? {});
  const [slug, setSlug] = useState<string>();
  if (page !== "home" || pages.length >= 12) return null;
  if (slug === undefined) return <Button variant="text" onClick={() => setSlug("")}><Plus size={14} />New page</Button>;
  const taken = pages.includes(slug);
  const valid = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !taken;
  return <div className="studio-block">
    <label>Page address<input value={slug} maxLength={180} placeholder="about" onChange={e => setSlug(e.target.value.toLowerCase())} /></label>
    <small>{taken ? "This page already exists." : valid ? "/pages/" + slug : "Use lowercase letters, numbers and hyphens."}</small>
    <div className="studio-buttons">
      <Button variant="primary" disabled={!valid} onClick={() => { add(slug); setSlug(undefined); }}>Create page</Button>
      <Button variant="text" onClick={() => setSlug(undefined)}>Cancel</Button>
    </div>
  </div>;
}

function LayoutActions({ used, active, area, choosing, toggle, reset, addCard }: {
  used: boolean; active: boolean; area: LayoutArea; choosing: boolean; toggle: () => void; reset: () => void; addCard: () => void;
}) {
  if (componentName(area)) return null;
  const card = area.startsWith("card:");
  const page = area.startsWith("page:");
  return <div className="proof-layout-actions">
      {active && !card && !page && <Button variant="text" aria-expanded={choosing} onClick={toggle}>{choosing ? "Cancel" : "Change layout"}</Button>}
      {page && <Button variant="text" onClick={reset}>Delete page</Button>}
      {card && <Button variant="text" disabled={used} onClick={reset}>{used ? "Card in use" : "Delete card"}</Button>}
      <Button variant="text" onClick={addCard}><Plus size={14} />New card</Button>
  </div>;
}

function Study({ index }: { index: number }) {
  return <svg className="proof-study" aria-hidden="true" viewBox="0 0 82 62" fill="currentColor">
    <rect x=".5" y=".5" width="81" height="61" rx="4" fill="white" stroke="var(--line)"/>
    <path d="M8 8h12m44 0h10" stroke="currentColor" strokeWidth="2"/>
    {index === 0 && <>
      <path d="M8 19h30v4H8zm0 9h35v1H8zm0 4h24v1H8z"/>
      <circle cx="61" cy="26" r="10" opacity=".45"/>
      <path d="M8 44h66M8 49h50M8 54h36" stroke="var(--muted)"/>
    </>}
    {index === 1 && <>
      <text x="19" y="25" fontSize="9" fontWeight="600">Journal</text>
      <path d="M19 31h44M19 35h37M19 39h42M19 48h44M19 52h33" stroke="var(--muted)"/>
    </>}
    {index === 2 && <>
      <rect x="8" y="16" width="40" height="27" opacity=".18"/>
      <circle cx="37" cy="23" r="4" fill="white"/>
      <path d="M8 37l12-11 13 13 7-6 8 7v3H8z" opacity=".55"/>
      <path d="M8 48h32v3H8zm46-32h20v3H54zm0 14h20v3H54zm0 14h20v3H54z"/>
      <path d="M54 23h15M54 37h15M54 51h15" stroke="var(--muted)"/>
    </>}
    {index === 3 && <>
      <path d="M8 17h22v3H8zm0 6h15v3H8z"/>
      {[17,26,35,44,53].map(y => <path key={y} d={`M38 ${y}h36m-36 3h23`} stroke="var(--muted)"/>)}
    </>}
  </svg>;
}

function Starters({ area, active, select, reset }: { reset: () => void; area: LayoutArea; active: boolean; select: (index: number) => void }) {
  if (area.startsWith("card:")) return <p>Choose this card in a homepage collection to see your changes.</p>;
  const reader = layoutScope(area) === "article" || area === "guide";
  const choices = area === "home" ? homeStarters : reader ? ["Reading column", "Contents rail"] : ["Start from publication"];
  return <div className="studio-start">
    <h3>{active ? "Change layout" : "Choose a layout"}</h3>
    <div className="studio-starters">{choices.map((name, index) =>
      <DesignChoice key={name} label={name}
        artwork={<Study index={reader ? index ? 3 : 1 : index} />}
        description={area === "home" ? starterInfo[index] : undefined}
        onClick={() => select(index)}
      />)}</div>
    {active && <Button variant="text" onClick={reset}>Use standard layout</Button>}
  </div>;
}

const glyphs = {
  slot: SquareDashed, component: Component,
  tabs: PanelsTopLeft, gallery: GalleryHorizontal, accordion: ListCollapse, navigation: Menu,
  stack: Layers, grid: Columns2, text: Text, link: Link2, image: Image, rule: Minus, topics: List, feed: Newspaper,
  collection: List, opening: Heading, body: Text, tools: Layers, related: List, comments: MessageCircle, newsletter: Mail,
};
const names: Record<StudioKind, string> = {
  slot: "Slot", component: "Component",
  tabs: "Tabs", accordion: "Accordion", gallery: "Gallery", navigation: "Navigation",
  stack: "Stack", grid: "Columns", text: "Text", link: "Link", image: "Image", rule: "Divider", topics: "Topics",
  collection: "Collection", opening: "Opening", body: "Reading area", tools: "Reader tools", related: "Related posts",
  comments: "Discussion", newsletter: "Signup", feed: "Post feed",
};
function blockLabel(node: StudioNode) {
  if (node.component) return node.component;
  if (node.slot) return node.slot;
  if (node.label) return node.label;
  if (typeof node.text === "string") return node.text;
  if (node.kind === "grid") return node.columns?.wide.map(track => track.slice(0, -2)).join(" ∶ ");
  const id = node.id.replaceAll("-", " ");
  if (id === node.kind || id === names[node.kind].toLowerCase() || node.kind === "stack") return "";
  return id.charAt(0).toUpperCase() + id.slice(1);
}
function Outline({ rows, select }: { rows: ReturnType<typeof flatten>; select: Selection["select"] }) {
  return <div className="studio-tree">
    <h3>Outline</h3>
    {rows.map(({ node, depth }) => {
      const Icon = glyphs[node.kind];
      const label = blockLabel(node);
      return <Button variant="text" key={node.id} data-block={node.id} onClick={() => select(node.id)} style={{ paddingInlineStart: 4 + depth * 15 }}>
        <Icon size={16}/><span>{names[node.kind]}</span>
        <small title={node.id}>{label}</small>
        <ChevronRight size={13} />
      </Button>;
    })}
  </div>;
}

type TreeProps = Omit<Props, "setArea"> & { open: (area: LayoutArea) => void; root: StudioNode; studio: Studio; save: (next?: Studio) => void };
function availableBlocks(area: LayoutArea, root: StudioNode, node: StudioNode) {
  const rows = flatten(root);
  if (node.kind === "navigation") return ["link", "component"] as const;
  if (node.kind === "gallery") return ["image", "component"] as const;
  const inside = rows.some(row => interactiveKinds.some(kind => row.node.kind === kind) && flatten(row.node).some(child => child.node === node));
  return allowedKinds[layoutScope(area)].filter(kind => repeatable(kind) || (!inside && !rows.some(entry => entry.node.kind === kind)));
}
function AddBlock({ area, root, node, studio, insert }: Pick<TreeProps, "area" | "root" | "studio"> & {
  node: StudioNode; insert: (kind: string) => void;
}) {
  if (!node.children || node.kind === "slot") return null;
  const options = availableBlocks(area,root,node).filter(key => key !== "component");
  const definitions = Object.keys(studio.components ?? {}).filter(key => key !== componentName(area));
  return <label>Add block<Select value="" onChange={e => insert(e.target.value)}>
    <option value="" disabled>Choose a block…</option>
    {options.map(key => <option value={key} key={key}>{names[key]}</option>)}
    {!!definitions.length && <optgroup label="Components">{definitions.map(key =>
      <option value={"component:" + key} key={key}>{key}</option>
    )}</optgroup>}
  </Select></label>;
}

function BlockTree({ root, area, studio, save, state, selectedId, select, open }: TreeProps) {
  const rows = flatten(root);
  const { node, parent } = rows.find(row => row.node.id === selectedId) ?? rows[0];
  const update = (fn: (item: StudioNode, next: StudioNode) => void) => {
    const next = structuredClone(root);
    const selected = flatten(next).find(entry => entry.node.id === node.id)!;
    fn(selected.node, next);
    for (const { node: block } of flatten(next)) {
      if (block.initial !== undefined && block.initial >= (block.children?.length ?? 0)) delete block.initial;
    }
    save(replaceRoot(studio, area, next));
  };
  const change = (patch: Partial<StudioNode>) => update(item => {
    Object.assign(item, patch);
    for (const key of Object.keys(item) as (keyof StudioNode)[]) if (item[key] === undefined) delete item[key];
  });
  const insert = (kind: string) => update(item => {
    const block = kind.startsWith("component:")
      ? freshIds({ kind: "component", component: kind.slice(10), id: kind.slice(10) }, studio)
      : newBlock(kind as StudioKind, studio);
    item.children!.push(block);
    select(block.id);
  });
  const valid = studioSchema.safeParse(studio);
  return <>
    {!valid.success && <p role="alert" className="error-box">{valid.error.issues[0].path.join(".")} · {valid.error.issues[0].message}</p>}
    {selectedId ? <div className="studio-block" key={node.id}>
      <div className="studio-row"><h3>{names[node.kind]}</h3><small>{node.id}</small></div>
      {parent && parent.kind !== "component" && <BlockActions node={node} parent={parent} root={root} studio={studio} update={update} select={select} />}
      <AddBlock area={area} root={root} node={node} studio={studio} insert={insert} />
      <ComponentFields node={node} studio={studio} change={change} open={open} select={select}/>
      {node.kind !== "slot" && <>
        <BlockFields node={node} studio={studio} change={change} posts={state.previewContent.posts} />
        {!area.startsWith("card:") && <QueryField studio={studio} node={node} change={change} />}
        <StyleFields node={node} theme={state.local} studio={studio} change={change} save={save} />
        <ExtractComponent node={node} area={area} studio={studio} save={save} open={open} />
      </>}
    </div> : <Outline rows={rows} select={select} />}
  </>;
}
const repeatable = (kind: StudioKind) => [...buildingBlocks, "collection","slot"].includes(kind);
type Actions = Pick<TreeProps, "root" | "studio"> & { node: StudioNode; parent: StudioNode; update: (fn: (item: StudioNode, next: StudioNode) => void) => void; select: (id: string) => void };
function BlockActions({ node, parent, root, update, select, studio }: Actions) {
  const index = parent.children!.indexOf(node);
  const nested = flatten(node);
  const containers = flatten(root).filter(entry => entry.node.children && entry.node.kind !== "slot" && !nested.some(row => row.node === entry.node));
  const allowDelete = !nested.some(row => ["body", "opening"].includes(row.node.kind));
  const move = (dest?: string, at?: number, duplicate = false) => update((item, next) => {
    const rows = flatten(next);
    const from = rows.find(entry => entry.node.id === parent.id)!.node.children!;
    const copy = duplicate ? freshIds(structuredClone(item), studio) : from.splice(index, 1)[0];
    if (!from.length && parent.kind === "slot") delete rows.find(row => row.node.id === parent.id)!.node.children;
    if (!dest) return select(parent.id);
    const into = rows.find(entry => entry.node.id === dest)!.node.children!;
    into.splice(at ?? into.length, 0, copy);
    select(copy.id);
  });
  return <>
    <div className="studio-buttons">
      <IconButton label="Move up" disabled={index === 0} onClick={() => move(parent.id, index - 1)}><ArrowUp size={15} /></IconButton>
      <IconButton label="Move down" disabled={index === parent.children!.length - 1} onClick={() => move(parent.id, index + 1)}><ArrowDown size={15} /></IconButton>
      <IconButton label="Duplicate block" disabled={parent.kind === "slot" || nested.some(entry => !repeatable(entry.node.kind))} onClick={() => move(parent.id, index + 1, true)}><Copy size={15} /></IconButton>
      <IconButton label="Remove block" disabled={!allowDelete} onClick={() => move()}><Trash2 size={15} /></IconButton>
    </div>
    {containers.length > 1 && <SelectField label="Move into" value={parent.id}
      options={containers.map(entry => entry.node.id)} onChange={id => move(id)} />}
  </>;
}
