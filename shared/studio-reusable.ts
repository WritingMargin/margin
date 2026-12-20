import type { Studio, StudioComponent, StudioComponentValue, StudioNode, StudioProp } from "./design-studio";
import { allowedLiteral, validArgument } from "./studio-dynamic";

type Kind = StudioProp["type"];
type Value = StudioComponentValue;
type Path = (string | number)[];
type Issue = (path: Path, message: string) => void;
type Scope = {
  prefix: string;
  props?: Record<string, StudioProp>;
  values?: Record<string, Value | undefined>;
  slots?: Record<string, StudioNode>;
  used?: Set<string>;
  parent?: Scope;
  card?: Record<string, Kind>;
  trail: string[];
  example?: boolean;
};
const fields = { text: "text", href: "link", src: "image", alt: "text" } as const;
const instanceFields = new Set(["id", "kind", "component", "props", "slots", "css", "style", "query", "empty", "label", "parts", "hiddenParts", "when", "variants"]);
const slotFields = new Set(["id", "kind", "slot", "children"]);
const examples = { text: "Example", image: "https://example.org/x.jpg", link: "/" };

class InvalidComponent extends Error {}
function invalid(message: string): never { throw new InvalidComponent(message); }
function entry<T>(map: Record<string, T> | undefined, name: string) {
  return map && Object.hasOwn(map, name) ? map[name] : undefined;
}

function walk(node: StudioNode, visit: (node: StudioNode) => void) {
  visit(node);
  node.children?.forEach(child => walk(child, visit));
  for (const child of Object.values(node.slots ?? {})) walk(child, visit);
}

export function componentSlots(definition: StudioComponent): string[] {
  const names: string[] = [];
  walk(definition.root, node => { if (node.kind === "slot" && node.slot) names.push(node.slot); });
  return names;
}

function validateDefinition(definition: StudioComponent) {
  const slots = componentSlots(definition);
  if (slots.length > 12 || new Set(slots).size !== slots.length) invalid("Declare up to 12 distinct slots.");
  if (Object.keys(definition.props ?? {}).length > 12) invalid("Use up to 12 props per component.");
  for (const prop of Object.values(definition.props ?? {})) {
    if (prop.default !== undefined && !allowedLiteral(prop.default, prop.type)) invalid("Use a default matching the prop type.");
  }
  const ids = new Set<string>();
  walk(definition.root, node => {
    if (ids.has(node.id)) invalid("Use a distinct local ID for each block in this component.");
    ids.add(node.id);
  });
}

// Only resolved IDs enter the public tree. The suffix uses the same FNV-1a
// calculation as the renderer for scoped IDs longer than the selector limit.
export function scoped(prefix: string, local: string) {
  if (!prefix) return local;
  const id = prefix + "--" + local;
  if (id.length <= 64) return id;
  let hash = 2166136261;
  for (const char of id) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return id.slice(0, 54) + "--" + (hash >>> 0).toString(16).padStart(8, "0");
}

function substitute(expression: Value, kind: Kind, scope: Scope): Value | undefined {
  if (typeof expression === "string" || !expression.bind.startsWith("prop.")) return expression;
  const name = expression.bind.slice(5);
  if (entry(scope.props, name)?.type !== kind) invalid("Choose a declared prop of the correct type.");
  const test = { ...expression, bind: "meta." + name };
  if (!validArgument(test, kind)) invalid("Use a binding matching the prop type.");
  const value = entry(scope.values, name) || expression.fallback;
  if (!value) return;
  return decorate(value, expression);
}

function decorate(value: Value, expression: Exclude<Value, string>): Value {
  if (typeof value !== "string") {
    const result = { ...value };
    if (result.fallback === undefined && expression.fallback !== undefined) result.fallback = expression.fallback;
    if (expression.prefix !== undefined) result.prefix = expression.prefix + (value.prefix ?? "");
    if (expression.suffix !== undefined) result.suffix = (value.suffix ?? "") + expression.suffix;
    return result;
  }
  const { prefix = "", suffix = "" } = expression;
  return prefix + value + suffix;
}

function argument(value: Value, kind: Kind, scope: Scope) {
  const input = substitute(value, kind, scope);
  if (input === undefined) return;
  return checkedArgument(input, kind, scope);
}
function checkedArgument(value: Value, kind: Kind, scope: Scope) {
  if (typeof value !== "string" && value.bind.startsWith("param.")) {
    const key = value.bind.slice(6);
    if (entry(scope.card, key) !== kind) invalid("Choose a card parameter of the correct type.");
    if (!validArgument({ ...value, bind: "meta." + key }, kind)) invalid("Use a valid card parameter.");
    return value;
  }
  if (!validArgument(value, kind)) invalid("Choose a prop value matching the declared type.");
  return value;
}

function componentScope(node: StudioNode, definition: StudioComponent, parent: Scope): Scope {
  const { props = {} } = definition;
  const names = componentSlots(definition);
  if (Object.keys(node.slots ?? {}).some(name => !names.includes(name))) invalid("Unknown slot.");
  if (Object.keys(node.props ?? {}).some(name => !Object.hasOwn(props, name))) invalid("Unknown prop.");
  const values = Object.entries(props).map(([name, prop]) => {
    const arg = entry(node.props, name);
    const value = (arg === undefined ? undefined : argument(arg, prop.type, parent)) ?? prop.default;
    if (prop.required && !value) invalid("Supply the required prop " + name + ".");
    return [name, value];
  });
  return {
    prefix: node.id, trail: [...parent.trail, node.component!], parent,
    props, card: parent.card, slots: node.slots, used: new Set(), values: Object.fromEntries(values),
  };
}

function resolveFields(node: StudioNode, scope: Scope) {
  for (const key of Object.keys(fields) as (keyof typeof fields)[]) {
    const value = node[key];
    if (typeof value !== "object" || !value.bind.startsWith("prop.")) continue;
    const resolved = substitute(value, fields[key], scope);
    if (resolved === undefined) {
      if (key !== "alt") return false;
      node.alt = "";
      continue;
    }
    if (!validResolvedField(resolved, key)) invalid("Use a valid component field.");
    node[key] = resolved;
  }
  return true;
}

function validResolvedField(value: Value, key: keyof typeof fields) {
  const limit = key === "alt" ? 500 : fields[key] === "text" ? 2000 : 2048;
  if (typeof value === "string") return value.length <= limit;
  const { fallback = "", prefix = "", suffix = "" } = value;
  return fallback.length <= limit && prefix.length <= 100 && suffix.length <= 100;
}

function resolvedParams(node: StudioNode, scope: Scope, design: Studio) {
  const parameters = entry(design.parameters, node.card ?? "");
  const result: Record<string, Value> = {};
  for (const [key, raw] of Object.entries(node.params ?? {})) {
    const kind = entry(parameters, key);
    if (!kind) invalid("Choose a declared card parameter.");
    const resolved = substitute(raw, kind, scope);
    if (resolved !== undefined) result[key] = resolved;
  }
  return result;
}

function exampleSlot(id: string, parentKind?: string): StudioNode {
  if (parentKind === "navigation") return { kind: "link", id, href: "/", text: "Example" };
  if (parentKind === "gallery") return { kind: "image", id, src: examples.image };
  return { kind: "text", id, text: examples.text };
}

function applyOverrides(root: StudioNode, node: StudioNode) {
  const { component, kind, props, slots, ...overrides } = node;
  const merged = { ...root, ...overrides };
  if (node.css && root.css) {
    merged.css = { ...root.css, ...node.css };
    for (const state of ["compact", "tablet", "wide", "hover", "focus", "dark", "print"] as const) {
      if (node.css[state] && root.css[state]) merged.css[state] = { ...root.css[state], ...node.css[state] };
    }
  }
  return merged;
}

// Match the server's lowering for validation only. Editors and theme files
// always retain the exact authored definitions, instances and slot contents.
function expander(design: Studio) {
  let expanded = 0;
  let visits = 0;
  function component(node: StudioNode, scope: Scope) {
    if (!node.component || Object.keys(node).some(key => !instanceFields.has(key))) invalid("Use a component name, props, slots and presentation fields.");
    const definition = entry(design.components, node.component);
    if (!definition) invalid("Unknown component.");
    if (scope.trail.includes(node.component)) invalid("Components cannot reference themselves, even indirectly.");
    if (scope.trail.length >= 8) invalid("Nest up to eight components.");
    const childScope = componentScope(node, definition, scope);
    const root = visit(definition.root, childScope, true);
    if (!root) invalid("Provide a value for the component root.");
    if (childScope.used!.size !== Object.keys(node.slots ?? {}).length) invalid("A slot fill cannot hide another supplied slot.");
    return applyOverrides(root, node);
  }
  function validateSlot(node: StudioNode, scope: Scope, parentKind?: string) {
    if (!scope.props || !parentKind || !node.slot) invalid("Put named slots inside a component.");
    if (Object.keys(node).some(key => !slotFields.has(key)) || (node.children?.length ?? 0) > 1) invalid("Use a named slot with at most one fallback.");
    return node.slot;
  }
  function slot(node: StudioNode, scope: Scope, parentKind?: string) {
    const name = validateSlot(node, scope, parentKind);
    const fill = entry(scope.slots, name);
    if (fill) scope.used?.add(name);
    const contents = fill ?? node.children?.[0];
    if (!contents) return scope.example ? exampleSlot(node.id, parentKind) : undefined;
    const origin = fill ? scope.parent! : scope;
    return visit(contents, { ...origin, prefix: node.id }, false, parentKind);
  }
  function children(items: StudioNode[], scope: Scope, kind: string) {
    const resolved = items.flatMap(child => visit(child, scope, false, kind) ?? []);
    if (!resolved.length) invalid("Keep at least one child after filling slots and props.");
    return resolved;
  }
  function visit(item: StudioNode, scope: Scope, root = false, parentKind?: string): StudioNode | undefined {
    if (++visits > 2048) invalid("Reduce nested component expansion.");
    const id = root ? scope.prefix : scoped(scope.prefix, item.id);
    const node = { ...item, id };
    if (node.kind === "component") return component(node, scope);
    if (node.kind === "slot") return slot(node, scope, parentKind);
    if (!resolveFields(node, scope)) return;
    if (node.params) node.params = resolvedParams(node, scope, design);
    if (++expanded > 160) invalid("Use up to 160 expanded blocks.");
    if (item.children) node.children = children(item.children, scope, item.kind);
    return node;
  }
  return (node: StudioNode, definitionName?: string, card?: string) => {
    const example = entry(design.components, definitionName ?? "");
    const scope = example && definitionName
      ? sampleScope(definitionName, example)
      : { prefix: "", trail: [], card: entry(design.parameters, card ?? "") };
    const result = visit(node, scope, !!example);
    if (!result) invalid("A layout needs a visible root.");
    return result;
  };
}

function sampleScope(name: string, definition: StudioComponent): Scope {
  const values = Object.entries(definition.props ?? {}).map(([key, prop]) => [key, examples[prop.type]]);
  return { prefix: "sample", trail: [name], props: definition.props ?? {}, values: Object.fromEntries(values), example: true };
}

export function expandStudio(source: Studio, issue: Issue) {
  const { components = {}, ...design } = source;
  const templates: Record<string, StudioNode> = {};
  let path: Path = ["components"];
  try {
    if (Object.keys(components).length > 24) invalid("Use up to 24 components.");
    for (const [name, definition] of Object.entries(components)) {
      path = ["components", name];
      validateDefinition(definition);
      templates[name] = expander(source)(definition.root, name);
    }
    const expand = expander(source);
    for (const key of ["header", "footer", "home", "guide", "article"] as const) {
      path = [key];
      if (source[key]) design[key] = expand(source[key]);
    }
    for (const group of ["cards", "pages", "overrides"] as const) {
      if (!source[group]) continue;
      design[group] = Object.fromEntries(Object.entries(source[group]).map(([name, root]) => {
        path = [group, name];
        return [name, expand(root, undefined, group === "cards" ? name : undefined)];
      }));
    }
    return { design, templates };
  } catch (error) {
    if (!(error instanceof InvalidComponent)) throw error;
    issue(path, error.message);
  }
}
