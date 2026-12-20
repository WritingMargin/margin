import assert from "node:assert/strict";

const title = { bind: "content.title" };
const link = (id, extra = {}) => ({ id, kind: "link", href: { bind: "content.url" }, text: title, ...extra });
const third = "Wetland survey";

function queryLayout(image) {
  return {
    version: 1,
    queries: {
      field: { limit: 4, sort: "title" },
      manuals: { limit: 1, contentType: "guide" },
      index: { limit: 1, paginate: true, sort: "title" },
      future: { limit: 1, slugs: ["wetland-survey"] },
    },
    header: { id: "manual", kind: "navigation", label: "Manuals", query: "manuals", children: [link("manual-link")] },
    home: { id: "front", kind: "stack", children: [
      { id: "heading", kind: "text", as: "h1", text: "Field library" },
      { id: "plates", kind: "gallery", label: "Field illustrations", query: "field", css: { maxWidth: 280 }, children: [
        { id: "plate", kind: "image", src: image, alt: title },
      ] },
      { id: "tabs", kind: "tabs", label: "Field index", children: [link("entry", { query: "field" })] },
      { id: "future", kind: "text", text: { ...title, prefix: "Now available · " }, query: "future", empty: "Next report pending" },
    ] },
    article: { id: "paper", kind: "stack", children: [
      { id: "title", kind: "opening" }, { id: "body", kind: "body" },
      { id: "more", kind: "accordion", query: "manuals", children: [link("further-reading")] },
      { id: "context", kind: "text", text: { ...title, prefix: "Reading · " } },
    ] },
    pages: { index: { kind: "collection", id: "archive", query: "index" } },
  };
}

async function testCandidate(tool, candidateId) {
  const opts = { candidateId, width: 390 };
  const review = await tool("test_design_interactions", { ...opts, steps: [
    { action: "click", nodeId: "plates", selector: "[data-gallery-next]" },
    { action: "check", nodeId: "plates", selector: "[data-gallery-slide]:not([hidden])", expect: { text: "Soil moisture after rainfall" } },
    { action: "key", nodeId: "tabs", selector: "[role=tab]", key: "ArrowRight" },
    { action: "check", nodeId: "tabs", selector: "[role=tab]", index: 1, expect: { selected: true, count: 2 } },
  ] });
  assert.equal(review.passed, true, JSON.stringify(review.steps));
  const { portable } = await tool("inspect_design", { candidateId, portable: true });
  assert.equal(portable.design.studio.queries.field.limit, 4);
}

async function checkPublishedQuery(page, base, tool) {
  const initial = await page.goto(base + "/");
  assert.doesNotMatch(await initial.text(), /Unpublished control|"queries":/);
  await page.getByText("Next report pending", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "Soil moisture after rainfall", exact: true }).waitFor();
  const draft = await tool("create_post", { input: {
    slug: "wetland-survey", title: third, status: "draft", content: "A new observation.",
  } }, 201);
  const response = await page.reload();
  assert.doesNotMatch(await response.text(), /Wetland survey/);
  const post = await tool("update_post", { id: draft.id, action: "publish", input: { revision: draft.revision } });
  try {
    await page.reload();
    await page.getByText("Now available · " + third, { exact: true }).waitFor();
    await page.getByRole("button", { name: "Previous slide" }).click();
    await page.getByRole("img", { name: third, exact: true }).waitFor();
    await page.getByRole("tab", { name: third, exact: true }).click();
    await page.getByRole("tabpanel", { name: third, exact: true }).getByRole("link").click();
    await page.waitForURL(base + "/post/wetland-survey");
    await page.getByText("Reading · " + third, { exact: true }).waitFor();
    await page.locator("[data-studio-id=more] summary").press("Enter");
    await page.locator("[data-studio-id=further-reading]").waitFor();
    await page.goto(base + "/pages/index");
    await page.locator('a[rel="next"]').click();
    await page.getByRole("link", { name: "Soil moisture after rainfall", exact: true }).waitFor();
  } finally {
    await tool("update_post", { id: post.id, action: "unpublish", input: { revision: post.revision } });
  }
  const after = await page.goto(base + "/");
  assert.doesNotMatch(await after.text(), /Wetland survey/);
  await page.getByText("Next report pending", { exact: true }).waitFor();
}

export async function checkQueryPublication({ base, page, tool }) {
  const { revision, design } = await tool("get_blog_design");
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 80, height: 50 } });
  const image = await tool("upload_design_asset", { input: {
    name: "plate.png", contentType: "image/png", data: png.toString("base64"),
  } }, 201);
  const studio = queryLayout(image.url);
  const { candidateId } = await tool("prepare_design", { input: { revision, changes: { studio } } });
  await testCandidate(tool, candidateId);
  const saved = await tool("publish_design", { input: { revision, candidateId } });
  try {
    await checkPublishedQuery(page, base, tool);
    assert.equal((await tool("get_blog_design")).revision, saved.revision);
  } finally {
    const history = await tool("list_design_history");
    const restored = await tool("restore_design", { input: { revision: saved.revision, id: history.history[0].id } });
    assert.deepEqual(restored.design.studio, design.studio);
  }
  console.log("Passed live named queries in galleries, tabs, navigation, articles and paginated pages across publication and unpublication.");
}
