import assert from "node:assert/strict";
import test from "node:test";
import { componentSlots, studioSchema, type Studio, type StudioComponent, type StudioNode } from "../shared/design-studio";
import { designAssets, importDesign, portableDesign } from "../shared/design-portable";
import { defaultTheme } from "../shared/types";
import { expandStudio, scoped } from "../shared/studio-reusable";

const file = (id: number) => "/api/public/design-assets/11111111-aaaa-bbbb-cccc-00000000000" + id;
const title: StudioNode = { id: "title", kind: "text", text: { bind: "content.title" } };
const tile: StudioComponent = {
  props: {
    label: { type: "text", default: "New", required: true },
    art: { type: "image", default: file(1) },
    url: { type: "link" },
    src: { type: "text" },
  },
  root: {
    id: "panel", kind: "stack", children: [
      { id: "figure", kind: "image", src: { bind: "prop.art" } },
      { id: "caption", kind: "text", text: { bind: "prop.label", prefix: "Plate ", suffix: "." } },
      { id: "read", kind: "link", href: { bind: "prop.url" }, text: { bind: "prop.src", fallback: "More" } },
      { id: "tail", kind: "slot", slot: "details", children: [title] },
    ],
  },
};
const item: StudioNode = { id: "sample", kind: "component", component: "tile" };
const query = { limit: 4, tag: "Studies" };
const studio: Studio = { version: 1, components: { tile }, queries: { recent: query } };
const accepts = (patch: object) => studioSchema.safeParse({ ...studio, ...patch }).success;
const expanded = (design: Studio) => expandStudio(studioSchema.parse(design), (path, msg) => assert.fail(path.join(".") + msg))!.design;

test("reused definitions keep local names, resolve defaults, accept slots and retain the authored model", () => {
  const value: Studio = {
    ...studio, customCSS: "#first--caption { color: #559944; }",
    home: { id: "home", kind: "stack", children: [
      { ...item, id: "first" },
      { ...item, props: { label: { bind: "content.title", prefix: "I · " }, url: { bind: "content.url" } },
        slots: { details: { id: "more", kind: "text", text: "Observation" } } },
    ] },
  };
  assert.deepEqual(componentSlots(tile), ["details"]);
  assert.deepEqual(studioSchema.parse(value), value);
  const [first, second] = expanded(value).home!.children!;
  assert.deepEqual(first.children!.map(row => row.id), ["first--figure", "first--caption", "first--tail--title"]);
  assert.equal(first.children![1].text, "Plate New.");
  assert.equal(first.children![0].src, file(1));
  assert.equal(second.children![3].id, "sample--tail--more");
  assert.equal(second.children![3].text, "Observation");
  assert.deepEqual(second.children![1].text, { bind: "content.title", prefix: "Plate I · ", suffix: "." });
  assert.equal(value.home!.children![0].kind, "component");
});

test("instance overrides merge responsive CSS and keep long IDs distinct", () => {
  const id = "a".repeat(63);
  const styled = { ...tile, root: { ...tile.root, css: { padding: 28, compact: { padding: 10, gap: 6 } } } };
  const value: Studio = { ...studio, components: { tile: styled }, home: { ...item, id, css: { compact: { padding: 16 } } } };
  const node = expanded(value).home!;
  assert.deepEqual(node.css, { padding: 28, compact: { padding: 16, gap: 6 } });
  assert.equal(node.children![0].id, scoped(id, "figure"));
  assert.equal(node.children![0].id.length, 64);
  assert.notEqual(node.children![0].id, node.children![1].id);
});

test("slot fills cannot hide nested fills, and native reading regions stay on reader surfaces", () => {
  const nested: StudioNode = { id:"outer", kind:"slot", slot:"main", children:[
    { id:"inner", kind:"slot", slot:"detail", children: [title] },
  ] };
  const components = {tile: {root:{ id:"tile", kind:"stack", children:[nested] }}};
  assert.ok(accepts({components, home:{ ...item, slots:{ main:title } }}));
  assert.ok(!accepts({components, home:{ ...item, slots:{ main:title, detail:title } }}));
  const body = { kind:"body", id:"reading" };
  const opening = { kind:"opening", id:"header" };
  const article = { kind:"stack", id:"article", children:[opening, item] };
  const reading = {tile:{root:body}};
  assert.ok(accepts({components:reading,article}));
  assert.ok(!accepts({components:reading,home:article}));
  assert.ok(!accepts({components:{ invalid:{root:{ ...article,children:[body,{ kind:"feed", id:"feed" }] }} }}));
});

test("nested props and slot content use the caller's scope", () => {
  const panel: StudioComponent = {
    props: { heading: { type: "text", required: true } },
    root: { ...item, props: { label: { bind: "prop.heading" } }, slots: {
      details: { id: "extra", kind: "text", text: { bind: "prop.heading" } },
    } },
  };
  const layout: Studio = {
    ...studio, components: { tile, panel }, home: { id: "lead", kind: "component", component: "panel", props: { heading: "Transect" } },
  };
  const children = expanded(layout).home!.children!;
  assert.equal(children[1].text, "Plate Transect.");
  assert.equal(children[2].text, "Transect");
  assert.ok(!accepts({ ...layout, home: { ...layout.home, props: {} } }));
  assert.ok(!accepts({ ...layout, home: { ...layout.home, slots: { details: title } } }));
});

test("unresolved references, missing slots, cycles and expansion beyond limits fail before rendering", () => {
  const bad = [
    { home: { ...item, component: "missing" } },
    { home: { ...item, props: { unknown: "value" } } },
    { home: { ...item, props: { label: { bind: "content.url" } } } },
    { home: { ...item, props: { art: "/admin/private" } } },
    { home: { ...item, props: { url: "/admin/private" } } },
    { home: { ...item, props: { url: { bind: "meta.url", prefix: "bad" } } } },
    { home: { ...item, slots: { missing: title } } },
    { home: { ...item, slots: { details: { kind: "body", id: "body" } } } },
    { home: { ...item, children: [title] } },
    { home: { ...title, text: { bind: "prop.label" } } },
    { components: { tile: { root: item } } },
    { components: { a: { root: item }, tile: { root: { ...item, component: "a" } } } },
    { components: { unused: { root: { ...title, text: { bind: "prop.unknown" } } } } },
    { components: { unused: { root: { id: "s", kind: "slot", slot: "nothing" } } } },
    { components: { unused: { root: { kind: "stack", id: "s", children: [title, title] } } } },
    { home: { id: "front", kind: "stack", children: [item, { ...title, id: "sample--caption" }] } },
  ];
  for (const patch of bad) assert.equal(accepts(patch), false, JSON.stringify(patch));
  const names = Array.from({ length: 25 }, (_, i) => ["component-" + i, tile]);
  assert.ok(!accepts({ components: Object.fromEntries(names) }));
  const huge = { root: { kind: "stack", id: "large", children: Array.from({length:20}, (_, n) => ({ ...item, id: "tile-" + n })) } };
  assert.ok(!accepts({ components: { tile, huge }, home: { id: "page", kind: "stack", children: ["a", "b", "c"].map(id => ({...item,id,component:"huge"})) } }));
});

test("typed image arguments and slot media are portable, while text props named src stay text", () => {
  const design: Studio = {
    ...studio,
    metadata: { first: { plate: file(2) } },
    home: { ...item, query: "recent", props: { art: { bind: "meta.plate", fallback: file(3) }, src: file(5) },
      slots: { details: { id: "thumb", kind: "image", src: file(4) } } },
  };
  const theme = { ...defaultTheme, studio: design };
  const files = [file(1), file(2), file(3), file(4)];
  assert.deepEqual(designAssets(theme), files);
  const imported = importDesign(JSON.stringify(portableDesign(theme)), defaultTheme);
  assert.deepEqual(imported.design.studio, design);
  assert.deepEqual(imported.assets, files);
});

test("queries can drive arbitrary components, collection cards, galleries and shared navigation", () => {
  const gallery: StudioNode = { kind: "gallery", id: "show", initial: 3, query: "recent", children: [item] };
  assert.ok(accepts({ home: gallery }));
  assert.ok(accepts({ home: { ...gallery, query: undefined, children: [{ ...item, query: "recent" }] } }));
  assert.ok(accepts({
    header: { kind: "navigation", id: "links", query: "recent", children: [{ ...title, kind: "link", href: {bind:"content.url"} }] },
    article: { kind: "stack", id: "post", children: [{ kind: "opening", id: "head" }, {kind:"body",id:"copy"}, {...item,query:"recent"}] },
    home: { kind: "collection", card: "feature", id: "posts", query: "recent", params: { name: "Entry" } },
    cards: { feature: { ...item, id: "card", props: { label: { bind: "param.name" } } } },
    parameters: { feature: { name: "text" } },
  }));
  assert.ok(accepts({ home: { kind: "tabs", id: "tabs", children: Array.from({length:4}, (_, n) => ({kind:"collection",id:"c-"+n,query:"recent"})) } }));
});

test("queries enforce named sources, bounded results, public placements and one repeat layer", () => {
  const entry = { ...item, query: "recent" };
  const list = { kind:"collection", id:"list", query:"recent" };
  const container = { id:"grid", kind:"stack", query:"recent" };
  for (const patch of [
    { home: { ...item, query:"unknown" } },
    { queries: { recent: { limit: 13 } } },
    { queries: Object.fromEntries(Array.from({length:17}, (_, i) => ["q-" + i, query])) },
    { cards: { bad:entry } },
    { home: { ...item, empty:"No rows" } },
    { home: { ...list, source:query } },
    { home: { ...list, empty:"No rows" } },
    { home: { ...container, children:[entry] } },
    { home: { ...container, children:[list] } },
    { home: { ...container, children:[{id:"feed",kind:"feed"}] } },
    { home: { ...container, kind:"gallery", children:[item], initial:4 } },
    { home: { ...container, kind:"tabs", children:["a","b","c","d"].map(id => ({...title,id})) } },
    { home: entry, queries: { recent:{ ...query,groupBy:"topic" } } },
    { home: entry, queries: { recent:{ ...query,paginate:true } } },
    { header: entry, home: { ...container, query:undefined, children:Array.from({length:8}, (_, i) => ({...entry,id:"post-" + i})) } },
  ]) assert.equal(accepts(patch), false, JSON.stringify(patch));
});
