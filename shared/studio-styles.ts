import { z } from "zod";
import rules from "../backend/internal/blog/studio-declarations.json";
import { fontIds } from "./typography";

export type StyleKey = keyof typeof rules;
type Rule = {
  css: string;
  kind?: string;
  min?: number;
  max?: number;
  unit?: string;
  step?: number;
  pattern?: string;
  choices?: string[];
};

export const styleRules: Record<StyleKey, Rule> = rules;
const entries = Object.entries(styleRules) as [StyleKey, Rule][];
const reference = z.string().regex(/^\$[a-z][a-z0-9-]{0,63}$/);
const asset = z.string().regex(/^\/api\/public\/design-assets\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const size = z.string().max(20).refine(value => {
  if (["auto", "fit-content", "max-content", "min-content"].includes(value)) return true;
  const match = /^([0-9]{1,3}(?:\.[0-9]{1,2})?)(%|rem|vh|vw|ch)$/.exec(value);
  const limits: Record<string, number> = { "%": 100, rem: 150, vw: 100, vh: 100, ch: 200 };
  return !!match && +match[1] <= limits[match[2]];
}, "Use pixels, auto, a bounded %, rem, vh, vw or ch value.");
const fluidSize = z.string().max(128).refine(value => {
  const match = /^clamp\(([0-9]{2,3})px, *([0-9]{1,2}(?:\.[0-9]{1,2})?)vw, *([0-9]{2,3})px\)$/.exec(value);
  return !!match && +match[1] >= 12 && +match[3] <= 120 && +match[1] <= +match[3] && +match[2] > 0 && +match[2] <= 20;
}, "Use clamp(16px, 4vw, 48px) with bounds of 12–120px.");

function numeric(rule: Rule) {
  const number = z.number().min(rule.min!).max(rule.max!);
  return rule.step ? number : number.int();
}

function literal(rule: Rule): z.ZodType<string | number> {
  if (rule.kind === "asset") return asset;
  if (rule.kind === "font") return z.enum(fontIds);
  if (rule.kind === "fluid") return z.union([numeric(rule), fluidSize]);
  if (rule.kind === "size") return z.union([numeric(rule), size]);
  if (rule.pattern) return z.string().max(128).regex(new RegExp(rule.pattern));
  if (rule.min === undefined) return z.enum(rule.choices!);
  if (rule.choices) return z.union([numeric(rule), z.enum(rule.choices)]);
  return numeric(rule);
}

type Shape = Record<StyleKey, z.ZodType<string | number>>;
const literals = Object.fromEntries(entries.map(([key, rule]) => [key, literal(rule)])) as Shape;
const declarations = z.strictObject(Object.fromEntries(entries.map(([key, rule]) => [
  key, rule.kind === "asset" ? literals[key] : z.union([literals[key], reference]),
])) as Shape).partial();
const variant = declarations.optional();
export const style = declarations.extend({ wide: variant, tablet: variant, compact: variant, dark: variant, print: variant, hover: variant, focus: variant });
export type StudioStyle = z.infer<typeof style>;
export type StyleValues = z.infer<typeof declarations>;
export const breakpointDefaults = { compact: 760, tablet: 1024, wide: 1280 };
const breakpoint = z.number().int().min(320).max(2560).optional();
const breakpoints = z.strictObject({ compact: breakpoint, tablet: breakpoint, wide: breakpoint }).refine(input => {
  const { compact, tablet, wide } = { ...breakpointDefaults, ...input };
  return compact! < tablet! && tablet! < wide!;
}, "Use increasing compact, tablet and wide widths.");

// A token can be tried against every property on each inspector keystroke.
// Skip incompatible candidates before allocating a validation error for each.
function possibleToken(rule: Rule, value: unknown) {
  if (typeof value === "number") {
    return rule.min !== undefined && value >= rule.min && value <= rule.max! && (!!rule.step || Number.isInteger(value));
  }
  return typeof value === "string" && (rule.choices?.includes(value) || rule.pattern || rule.kind);
}

export function acceptsToken(key: StyleKey, value: unknown) {
  const rule = styleRules[key];
  return rule.kind !== "asset" && !!possibleToken(rule, value) && literals[key].safeParse(value).success;
}
const token = z.union([z.number(), z.string().max(128)]).refine(value => entries.some(([key]) => acceptsToken(key, value)), "Use a literal style value.");
export const studioFrameKeys = ["home", "article", "guide", "page", "header", "footer", "privacy", "missing"] as const;
export type StudioFrame = typeof studioFrameKeys[number];
export const studioStyleFields = {
  frames: z.partialRecord(z.enum(studioFrameKeys), style).optional(),
  tokens: z.record(z.string().regex(/^[a-z][a-z0-9-]{0,63}$/), token)
    .refine(items => Object.keys(items).length <= 64, "Use up to 64 tokens.").optional(),
  breakpoints: breakpoints.optional(),
  customCSS: z.string().max(16384).optional(),
};

type Tokens = Record<string, string | number>;
type Path = (string | number)[];
type Issue = (path: Path, message: string) => void;
const cssKeys = new Map(entries.filter(([, rule]) => rule.kind !== "asset" && rule.kind !== "placement").map(([key, rule]) => [rule.css, key]));

function cssValue(rule: Rule, text: string, tokens: Tokens) {
  const variable = /^var\(--([a-z][a-z0-9-]{0,63})\)$/.exec(text);
  if (variable) return tokens[variable[1]];
  if (text.startsWith("$")) return tokens[text.slice(1)];
  const unit = rule.unit ?? "";
  const number = unit && text.endsWith(unit) ? text.slice(0, -unit.length) : text;
  if ((text.endsWith(unit) || text === "0") && /^-?[0-9]{1,4}(?:\.[0-9]{1,4})?$/.test(number)) return Number(number);
  return text;
}

function declarationError(body: string, tokens: Tokens) {
  const seen = new Set<string>();
  for (const field of body.split(";")) {
    if (!field.trim()) continue;
    const colon = field.indexOf(":");
    const key = cssKeys.get(field.slice(0, colon).trim());
    if (colon < 1 || !key || seen.has(key)) return "Unsupported or repeated declaration: " + field.trim();
    const value = cssValue(styleRules[key], field.slice(colon + 1).trim(), tokens);
    if (!literals[key].safeParse(value).success) return "Invalid declaration: " + field.trim();
    seen.add(key);
  }
  if (!seen.size) return "Specify at least one declaration.";
}

function cssError(text: string, ids: Set<string>, tokens: Tokens) {
  let count = 0;
  for (text = text.trim(); text; ) {
    const rule = /^#([a-z][a-z0-9-]{0,63})(?::(?:hover|focus|focus-within))?\s*\{([^{}]*)\}/.exec(text);
    if (!rule || ++count > 64) return "Use up to 64 #block-id { property: value; } rules.";
    if (!ids.has(rule[1])) return "Unknown block #" + rule[1];
    const error = declarationError(rule[2], tokens);
    if (error) return error;
    text = text.slice(rule[0].length).trim();
  }
}

function cardArguments(item: object, key: string) {
  return key === "params" && "kind" in item && item.kind === "collection";
}

function checkReferences(item: unknown, path: Path, tokens: Tokens, issue: Issue) {
  if (!item || typeof item !== "object") return;
  for (const [key, value] of Object.entries(item)) {
    if (typeof value === "string" && value.startsWith("$") && Object.hasOwn(styleRules, key)) {
      if (!acceptsToken(key as StyleKey, tokens[value.slice(1)])) issue([...path, key], "Invalid token for " + key);
    } else if (!cardArguments(item, key)) {
      checkReferences(value, [...path, Array.isArray(item) ? +key : key], tokens, issue);
    }
  }
}

export function checkTemplateStyles(doc: { tokens?: Tokens }, root: unknown, issue: Issue) {
  checkReferences(root, [], doc.tokens ?? {}, issue);
}

export function checkStudioStyles(doc: { tokens?: Tokens; customCSS?: string }, ids: Set<string>, issue: Issue) {
  const tokens = doc.tokens ?? {};
  for (const [key, value] of Object.entries(doc)) {
    if (!["tokens", "metadata", "parameters", "queries"].includes(key)) checkReferences(value, [key], tokens, issue);
  }
  const error = cssError(doc.customCSS ?? "", ids, tokens);
  if (error) issue(["customCSS"], error);
}
