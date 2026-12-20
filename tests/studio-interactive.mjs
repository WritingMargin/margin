import assert from "node:assert/strict";

const byName = (target, role, name) => target.getByRole(role, { name, exact: true });
const control = (target, name) => byName(target, "button", name);

export function interactiveStudio(image) {
  return {
    version: 1, breakpoints: { compact: 620 },
    header: { id: "links", kind: "navigation", label: "Field menu", children: [
      { id: "to-home", kind: "link", text: "Home", href: "/" },
      { id: "to-privacy", kind: "link", text: "Privacy policy", href: "/privacy" },
    ] },
    home: { id: "interactive-home", kind: "stack", css: { maxWidth: 740 }, children: [
      { id: "field-title", kind: "text", as: "h1", text: "Field notes" },
      { id: "my-tabs", kind: "tabs", label: "Places", children: [
        { id: "east", kind: "text", label: "East", text: "At dawn" },
        { id: "west", kind: "text", label: "West", text: "At dusk" },
      ] },
      { id: "methods", kind: "accordion", label: "Methods", children: [
        { id: "equipment", kind: "text", label: "Equipment", text: "A portable soil sensor." },
        { id: "readings", kind: "text", label: "Readings", text: "Measure each hour." },
      ] },
      { id: "figures", kind: "gallery", label: "Field samples", css: { maxWidth: 260 }, children: [
        { id: "figure-one", kind: "image", label: "Figure 1", alt: "First sample", src: image },
        { id: "figure-two", kind: "image", label: "Figure 2", alt: "Second sample", src: image },
      ] },
      { id: "papers", kind: "collection", label: "Field library", searchable: true, filterable: true,
        source: { groupBy: "topic", limit: 2, slugs: ["sampling", "rain"] }, card: "compact-link" },
    ] },
  };
}

async function checkMenu(page) {
  const menu = byName(page, "navigation", "Field menu");
  const toggle = control(menu, "Field menu");
  await toggle.click();
  const privacy = byName(menu, "link", "Privacy policy");
  await privacy.focus();
  await privacy.press("Escape");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.ok(await toggle.evaluate(element => element.ownerDocument.activeElement === element));
  await page.setViewportSize({ width: 680, height: 844 });
  await privacy.waitFor();
  assert.equal(await toggle.isVisible(), false);
  await page.setViewportSize({ width: 320, height: 844 });
  await toggle.waitFor();
  assert.equal(await privacy.isVisible(), false);
}

async function checkPanels(page) {
  const east = byName(page, "tab", "East");
  const west = byName(page, "tab", "West");
  await east.press("ArrowRight");
  await byName(page, "tabpanel", "West").getByText("At dusk").waitFor();
  assert.equal(await west.getAttribute("aria-selected"), "true");
  assert.ok(await west.evaluate(element => element.ownerDocument.activeElement === element));
  await west.press("Home");
  await byName(page, "tabpanel", "East").waitFor();
  await west.click();
  const equipment = page.locator("summary").filter({ hasText: "Equipment" });
  await equipment.press("Enter");
  await page.getByText("A portable soil sensor.").waitFor();
  await equipment.press("ArrowDown");
  assert.ok(await page.locator("summary:focus").getByText("Readings").count() ||
    await page.locator("summary:focus").textContent() === "Readings");
}

async function checkGallery(page) {
  const group = byName(page, "region", "Field samples");
  const next = control(group, "Next slide");
  await next.click();
  await byName(group, "img", "Second sample").waitFor();
  assert.equal(await group.getByRole("status").textContent(), "2 of 2");
  await next.press("ArrowLeft");
  await byName(group, "img", "First sample").waitFor();
  await control(group, "Previous slide").click();
  await byName(group, "img", "Second sample").waitFor();
}

async function checkSearch(page) {
  const collection = page.locator("#collection-papers");
  const visible = collection.locator(".studio-card:visible");
  const search = byName(collection, "searchbox", "Search this collection");
  const filter = byName(collection, "combobox", "Filter by topic");
  assert.equal(await visible.count(), 2);
  await search.fill("fOrEsT");
  assert.equal(await visible.count(), 1);
  assert.match(await visible.innerText(), /Sampling in the forest/);
  await filter.selectOption("research");
  await collection.getByText("No matching posts").waitFor();
  assert.equal(await collection.locator(".studio-group-heading:visible").count(), 0);
  await search.fill("");
  assert.equal(await visible.count(), 1);
  assert.match(await visible.innerText(), /Soil moisture/);
  await control(collection, "Clear filters").click();
  assert.equal(await visible.count(), 2);
}

async function checkStatic(browser, base) {
  const tab = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 320, height: 720 } });
  try {
    await tab.goto(base + "/");
    await byName(tab, "link", "Privacy policy").waitFor();
    await tab.getByText("At dawn", { exact: true }).waitFor();
    await tab.getByText("At dusk", { exact: true }).waitFor();
    await tab.locator("summary").filter({ hasText: "Equipment" }).click();
    await tab.getByText("A portable soil sensor.").waitFor();
    assert.equal(await tab.locator("[data-gallery-slide]:visible").count(), 2);
    assert.equal(await tab.locator(".studio-card:visible").count(), 2);
    assert.equal(await tab.locator("[data-studio-control]:visible").count(), 0);
    assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally { await tab.close(); }
}

async function checkCanvas(admin, base) {
  await admin.goto(base + "/admin/designer/homepage");
  const canvas = admin.frameLocator('iframe[title="Publication preview"]');
  await byName(canvas, "tab", "West").click();
  await byName(canvas, "tabpanel", "West").waitFor();
  assert.equal(await canvas.locator("script").count(), 0);
  await byName(canvas, "searchbox", "Search this collection").fill("rainfall");
  assert.equal(await canvas.locator(".studio-card:visible").count(), 1);
  await control(canvas, "Next slide").click();
  await byName(canvas, "img", "Second sample").waitFor();
  assert.ok(await control(admin, "Save design").isDisabled());
}

export async function testStudioInteractions({ admin, page, base, tool, shot, inspect }) {
  const { revision, design } = await tool("get_blog_design");
  const size = page.viewportSize();
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 60, height: 40 } });
  const image = await tool("upload_design_asset", { input: {
    name: "sample.png", contentType: "image/png", data: png.toString("base64"),
  } }, 201);
  const studio = interactiveStudio(image.url);
  const { candidateId } = await tool("prepare_design", { input: { revision, changes: { studio } } });
  if (inspect) await inspect(candidateId);
  const saved = await tool("publish_design", { input: { revision, candidateId } });
  await page.setViewportSize({ width: 390, height: 844 });
  const response = await page.goto(base + "/");
  const markup = await response.text();
  assert.ok(!markup.includes("Unpublished control"));
  await checkMenu(page);
  await checkPanels(page);
  await checkGallery(page);
  await checkSearch(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  if (shot) await shot(page, "interactive-mobile");
  await checkStatic(page.context().browser(), base);
  await checkCanvas(admin, base);
  const history = await tool("list_design_history");
  const prior = await tool("restore_design", { input: { revision: saved.revision, id: history.history[0].id } });
  assert.deepEqual(prior.design.studio, design.studio);
  await page.setViewportSize(size);
  console.log("Passed live tabs, accordion, responsive menu, gallery, local filters, script-free fallbacks and sandboxed canvas.");
}
