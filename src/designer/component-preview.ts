import type { Studio, StudioNode, StudioComponent } from "../../shared/design-studio";
import { scoped } from "../../shared/studio-reusable";
import { componentName, flatten, freshIds, rootFor, type LayoutArea } from "./layout-model";

function example(studio: Studio, name: string, definition: StudioComponent) {
  const props: NonNullable<StudioNode["props"]> = {};
  for (const [key, input] of Object.entries(definition.props ?? {})) {
    if (input.default) continue;
    props[key] = { text: key, image: {bind:"content.cover"}, link:"/" }[input.type];
  }
  return freshIds({id:"preview",kind:"component",component:name,props},studio);
}

export function readerComponent(studio: Studio | undefined, area: LayoutArea) {
  const root = studio?.components?.[componentName(area)]?.root;
  return !!root && flatten(root).some(({node}) => ["opening","body","related","tools","comments"].includes(node.kind));
}

// Preview a definition without persisting a new instance, including before it is placed.
export function componentPreview(studio: Studio, area: LayoutArea): Studio {
  const name = componentName(area);
  const definition = studio.components?.[name];
  if (!definition) return studio;
  const block = example(studio,name,definition);
  const next = {...studio};
  delete next.customCSS;
  if (!readerComponent(studio,area)) return {...next, home:block};
  const kinds = flatten(definition.root).map(item => item.node.kind);
  const children: StudioNode[] = [block];
  if (!kinds.includes("opening")) children.unshift({id:"sample-opening",kind:"opening"});
  if (!kinds.includes("body")) children.push({id:"sample-body",kind:"body"});
  const container = freshIds({id:"sample-page",kind:"stack",children},studio);
  return {...next, article:container};
}

// The rendered page contains scoped identifiers. Keep selection anchored to
// editable local IDs, including fills supplied by the parent layout.
export function canvasSelection(studio: Studio, area: LayoutArea) {
  const root = rootFor(studio,area);
  const result = new Map<string,string>();
  if (!root) return result;
  const definition = studio.components?.[componentName(area)];
  const prefix = definition ? example(studio,componentName(area),definition).id : "";
  function visit(node: StudioNode, parent: string, top=false) {
    const id = top && parent ? parent : scoped(parent,node.id);
    result.set(id,node.id);
    const childPrefix = node.kind === "slot" ? id : parent;
    node.children?.forEach(item => visit(item,childPrefix));
    if (node.component && node.slots) visitSlots(node.component,node.slots,id);
  }
  function visitSlots(name:string, slots: Record<string,StudioNode>, id:string) {
    const source = studio.components?.[name]?.root;
    if (!source) return;
    for (const {node} of flatten(source)) {
      const item = node.slot && slots[node.slot];
      if (item) visit(item,scoped(id,node.id));
    }
  }
  visit(root,prefix,true);
  return result;
}
