import type { Studio, StudioNode, StudioProp } from "./design-studio";
import { allowedLiteral } from "./studio-dynamic";
import { parseDesignConfig } from "./design-config";
import type { Theme } from "./types";

type Fields = Record<string, unknown>;
function object(value: unknown): value is Fields {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

// RFC 7396. Arrays are replaced as units, and clearing an override sends null.
function patch(before: Fields, after: Fields) {
  const edits: Fields = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const previous = before[key], current = after[key];
    if (object(previous) && object(current)) {
      const nested = patch(previous, current);
      if (Object.keys(nested).length) edits[key] = nested;
    } else if (JSON.stringify(previous) !== JSON.stringify(current)) edits[key] = current ?? null;
  }
  return edits;
}
export function designChanges(before: Theme, after: Theme) {
  return patch({ ...before }, { ...after });
}

function presentation(theme: Theme) {
  const { name, description, publicationType, comments: { enabled, visible, ...comments }, ...appearance } = theme;
  return { ...appearance, comments };
}
function withIdentity(design: Fields, live: Theme) {
  const { name, description, publicationType, comments: { enabled, visible } } = live;
  if (!object(design.comments)) throw new Error("The file is missing comment styles.");
  return { ...design, name, description, publicationType, comments: { ...design.comments, enabled, visible } };
}

// Never dereference a manifest entry, remote URL, preview token or arbitrary site path.
export function publicAssetPath(asset: string) {
  if (/^\/api\/public\/design-assets\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp4|webm)$/.test(asset)) return true;
  const match = /^\/api\/(public\/(?:covers|logos|videos|design-assets)|assets)\/([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(\.png)?$/.exec(asset);
  return !!match && (match[1] === "assets") === !!match[3];
}

// Match the server visitor. Only image bindings turn arbitrary field names
// into media references, including card arguments that bind to post fields.
function dynamicAssets(studio: Studio, collect: (item: unknown) => void) {
  const fields = new Set<string>();
  function source(item: StudioNode["src"]) {
    if (typeof item === "object" && item.bind.startsWith("meta.")) fields.add(item.bind.slice(5));
  }
  function argumentsFor(values?: StudioNode["props"], defs?: Record<string, StudioProp | StudioProp["type"]>) {
    for (const [name, arg] of Object.entries(values ?? {})) {
      const def = defs?.[name];
      if ((typeof def === "string" ? def : def?.type) !== "image") continue;
      source(arg);
      collect(arg);
    }
  }
  function visit(node?: StudioNode) {
    if (!node) return;
    source(node.src);
    argumentsFor(node.params, studio.parameters?.[node.card ?? ""]);
    argumentsFor(node.props, studio.components?.[node.component ?? ""]?.props);
    node.children?.forEach(visit);
    Object.values(node.slots ?? {}).forEach(visit);
  }
  function components() {
    for (const definition of Object.values(studio.components ?? {})) {
      visit(definition.root);
      for (const prop of Object.values(definition.props ?? {})) if (prop.type === "image") collect(prop.default);
    }
  }
  components();
  [studio.home, studio.article, studio.guide, studio.header, studio.footer].forEach(visit);
  for (const map of [studio.cards, studio.pages, studio.overrides]) Object.values(map ?? {}).forEach(visit);
  for (const row of Object.values(studio.metadata ?? {})) {
    for (const [key, ref] of Object.entries(row)) if (fields.has(key) && allowedLiteral(ref, "image")) collect(ref);
  }
}

function dataField(value: object, key: string) {
  if (!object(value)) return false;
  if (key === "props") return value.kind === "component" || object(value.root);
  if (key === "params") return value.kind === "collection";
  return (key === "metadata" || key === "parameters") && value.version === 1;
}
export function designAssets(theme: Theme) {
  const assets = new Set<string>();
  function collect(value: unknown) {
    if (typeof value === "string" && /^(https?:\/\/|\/api\/(?:assets|public)\/)/.test(value)) assets.add(value);
    if (object(value)) collect(value.fallback);
  }
  function walk(value: unknown) {
    if (!object(value) && !Array.isArray(value)) return;
    for (const [key, item] of Object.entries(value)) {
      if (dataField(value, key)) continue;
      if (["logo", "artworkImage", "artworkVideo", "image", "video", "src", "fontAsset", "backgroundImage"].includes(key)) collect(item);
      walk(item);
    }
  }
  if (theme.studio) dynamicAssets(theme.studio, collect);
  walk(presentation(theme));
  return [...assets].sort();
}

export function portableDesign(theme: Theme) {
  return { format: "margin-design", version: 1, design: presentation(theme), assets: designAssets(theme) };
}

export function importDesign(text: string, live: Theme) {
  const value: unknown = JSON.parse(text);
  if (!object(value)) throw new Error("Choose a Margin design file.");
  let source = text;
  if ("format" in value || "version" in value) {
    if (value.format !== "margin-design" || value.version !== 1 || !object(value.design)) {
      throw new Error("Unsupported design version. Keep the original file to open it in a compatible version of Margin.");
    }
    source = JSON.stringify(withIdentity(value.design, live));
  }
  // Older grouped exports and plain settings include identity. Never import it.
  const parsed = parseDesignConfig(source);
  if (!parsed.theme) throw new Error(parsed.error);
  const design = withIdentity(presentation(parsed.theme), live) as Theme;
  return { design, changes: designChanges(live, design), assets: designAssets(design) };
}
