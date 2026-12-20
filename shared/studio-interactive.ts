import { z } from "zod";


export const interactiveKinds = ["tabs", "accordion", "gallery", "navigation"] as const;
export const interactiveFields = {
  label: z.string().trim().min(1).max(80).optional(),
  initial: z.number().int().min(0).max(11).optional(),
  searchable: z.boolean().optional(),
  filterable: z.boolean().optional(),
};

type PanelNode = { kind: string; initial?: number; children?: PanelNode[] };

const protectedRegions = new Set(["opening", "body", "tools", "related", "comments", "newsletter", "feed"]);
function containsRegion(node: PanelNode): boolean {
  return protectedRegions.has(node.kind) || !!node.children?.some(containsRegion);
}
function containsImage(node: PanelNode): boolean {
  return node.kind === "image" || !!node.children?.some(containsImage);
}
function childIssue(kind: string, items: PanelNode[]) {
  if (kind === "navigation" && items.some(item => item.kind !== "link"))
    return "Navigation can contain links only.";
  if (kind === "gallery" && items.some(item => !["image", "stack", "grid"].includes(item.kind) || !containsImage(item)))
    return "Each slide needs an image, either by itself or inside a stack or grid.";
  if (items.some(containsRegion)) return "Keep feed, signup and reader sections outside interactive blocks.";
}
export function interactiveIssue(node: PanelNode, capacity = node.children?.length ?? 0): string | undefined {
  if (!interactiveKinds.some(kind => kind === node.kind)) return;
  const children = node.children ?? [];
  if (!children.length || capacity > 12) return "Use between 1 and 12 items.";
  if (node.initial !== undefined && node.initial >= capacity) return "Choose an existing item to show first.";
  return childIssue(node.kind, children);
}
