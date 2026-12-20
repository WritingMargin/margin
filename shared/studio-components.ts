import { z } from "zod";
import nativeGroups from "../backend/internal/blog/studio-groups.json";
import manifest from "../backend/internal/blog/studio-parts.json";

export type StudioPart = keyof typeof manifest;
export const studioParts = Object.keys(manifest) as StudioPart[];
export const studioReader = z.strictObject({
  guidePosition: z.enum(["left", "right"]).optional(),
  guideStart: z.enum(["open", "collapsed"]).optional(),
});
const definitions: Record<StudioPart, { kinds: string[]; hide?: boolean }> = manifest;
export const partsFor = (kind: string) => studioParts.filter(part => definitions[part].kinds.includes(kind));
export const canHide = (part: StudioPart) => !!definitions[part].hide;

export const studioGroups = z.array(z.strictObject({
  parts: z.array(z.enum(studioParts)).min(1).max(8),
  layout: z.enum(["stack", "row", "grid"]).optional(),
  style: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/).optional(),
})).min(1).max(8);
export type StudioGroup = z.infer<typeof studioGroups>[number];

export function groupParts(kind: string): StudioPart[] {
  if (kind !== "opening" && kind !== "tools") return [];
  return nativeGroups[kind] as StudioPart[];
}

type Composition = {
  kind: string;
  parts?: Partial<Record<StudioPart, string>>;
  hiddenParts?: StudioPart[];
  groups?: StudioGroup[];
};

export function arrangedGroups({ kind, groups = [] }: Composition): StudioGroup[] {
  const placed = new Set(groups.flatMap(group => group.parts));
  const missing = groupParts(kind).filter(part => !placed.has(part));
  if (!missing.length) return groups;
  return [...groups, { layout: kind === "tools" ? "row" : "stack", parts: missing }];
}

function groupIssue({ kind, groups }: Composition, styles: Record<string, unknown>) {
  if (!groups) return;
  const names = groups.flatMap(group => group.parts);
  if (names.some(part => !groupParts(kind).includes(part))) return "Only group parts supported by this opening or tool area.";
  if (new Set(names).size !== names.length) return "Place each native part once.";
  if (groups.some(group => group.style && !Object.hasOwn(styles, group.style))) return "Unknown group style.";
}

export function partsIssue(item: Composition, styles: Record<string, unknown> = {}) {
  const allowed = partsFor(item.kind);
  const hidden = item.hiddenParts ?? [];
  if (Object.keys(item.parts ?? {}).some(part => !allowed.includes(part as StudioPart))) return "Choose a part available on this block.";
  if (new Set(hidden).size !== hidden.length || hidden.some(part => !allowed.includes(part) || !canHide(part)))
    return "Choose distinct, optional parts to hide.";
  return groupIssue(item, styles);
}
