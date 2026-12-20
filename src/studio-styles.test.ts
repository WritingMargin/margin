import assert from "node:assert/strict";
import test from "node:test";
import { studioSchema } from "../shared/design-studio";

const home = { id: "stories", kind: "feed" };

test("style tokens resolve in shared and local responsive styles and scoped CSS", () => {
  const studio = {
    version: 1,
    tokens: { ink: "#272727", type: "clamp(16px, 4vw, 48px)", space: 12 },
    breakpoints: { compact: 500, tablet: 900, wide: 1320 },
    styles: { headline: { fontSize: "$type", hover: { color: "$ink" }, tablet: { gap: "$space" } } },
    home: { ...home, style: "headline", css: { paddingLeft: "$space", gap: 12, compact: { gridColumns: 1 } } },
    customCSS: "#stories { color: var(--ink); width: 75%; } #stories:hover { scale: 1.02; }",
  };
  assert.deepEqual(studioSchema.parse(studio), studio);
  for (const tokens of [{}, { ...studio.tokens, space: 130 }, { ...studio.tokens, ink: 3 }]) {
    assert.equal(studioSchema.safeParse({ ...studio, tokens }).success, false);
  }
});

test("studio controls and raw CSS share declaration limits", () => {
  for (const input of [
    { customCSS: "body { color: #112233 }" },
    { customCSS: "#stories { background-image: url(https://example.org); }" },
    { customCSS: "#stories { position: fixed; }" },
    { customCSS: "#stories:hover { font-size: 3px; }" },
    { customCSS: "#missing { color: #112233 }" },
    { breakpoints: { wide: 800 } },
    { tokens: { danger: "url(https://example.org)" } },
    { styles: { x: { margin: -20 } } },
    { styles: { x: { backgroundImage: "/admin" } } },
    { styles: { x: { gradient: "linear-gradient(0deg, #abcdef, url(x))" } } },
    { styles: { x: { wide: { fontSize: "clamp(30px, 3vw, 20px)" } } } },
  ]) {
    assert.equal(studioSchema.safeParse({ version: 1, home, ...input }).success, false, JSON.stringify(input));
  }
});

test("native parts can only style registered targets and hide optional elements", () => {
  const doc = { version: 1, styles: { label: { fontWeight: 600, compact: { fontSize: 16 } } } };
  const feed = { ...home, parts: { postTitle: "label" }, hiddenParts: ["postSummary"] };
  assert.deepEqual(studioSchema.parse({ ...doc, home: feed }).home, feed);
  for (const patch of [
    { hiddenParts: ["postTitle"] },
    { hiddenParts: ["postSummary", "postSummary"] },
    { hiddenParts: ["downloads"] },
    { parts: { postTitle: "missing" } },
    { parts: { caption: "label" } },
    { parts: { "*": "label" } },
  ]) {
    assert.equal(studioSchema.safeParse({ ...doc, home: { ...feed, ...patch } }).success, false);
  }
});
