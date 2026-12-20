import type { Studio, StudioKind, StudioNode, StudioSurface, StudioComponent } from "../../shared/design-studio";
import type { Theme } from "../../shared/types";
import { defaultHeroSection, type HomepageSection, type HeroSection } from "../../shared/template-sections";

export const homeStarters = ["Current homepage", "Essay journal", "Photo magazine", "Research index"] as const;
export const starterInfo = [
  "Keep the sections you have.",
  "A single, quiet reading column.",
  "A lead story and recent posts.",
  "Recent work and a searchable archive.",
];

function homepageSections(home: Theme["homepage"]): HomepageSection[] {
  if (home.sections) return home.sections;
  const hero = defaultHeroSection();
  hero.props = { ...hero.props, title: { bind: "homepage.title" }, description: { bind: "homepage.description" },
    image: home.artworkType === "logo" ? { bind: "blog.logo" } : { bind: "homepage.image" }, buttonLabel: "" };
  const feed: HomepageSection = { id: "stories", component: "post-feed" };
  const featured: HomepageSection = { id: "featured", component: "featured-posts" };
  return home.featuredPosition === "after" ? [hero, feed, featured] : [hero, featured, feed];
}
function addHero(blocks: StudioNode[], props: HeroSection["props"], home: Theme["homepage"]) {
  const { title, description, image, buttonLabel, buttonHref } = props;
  if (title) blocks.push({ kind: "text", id: "headline", as: "h1", text: title });
  if (description) blocks.push({ kind: "text", id: "intro", text: description });
  if (image && home.showArtwork) blocks.push({ kind: "image", id: "artwork", src: image });
  if (buttonLabel && buttonHref) blocks.push({ kind: "link", id: "more", text: buttonLabel, href: buttonHref });
}
function currentHomepage(theme: Theme): StudioNode[] {
  const home = theme.homepage;
  const blocks: StudioNode[] = [];
  for (const item of homepageSections(home)) {
    if (item.component === "post-feed") blocks.push({ kind: "feed", id: "archive" });
    if (item.component === "featured-posts" && home.showFeatured !== false) blocks.push({ kind: "collection", id: "featured", source: { featured: true, limit: 3 } });
    if (item.component === "hero" && home.showHero) {
      addHero(blocks, item.props, home);
    }
  }
  return blocks;
}

function homepage(theme: Theme, index: number): StudioNode {
  const root: StudioNode = { id: "front", kind: "stack", gap: "space.large" };
  const title: StudioNode = { kind: "text", id: "headline", as: "h1", text: { bind: "blog.title" } };
  const feed: StudioNode = { kind: "feed", id: "archive" };
  const rule: StudioNode = { kind: "rule", id: "divider" };
  if (index === 0) return { ...root, children: currentHomepage(theme) };
  if (index === 1) return { ...root, css: { maxWidth: 740 }, children: [
    { ...title, css: { font: "playfair", fontSize: 64, lineHeight: 1.1, compact: { fontSize: 38 } } },
    { id: "intro", kind: "text", text: { bind: "blog.description" }, css: { font: "serif", fontSize: 19, lineHeight: 1.65 } },
    rule, feed,
  ] };
  if (index === 2) return { ...root, children: [
    { ...title, css: { font: "oswald", fontSize: 74, lineHeight: 1.1, compact: { fontSize: 42 } } },
    { kind: "grid", id: "opening", gap: "space.large", columns: { wide: ["2fr", "1fr"], compact: ["1fr"] }, children: [
      { id: "lead", kind: "collection", source: { limit: 1 }, card: "cover-story" },
      { id: "notes", kind: "collection", source: { limit: 4, duplicates: "skip" }, card: "compact-link" },
    ] },
    rule, feed,
  ] };
  return { ...root, children: [
    { kind: "grid", id: "index", columns: { wide: ["1fr", "2fr"], compact: ["1fr"] }, gap: 24, children: [
      { ...title, css: { font: "plex-mono", fontSize: 24 } },
      { kind: "collection", id: "recent", source: { limit: 3 }, card: "compact-link", css: { padding: 20, borderWidth: 1, radius: 6 } },
    ] },
    feed,
  ] };
}

export type LayoutArea = StudioSurface | `component:${string}` | `page:${string}` | `card:${string}` | `post:${string}`;
function sample(area: LayoutArea, theme: Theme, index: number): StudioNode {
  if (area.startsWith("post:")) area = "article";
  if (area === "home") return homepage(theme, index);
  const root: StudioNode = { kind: "stack", id: area.replace(":", "-"), gap: "space.medium" };
  if (area.startsWith("page:")) {
    const title = area.slice(5).replaceAll("-", " ");
    return { ...root, id: root.id.slice(0, 64), children: [
      { id: "page-heading", kind: "text", as: "h1", text: title.charAt(0).toUpperCase() + title.slice(1) },
    ] };
  }
  if (area === "header") return { ...root, children: [
    { id: "brand", kind: "link", text: { bind: "blog.title" }, href: { bind: "blog.url" } },
    { id: "header-rule", kind: "rule" },
  ] };
  if (area === "footer") return { ...root, children: [
    { id: "credit", kind: "text", text: theme.footerTitle || { bind: "blog.title" } },
    ...theme.footerLinks.map(({ label, url }, i): StudioNode => ({ kind: "link", id: "footer-link-" + i, text: label, href: url })),
  ] };
  if (area.startsWith("card:")) return { ...root, children: [
    { id: "photo", kind: "image", src: { bind: "content.cover" }, css: { imageRatio: "landscape" } },
    { id: "headline", kind: "link", text: { bind: "content.title" }, href: { bind: "content.url" }, css: { fontSize: 24 } },
    { id: "date", kind: "text", text: { bind: "content.date" } },
  ] };
  return { ...root, children: [
    { id: area + "-opening", kind: "opening" },
    { id: area + "-body", kind: "body", contents: index === 1 ? "left" : undefined },
    { id: area + "-tools", kind: "tools" },
    { id: area + "-related", kind: "related" },
    { id: area + "-comments", kind: "comments" },
  ] };
}

export function rootFor(studio: Studio, area: LayoutArea) {
  if (area.startsWith("component:")) return studio.components?.[area.slice(10)]?.root;
  if (area.startsWith("page:")) return studio.pages?.[area.slice(5)];
  if (area.startsWith("post:")) return studio.overrides?.[area.slice(5)];
  return area.startsWith("card:") ? studio.cards?.[area.slice(5)] : studio[area as StudioSurface];
}
export function allBlocks(studio: Studio) {
  const roots = [studio.home, studio.header, studio.footer, studio.article, studio.guide,
    ...Object.values(studio.pages ?? {}), ...Object.values(studio.overrides ?? {}), ...Object.values(studio.cards ?? {}),
    ...Object.values(studio.components ?? {}).map(item => item.root)];
  return roots.flatMap(root => root ? flatten(root).map(item => item.node) : []);
}

export function componentName(area: LayoutArea) {
  return area.startsWith("component:") ? area.slice(10) : "";
}

export function setComponent(studio: Studio, name: string, definition?: StudioComponent): Studio {
  const result = { ...studio };
  const components = { ...studio.components };
  if (definition) components[name] = definition;
  else delete components[name];
  if (Object.keys(components).length) result.components = components;
  else delete result.components;
  return result;
}

export function cardInUse(studio: Studio, area: LayoutArea) {
  if (!area.startsWith("card:")) return false;
  return allBlocks(studio).some(node => node.card === area.slice(5));
}
function removeCardParameters(studio: Studio, name: string) {
  if (!studio.parameters?.[name]) return;
  studio.parameters = { ...studio.parameters };
  delete studio.parameters[name];
  if (!Object.keys(studio.parameters).length) delete studio.parameters;
}
function replaceNamedRoot(studio: Studio, area: LayoutArea, next?: StudioNode) {
  const key = area.startsWith("card:") ? "cards" : area.startsWith("page:") ? "pages" : "overrides";
  const name = area.slice(5);
  const nodes = { ...studio[key] };
  if (next) nodes[name] = next;
  else {
    delete nodes[name];
    if (key === "cards") removeCardParameters(studio, name);
  }
  if (Object.keys(nodes).length) studio[key] = nodes;
  else delete studio[key];
}

export function replaceRoot(studio: Studio, area: LayoutArea, next?: StudioNode): Studio | undefined {
  const name = componentName(area);
  if (name) return setComponent(studio, name, next && { ...studio.components?.[name], root: next });
  const result = { ...studio };
  if (!next && cardInUse(studio, area)) return studio;
  if (area.includes(":")) replaceNamedRoot(result, area, next);
  else if (next) result[area as StudioSurface] = next;
  else delete result[area as StudioSurface];
  return Object.keys(result).length > 1 ? result : undefined;
}

export function flatten(node: StudioNode, parent?: StudioNode, depth = 0): { node: StudioNode; parent?: StudioNode; depth: number }[] {
  const children = [...node.children ?? [], ...Object.values(node.slots ?? {})];
  return [{ node, parent, depth }, ...children.flatMap(child => flatten(child, node, depth + 1))];
}
export function uniqueName(keys: string[], prefix: string) {
  let name = prefix.slice(0, 64);
  let i = 2;
  while (keys.includes(name)) name = prefix.slice(0, 58) + "-" + i++;
  return name;
}
export function freshIds(node: StudioNode, studio?: Studio) {
  const taken: string[] = [];
  JSON.stringify(studio, (key, value) => { if (key === "id") taken.push(value); return value; });
  for (const entry of flatten(node)) {
    entry.node.id = uniqueName(taken, entry.node.id);
    taken.push(entry.node.id);
  }
  return node;
}
export function starter(area: LayoutArea, theme: Theme, index: number) {
  return freshIds(sample(area, theme, index), replaceRoot(theme.studio ?? { version: 1 }, area));
}
export function newBlock(kind: StudioKind, studio: Studio): StudioNode {
  const child: StudioNode = { id: "label", kind: "text", text: "New text" };
  const defaults: Partial<Record<StudioKind, Partial<StudioNode>>> = {
    slot: { slot: uniqueName(allBlocks(studio).map(item => item.slot ?? ""), "content"), children: [child] },
    stack: { children: [child] }, grid: { columns: { wide: ["1fr", "1fr"], compact: ["1fr"] }, children: [child, { ...child, id: "label-right" }] },
    text: { text: "New text" }, link: { text: "Home", href: "/" }, image: { src: { bind: "blog.logo" } },
    collection: { source: { limit: 3 }, card: "compact-link" },
    navigation: { label: "Menu", children: [{ id: "home-link", kind: "link", text: "Home", href: "/" }] },
    accordion: { children: [{ ...child, label: "Details" }] },
    tabs: { children: [{ ...child, label: "Overview" }, { ...child, id: "details", label: "Details" }] },
    gallery: { children: [{ id: "slide", kind: "image", src: { bind: "blog.logo" }, alt: { bind: "blog.title" } }] },
  };
  return freshIds({ kind, id: kind, ...defaults[kind] }, studio);
}
