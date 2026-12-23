// Exercise both sides of Answer Once against an isolated, mounted publication.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { startPeerReviewFixture } from "./fixtures/peer-research-server.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE, headless: true });
const fixture = await startPeerReviewFixture({ mount: "/journal" });
const { base, mailbox } = fixture;
const owner = await browser.newContext({ viewport: { width: 1320, height: 960 } });
const admin = await owner.newPage();
const errors = [];
const quote = "Resize each photo to 1,600 pixels on its longest side.";
const answer = "For a portrait, set the height to 1,600 px. For a landscape, set the width. Keep the aspect ratio locked.";
const screenshots = process.env.MARGIN_BROWSER_SCREENSHOTS;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const needsAttention = (inbox, count) => inbox.getByRole("tab", {
  name: `Needs attention (${count})`, selected: true, exact: true,
});
const observe = page => {
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
};
observe(admin);

async function shot(page, name) {
  if (!screenshots) return;
  await mkdir(screenshots, { recursive: true });
  await page.screenshot({ path: path.join(screenshots, name + ".png"), animations: "disabled" });
}

async function request(context, route, method = "GET", data) {
  const response = await context.request.fetch(base + "/api" + route, {
    method, data, headers: { Origin: new URL(base).origin },
  });
  assert.ok(response.ok(), route + " " + response.status() + " " + (await response.text()).slice(0, 200));
  return response.json();
}

async function reader(name) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await request(context, "/public/comment-auth/email", "POST", { email: name + "@example.test", returnTo: "/journal/post/photos" });
  await request(context, "/public/comment-auth/confirm", "POST", { token: mailbox.at(-1).verificationToken });
  return context;
}

async function selectPassage(page, action, preview) {
  const passage = page.locator(".passage-article-content p").filter({ hasText: quote });
  await passage.scrollIntoViewIfNeeded();
  await passage.evaluate(p => {
    const range = document.createRange();
    range.selectNodeContents(p);
    p.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(range);
    p.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  });
  const control = button(page.getByRole("toolbar", { name: "Selected passage actions" }), action);
  await control.waitFor();
  if (preview) await shot(page, preview);
  await control.click();
}

async function checkWidth(page) {
  await page.waitForFunction(() => document.documentElement.scrollWidth <= window.innerWidth, null, {timeout: 2000}).catch(async () => {
    const problems = await page.evaluate(() => Array.from(document.querySelectorAll("body *"))
      .filter(el => el.getBoundingClientRect().right > window.innerWidth + 1)
      .map(el => [el.tagName, el.className, Math.round(el.getBoundingClientRect().right)]).slice(0, 10));
    throw new Error("Horizontal overflow at " + page.viewportSize().width + "px: " + JSON.stringify(problems));
  });
}

async function submitSuggestion(page) {
  await page.goto(base + "/post/photos");
  await selectPassage(page, "Suggest a fix");
  await page.getByLabel("Your suggestion").fill("Private suggestion about file sizes");
  await button(page.getByRole("dialog"), "Send").click();
  await page.getByText(/Your feedback is with the writer/).waitFor();
}

async function replyFromInbox() {
  await admin.goto(base + "/admin/readers");
  const inbox = admin.getByRole("region", { name: "Reader inbox" });
  await needsAttention(inbox, 3).press("ArrowRight");
  await inbox.getByRole("tab", { name: "All (3)", selected: true, exact: true }).press("ArrowLeft");
  await needsAttention(inbox, 3).waitFor();
  const group = inbox.locator(".inbox-row").filter({ hasText: "2 questions on this passage" });
  const summary = group.locator(".inbox-summary");
  await summary.waitFor();
  if (!await group.evaluate(row => row.open)) await summary.click();
  for (const name of ["Mia","Sam"]) {
    const question = group.locator(".inbox-question").filter({ hasText: name });
    await button(question, "Approve").click();
    await question.getByRole("checkbox").waitFor();
  }
  await button(admin, "Dismiss notification").click();
  await button(group, "Manage question from Mia").click();
  await group.getByLabel("Your answer to this question").filter({ visible: true }).waitFor();
  await button(group, "Close controls for Mia’s question").click();
  const submit = button(group, "Reply to both & pin");
  await group.getByLabel("Public answer").fill(answer);
  const mia = group.getByRole("checkbox", { name: /Mia/ });
  await group.getByText("Is that the width for a portrait, too?", { exact: false }).click();
  assert.equal(await mia.isChecked(), false);
  assert.equal(await group.getByRole("checkbox", { name: /Sam/ }).isChecked(), true);
  await button(group, "Reply & pin").waitFor();
  await shot(admin, "writer-selection");
  await mia.press("Space");
  assert.equal(await mia.isChecked(), true);
  const checkmark = group.locator("label").filter({ has: admin.getByRole("checkbox", { name: /Mia/ }) })
    .locator(".margin-checkbox-box");
  assert.equal(await checkmark.evaluate(box => getComputedStyle(box).outlineStyle), "solid");
  await summary.click();
  await group.getByLabel("Public answer").waitFor({ state: "hidden" });
  await summary.getByText(quote, { exact: false }).waitFor();
  await summary.click();
  await summary.getByText(quote, { exact: false }).waitFor({ state: "hidden" });
  assert.equal(await group.getByLabel("Public answer").inputValue(), answer);
  await submit.waitFor();
  await shot(admin, "writer-inbox");
  await admin.setViewportSize({ width: 320, height: 740 });
  await checkWidth(admin);
  await admin.setViewportSize({ width: 375, height: 812 });
  await checkWidth(admin);
  await group.scrollIntoViewIfNeeded();
  await shot(admin, "writer-mobile");
  await submit.click();
  await needsAttention(inbox, 2).waitFor();
  await admin.setViewportSize({ width: 1320, height: 960 });
  await shot(admin, "writer-remaining");
}

async function checkReader(context) {
  const { alerts } = await request(context, "/public/reader-alerts");
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].url, /^\/post\/photos\?thread=/);
  const page = await context.newPage();
  observe(page);
  await page.goto(base + alerts[0].url);
  const activity = page.getByRole("dialog", { name: "In the margins" });
  const marker = page.getByRole("button", { name: /Pinned answer, 2 questions/ });
  const pin = activity.locator(".pinned-answer");
  await pin.getByText(answer).waitFor();
  await button(activity, "Reply to writer").waitFor();
  assert.equal(await pin.count(), 1);
  assert.equal(await activity.getByText(answer, { exact: true }).count(), 1);
  assert.doesNotMatch(await page.locator("body").innerText(), /Private suggestion|Personal note/);
  await button(activity, "Close").click();
  await activity.waitFor({ state: "hidden" });
  assert.ok(await marker.evaluate(node => document.activeElement === node));
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto(base + "/post/photos");
    await marker.waitFor();
    await page.waitForFunction(() => {
      const marker = document.querySelector(".passage-activity-marker")?.getBoundingClientRect();
      const paragraph = document.querySelectorAll(".passage-article-content p")[1].getBoundingClientRect();
      return marker && marker.left >= 0 && marker.right <= innerWidth &&
        marker.bottom >= paragraph.top && marker.top <= paragraph.bottom + 32;
    });
    await marker.scrollIntoViewIfNeeded();
    assert.equal(await activity.count(), 0);
    assert.equal(await page.locator(".passage-interactions .pinned-answer:visible").count(), 0);
    await shot(page, "reader-" + width);
    await checkWidth(page);
    await marker.click();
    await pin.getByText(answer).waitFor();
    await shot(page, "conversation-" + width);
    await checkWidth(page);
    await button(activity, "Close").click();
    await activity.waitFor({ state: "hidden" });
  }
  await page.setViewportSize({ width: 390, height: 850 });
  await selectPassage(page, "View pinned answer", "selection-390");
  await pin.getByText(answer).waitFor();
  await button(activity, "Close").click();
  await selectPassage(page, "Ask a question");
  const composer = page.locator(".passage-composer");
  await composer.locator("blockquote").waitFor();
  assert.equal(await composer.getByText(answer).count(), 0);
  await composer.getByLabel("Your question").fill("Should I keep both dimensions linked?");
  assert.ok(await button(composer, "Ask a question").evaluate(node => {
    const box = node.getBoundingClientRect();
    const body = node.closest(".passage-conversation-scroll").getBoundingClientRect();
    return box.top >= body.top && box.bottom <= body.bottom;
  }), "the answer stays out of the way of the question form");
  await shot(page, "composer-390");
  await button(composer, "Ask a question").click();
  await composer.getByText("Your contribution is awaiting approval.").waitFor();
}

async function checkPublicAnswer() {
  const page = await browser.newPage();
  observe(page);
  await page.goto(base + "/post/photos");
  const marker = page.getByRole("button", { name: /Pinned answer, 2 questions/ });
  await marker.waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  await marker.click();
  const dialog = page.getByRole("dialog", { name: "In the margins" });
  await dialog.getByText(answer).waitFor();
  assert.equal(await dialog.locator(".pinned-answer").count(), 1);
  assert.doesNotMatch(await page.locator("body").innerText(), /Private suggestion|Personal note|@example\.test/);
  await page.close();
}

async function reusePin(context, route) {
  await admin.getByLabel("Filter by type").selectOption("questions");
  await admin.getByText(/Should I keep both dimensions linked/).waitFor();
  await button(admin, "Approve").click();
  await button(admin, "Use pinned answer").click();
  assert.equal(await admin.getByLabel("Public answer").inputValue(), answer);
  await button(admin, "Reply & pin").click();
  await admin.getByText("No matching items").waitFor();
  const { questions } = await request(context, route + "/interactions");
  assert.equal(questions.filter(question => question.pinned).length, 1);
  assert.equal((await request(context, "/public/reader-alerts")).alerts.length, 2);
}

async function manageHistory() {
  await admin.goto(base + "/admin/readers?tab=flags");
  await admin.getByText("Private suggestion about file sizes").waitFor();
  await button(admin, "Review feedback").click();
  const draft = admin.getByRole("region", { name: "Review working draft" });
  assert.ok((await draft.getByLabel(/Markdown/).inputValue()).includes(quote));
  assert.ok(await button(draft, "Accept into draft").isDisabled());
  await button(draft, "Close").click();
  await button(admin, "Dismiss").click();
  await admin.getByText("No matching items").waitFor();
  await admin.goto(base + "/admin/comments?filter=all&kind=questions");
  await admin.getByRole("tab", { name: "All (1)", selected: true, exact: true }).waitFor();
  await admin.locator(".inbox-summary").click();
  await button(admin, "Unpin").click();
  await button(admin, "Unpin").waitFor({ state: "hidden" });
}

try {
  await request(owner, "/setup", "POST", { email: "owner@example.test", password: "fixture-only-password", setupToken: "local-review-fixture" });
  await request(owner, "/settings/readers", "PUT", { comments: "open", requireApproval: true, notes: true, editPolicy: "keep", newsletter: false });
  const post = await request(owner, "/posts", "POST", {
    title: "Preparing photos for the web", slug: "photos", status: "published",
    content: "Start with a copy of your original.\n\n" + quote + "\n\nExport a copy and open it at full size.",
  });
  const route = "/public/posts/" + post.id;
  const mia = await reader("mia");
  const sam = await reader("sam");
  const page = await mia.newPage();
  observe(page);
  await submitSuggestion(page);
  await request(mia, route + "/notes", "POST", { revision: post.revision, quote, body: "Personal note" });
  await request(mia, route + "/comments", "POST", { name: "Mia", body: "Thank you!" });
  await request(mia, route + "/questions", "POST", { name: "Mia", quote, revision: post.revision, body: "Is that the width for a portrait, too?" });
  await request(sam, route + "/questions", "POST", { name: "Sam", quote, revision: post.revision, body: "Which dimension do I set for a vertical photo?" });
  await replyFromInbox();
  await checkReader(sam);
  await checkPublicAnswer();
  assert.equal((await request(mia, "/public/reader-alerts")).alerts.length, 1);
  await reusePin(sam, route);
  await manageHistory();
  const { questions } = await request(sam, route + "/interactions");
  assert.equal(questions.length, 3);
  assert.ok(questions.every(question => !question.pinned && question.answer === answer));
  assert.deepEqual(errors, []);
  console.log("Answer Once passed on a mounted publication with two readers and a moderated inbox.");
} catch (error) {
  await shot(admin, "inbox-failure");
  throw error;
} finally {
  await browser.close();
  await fixture.close();
}
