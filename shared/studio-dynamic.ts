import { z } from "zod";
import type { Studio, StudioNode } from "./design-studio";
import { imageVariables, linkVariables, safeTemplateURL, textVariables } from "./template-sections";

const name = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
const slug = z.string().max(180).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const dynamic = z.string().regex(/^(?:meta|param|prop)\.[a-z][a-z0-9-]{0,63}$/);
const kind = z.enum(["text", "link", "image"]);
const value = z.string().max(2048);
const affix = z.string().max(100).optional();
const expression = z.strictObject({ bind: z.string(), fallback: value.optional(), prefix: affix, suffix: affix });
export const argument = z.union([value, expression]);
export const componentProp = z.strictObject({
  type: kind, required: z.boolean().optional(), default: value.optional(),
});
const condition = z.strictObject({
  contentType: z.enum(["article", "guide"]).optional(), featured: z.boolean().optional(),
  tag: z.string().trim().min(1).max(50).optional(), field: name.optional(), equals: value.optional(), not: z.boolean().optional(),
}).refine(test => !!test.field || test.equals === undefined, "Select a field to compare.")
  .refine(test => !!test.field || !!test.tag || !!test.contentType || test.featured !== undefined, "Choose a condition.");

export const dynamicDocumentFields = {
  metadata: z.record(slug, z.record(name, value)).optional(),
  parameters: z.record(name, z.record(name, kind)).optional(),
};
export const dynamicSourceFields = { filter: z.strictObject({ field: name, equals: value.optional() }).optional() };
export const dynamicNodeFields = {
  when: condition.optional(), params: z.record(name, argument).optional(),
  variants: z.array(z.strictObject({ when: condition, style: name })).min(1).max(6).optional(),
};

export function dynamicBinding(variables: readonly string[], literal: z.ZodString, text = false) {
  const bind = z.union([z.enum(variables), dynamic]);
  const binding = z.strictObject({ bind, fallback: literal.optional(), prefix: affix, suffix: affix })
    .refine(value => text || (value.prefix === undefined && value.suffix === undefined), "Only text fields can use a prefix or suffix.");
  return z.union([literal, binding]);
}

const publicLink = /^\/(?:post\/[a-z0-9]+(?:-[a-z0-9]+)*|pages\/[a-z0-9]+(?:-[a-z0-9]+)*|privacy|rss\.xml)?(?:[?#].*)?$/;
const publicImage = /^\/api\/(public\/(?:covers|logos|design-assets)|assets)\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(\.png)?$/;
type Kind = z.infer<typeof kind>;
export function allowedLiteral(text: string, type: Kind) {
  if (type === "text") return text.length <= 2000;
  if (!safeTemplateURL(text, type === "image")) return false;
  if (!text.startsWith("/")) return true;
  if (type === "link") return publicLink.test(text);
  const match = publicImage.exec(text);
  return !!match && (match[1] === "assets") === !!match[2];
}
const nativeNames: Record<Kind, readonly string[]> = {
  text: [...textVariables, "content.date", "content.topics", "content.slug", "content.type", "content.updated", "content.featured"],
  link: linkVariables, image: imageVariables,
};
export function validArgument(arg: z.infer<typeof argument>, type: Kind) {
  if (typeof arg === "string") return allowedLiteral(arg, type);
  if (type !== "text" && (arg.prefix !== undefined || arg.suffix !== undefined)) return false;
  if (!allowedLiteral(arg.fallback ?? "", type)) return false;
  return nativeNames[type].includes(arg.bind) || (arg.bind.startsWith("meta.") && dynamic.safeParse(arg.bind).success);
}

export function canCondition(node: StudioNode): boolean {
  if (node.kind === "stack" || node.kind === "grid") return !!node.children?.every(canCondition);
  return ["text", "link", "image", "topics", "rule"].includes(node.kind);
}
type Path = (string | number)[];
type Issue = (path: Path, message: string) => void;
function checkLibrary(design: Studio, issue: Issue) {
  const entries = Object.entries(design.metadata ?? {});
  if (entries.length > 128) issue(["metadata"], "Use up to 128 posts.");
  for (const [slug, fields] of entries) {
    if (Object.keys(fields).length > 24) issue(["metadata", slug], "Use up to 24 fields per post.");
  }
  for (const [card, args] of Object.entries(design.parameters ?? {})) {
    if (!Object.hasOwn(design.cards ?? {}, card)) issue(["parameters", card], "Choose a shared card.");
    if (Object.keys(args).length > 12) issue(["parameters", card], "Use up to 12 parameters per card.");
  }
}

const types = { text: "text", alt: "text", src: "image", href: "link" } as const;
function checkBindings(node: StudioNode, path: Path, defs: Record<string, Kind>, issue: Issue) {
  for (const key of Object.keys(types) as (keyof typeof types)[]) {
    const binding = node[key];
    if (typeof binding !== "object") continue;
    if (binding.bind.startsWith("prop.")) issue([...path, key], "Use props inside a component definition.");
    if (binding.bind.startsWith("param.") && defs[binding.bind.slice(6)] !== types[key])
      issue([...path, key], "Choose a card parameter of the correct type.");
    if (dynamic.safeParse(binding.bind).success && !allowedLiteral(binding.fallback ?? "", types[key]))
      issue([...path, key], "Use a public image or reader destination.");
  }
}
function checkArguments(node: StudioNode, path: Path, studio: Studio, issue: Issue) {
  const defs = studio.parameters?.[node.card ?? ""] ?? {};
  for (const [key, arg] of Object.entries(node.params ?? {})) {
    if (!Object.hasOwn(defs, key) || !validArgument(arg, defs[key]))
      issue([...path, "params", key], "Choose a compatible card parameter value.");
  }
}
function checkConditions(node: StudioNode, path: Path, design: Studio, issue: Issue) {
  if (node.when && !canCondition(node)) issue([...path, "when"], "Keep native regions and collections visible.");
  for (const variant of node.variants ?? []) {
    if (!Object.hasOwn(design.styles ?? {}, variant.style)) issue([...path, "variants"], "Choose a shared style.");
  }
}
export function checkDynamicTree(node: StudioNode | undefined, path: Path, design: Studio, issue: Issue, card = "") {
  if (!node) return;
  checkConditions(node, path, design, issue);
  checkBindings(node, path, design.parameters?.[card] ?? {}, issue);
  checkArguments(node, path, design, issue);
  node.children?.forEach((child, i) => checkDynamicTree(child, [...path, "children", i], design, issue, card));
}
export function checkStudioDynamic(design: Studio, issue: Issue) {
  checkLibrary(design, issue);
  for (const key of ["article", "guide", "home", "header", "footer"] as const) checkDynamicTree(design[key], [key], design, issue);
  for (const key of ["overrides", "pages", "cards"] as const) {
    for (const [name, node] of Object.entries(design[key] ?? {})) checkDynamicTree(node, [key, name], design, issue, key === "cards" ? name : "");
  }
}
