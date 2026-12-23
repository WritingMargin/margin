// Uses the real reader components with an isolated publication fixture.
// PLAYWRIGHT_MODULE and CHROMIUM_EXECUTABLE may point to an existing browser install.
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const dir = await mkdtemp(path.join(tmpdir(), "margin-citation-"));
const quote = "Café ideas & evidence help readers think.";
const paragraphs = [
  `An opening example. ${quote}`,
  ...Array.from({ length: 18 }, (_, index) => `Background ${index + 1}. ${"A thoughtful explanation makes space for questions. ".repeat(5)}`),
  'The selected example. <em>Café ideas</em> &amp; <a href="/evidence">evidence</a> help readers think.',
  "This second paragraph is part of a longer citation.",
  ...Array.from({ length: 8 }, (_, index) => `Closing ${index + 1}. ${"The rest of the article remains readable. ".repeat(5)}`),
];
let fixture = { paragraphs, revision: "original" };
await build({
  stdin: {
    resolveDir: process.cwd(), loader: "tsx",
    contents: `
      import { createRoot } from 'react-dom/client';
      import PassageInteractions from './src/blog/PassageInteractions';
      import { defaultTheme } from './shared/types';
      import './src/fonts';
      import './src/styles.css';
      const data = await fetch('/fixture.json').then(r => r.json());
      const open = !!data.questions;
      const theme = { ...defaultTheme, publicUrl: location.origin + '/publication', name: 'Field Notes', authorProfile: { name: 'Ada Writer' }, comments: { ...defaultTheme.comments, enabled: open, visible: open } };
      const post = { id: 'citation-test', slug: 'caf\u00e9', title: 'Ideas worth sharing', status: 'published', revision: data.revision };
      const interactions = { enabled: open, questionMode: open ? 'open' : 'hidden', notesEnabled: false, subscriber: false, reactionsEnabled: false, questions: data.questions || [], reactions: [] };
      createRoot(document.getElementById('root')).render(<main style={{ maxWidth: 680, margin: '100px auto', padding: 20 }}>
        <h1>Ideas worth sharing</h1>
        <PassageInteractions post={post} theme={theme} initialData={interactions}>
          {data.paragraphs.map((html, i) => <p key={i} data-paragraph={i} style={{fontSize: 18, lineHeight: 1.8, marginBottom: 32}} dangerouslySetInnerHTML={{__html: html}} />)}
        </PassageInteractions>
      </main>);
    `,
  },
  bundle: true, format: "esm", jsx: "automatic", outdir: dir, entryNames: "fixture",
  loader: { ".woff2": "dataurl", ".woff": "dataurl" },
});
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (url.pathname === "/fixture.json") return res.end(JSON.stringify(fixture));
  if (url.pathname.startsWith("/api/")) {
    res.setHeader("Content-Type", "application/json");
    if (url.pathname.endsWith("/sections")) {
      const entries = fixture.questions.filter(item => item.quote === url.searchParams.get("quote")
        && item.occurrence === Number(url.searchParams.get("occurrence"))).map(item => ({ kind: "question", item }));
      return res.end(JSON.stringify({ entries, reactions: [] }));
    }
    return res.end(JSON.stringify({ reader: null, providers: [] }));
  }
  if (["/fixture.js", "/fixture.css"].includes(url.pathname)) {
    res.setHeader("Content-Type", url.pathname.endsWith(".js") ? "text/javascript" : "text/css");
    return res.end(await readFile(path.join(dir, url.pathname.slice(1))));
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, headless: true });
const errors = [];

async function highlight(page, multi = false) {
  const target = page.locator('[data-paragraph="19"]');
  await target.scrollIntoViewIfNeeded();
  await page.evaluate((multi) => {
    const start = document.querySelector('[data-paragraph="19"] em').firstChild;
    const end = document.querySelector(`[data-paragraph="${multi ? 20 : 19}"]`).lastChild;
    const range = document.createRange();
    range.setStart(start, 0);
    range.setEnd(end, end.textContent.length);
    start.parentElement.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    start.parentElement.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    document.dispatchEvent(new Event("selectionchange"));
  }, multi);
}

async function select(page, multi = false) {
  await highlight(page, multi);
  await page.getByRole("button", { name: "Create citation", exact: true }).click();
  await page.getByRole("dialog", { name: "Cite this passage" }).waitFor();
}

async function proseGeometry(page) {
  return page.locator('[data-paragraph="19"]').evaluate(async paragraph => {
    await document.fonts.ready;
    const target = paragraph.getBoundingClientRect();
    const next = document.querySelector('[data-paragraph="20"]').getBoundingClientRect();
    return { width: target.width, height: target.height, gap: next.top - target.bottom };
  });
}

async function testPinnedAnswer(page, width, originalGeometry) {
  const answer = "Collect original evidence before drawing a conclusion.";
  const question = { quote, occurrence: 1, anchor_status: "active", answer, name: "Ada", body: "How does this work?" };
  fixture = { paragraphs, revision: "original", questions: [
    { ...question, id: "primary", pinned: true },
    { ...question, id: "also", name: "Sam", body: "What should I do first?", canReply: true },
  ] };
  const url = base + "/publication/post/caf%C3%A9";
  const marker = page.locator('.passage-activity-marker[aria-label*="2 questions"]');
  const activity = page.getByRole("dialog", { name: "In the margins" });
  const pin = activity.locator(".pinned-answer");
  async function checkPin(text) {
    await pin.getByText(text, { exact: true }).waitFor();
    assert.equal(await pin.count(), 1);
    assert.equal(await activity.getByText(text, { exact: true }).count(), 1, "shared answer appears once");
    assert.ok(await activity.evaluate(el => el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth));
  }
  async function closeAlert(expectedMarker) {
    await page.keyboard.press("Escape");
    await activity.waitFor({ state: "hidden" });
    await page.waitForFunction(() => document.activeElement?.matches(".passage-activity-marker"));
    assert.ok(await expectedMarker.evaluate(el => {
      const box = el.getBoundingClientRect();
      return document.activeElement === el && box.top >= 0 && box.bottom <= innerHeight;
    }), "the alert returns focus to the right marker in view");
  }
  async function checkNoAlert() {
    await page.locator('[data-paragraph="19"]').waitFor();
    await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    assert.equal(await activity.count(), 0);
    assert.equal(await page.evaluate(() => window.scrollY), 0);
  }

  await page.goto(url);
  await marker.waitFor();
  assert.match(await marker.getAttribute("aria-label"), /Pinned answer/);
  await checkNoAlert();
  assert.deepEqual(await proseGeometry(page), originalGeometry, "a pin leaves the prose and paragraph spacing unchanged");
  assert.equal(await page.locator(".pinned-answer:visible").count(), 0);
  assert.ok(!(await page.locator(".passage-article-content").textContent()).includes(answer));
  assert.ok(await marker.evaluate(el => {
    const target = document.querySelector('[data-paragraph="19"]').getBoundingClientRect();
    const box = el.getBoundingClientRect();
    return box.bottom >= target.top && box.top <= target.bottom + 32 &&
      box.left >= 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
  }), "the pin marks the second occurrence without overflowing");
  await page.locator('[data-paragraph="19"] em').click();
  await checkPin(answer);
  if (process.env.MARGIN_BROWSER_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.MARGIN_BROWSER_SCREENSHOTS, `answer-dialog-${width}.png`) });
  await activity.getByRole("button", { name: "Close", exact: true }).click();
  await activity.waitFor({ state: "hidden" });
  await marker.press("Enter");
  await checkPin(answer);
  await activity.getByRole("button", { name: "Reply to writer" }).waitFor();
  for (const item of fixture.questions) await activity.getByText(item.body, { exact: true }).waitFor();
  await closeAlert(marker);
  if (process.env.MARGIN_BROWSER_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.MARGIN_BROWSER_SCREENSHOTS, `pin-${width}.png`) });

  await page.goto(url + "?thread=also");
  await checkPin(answer);
  await closeAlert(marker);
  await highlight(page);
  await page.getByRole("button", { name: "View pinned answer", exact: true }).click();
  await checkPin(answer);
  await activity.getByRole("button", { name: "Close", exact: true }).click();
  await highlight(page);
  await page.getByRole("button", { name: "Ask a question", exact: true }).click();
  await page.locator(".passage-composer").getByText(quote, { exact: true }).waitFor();
  assert.equal(await page.locator(".passage-composer .pinned-answer").count(), 0);
  await page.keyboard.press("Escape");
  await select(page, true);
  await page.getByRole("button", { name: "Copy citation", exact: true }).click();
  await page.getByText("Citation copied.", { exact: true }).waitFor();
  const citation = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(citation.startsWith(`“${quote} ${paragraphs[20]}”`), "the citation contains only the selected prose");
  await page.goto(citation.split("\n").at(-1));
  await assertTarget(page);
  assert.deepEqual(await proseGeometry(page), originalGeometry);

  await page.goto(url + "?thread=missing");
  await marker.waitFor();
  await checkNoAlert();
  fixture = { ...fixture, paragraphs: paragraphs.map(p => p.replace("Café ideas", "Different ideas")) };
  await page.goto(url + "?thread=primary");
  await checkNoAlert();
  assert.equal(await page.locator(".passage-highlight").count(), 0, "a stale anchor does not highlight unrelated text");

  const adjacent = { ...question, id: "adjacent", pinned: true, quote: "The selected example.", occurrence: 0, answer: "The second example." };
  fixture = { ...fixture, paragraphs, questions: [...fixture.questions, adjacent] };
  await page.goto(url + "?thread=adjacent");
  await checkPin(adjacent.answer);
  assert.equal(await activity.getByText(answer, { exact: true }).count(), 0);
  await closeAlert(page.getByRole("button", { name: /The selected example\./ }));
  assert.deepEqual(await proseGeometry(page), originalGeometry);
  console.log(`Answer Once marker, alerts, keyboard, replies and citations passed at ${width}px`);
}

async function assertTarget(page) {
  await page.waitForFunction(() => {
    const target = document.querySelector('[data-paragraph="19"]')?.getBoundingClientRect();
    const highlight = document.querySelector(".cited-passage-highlight")?.getBoundingClientRect();
    return target && highlight && highlight.top >= target.top && highlight.top < target.bottom && highlight.top >= 90 && highlight.top < innerHeight / 2;
  }, undefined, { timeout: 10000 });
  const target = await page.locator('[data-paragraph="19"]').boundingBox();
  const highlight = await page.locator(".cited-passage-highlight").first().boundingBox();
  assert.ok(highlight.y >= target.y && highlight.y < target.y + target.height, `highlight selects the second occurrence: ${JSON.stringify({ target, highlight })}`);
  assert.ok(highlight.y >= 90 && highlight.y < page.viewportSize().height / 2, "shared passage scrolls into view");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no horizontal overflow");
}

try {
  for (const width of [1280, 390, 320]) {
    fixture = { paragraphs, revision: "original" };
    const context = await browser.newContext({ viewport: { width, height: 800 }, permissions: ["clipboard-read", "clipboard-write"] });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base + "/publication/post/caf%C3%A9?tracking=discard");
    const originalGeometry = await proseGeometry(page);
    await select(page);
    await page.getByRole("button", { name: "Copy citation", exact: true }).click();
    await page.getByText("Citation copied.", { exact: true }).waitFor();
    const citation = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(citation.startsWith(`“${quote}”\n— Ada Writer · Ideas worth sharing · Field Notes\n`));
    assert.equal(await page.getByRole("button", { name: "Copy link", exact: true }).count(), 0);
    assert.equal(await page.getByRole("link", { name: /Open cited passage/ }).count(), 0);
    const link = citation.split("\n").at(-1);
    assert.equal(new URL(link).pathname, "/publication/post/caf%C3%A9");
    assert.equal(new URL(link).search, "?view=standard");
    assert.equal(new URLSearchParams(new URL(link).hash.slice(1)).get("at"), "1");
    // A new browser context has no author/reader session or prior page state.
    const recipient = await browser.newContext({ viewport: { width, height: 800 } });
    const shared = await recipient.newPage();
    shared.setDefaultTimeout(10000);
    shared.on("pageerror", (error) => errors.push(error.message));
    await shared.goto(link);
    await assertTarget(shared);
    await shared.reload();
    await assertTarget(shared);
    await shared.setViewportSize({ width: width === 1280 ? 390 : 1280, height: 800 });
    await assertTarget(shared);
    if (process.env.MARGIN_BROWSER_SCREENSHOTS) await shared.screenshot({ path: path.join(process.env.MARGIN_BROWSER_SCREENSHOTS, `citation-${width}.png`) });
    await shared.getByRole("button", { name: "Dismiss citation highlight" }).click();
    assert.equal(await shared.locator(".cited-passage-highlight").count(), 0);
    // An ordinary heading hash clears the citation, and hash navigation restores it.
    await shared.evaluate(() => { location.hash = "ordinary-heading"; });
    await shared.evaluate((hash) => { location.hash = hash; }, new URL(link).hash);
    await assertTarget(shared);
    await recipient.close();
    await page.getByRole("button", { name: "Close citation", exact: true }).click();
    await select(page, true);
    await page.getByRole("button", { name: "Copy citation", exact: true }).click();
    await page.getByText("Citation copied.", { exact: true }).waitFor();
    const multiLink = (await page.evaluate(() => navigator.clipboard.readText())).split("\n").at(-1);
    await page.goto(multiLink);
    await assertTarget(page);
    const last = await page.locator(".cited-passage-highlight").last().boundingBox();
    const second = await page.locator('[data-paragraph="20"]').boundingBox();
    assert.ok(last.y >= second.y && last.y < second.y + second.height, "citation spans paragraphs and inline formatting");
    // The quote was removed. Preserve its text and do not highlight a different passage.
    fixture = { paragraphs: paragraphs.map((p) => p.replace("Café ideas", "Different ideas")), revision: "edited" };
    await page.reload();
    await page.getByText("This passage may have changed. The original quote is below.").waitFor();
    assert.equal(await page.locator(".cited-passage-highlight").count(), 0);
    assert.ok((await page.locator(".cited-passage-notice blockquote").textContent()).includes(quote));
    await testPinnedAnswer(page, width, originalGeometry);
    await context.close();
    console.log(`Citation create/copy/open/reload/resize/multi-paragraph/stale quote passed at ${width}px`);
  }
  fixture = { paragraphs, revision: "original" };
  const page = await browser.newPage();
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async () => { throw new Error("Permission denied"); } } }));
  await page.goto(base + "/publication/post/caf%C3%A9");
  await select(page);
  await page.getByRole("button", { name: "Copy citation", exact: true }).click();
  const manual = page.getByRole("textbox", { name: "Copy manually" });
  await manual.waitFor();
  assert.ok((await manual.inputValue()).includes(quote));
  await manual.focus();
  assert.equal(await manual.evaluate((node) => node.selectionEnd - node.selectionStart), (await manual.inputValue()).length);
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Clipboard-denied manual fallback and Escape passed; no browser exceptions");
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
  await rm(dir, { recursive: true, force: true });
}
