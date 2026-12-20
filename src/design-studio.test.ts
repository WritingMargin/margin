import assert from "node:assert/strict";
import test from "node:test";
import { designChanges, importDesign, portableDesign, publicAssetPath } from "../shared/design-portable";
import { parseDesignConfig, serializeDesignConfig } from "../shared/design-config";
import { studioSchema, type Studio, type StudioNode } from "../shared/design-studio";
import { defaultTheme, type Theme } from "../shared/types";
import { flatten, freshIds, homeStarters, replaceRoot, starter } from "./designer/layout-model";

const feed: StudioNode = { id: "archive", kind: "feed" };
const home = (children: StudioNode[]): StudioNode => ({ id: "front", kind: "stack", children });
const sample = (index: number): Theme => ({ ...defaultTheme, studio: { version: 1, home: starter("home", defaultTheme, index) } });

test("a linked card stays available until detached and its parameters are removed with it", () => {
  const studio: Studio = {
    version: 1, cards: { summary: {id:"summary",kind:"text",text:{bind:"param.title"}} },
    parameters: {summary:{title:"text"}},
    pages: {index:home([{id:"results",kind:"collection",card:"summary",source:{limit:2},params:{title:"Rain"}}])},
  };
  assert.equal(replaceRoot(studio, "card:summary"), studio);
  const detached = replaceRoot(studio, "page:index")!;
  assert.equal(replaceRoot(detached, "card:summary"), undefined);
  assert.ok(studio.parameters?.summary);
});

test("all starters round-trip in the grouped editor, keeping one feed and distinct block IDs", () => {
  for (const index of homeStarters.keys()) {
    const theme = sample(index);
    assert.equal(flatten(theme.studio!.home!).filter(entry => entry.node.kind === "feed").length, 1);
    for (const area of ["article", "guide", "header", "footer", "card:journal", "post:a-guide"] as const) {
      theme.studio = replaceRoot(theme.studio!, area, starter(area, theme, 1));
    }
    const { theme: parsed, error } = parseDesignConfig(serializeDesignConfig(theme));
    assert.equal(error, "");
    assert.equal(JSON.stringify(parsed?.studio), JSON.stringify(studioSchema.parse(theme.studio)));
    const clone = freshIds(structuredClone(theme.studio!.home!), theme.studio);
    const existing = flatten(theme.studio!.home!).map(item => item.node.id);
    assert.ok(flatten(clone).every(item => !existing.includes(item.node.id)));
  }
  assert.equal(replaceRoot(sample(1).studio!, "home"), undefined);
});

test("studio validation rejects invalid structures and unsafe bindings without rendering", () => {
  const cycle = home([]);
  cycle.children!.push(cycle);
  const invalid = [
    cycle, home([]), home([feed, { id: "second", kind: "feed" }]), home([feed, { id: "front", kind: "text", text: "x" }]),
    home([feed, { id: "item", kind: "link", text: "unsafe", href: "javascript:alert(1)" }]),
    home([feed, { id: "item", kind: "collection", card: "missing", source: { limit: 1 } }]),
    home([feed, { id: "item", kind: "collection", source: { limit: 2, slugs: ["paper", "paper"] } }]),
    home([feed, { id: "item", kind: "body" }]),
    { ...feed, css: { padding: 121 } }, { ...feed, css: { dark: { dark: {} } } },
    { ...feed, style: "no-such-style" }, { ...feed, html: "<script>" },
    { ...feed, id: "" }, { ...feed, id: undefined },
    { ...home([feed]), children: [feed, { id: "item", kind: "text", text: { bind: "reader.email" } }] },
  ];
  for (const item of invalid) assert.equal(studioSchema.safeParse({ version: 1, home: item }).success, false);
  let nested = feed;
  for (let i = 0; i < 8; i++) nested = { id: "level-" + i, kind: "stack", children: [nested] };
  assert.match(studioSchema.safeParse({ version: 1, home: nested }).error!.message, /eight levels/);
  assert.equal(studioSchema.safeParse({ version: 1, overrides: { slug: feed } }).success, false);
});

test("reader parts and protected regions share a single style library", () => {
  const article = starter("article", defaultTheme, 1);
  const body = article.children!.find(item => item.kind === "body")!;
  body.parts = { caption: "small" };
  const studio: Studio = { version: 1, styles: { small: { fontSize: 14, dark: { color: "#effeee" } } }, article };
  assert.equal(studioSchema.safeParse(studio).success, true);
  assert.equal(studioSchema.safeParse({ ...studio, styles: {} }).success, false);
  article.children!.push({ id: "body-two", kind: "body" });
  assert.equal(studioSchema.safeParse(studio).success, false);
});

test("portable files and legacy exports preserve live identity, permissions, and media references", () => {
  const local = sample(2);
  local.logo = "https://example.org/logo.png";
  local.name = "Another publication";
  local.comments = { ...local.comments, enabled: !defaultTheme.comments.enabled };
  const exported = portableDesign(local);
  assert.ok(!("name" in exported.design));
  assert.ok(!("enabled" in exported.design.comments));
  assert.deepEqual(exported.assets, [local.logo]);
  for (const text of [JSON.stringify(exported), serializeDesignConfig(local), JSON.stringify(local)]) {
    const { design, changes } = importDesign(text, defaultTheme);
    assert.equal(design.name, defaultTheme.name);
    assert.equal(design.comments.enabled, defaultTheme.comments.enabled);
    assert.deepEqual(design.studio, local.studio);
    assert.ok(!("name" in changes));
    assert.ok(!("comments" in changes));
  }
  assert.throws(() => importDesign(JSON.stringify({ ...exported, version: 2 }), defaultTheme), /Unsupported design version/);
});

test("merge patch includes only changed leaves, explicit removals, and replaced arrays", () => {
  const old = sample(1);
  const next = { ...old, studio: undefined, homepage: { ...old.homepage, pageSize: 39 }, footerLinks: [{ label: "About", url: "/" }] };
  assert.deepEqual(designChanges(old, next), { studio: null, homepage: { pageSize: 39 }, footerLinks: next.footerLinks });
  assert.deepEqual(designChanges(old, structuredClone(old)), {});
});

test("asset reports only check approved public media paths from the actual design", () => {
  const id = "12345678-aaaa-bbbb-cccc-123456789012";
  const cover = "/api/public/covers/" + id;
  assert.ok(publicAssetPath(cover));
  assert.ok(publicAssetPath("/api/assets/" + id + ".png"));
  for (const path of ["//example.org" + cover, "https://example.org" + cover, "/api/assets/..", "/api/settings", cover + "?preview=secret"]) {
    assert.equal(publicAssetPath(path), false);
  }
  const file = { ...portableDesign(defaultTheme), assets: [cover] };
  assert.deepEqual(importDesign(JSON.stringify(file), defaultTheme).assets, []);
});

test("custom pages round-trip independently of the optional homepage feed", () => {
  const page = starter("page:field-methods", defaultTheme, 0);
  const collection: StudioNode = { id: "research", kind: "collection", linkCard: true, source: {
    limit: 3, contentType: "guide", exclude: ["draft"], groupBy: "month", sort: "oldest", offset: 1, paginate: true,
  } };
  page.children!.push(collection);
  const studio = replaceRoot({ version: 1, home: home([{ id: "intro", kind: "text", text: "Welcome" }]) }, "page:field-methods", page)!;
  const parsed = parseDesignConfig(serializeDesignConfig({ ...defaultTheme, studio }));
  assert.equal(parsed.error, "");
  assert.deepEqual(parsed.theme?.studio, studio);
  assert.equal(replaceRoot(studio, "page:field-methods")?.pages, undefined);
  for (const pages of [{ "../admin": page }, { about: feed }, { about: { ...collection, source: { limit: 2, offset: -1 } } }]) {
    assert.equal(studioSchema.safeParse({ ...studio, pages }).success, false);
  }
});
