import { test } from "node:test";
import assert from "node:assert/strict";
import { studioSchema, type Studio } from "../shared/design-studio";
import { designAssets, importDesign, portableDesign } from "../shared/design-portable";
import { defaultTheme } from "../shared/types";

const image = "/api/public/design-assets/12345678-aaaa-bbbb-cccc-123456789012";
const fallback = image.replace("aaaa", "bbbb");
const other = image.replace("aaaa", "cccc");
function illustrated(): Studio {
  return {
    version: 1, metadata: { first: { station: "North", artwork: image, src: other } },
    styles: { field: { fontSize: 20 } },
    parameters: { illustrated: { artwork: "image", label: "text", source: "link" } },
    cards: { illustrated: { id: "story", kind: "stack", children: [
      { id: "art", kind: "image", src: { bind: "param.artwork" }, alt: { bind: "content.title" } },
      { id: "credit", kind: "text", text: { bind: "param.label", prefix: "From " }, when: { field: "station", not: false },
        variants: [{ when: { tag: "water", featured: true, contentType: "guide" }, style: "field" }] },
      { id: "about", kind: "link", text: { bind: "content.slug" }, href: { bind: "param.source" } },
    ] } },
    home: { id: "shelf", kind: "collection", card: "illustrated",
      params: { artwork: { bind: "meta.artwork", fallback }, label: { bind: "meta.station" }, source: "/pages/map" },
      source: { limit: 2, filter: { field: "station", equals: "North" } } },
  };
}

test("typed card arguments and metadata survive portable design round trips", () => {
  const studio = illustrated();
  const theme = { ...defaultTheme, studio };
  assert.deepEqual(studioSchema.parse(studio), studio);
  assert.deepEqual(designAssets(theme), [image, fallback]);
  const imported = importDesign(JSON.stringify(portableDesign(theme)), defaultTheme);
  assert.deepEqual(imported.design.studio, studio);
});

test("card and field validation rejects broken or unsafe expressions", () => {
  const design = illustrated();
  for (const params of [
    { artwork: { bind: "param.artwork" } }, { artwork: { bind: "content.slug" } },
    { artwork: "/api/settings" }, { source: "/admin" }, { source: "//example.org" },
    { source: { bind: "meta.url", prefix: "unsafe" } }, { unknown: "missing" },
  ]) {
    assert.equal(studioSchema.safeParse({ ...design, home: { ...design.home, params } }).success, false);
  }
  for (const home of [
    { kind: "text", text: { bind: "param.label" } }, { kind: "image", src: { bind: "meta.a", fallback: "/api/public/logos/.." } },
    { kind: "text", text: { bind: "meta.key.toString()" } }, { kind: "feed", when: { featured: true } },
    { kind: "stack", when: { field: "credit" }, children: [{ id: "native", kind: "feed" }] },
    { kind: "text", text: "Conditional", when: { equals: "North" } }, { kind: "text", text: "Conditional", when: { not: true } },
  ]) assert.equal(studioSchema.safeParse({ ...design, home: { id: "scenario", ...home } }).success, false);
});

test("only explicitly image-bound post fields are design assets", () => {
  const studio: Studio = {
    version: 1, metadata: { first: { image: other, artwork: image } },
    overrides: { first: { id: "post", kind: "stack", children: [
      { id: "intro", kind: "opening" }, { id: "art", kind: "image", src: { bind: "meta.artwork" } },
      { id: "article", kind: "body" },
    ] } },
  };
  assert.deepEqual(designAssets({ ...defaultTheme, studio }), [image]);
});
