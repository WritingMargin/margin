import type { Studio, StudioNode } from "./design-studio";

type Path = (string | number)[];
type Issue = (path: Path, message: string) => void;
const native = new Set(["opening", "body", "tools", "comments", "related", "newsletter", "feed"]);

function namedQuery(item: StudioNode, design: Studio) {
  if (item.query && Object.hasOwn(design.queries ?? {}, item.query)) return design.queries?.[item.query];
}
export function interactiveCapacity(item: StudioNode, design: Studio) {
  const size = (item.children ?? []).reduce((sum, child) => sum + (child.kind === "collection" ? 1 : namedQuery(child, design)?.limit ?? 1), 0);
  return size * (namedQuery(item, design)?.limit ?? 1);
}

export function queryIssue(item: StudioNode, design: Studio) {
  const collection = item.kind === "collection";
  if (collection && Boolean(item.source) === Boolean(item.query)) return "Choose a collection source or one shared query.";
  if (item.empty !== undefined && (collection || !item.query)) return "Set an empty message on a repeating block.";
  if (item.query) return checkReference(item, design, collection);
}
function checkReference(item: StudioNode, design: Studio, collection: boolean) {
  const source = namedQuery(item, design);
  if (!source) return "Unknown content query.";
  if (!collection && (source.groupBy || source.paginate)) return "Use a collection for grouped or paginated results.";
}

function isSource(item: StudioNode) {
  return !!item.query || item.kind === "collection";
}
export function checkQueries(design: Studio, templates: Record<string, StudioNode>, issue: Issue) {
  if (Object.keys(design.queries ?? {}).length > 16) issue(["queries"], "Use up to 16 named queries.");
  function count(item: StudioNode | undefined, path: Path, repeating = false): number {
    if (!item) return 0;
    const queried = isSource(item);
    if (queried && path[0] === "cards") issue(path, "Keep queries outside collection cards.");
    if (repeating && queried) issue(path, "Keep collections and other queries outside a repeated block.");
    const inside = repeating || queried;
    if (inside && native.has(item.kind)) issue(path, "Keep native regions outside a repeated block.");
    return Number(queried) + children(item.children, path, inside);
  }
  function children(nodes: StudioNode[] = [], path: Path, repeating: boolean) {
    return nodes.reduce((n, node, i) => n + count(node, [...path, "children", i], repeating), 0);
  }
  const shared = count(design.header, ["header"]) + count(design.footer, ["footer"]);
  function checkPage(root: StudioNode | undefined, path: Path, overhead = shared) {
    if (count(root, path) + overhead > 8) issue(path, "Use up to eight collections or queries per page, including the header and footer.");
  }
  for (const key of ["home", "article", "guide"] as const) checkPage(design[key], [key]);
  for (const group of ["overrides", "pages", "cards"] as const) {
    for (const [name, root] of Object.entries(design[group] ?? {})) checkPage(root, [group, name]);
  }
  for (const [name, root] of Object.entries(templates)) checkPage(root, ["components", name, "root"], 0);
}
