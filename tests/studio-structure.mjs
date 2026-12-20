import assert from "node:assert/strict";

const studio = {
  version: 1,
  frames: { article: { maxWidth: 1320 }, guide: { maxWidth: 960 }, header: { bleed: "full" } },
  styles: { intro: { gap: 26, compact: { gap: 12 } } },
  article: { id: "struct-page", kind: "stack", children: [
    { id: "struct-opening", kind: "opening", groups: [
      { layout: "grid", style: "intro", parts: ["heading", "date"] },
      { layout: "row", parts: ["tags", "readTime"] },
    ] },
    { id: "struct-body", kind: "body" },
    { id: "struct-tools", kind: "tools", groups: [{ parts: ["downloads", "share"] }] },
  ] },
};

async function verifyReader(tab, base) {
  await tab.goto(base + "/post/rain");
  await tab.locator("[data-studio-native=share] .article-share-button").waitFor();
  assert.equal(await tab.locator("[data-margin-region=opening] h1").count(), 1);
  assert.equal(await tab.locator("[data-margin-region=body]").count(), 1);
  assert.deepEqual(await tab.locator("[data-studio-native]").evaluateAll(nodes =>
    nodes.map(node => node.dataset.studioNative)), [
    "heading", "date", "tags", "readTime", "cover", "byline", "reviewer", "deck", "downloads", "share",
  ]);
  const width = selector => tab.locator(selector).evaluate(node => Math.round(node.getBoundingClientRect().width));
  assert.equal(await width(".public-blog > main"), 1320);
  assert.equal(await width(".public-blog > header"), await tab.evaluate(() => document.documentElement.clientWidth));
  const group = tab.locator("[data-margin-region=opening] [data-studio-group]").first();
  const gap = () => group.evaluate(node => getComputedStyle(node).gap);
  assert.equal(await gap(), "26px");
  await tab.setViewportSize({ width: 390, height: 844 });
  assert.equal(await gap(), "12px");
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await tab.locator("[data-studio-native=downloads] summary").click();
  await tab.locator("[data-studio-native=downloads] nav").waitFor();
  await tab.setViewportSize({ width: 1600, height: 1000 });
  await tab.goto(base + "/post/sampling");
  assert.equal(await width(".public-blog > main"), 960);
}

async function verifyInspector(tab, base) {
  await tab.goto(base + "/admin/designer/homepage");
  await tab.getByRole("tab", { name: "Layout", exact: true }).click();
  await tab.getByRole("combobox", { name: "Design section" }).selectOption("article");
  await tab.getByText("Page frame", { exact: true }).click();
  await tab.getByRole("combobox", { name: "Frame edges" }).selectOption("full");
  await tab.locator('[data-block="struct-opening"]').click();
  await tab.getByText("Arrange components", { exact: true }).click();
  await tab.getByRole("combobox", { name: "Component", exact: true }).selectOption("heading");
  await tab.getByRole("button", { name: "Move Heading down" }).click();
  const proof = tab.frameLocator('iframe[title="Publication preview"]');
  await proof.locator("[data-studio-native=date] + [data-studio-native=heading] h1").waitFor();
  await tab.getByRole("combobox", { name: "Place in" }).selectOption({ label: "New group" });
  await proof.locator('[data-studio-group="3"] [data-studio-native=heading] h1').waitFor();
}

export async function checkStudioStructure({ admin, tool, base }) {
  const tab = await admin.context().newPage();
  await tab.setViewportSize({ width: 1600, height: 1000 });
  const { revision } = await tool("get_blog_design");
  const { candidateId } = await tool("prepare_design", { input: { revision, changes: { studio } } });
  const saved = await tool("publish_design", { input: { revision, candidateId } });
  try {
    await verifyReader(tab, base);
    await verifyInspector(tab, base);
    assert.equal((await tool("get_blog_design")).revision, saved.revision);
  } finally {
    await tab.close();
    const { history } = await tool("list_design_history");
    await tool("restore_design", { input: { revision: saved.revision, id: history[0].id } });
  }
  console.log("Passed article grouping, native reader controls, responsive frames and unpublished layout edits.");
}
