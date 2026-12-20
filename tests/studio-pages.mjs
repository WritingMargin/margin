import assert from "node:assert/strict";

const button = (tab, name) => tab.getByRole("button", { name, exact: true });

// Called on the homepage Layout tab before choosing a starter. The new page
// lives only in the unsaved design, and removing it restores that exact state.
export async function checkPages(admin) {
  const proof = admin.frameLocator('iframe[title="Publication preview"]');
  await button(admin, "New page").click();
  await admin.getByRole("textbox", { name: "Page address" }).fill("../admin");
  assert.ok(await button(admin, "Create page").isDisabled());
  await admin.getByRole("textbox", { name: "Page address" }).fill("field-methods");
  await button(admin, "Create page").click();
  await proof.getByRole("heading", { name: "Field methods", exact: true }).waitFor();
  assert.equal(await proof.locator("#public-root").getAttribute("data-studio"), "page");
  assert.equal(await admin.getByLabel("Edit layout").inputValue(), "page:field-methods");
  await admin.locator('[data-block="page-field-methods"]').click();
  await admin.getByLabel("Add block").selectOption("collection");
  await admin.getByRole("spinbutton", { name: "Posts per page" }).fill("1");
  await admin.getByRole("combobox", { name: "Order", exact: true }).selectOption("title");
  await admin.getByText("Link entire card", { exact: true }).click();
  await admin.getByText("Show pagination", { exact: true }).click();
  await proof.locator("a.studio-card").getByText("Sampling in the forest", { exact: true }).waitFor();
  await proof.locator(".homepage-pagination").getByText("Next", { exact: true }).waitFor();
  assert.equal(await proof.locator(".studio-card").count(), 1);
  assert.equal(await proof.locator("header.public-nav").count(), 1);
  assert.equal(await proof.locator("footer.public-footer").count(), 1);
  assert.equal(await proof.locator('[data-margin-region="feed"], a.studio-card a').count(), 0);
  await button(admin, "Back to outline").click();
  await button(admin, "Delete page").click();
  await button(admin, "Photo magazine").waitFor();
  await proof.locator(".journal-post-body").first().waitFor();
  assert.equal(await proof.locator('[data-studio="page"]').count(), 0);
  assert.ok(await button(admin, "Save design").isDisabled());
  console.log("Passed custom page draft, paginated collection, whole-card links and removal.");
}

export const samplePages = {
  "research-library": {
    kind: "stack", id: "research-library", css: { maxWidth: 760 },
    children: [
      { kind: "text", id: "library-title", as: "h1", text: "Research library" },
      { kind: "collection", id: "library-shelf", card: "compact-link", linkCard: true,
        source: { limit: 1, sort: "title", groupBy: "topic", paginate: true } },
      { kind: "link", id: "library-feed", text: "Browse all writing", href: "/#posts" },
    ],
  },
};

export async function checkLivePage(page, base) {
  const url = base + "/pages/research-library";
  const [response] = await Promise.all([
    page.goto(url),
    // NewsletterSignup only runs after the reader's first React commit.
    page.waitForResponse(response => response.url() === base + "/api/public/newsletter"),
  ]);
  assert.equal(response.status(), 200);
  const html = await response.text();
  assert.ok(html.includes('data-studio="page"') && html.includes("Research library"));
  assert.ok(!html.includes("Unpublished control"));
  await page.getByRole("heading", { name: "Research library" }).waitFor();
  assert.equal(await page.locator("header.studio-frame").count(), 1);
  assert.equal(await page.locator("footer.studio-frame").count(), 1);
  assert.equal(await page.locator('[data-margin-region="feed"], [data-margin-region="home"]').count(), 0);
  await page.getByRole("link", { name: "Sampling in the forest" }).waitFor();
  await page.getByRole("link", { name: "Next", exact: true }).click();
  await page.waitForURL(url + "?collection-library-shelf=2#collection-library-shelf");
  await page.getByRole("link", { name: "Soil moisture after rainfall" }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.getByRole("link", { name: "Privacy", exact: true }).click();
  await page.waitForURL(base + "/privacy");
  await page.getByRole("link", { name: "Field Methods" }).click();
  await page.locator('[data-margin-region="feed"] .journal-search input').waitFor();
  assert.equal(await page.locator('[data-margin-region="feed"]').count(), 1);
  console.log("Passed live custom page bootstrap, pagination and shared navigation.");
}
