import { z } from "zod";
import { interactiveFields, interactiveIssue, interactiveKinds } from "./studio-interactive";
import { checkQueries, queryIssue, interactiveCapacity } from "./studio-queries";
import { expandStudio } from "./studio-reusable";
export { componentSlots } from "./studio-reusable";
import { argument, componentProp, checkDynamicTree, dynamicDocumentFields, dynamicNodeFields, dynamicSourceFields, dynamicBinding, checkStudioDynamic } from "./studio-dynamic";
import { studioGroups, partsIssue, studioParts, studioReader } from "./studio-components";
export { studioParts };
import { style, studioStyleFields, checkStudioStyles, checkTemplateStyles } from "./studio-styles";
export { style, type StudioStyle, type StyleValues } from "./studio-styles";
import { imageVariables, linkVariables, safeTemplateURL, textVariables } from "./template-sections";

const id = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/, "Use a lowercase letter followed by letters, digits or hyphens.");
const pixels = (max: number, min = 0) => z.number().int().min(min).max(max);


export const studioText = [...textVariables, "content.date", "content.topics", "content.slug", "content.type", "content.featured", "content.updated"] as const;
const url = (image: boolean) => z.string().max(2048).refine(value => safeTemplateURL(value, image), "Choose a public URL or an allowed site path.");
const tracks = z.array(z.string().regex(/^[1-9]fr$/)).min(1).max(4);
const slug = z.string().max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const choices = z.array(slug).min(1).max(12).refine(items => new Set(items).size === items.length, "Select unique posts.");
const source = z.strictObject({
  ...dynamicSourceFields,
  limit: pixels(12, 1), tag: z.string().trim().min(1).max(50).optional(), featured: z.boolean().optional(),
  slugs: choices.optional(), exclude: choices.optional(), contentType: z.enum(["article", "guide"]).optional(),
  sort: z.enum(["newest", "oldest", "title", "updated"]).optional(), groupBy: z.enum(["year", "month", "topic"]).optional(),
  paginate: z.boolean().optional(), offset: pixels(1000).optional(),
  duplicates: z.enum(["allow", "skip"]).optional(),
});
const cardBlocks = ["component", "stack", "grid", "text", "link", "image", "rule", "topics"] as const;
export const buildingBlocks = [...cardBlocks, ...interactiveKinds] as const;
const readerBlocks = ["opening", "body", "tools", "related", "comments"] as const;
const kinds = [...buildingBlocks, ...readerBlocks, "newsletter", "collection", "feed", "slot"] as const;
const nodeFields = z.strictObject({
  ...interactiveFields, ...dynamicNodeFields, groups: studioGroups.optional(),
  parts: z.partialRecord(z.enum(studioParts), id).optional(), hiddenParts: z.array(z.enum(studioParts)).max(80).optional(),
  id, kind: z.enum(kinds), style: id.optional(), css: style.optional(),
  columns: z.strictObject({ wide: tracks, compact: tracks.optional() }).optional(),
  gap: z.union([pixels(120), z.enum(["space.small", "space.medium", "space.large"])]).optional(),
  text: dynamicBinding(studioText, z.string().max(2000), true).optional(), as: z.enum(["h1", "h2", "h3", "p", "span"]).optional(),
  href: dynamicBinding(linkVariables, url(false)).optional(), src: dynamicBinding(imageVariables, url(true)).optional(),
  alt: dynamicBinding(studioText, z.string().max(500), true).optional(), contents: z.enum(["top", "left", "right", "off"]).optional(),
  component: id.optional(), props: z.record(id, argument).optional(), slot: id.optional(),
  query: id.optional(), empty: z.string().max(500).optional(),
  source: source.optional(), linkCard: z.boolean().optional(), card: id.optional(), fallback: z.string().max(500).optional(),
});
export type StudioNode = z.infer<typeof nodeFields> & { children?: StudioNode[]; slots?: Record<string, StudioNode> };
const node: z.ZodType<StudioNode> = nodeFields.extend({
  slots: z.lazy(() => z.record(id, node)).optional(),
  children: z.lazy(() => z.array(node).min(1).max(32)).optional(),
});
export type StudioKind = StudioNode["kind"];
export const surfaces = ["home", "article", "guide", "header", "footer"] as const;
export type StudioSurface = typeof surfaces[number];
export const builtInCards = ["cover-story", "compact-link"];
const component = z.strictObject({ root: node, props: z.record(id, componentProp).optional() });
export type StudioComponent = z.infer<typeof component>;
export type StudioQuery = z.infer<typeof source>;
export type StudioProp = z.infer<typeof componentProp>;
export type StudioComponentValue = z.infer<typeof argument>;
const document = z.strictObject({
  components: z.record(id, component).optional(), queries: z.record(id, source).optional(),
  version: z.literal(1), ...studioStyleFields, ...dynamicDocumentFields, reader: studioReader.optional(), pages: z.record(slug, node).optional(),
  home: node.optional(), article: node.optional(), guide: node.optional(), header: node.optional(), footer: node.optional(),
  overrides: z.record(z.string().max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), node).optional(),
  cards: z.record(id, node).optional(), styles: z.record(id, style).optional(),
});
export type Studio = z.infer<typeof document>;

export const allowedKinds: Record<StudioSurface | "card" | "page" | "component", readonly StudioKind[]> = {
  home: [...buildingBlocks, "collection", "feed", "newsletter"], page: [...buildingBlocks, "collection", "newsletter"],
  article: [...buildingBlocks, ...readerBlocks, "newsletter"], guide: [...buildingBlocks, ...readerBlocks, "newsletter"],
  header: buildingBlocks, footer: [...buildingBlocks, "newsletter"], card: cardBlocks,
  component: kinds,
};
const required: Partial<Record<StudioSurface | "card" | "page" | "component", StudioKind[]>> = {
  article: ["opening", "body"], guide: ["opening", "body"],
};
const fieldsByKind: Partial<Record<StudioKind, string[]>> = {
  stack: ["children", "gap"], grid: ["children", "columns", "gap"], text: ["text", "as"], link: ["text", "href"],
  image: ["src", "alt"], body: ["contents"], opening: ["groups"], tools: ["groups"],
  tabs: ["children", "initial"], gallery: ["children", "initial"], navigation: ["children"], accordion: ["children", "initial"],
  collection: ["source", "card", "fallback", "linkCard", "params", "searchable", "filterable"],
};
const requiredFields: Partial<Record<StudioKind, (keyof StudioNode)[]>> = {
  stack: ["children"], grid: ["children", "columns"], text: ["text"], link: ["text", "href"], image: ["src"],
};
function nodeIssue(item: StudioNode, design: Studio) {
  const fields = ["id", "kind", "style", "css", "parts", "hiddenParts", "label", "when", "variants", "query", "empty", ...fieldsByKind[item.kind] ?? []];
  const extra = Object.keys(item).find(key => !fields.includes(key));
  if (extra) return `${item.kind} cannot use ${extra}.`;
  const missing = requiredFields[item.kind]?.find(key => item[key] === undefined || item[key] === "");
  if (missing) return `${item.kind} needs ${missing}.`;
  return componentIssue(item, design);
}
function componentIssue(item: StudioNode, design: Studio) {
  return queryIssue(item, design) ?? interactiveIssue(item, interactiveCapacity(item, design))
    ?? partsIssue(item, design.styles) ?? referenceIssue(item, design);
}
function referenceIssue(item: StudioNode, design: Studio) {
  const named = [item.style, ...Object.values(item.parts ?? {})];
  if (named.some(key => key && !Object.hasOwn(design.styles ?? {}, key))) return "Unknown shared style.";
  if (item.card && !builtInCards.includes(item.card) && !Object.hasOwn(design.cards ?? {}, item.card)) return "Unknown collection card.";
}
type Path = (string | number)[];
function hasNewsletter(item?: StudioNode): boolean {
  return item?.kind === "newsletter" || !!item?.children?.some(hasNewsletter);
}
function checkLibrary(design: Studio, issue: (path: Path, message: string) => void) {
  const overrides = Object.values(design.overrides ?? {});
  const pages = Object.values(design.pages ?? {});

  if (overrides.length > 10) issue(["overrides"], "Use up to 10 individual post layouts.");
  if (hasNewsletter(design.footer) && [design.home, design.article, design.guide, ...overrides, ...pages].some(hasNewsletter)) issue(["footer"], "Keep signup in the footer or on individual pages.");
  if (Object.keys(design.cards ?? {}).length > 16) issue(["cards"], "Use up to 16 cards.");
  if (Object.keys(design.styles ?? {}).length > 32) issue(["styles"], "Use up to 32 styles.");
}
function checkTemplateRegions(kinds: Set<StudioKind>, path: Path, issue: (path: Path, message: string) => void) {
  if (readerBlocks.some(kind => kinds.has(kind)) && (kinds.has("collection") || kinds.has("feed"))) {
    issue(path, "Keep reader regions and homepage lists in separate components.");
  }
}
const validatedStudio = document.superRefine((source, ctx) => {
  const issue = (path: Path, message: string) => ctx.addIssue({ code: "custom", path, message });
  const expanded = expandStudio(source, issue);
  if (!expanded) return;
  const { design, templates } = expanded;
  function checkTreeIds(root: StudioNode, scope: keyof typeof allowedKinds, path: Path, ids: Set<string>) {
    const seen = new Set<StudioKind>();
    function visit(item: StudioNode, location: Path, depth: number) {
      if (depth > 8) return issue(location, "Nest blocks up to eight levels deep.");
      if (ids.has(item.id)) issue([...location, "id"], "Use a unique block ID.");
      ids.add(item.id);
      if (!allowedKinds[scope].includes(item.kind)) issue(location, `${item.kind} isn't supported here.`);
      if (seen.has(item.kind) && ![...buildingBlocks, "collection"].includes(item.kind)) issue(location, `Keep just one ${item.kind}.`);
      seen.add(item.kind);
      const problem = nodeIssue(item, design);
      if (problem) issue(location, problem);
      item.children?.forEach((child, i) => visit(child, [...location, "children", i], depth + 1));
    }
    visit(root, path, 1);
    if (scope === "component") checkTemplateRegions(seen, path, issue);
    for (const kind of required[scope] ?? []) if (!seen.has(kind)) issue(path, `Keep one ${kind} block.`);
  }
  const ids = new Set<string>();
  const checkTree = (root: StudioNode, scope: keyof typeof allowedKinds, path: Path) => checkTreeIds(root, scope, path, ids);
  function checkOverrides() {
    if (Object.keys(design.pages ?? {}).length > 12) issue(["pages"], "Use up to 12 pages.");
    for (const [slug, root] of Object.entries(design.pages ?? {})) checkTree(root, "page", ["pages", slug]);
    for (const [slug, root] of Object.entries(design.overrides ?? {})) checkTree(root, "article", ["overrides", slug]);
  }
  for (const [name, root] of Object.entries(templates)) {
    const path = ["components", name, "root"];
    const names = new Set<string>();
    checkTreeIds(root, "component", path, names);
    checkDynamicTree(root, path, design, issue);
    checkTemplateStyles(design, root, (p, message) => issue([...path, ...p], message));
  }
  checkOverrides();
  for (const key of surfaces) if (design[key]) checkTree(design[key], key, [key]);
  for (const [name, root] of Object.entries(design.cards ?? {})) checkTree(root, "card", ["cards", name]);
  if (ids.size > 160) issue([], "Use up to 160 blocks.");
  checkQueries(design, templates, issue);
  checkLibrary(design, issue);
  checkStudioStyles(design, ids, issue);
  checkStudioDynamic(design, issue);
});

// Gate the recursive schema before decoding. A deeply nested import or a cyclic
// in-memory value must fail validation without exhausting the browser stack.
function bounded(value: unknown, depth = 0, ancestors = new Set<object>()): boolean {
  if (!value || typeof value !== "object") return true;
  if (depth > 24 || ancestors.has(value)) return false;
  ancestors.add(value);
  const valid = Object.values(value).every(child => bounded(child, depth + 1, ancestors));
  ancestors.delete(value);
  return valid;
}
export const studioSchema = z.preprocess((value, ctx) => {
  if (bounded(value)) return value;
  ctx.addIssue({ code: "custom", message: "Invalid layout nesting or cycle." });
  return z.NEVER;
}, validatedStudio);
