import { useState } from "react";
import { componentSlots, type Studio, type StudioNode, type StudioProp, type StudioQuery } from "../../shared/design-studio";
import type { Post } from "../../shared/types";
import Accordion from "../Accordion";
import { Button } from "../components/Button";
import { Toggle } from "./controls";
import DesignAssetField from "./DesignAssetField";
import SelectField from "./SelectField";
import { AddField, dynamicSources } from "./StudioDynamicFields";
import { BoundValue, SourceFields } from "./StudioCollectionFields";
import { allBlocks, componentName, flatten, freshIds, newBlock, replaceRoot, rootFor, setComponent, type LayoutArea } from "./layout-model";

type Library = { studio: Studio; save: (studio: Studio) => void };
type Edit = { area: LayoutArea; open: (area: LayoutArea) => void };
type Fields = { studio: Studio; node: StudioNode; change: (patch: Partial<StudioNode>) => void };
type Queries = Library & { posts: Post[] };

function updated<T>(source: Record<string, T> | undefined, key: string, value?: T) {
  const next = { ...source };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return Object.keys(next).length ? next : undefined;
}

export function QueryLibrary({ studio, save, posts }: Queries) {
  const names = Object.keys(studio.queries ?? {});
  const [current, select] = useState("");
  const name = names.includes(current) ? current : names[0];
  const source = studio.queries?.[name];
  const uses = allBlocks(studio).filter(node => node.query === name);
  const set = (key: string, query?: StudioQuery) => {
    const queries = updated(studio.queries, key, query);
    const next = { ...studio, queries };
    if (!queries) delete next.queries;
    save(next);
    select(key);
  };
  return <Accordion title="Post queries">
    <p className="muted">Keep a selection of published posts in sync across blocks and pages.</p>
    {source && <>
      <SelectField label="Edit query" value={name} options={names} onChange={select} />
      <SourceFields studio={studio} posts={posts} source={source} groups={uses.every(node => node.kind === "collection")} set={q => set(name, q)} />
      {uses.length ? <small>Used by {uses.map(node => node.id).join(", ")}</small> :
        <Button variant="text" onClick={() => set(name)}>Delete query</Button>}
    </>}
    {names.length < 16 && <AddField label="Query" fields={names} add={key => set(key, { limit: 3 })} />}
  </Accordion>;
}

const repeatable = new Set(["stack","grid","text","link","image","rule","topics","component","tabs","accordion","navigation","gallery","collection"]);
export function QueryField({ studio, node, change }: Fields) {
  const collection = node.kind === "collection";
  const names = Object.keys(studio.queries ?? {}).filter(name => {
    const spec = studio.queries![name];
    return collection || !(spec.groupBy || spec.paginate);
  });
  if (!repeatable.has(node.kind) || !names.length) return null;
  function choose(key: string) {
    if (!collection) return change({ query: key || undefined, empty: key ? node.empty : undefined });
    const source = node.query ? studio.queries?.[node.query] : node.source;
    change({ query: key || undefined, source: key ? undefined : source ?? { limit: 3 } });
  }
  return <Accordion title="Post query">
    <SelectField label="Use posts from" value={node.query ?? ""} options={["", ...names]}
      format={key => key || (collection ? "Own filters" : "Current context")} onChange={choose} />
    {!collection && node.query && <>
      <p className="muted">Each result supplies its own post fields. Galleries, menus, tabs and accordions repeat their items.</p>
      <label>Empty message<input maxLength={500} placeholder="Hide when empty" value={node.empty ?? ""} onChange={e => change({empty:e.target.value || undefined})}/></label>
    </>}
  </Accordion>;
}

function PropEditor({ name, value, change, used }: { name: string; value: StudioProp; used: boolean; change: (prop?: StudioProp) => void }) {
  const update = (fallback?: string) => change({ ...value, default: fallback || undefined });
  return <div className="studio-block">
    <SelectField label={name + " type"} options={["text","image","link"]} value={value.type}
      format={type => ({ text:"Text", image:"Image", link:"Link" })[type]} onChange={type => change({type})}/>
    <label>{name} default<input value={value.default ?? ""} onChange={e => update(e.target.value)} /></label>
    {value.type === "image" && <DesignAssetField label="Choose default" kind="image" value={value.default} onChange={update} />}
    <Toggle label="Required" value={!!value.required} onChange={required => change({...value,required})} />
    {!used && <Button variant="text" onClick={() => change()}>Delete input</Button>}
  </div>;
}

function Definition({ studio, save, name, remove }: Library & { name: string; remove: () => void }) {
  const definition = studio.components![name];
  const [picked, select] = useState("");
  const keys = Object.keys(definition.props ?? {});
  const key = keys.includes(picked) ? picked : keys[0];
  const instances = allBlocks(studio).filter(node => node.component === name);
  const used = instances.some(node => Object.hasOwn(node.props ?? {}, key)) || JSON.stringify(definition.root).includes('"bind":"prop.' + key + '"');
  const update = (field: string, prop?: StudioProp) => {
    save(setComponent(studio,name,{...definition,props:updated(definition.props,field,prop)}));
    select(field);
  };
  return <Accordion title="Component inputs">
    <p className="muted">Choose an input as the source for a block. Add a slot to the outline for replaceable content.</p>
    {key && <>
      <SelectField label="Edit input" options={keys} value={key} onChange={select} />
      <PropEditor name={key} value={definition.props![key]} change={prop => update(key,prop)} used={used} />
    </>}
    {keys.length < 12 && <AddField fields={keys} label="Input" add={field => update(field,{type:"text"})}/>}
    {instances.length ? <p>Used by {instances.map(item => item.id).join(", ")}</p> :
      <Button variant="text" onClick={remove}>Delete component</Button>}
  </Accordion>;
}

export function ComponentLibrary({ studio, save, open, area, remove }: Library & Edit & { remove: () => void }) {
  const current = componentName(area);
  if (current && studio.components?.[current]) return <Definition key={current} name={current} studio={studio} save={save} remove={remove} />;
  const names = Object.keys(studio.components ?? {});
  const create = (name: string) => {
    const root = freshIds({kind:"stack",id:"group",children:[
      {kind:"text",id:"heading",as:"h2",text:{bind:"prop.heading"}},
      {kind:"slot",id:"content",slot:"content",children:[{kind:"text",id:"description",text:"Add your text here."}]},
    ]},studio);
    save(setComponent(studio,name,{root,props:{heading:{type:"text",default:"New heading"}}}));
    open(`component:${name}`);
  };
  return <Accordion title="Components">
    <p className="muted">Edit a component once to update every place it appears. Use Add block inside a layout to place it.</p>
    {names.map(name => <Button variant="text" key={name} onClick={() => open(`component:${name}`)}>Edit {name}</Button>)}
    {names.length < 24 && <AddField fields={names} label="Component" add={create}/>}
  </Accordion>;
}

export function ExtractComponent({ studio, area, node, save, open }: Library & Edit & {node: StudioNode}) {
  const names = Object.keys(studio.components ?? {});
  if (names.length >= 24 || area.startsWith("card:") || componentName(area) || node.kind === "component") return null;
  const make = (name: string) => {
    const root = structuredClone(rootFor(studio,area)!);
    const original = flatten(root).find(entry => entry.node.id === node.id)!.node;
    for (const key of Object.keys(original)) Reflect.deleteProperty(original,key);
    Object.assign(original,{kind:"component",component:name,id:node.id});
    const next = replaceRoot(studio,area,root)!;
    save(setComponent(next,name,{root:node}));
    open(`component:${name}`);
  };
  return <Accordion title="Make reusable">
    <p>Turn this block and its contents into a shared component.</p>
    <AddField fields={names} label="Component" add={make} />
  </Accordion>;
}

function SlotEditor({ field, node, studio, change, select }: Fields & { field: string; select: (id: string) => void }) {
  const fill = node.slots?.[field];
  function replace(kind: string) {
    const item = kind ? newBlock(kind as StudioNode["kind"], studio) : undefined;
    change({ slots: updated(node.slots, field, item) });
    if (item) select(item.id);
  }
  return <div className="studio-block">
    {fill ? <div className="studio-row">
      <Button variant="text" onClick={() => select(fill.id)}>Edit {field}</Button>
      <Button variant="text" onClick={() => replace("")}>Use default</Button>
    </div> : <SelectField label={field + " slot"} value="" options={["","stack","grid","text","image","link","rule","gallery","tabs","accordion","navigation"]}
      format={key => key || "Use default"} onChange={replace} />}
  </div>;
}

function SlotFallback({node, change, studio, select}: Fields & {select: (id:string)=>void}) {
  const fallback = node.children?.[0];
  return <>
    <label>Slot name<input maxLength={64} value={node.slot ?? ""} onChange={e => change({slot:e.target.value})}/></label>
    {fallback ? <Button variant="text" onClick={() => select(fallback.id)}>Edit default block</Button>
      : <Button variant="text" onClick={() => change({children:[newBlock("stack",studio)]})}>Add default block</Button>}
  </>;
}

export function ComponentFields({ node, studio, change, open, select }: Fields & Pick<Edit,"open"> & {select: (id:string)=>void}) {
  if (node.kind === "slot") return <SlotFallback node={node} studio={studio} change={change} select={select}/>;
  const name = node.component;
  const spec = name && studio.components?.[name];
  if (!spec) return null;
  return <>
    <Button variant="text" onClick={() => open(`component:${name}`)}>Edit {name}</Button>
    {Object.entries(spec.props ?? {}).map(([field,prop]) =>
      <BoundValue key={field} type={prop.type} name={field} value={node.props?.[field]}
        placeholder={prop.default ?? (prop.required ? "Required" : "Use component default")}
        fields={dynamicSources(studio,node,({link:"href",text:"text",image:"src"} as const)[prop.type])}
        update={value => change({props:updated(node.props,field,value)})} />)}
    {componentSlots(spec).map(field => <SlotEditor key={field} field={field} node={node} studio={studio} change={change} select={select} />)}
  </>;
}
