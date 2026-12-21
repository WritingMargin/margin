// Full owner, reader and MCP workflow on a disposable mounted publication.
// Set MARGIN_BROWSER_SERVER and MARGIN_BROWSER_EMBEDDED=1 to test a package.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { checkQueryPublication } from "./studio-queries.mjs";
import { checkStudioLibrary } from "./studio-library.mjs";
import { checkDynamic, checkFieldEditor } from "./studio-dynamic.mjs";
import { testStudioInteractions } from "./studio-interactive.mjs";
import { checkStudioStructure } from "./studio-structure.mjs";
import { reviewStyle, reviewInteractions } from "./studio-intelligence.mjs";
import { samplePages, checkPages, checkLivePage } from "./studio-pages.mjs";
import { startPeerReviewFixture } from "./fixtures/peer-research-server.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
process.env.CHROMIUM_EXECUTABLE ||= chromium.executablePath();
const fixture = await startPeerReviewFixture({ embedded: process.env.MARGIN_BROWSER_EMBEDDED === "1", mount: "/journal" });
const { base, mailbox } = fixture;
const origin = new URL(base).origin;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, headless: true });
const screenshots = path.resolve(process.env.MARGIN_BROWSER_SCREENSHOTS || "artifacts/design-studio");
await mkdir(screenshots, { recursive: true });
const errors = [];
const owner = await browser.newContext({ viewport: { width: 1440, height: 920 } });
const reader = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
const admin = await owner.newPage();
const page = await reader.newPage();
for (const tab of [page, admin]) {
  tab.setDefaultTimeout(10000);
  tab.on("pageerror", error => errors.push(error.message));
}
const button = (tab, name) => tab.getByRole("button", { name, exact: true });
const shot = (tab, name) => tab.screenshot({ path: path.join(screenshots, name + ".png"), animations: "disabled" });
async function request(context, route, method = "GET", data) {
  const response = await context.request.fetch(base + route, { method, data, headers: { Origin: origin } });
  assert.ok(response.ok(), route + " " + response.status() + " " + (await response.text()).slice(0, 240));
  return response.json();
}

async function connect() {
  const { token } = await request(owner, "/api/tokens", "POST", { name: "Publication design test", role: "owner" });
  let id = 0;
  async function rpc(method, params) {
    const response = await fetch(base + "/mcp", {
      method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json",
        Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-03-26" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.ok(!payload.error, JSON.stringify(payload.error));
    return payload.result;
  }
  await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "study", version: "1" } });
  const capabilities = await rpc("resources/read", { uri: "margin://design/capabilities" });
  assert.equal(JSON.parse(capabilities.contents[0].text).version, 1);
  const tools = (await rpc("tools/list", {})).tools.map(tool => tool.name);
  for (const name of ["prepare_design", "preview_design", "inspect_design", "publish_design", "restore_design"]) assert.ok(tools.includes(name));
  return async (name, args = {}, status = 200) => {
    const response = await rpc("tools/call", { name, arguments: args });
    const result = response.structuredContent;
    if (status === 200 && !response.isError && (["render_design", "compare_designs"].includes(name) || args.includeScreenshot)) {
      const images = response.content.filter(item => item.type === "image");
      assert.equal(images.length, name === "compare_designs" ? 3 : 1);
      for (const item of images) {
        assert.equal(item.mimeType, "image/png");
        assert.equal(Buffer.from(item.data, "base64").readUInt32BE(16), args.width);
      }
    }
    assert.equal(result?.status, status, name + " " + JSON.stringify(result?.data).slice(0, 300));
    return result.data;
  };
}

const quote = "The soil retained more water under shelter.";
const note = "Verify against the winter dataset.";
const content = "## Method\n\n" + quote + "\n\n## Observations\n\nWe returned after six hours.\n\n## References\n\n[Field handbook](https://example.org)";
async function seed() {
  await request(owner, "/api/setup", "POST", { email: "owner@example.test", password: "fixture-only-password", setupToken: "local-review-fixture" });
  await request(owner, "/api/settings/interactions", "PUT", { enabled: true, notes: true, questions: "open", editPolicy: "keep" });
  const create = data => request(owner, "/api/posts", "POST", { content, status: "published", ...data });
  await create({ title: "Unpublished control", slug: "draft", status: "draft" });
  await create({ title: "Sampling in the forest", slug: "sampling", tags: ["methods"], contentType: "guide" });
  const post = await create({ title: "Soil moisture after rainfall", excerpt: "Summary for the listing", slug: "rain", tags: ["research"], tableOfContents: "top" });
  await request(reader, "/api/public/comment-auth/email", "POST", { email: "reader@example.test", returnTo: "/journal/post/rain" });
  await request(reader, "/api/public/comment-auth/confirm", "POST", { token: mailbox.at(-1).verificationToken });
  await request(reader, "/api/public/posts/" + post.id + "/notes", "POST", { revision: post.revision, quote, body: note });
  return post;
}

const heading = { id: "headline", kind: "text", text: "Field notes", as: "h1", style: "masthead" };
const feed = { id: "archive", kind: "feed", hiddenParts: ["postIndex"], parts: { postTitle: "title" } };
const grid = { id: "columns", kind: "grid", columns: { wide: ["2fr", "1fr"], compact: ["1fr"] }, gap: 24, children: [
  { id: "lead", kind: "collection", source: { limit: 1, tag: "research" }, card: "study" },
  { id: "guides", kind: "collection", source: { limit: 2, tag: "methods" }, card: "compact-link" },
] };
function surface(prefix, contents) {
  return { id: prefix, kind: "stack", children: ["opening", "body", "tools", "related", "comments"].map(kind =>
    ({ id: prefix + "-" + kind, kind, ...(kind === "body" ? { contents } : {}) })) };
}
const studio = {
  version: 1, pages: samplePages, tokens: { ink: "#173e35" },
  reader: { guideStart: "collapsed", guidePosition: "left" },
  breakpoints: { compact: 680, tablet: 980, wide: 1280 },
  customCSS: "#headline { letter-spacing: -1px; }",
  header: { id: "brand", kind: "link", text: "Field Methods", href: { bind: "blog.url" } },
  footer: { id: "policy", kind: "link", text: "Privacy", href: "/privacy" },
  styles: { title: { fontSize: 27, color: "$ink" }, masthead: { color: "$ink", font: "serif", fontSize: 52, compact: { fontSize: 32 }, dark: { color: "#def5ea", background: "#173e35" }, print: { color: "#000000" } } },
  cards: { study: { id: "paper", kind: "link", text: { bind: "content.title" }, href: { bind: "content.url" }, css: { fontSize: 24 } } },
  home: { id: "front", kind: "stack", children: [heading, grid, feed] },
  article: surface("paper-page", "right"),
  guide: surface("manual", "top"),
};

function studioWithTitle(text) {
  return { ...studio, home: { ...studio.home, children: [{ ...heading, text }, grid, feed] } };
}

async function fits(tab) {
  assert.ok(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Page exceeds viewport");
}

async function visualAndPortable(tool, revision, candidateId) {
  const catalog = await tool("list_design_components");
  assert.equal(catalog.visualReview.available, true);
  assert.equal(catalog.nativeParts.postIndex.hide, true);
  const opts = { candidateId, width: 390, height: 844 };
  const rendered = await tool("render_design", { ...opts, path: "/pages/research-library", fullPage: true });
  assert.match(rendered.title, /Research library/);
  assert.equal(rendered.pageWidth, 390);
  const inspected = await tool("inspect_element", { ...opts, nodeId: "archive", part: "postTitle" });
  assert.equal(inspected.elements[0].styles["font-size"], "27px");
  assert.equal(inspected.elements[0].styles.color, "rgb(23, 62, 53)");
  const audit = await tool("audit_design", opts);
  assert.ok(audit.contrastChecked > 0);
  assert.ok(!audit.issues.some(item => item.kind === "horizontal-overflow"));
  const menu = await tool("inspect_element", { ...opts, width: 320, path: "/post/rain", selector: ".article-actions .share-menu" });
  assert.equal(menu.elements[0].visible, false);
  const comparison = await tool("compare_designs", opts);
  assert.ok(comparison.changedPixels > 0);
  const png = await page.screenshot({ clip: { x: 0, y: 0, width: 40, height: 40 } });
  const asset = await tool("upload_design_asset", { input: { name: "mark.png", contentType: "image/png", data: png.toString("base64") } }, 201);
  const { assets } = await tool("list_design_assets");
  assert.ok(assets.some(file => file.url === asset.url));
  const theme = await tool("export_design_theme", { input: { revision, candidateId, changes: { logo: asset.url } } });
  assert.equal(theme.format, "margin-theme");
  assert.equal(theme.assets[0].data, png.toString("base64"));
  const imported = await tool("import_design_theme", { input: { revision, theme } });
  assert.ok(imported.candidateId && imported.design.logo);
  assert.equal((await tool("get_blog_design")).revision, revision);
  console.log("Passed MCP rendering, computed styles, audit, pixel comparison and portable asset round trip.");
}

async function proposal(tool) {
  const { revision } = await tool("get_blog_design");
  await checkDynamic(page, tool, revision);
  const draft = await tool("prepare_design", { input: { revision, changes: { studio, homepage: { showSearch: true } } } });
  const change = { op: "set", surface: "home", id: "headline", changes: { text: "Field studies" } };
  const { candidateId } = await tool("prepare_design", { input: { revision, candidateId: draft.candidateId, operations: [change] } });
  const info = await tool("inspect_design", { candidateId, portable: true });
  assert.ok(info.headings.some(item => item.text === "Field studies"));
  assert.deepEqual(info.topics, ["methods", "research"]);
  assert.ok(!JSON.stringify(info).includes("Unpublished control"));
  assert.equal(info.portable.design.name, undefined);
  const imported = await tool("prepare_design", { input: { revision, portable: info.portable } });
  assert.deepEqual(imported.design.studio, studioWithTitle("Field studies"));
  const invalid = { ...info.portable, version: 999 };
  await tool("prepare_design", { input: { revision, portable: invalid } }, 400);
  await visualAndPortable(tool, revision, candidateId);
  await reviewStyle(tool, revision, candidateId);
  const preview = await tool("preview_design", { input: { candidateId } });
  const response = await page.goto(preview.previewUrl);
  assert.match(response.headers()["cache-control"], /no-store/);
  assert.match(response.headers()["x-robots-tag"], /noindex/);
  await page.getByText(/Private design preview/).waitFor();
  await fits(page);
  await shot(page, "private-home");
  await page.locator('[data-studio-id="paper"]').click();
  assert.ok(page.url().startsWith(preview.previewUrl + "post/rain"));
  await page.getByText(quote, { exact: true }).waitFor();
  assert.ok(!(await page.content()).includes(note));
  assert.equal(await page.locator("script").count(), 0);
  assert.ok(!(await (await owner.request.get(base + "/")).text()).includes("Field studies"));
  const published = await tool("publish_design", { input: { revision, candidateId } });
  await tool("publish_design", { input: { revision, candidateId: draft.candidateId } }, 409);
  await tool("revoke_design_preview", { id: preview.id });
  assert.equal((await reader.request.get(preview.previewUrl)).status(), 404);
  console.log("Passed MCP discovery, refinement, published-only inspection, private navigation, conflict and revocation.");
  return published;
}

async function publication(post) {
  const html = await (await page.goto(base + "/")).text();
  assert.ok(!html.includes("--margin-origin"));
  assert.ok(html.includes("Field studies") && !html.includes("Unpublished control"));
  const headline = page.locator('[data-studio-id="headline"]');
  await page.locator('[data-margin-region="feed"] input').first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await fits(page);
    if (width === 390 || width === 1440) await shot(page, "live-" + width);
  }
  assert.equal(await headline.evaluate(el => getComputedStyle(el).fontSize), "32px");
  await page.emulateMedia({ colorScheme: "dark" });
  assert.equal(await headline.evaluate(el => getComputedStyle(el).color), "rgb(222, 245, 234)");
  await page.emulateMedia({ colorScheme: "light", media: "print" });
  assert.equal(await headline.evaluate(el => getComputedStyle(el).color), "rgb(0, 0, 0)");
  await page.emulateMedia({ media: "screen", reducedMotion: "reduce" });
  await page.setViewportSize({ width: 768, height: 844 });
  await page.evaluate(() => { document.documentElement.style.zoom = "200%"; });
  await fits(page);
  await page.evaluate(() => { document.documentElement.style.zoom = ""; });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.locator('[data-margin-region="feed"] .journal-search input').fill("Sampling");
  await page.waitForURL(/q=Sampling/);
  await page.locator('[data-studio-id="paper"]').click();
  await page.locator(".passage-article-content").waitFor();
  await fits(page);
  const download = page.locator(".article-actions .article-downloads > summary").first();
  assert.ok(await download.evaluate(el => el.clientHeight < 55), "Download label should fit on one line");
  for (const selector of [".article-share", ".article-downloads"]) {
    const control = page.locator(".article-actions " + selector).first();
    await control.locator("summary").click();
    const menu = await control.locator(":scope > :nth-child(2)").boundingBox();
    assert.ok(menu.x >= 0 && menu.x + menu.width <= 320, "The article menu should fit at 320px");
    await control.locator("summary").click();
  }
  assert.equal(await page.getByText(quote, { exact: true }).count(), 1);
  const toc = page.locator("details.studio-contents");
  assert.equal(await toc.evaluate(el => el.open), false);
  await toc.locator("summary").press("Enter");
  await toc.getByRole("link", { name: "References" }).click();
  await shot(page, "paper-mobile");
  const citation = base + "/post/rain?view=standard#" + new URLSearchParams({ cite: "1", quote, at: "0", rev: post.revision });
  await page.goto(citation);
  await page.getByText("Cited passage highlighted", { exact: true }).waitFor();
  await button(page, "Dismiss citation highlight").click();
  await button(page, "Notes").click();
  await page.getByText(note, { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".guide-companion-panel").count(), 0);
  await page.goto(base + "/post/sampling");
  await button(page, "Open guide").waitFor();
  assert.ok((await page.locator(".guide-companion").boundingBox()).x < 50);
  await button(page, "Open guide").press("Enter");
  await page.locator(".guide-companion-panel").waitFor();
  const saved = page.waitForResponse(response => response.url().endsWith("/guide-steps") && response.request().method() === "PUT");
  await page.getByRole("checkbox", { name: "Mark step complete" }).click();
  assert.equal((await saved).status(), 200);
  await page.getByText(/1 of 3 complete/).waitFor();
  await page.reload();
  await button(page, "Open guide").press("Enter");
  await page.locator(".guide-companion-panel").waitFor();
  await page.getByText(/1 of 3 complete/).waitFor();
  console.log("Passed responsive feed, keyboard contents, citation, private note and saved guide progress.");
}

async function noScripts() {
  const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 320, height: 760 } });
  const tab = await context.newPage();
  try {
    await tab.goto(base + "/");
    await tab.locator('[data-studio-id="paper"]').click();
    await tab.getByText(quote, { exact: true }).waitFor();
    await fits(tab);
    await tab.getByRole("link", { name: "Field handbook" }).waitFor();
  } finally { await context.close(); }
}
async function alternateDesigns(tool) {
  const { revision } = await tool("get_blog_design");
  const article = { id: "stories", kind: "feed" };
  const title = (text, font) => ({ id: "title", kind: "text", as: "h1", text, css: { font, fontSize: 42 } });
  const versions = [
    ["essay", [title("An essay journal", "serif"), article]],
    ["magazine", [title("Field photography", "oswald"), { id: "covers", kind: "collection", source: { limit: 2 }, card: "cover-story" }, article]],
    ["index", [title("Research index", "plex-mono"), { id: "topics", kind: "topics" }, grid, article]],
  ];
  for (const [id, children] of versions) {
    const home = { id: "front", kind: "stack", children, css: { maxWidth: id === "essay" ? 680 : 1080 } };
    const { candidateId } = await tool("prepare_design", { input: { revision, changes: { studio: { home, customCSS: null } } } });
    const grant = await tool("preview_design", { input: { candidateId } });
    await page.goto(grant.previewUrl);
    await page.getByRole("heading", { name: children[0].text }).waitFor();
    await fits(page);
    await shot(page, id);
    await page.setViewportSize({ width: 1440, height: 920 });
    await fits(page);
    await shot(page, id + "-desktop");
    await page.setViewportSize({ width: 320, height: 844 });
    await tool("revoke_design_preview", { id: grant.id });
  }
  const history = await tool("list_design_history");
  const restored = await tool("restore_design", { input: { revision, id: history.history[0].id } });
  assert.equal(restored.design.studio, undefined);
  await page.goto(base + "/post/rain");
  await button(page, "Notes").click();
  await page.getByText(note, { exact: true }).waitFor();
  console.log("Passed three alternative MCP layouts and restore with reader state preserved.");
}

async function checkArticleHeading(post) {
  await admin.goto(base + "/admin/posts/" + post.id);
  await admin.locator(".rich-writer-content").waitFor();
  assert.equal(await admin.locator(".pad-subtitle").count(), 0);
  await admin.locator(".pad-title").press("Enter");
  await admin.locator(".rich-writer-content:focus").waitFor();
  await page.goto(base + "/");
  await page.getByText("Summary for the listing", { exact: true }).waitFor();
  await page.goto(base + "/post/rain");
  await page.locator(".article-heading h1").waitFor();
  assert.equal(await page.locator(".article-deck").count(), 0);
}

async function checkArticleTheme() {
  await admin.goto(base + "/admin/designer/homepage");
  const proof = admin.frameLocator('iframe[title="Publication preview"]');
  const click = name => button(admin, name).click();
  const apply = async name => {
    await click("Preview " + name + " template");
    await click("Use " + name + " template");
  };
  const background = color => proof.locator('.public-section-article[style*="--blog-background:' + color + '"]').waitFor();
  await admin.getByRole("tab", { name: "Templates" }).click();
  await apply("Notebook");
  await click("Article theme");
  await background("#f5f5ed");
  await shot(admin, "article-theme");
  await apply("Essay");
  await admin.getByRole("combobox", { name: "Design section" }).selectOption("homepage");
  await apply("Midnight");
  await click("Article theme");
  await background("#fbf8f1");
  await click("Use homepage theme");
  await background("#17212b");
  await proof.locator(".article-layout-centered").waitFor();
  await admin.getByRole("tab", { name: "Customize" }).click();
  await admin.getByLabel("Customize settings").selectOption("style");
  await admin.getByLabel("Background hex color").fill("#001234");
  await background("#001234");
  await click("Reset Background to homepage");
  await background("#17212b");
  await admin.goto("about:blank");
}

async function designer(tool) {
  await admin.goto(base + "/admin/designer/homepage");
  const proof = admin.frameLocator('iframe[title="Publication preview"]');
  await proof.locator(".public-nav").waitFor();
  assert.equal(await proof.locator("script").count(), 0);
  await shot(admin, "starters");
  await admin.getByRole("tab", { name: "Templates", exact: true }).click();
  await admin.getByRole("button", {name: /^Preview .* template$/}).first().click();
  await admin.getByRole("button", {name: /^Use .* template$/}).waitFor();
  await shot(admin, "templates");
  assert.equal(await button(admin, "Save design").isEnabled(), false);
  await admin.getByRole("button", {name: /^Use .* template$/}).click();
  await button(admin, "Undo template").click();
  assert.equal(await button(admin, "Save design").isEnabled(), false);
  await admin.getByRole("tab", { name: "Templates", exact: true }).press("ArrowLeft");
  await admin.getByRole("tab", { name: "Customize", selected: true }).waitFor();
  await admin.getByLabel("Customize settings").waitFor();
  await shot(admin, "customize");
  await admin.getByRole("tab", { name: "JSON", exact: true }).click();
  await admin.locator(".cm-editor").waitFor();
  await shot(admin, "json");
  await admin.getByRole("tab", { name: "Layout", exact: true }).click();
  const surface = admin.getByRole("combobox", { name: "Design section" });
  await surface.selectOption("article");
  await button(admin, "Contents rail").waitFor();
  await proof.getByText(quote, { exact:true }).waitFor();
  await shot(admin,"articles");
  await surface.selectOption("guide");
  await button(admin, "Reading column").waitFor();
  await proof.getByRole("heading", {name:"Sampling in the forest"}).first().waitFor();
  await surface.selectOption("homepage");
  await checkPages(admin);
  await checkFieldEditor(admin);
  await button(admin, "Photo magazine").click();
  await button(admin, "Change layout").click();
  await button(admin, "New card").waitFor();
  await button(admin, "Use standard layout").waitFor();
  await button(admin, "Cancel").click();
  await button(admin, "Photo magazine").waitFor({ state: "hidden" });
  const headline = proof.locator('[data-studio-id="headline"]');
  await headline.waitFor();
  await headline.evaluate(async () => document.fonts.ready.then(() => true));
  const postTitle = proof.locator(".journal-post-body h2").first();
  await postTitle.waitFor();
  assert.ok(await postTitle.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 20), "Post titles should stand out from summaries");
  await shot(admin, "editor");
  await headline.click();
  await button(admin, "Back to outline").waitFor();
  await admin.getByLabel("Text source").selectOption("");
  await admin.getByRole("textbox", {name:"Text",exact:true}).fill("Field studies");
  await proof.getByRole("heading", {name:"Field studies",exact:true}).waitFor();
  assert.equal((await tool("get_blog_design")).design.studio, undefined);
  await shot(admin, "inspector");
  await button(admin, "Back to outline").click();
  await button(admin, "Mobile preview").click();
  assert.equal(await headline.evaluate(el => el.ownerDocument.defaultView.innerWidth), 390);
  await button(admin, "Expand preview").click();
  await admin.getByRole("dialog", {name:"Expanded page preview"}).frameLocator("iframe").getByText("Field studies",{exact:true}).waitFor();
  await button(admin,"Close preview").click();
  await button(admin, "Desktop preview").click();
  await headline.waitFor();
  await button(admin, "Review draft").click();
  const dialog = admin.getByRole("dialog", { name: /^(Review draft|Design drafts & history)$/ });
  await button(dialog, "Preview draft").click();
  const preview = dialog.frameLocator("iframe");
  await preview.getByText(/Private design preview/).waitFor();
  await preview.locator(".studio-card").first().waitFor();
  await preview.locator(".public-nav").evaluate(async element => {
    await document.fonts.ready;
    if (getComputedStyle(element).display !== "flex") throw Error("Draft preview stylesheet did not load");
    if (document.scripts.length) throw Error("Unexpected script in the private preview");
  });
  assert.equal(await dialog.locator("iframe").getAttribute("sandbox"), "allow-same-origin");
  assert.ok((await dialog.locator("iframe").boundingBox()).width > 900, "Desktop draft preview should use the available width");
  await shot(admin, "review");
  await button(dialog, "Revoke preview").click();
  await button(dialog, "Preview draft").waitFor();
  await button(dialog, "Publish draft").click();
  await dialog.waitFor({ state: "hidden" });
  const published = await tool("get_blog_design");
  assert.equal(published.design.studio.home.kind, "stack");
  await button(admin, "Versions").click();
  await button(dialog,"Restore").first().waitFor();
  await shot(admin,"versions");
  await button(dialog, "Design assets").click();
  const library = admin.getByRole("dialog", { name: "Design assets", exact: true });
  await library.getByText("mark.png", { exact: true }).first().waitFor();
  const buffer = await admin.screenshot({ clip: { x: 0, y: 0, width: 32, height: 32 } });
  await library.locator('input[type="file"]').setInputFiles({ name: "logo.png", mimeType: "image/png", buffer });
  await library.getByText("logo.png", { exact: true }).waitFor();
  await shot(admin, "asset-library");
  await button(library, "Close design assets").click();
  const themeFile = admin.waitForEvent("download");
  await button(dialog, "Export theme").click();
  const themeDownload = await themeFile;
  assert.ok(themeDownload.suggestedFilename().endsWith(".margin-theme"));
  assert.equal(JSON.parse(await readFile(await themeDownload.path(), "utf8")).format, "margin-theme");
  await dialog.locator('input[type="file"]').setInputFiles({ name: "review.margin-theme", mimeType: "application/json", buffer: await readFile(await themeDownload.path()) });
  await button(dialog, "Edit draft").waitFor();
  await button(dialog, "All versions").click();
  assert.equal((await tool("get_blog_design")).revision, published.revision);
  const download = admin.waitForEvent("download");
  await button(dialog, "Export design").click();
  const file = await (await download).path();
  const portable = JSON.parse(await readFile(file, "utf8"));
  assert.equal(portable.format, "margin-design");
  assert.equal(portable.design.comments.enabled, undefined);
  admin.once("dialog", popup => popup.accept());
  await button(dialog, "Restore").first().click();
  await dialog.waitFor({ state: "hidden" });
  assert.equal((await tool("get_blog_design")).design.studio, undefined);
  await admin.setViewportSize({ width: 390, height: 844 });
  await button(admin, "Versions").click();
  await dialog.locator('input[type="file"]').setInputFiles({ name: "import.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(portable)) });
  await button(dialog, "Edit draft").click();
  await dialog.waitFor({ state: "hidden" });
  await button(admin, "Change layout").waitFor();
  await fits(admin);
  const mobile = admin.getByRole("button", {name: "Mobile preview", pressed: true});
  await mobile.waitFor();
  await mobile.click({ trial: true });
  await admin.locator(".design-workspace > .notice").waitFor({state:"hidden"});
  await proof.getByRole("heading", {name:"Field studies",exact:true}).waitFor();
  await shot(admin, "editor-mobile");
  await admin.setViewportSize({ width: 320, height: 720 });
  await admin.locator('[data-block="headline"]').click();
  await button(admin, "Expand inspector").click();
  await admin.getByText("Appearance", { exact: true }).click();
  await fits(admin);
  await shot(admin, "editor-narrow");
  await button(admin, "Save design").click();
  await admin.getByRole("button", {name:"Save design",disabled:true}).waitFor();
  await admin.getByText("All changes saved", { exact: true }).waitFor({state:"attached"});
  assert.deepEqual((await tool("get_blog_design")).design.studio, published.design.studio);
  console.log("Passed Customise review, revoke, publish, version history, undo, portable export, import and save.");
}

try {
  const post = await seed();
  await checkArticleHeading(post);
  await checkArticleTheme();
  const tool = await connect();
  await proposal(tool);
  await publication(post);
  await noScripts();
  await checkLivePage(page, base);
  await alternateDesigns(tool);
  await checkStudioLibrary({admin,page,base,tool,shot});
  await checkQueryPublication({base,page,tool});
  await checkStudioStructure({admin,tool,base});
  await testStudioInteractions({admin,page,base,tool,shot,inspect: id=>reviewInteractions(tool,id)});
  await designer(tool);
  assert.deepEqual(errors, []);
  console.log("Full design walkthrough passed. Screenshots in " + screenshots);
} catch (error) {
  console.error(errors, (await admin.locator("body").innerText().catch(() => "")).slice(0, 900));
  await shot(page, "reader-failure").catch(() => {});
  await shot(admin, "owner-failure").catch(() => {});
  throw error;
} finally {
  await browser.close();
  await fixture.close();
}
