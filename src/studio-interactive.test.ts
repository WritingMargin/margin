import { test } from "node:test";
import assert from "node:assert/strict";
import { studioSchema } from "../shared/design-studio";
import { interactiveKinds } from "../shared/studio-interactive";
import { newBlock } from "./designer/layout-model";

const text = { id: "content", kind: "text", text: "Observation" };
const accepts = (fields: object) => studioSchema.safeParse({ version: 1, home: { id: "item", ...fields } }).success;

test("the visual editor creates valid, transferable interactive blocks", () => {
  for (const kind of interactiveKinds) {
    const home = newBlock(kind, { version: 1 });
    const value = { version: 1, home };
    assert.deepEqual(studioSchema.parse(JSON.parse(JSON.stringify(value))), value);
    assert.equal(studioSchema.safeParse({ version: 1, cards: { custom: home } }).success, false);
  }
  assert.ok(accepts({ kind: "collection", searchable: true, filterable: true, source: { limit: 2 } }));
  assert.ok(accepts({ kind: "accordion", initial: 0, children: [text] }));
});

test("interactive lists and reader controls have bounded placement", () => {
  for (const fields of [
    { kind: "tabs", initial: 1, children: [text] },
    { kind: "gallery", children: [text] },
    { kind: "navigation", children: [text] },
    { kind: "tabs", children: [] },
    { kind: "accordion", children: [{ id: "nested", kind: "stack", children: [{ id: "signup", kind: "newsletter" }] }] },
    { kind: "tabs", children: Array.from({ length: 13 }, (_, i) => ({ ...text, id: "panel-" + i })) },
    { kind: "accordion", children: [text], label: "x".repeat(81) },
    { kind: "text", text: "Hello", searchable: true },
    { kind: "collection", source: { limit: 3 }, filterable: 1 },
  ]) assert.equal(accepts(fields), false, JSON.stringify(fields));
});
