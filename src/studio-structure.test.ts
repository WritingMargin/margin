import assert from "node:assert/strict";
import test from "node:test";
import { studioSchema } from "../shared/design-studio";
import { arrangedGroups } from "../shared/studio-components";
import { studioFrameKeys } from "../shared/studio-styles";

test("frames style any publication surface independently of a block tree", () => {
  const doc = {
    version: 1, tokens: { width: 1360 },
    frames: Object.fromEntries(studioFrameKeys.map(name => [name, {
      maxWidth: "$width", gridRows: 4, gridColumns: 2, overlapY: -16, position: "relative",
      rowStart: 1, rowSpan: 2, columnStart: 1, columnSpan: 2, zIndex: 2,
      compact: { columnStart: "auto", columnSpan: "auto", zIndex: "auto", bleed: "content" },
      wide: { bleed: "full" },
    }])),
  };
  assert.deepEqual(studioSchema.parse(doc), doc);
  assert.equal(studioSchema.safeParse({ ...doc, tokens: { width: "red" } }).success, false);
  assert.equal(studioSchema.safeParse({ ...doc, frames: { admin: {} } }).success, false);
  for (const frame of [
    { position: "fixed" }, { overlapY: -241 }, { zIndex: 13 }, { columnStart: 13 },
    { rowSpan: -1 }, { rowStart: "auto!important" }, { bleed: "all" }, { gridRows: 25 },
  ]) {
    assert.equal(studioSchema.safeParse({ ...doc, frames: { home: frame } }).success, false);
  }
});

test("partial groups retain all native content, including the heading and reviewer", () => {
  assert.deepEqual(arrangedGroups({ kind: "opening", groups: [{ layout: "row", parts: ["date", "tags"] }] }), [
    { layout: "row", parts: ["date", "tags"] },
    { layout: "stack", parts: ["cover", "readTime", "heading", "byline", "reviewer", "deck"] },
  ]);
  assert.deepEqual(arrangedGroups({ kind: "tools" }), [{ layout: "row", parts: ["share", "downloads"] }]);
});

test("grouping rejects duplicate parts, wrong regions and unknown style references", () => {
  const design = (groups: unknown) => ({
    version: 1, styles: { lead: { gap: 12 } },
    article: { kind: "stack", id: "paper", children: [
      { kind: "opening", id: "intro", groups }, { kind: "body", id: "reader" },
      { kind: "tools", id: "actions", groups: [{ parts: ["downloads", "share"] }] },
    ] },
  });
  const doc = design([{ parts: ["heading", "date"], style: "lead", layout: "grid" }]);
  assert.deepEqual(studioSchema.parse(doc), doc);
  for (const groups of [
    [], [{ parts: [] }], [{ parts: ["tags", "tags"] }], [{ parts: ["date"] }, { parts: ["date"] }],
    [{ parts: ["heading"], style: "unknown" }], [{ parts: ["body"] }], [{ parts: ["share"] }],
  ]) {
    assert.equal(studioSchema.safeParse(design(groups)).success, false);
  }
});
