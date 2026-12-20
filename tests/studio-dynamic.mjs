import assert from "node:assert/strict";

export async function checkDynamic(page, tool, revision) {
  const studio = {
    version: 1,
    metadata: { sampling: { station: "Forest" }, rain: { station: "Marsh" }, draft: { station: "Forest", credit: "Private caption" } },
    styles: { highlighted: { fontSize: 29 } },
    parameters: { observation: { place: "text", destination: "link" } },
    cards: { observation: { id: "observation", kind: "stack", children: [
      { id: "location", kind: "text", text: { bind: "param.place", prefix: "Site · " },
        variants: [{ when: { tag: "methods", contentType: "guide" }, style: "highlighted" }] },
      { id: "destination", kind: "link", href: { bind: "param.destination" }, text: { bind: "content.title" } },
      { id: "credit", kind: "text", when: { field: "credit" }, text: { bind: "meta.credit" } },
    ] } },
    home: { id: "observations", kind: "collection", card: "observation",
      params: { place: { bind: "meta.station" }, destination: { bind: "content.url" } },
      source: { limit: 4, filter: { field: "station", equals: "Forest" } } },
  };
  const { candidateId } = await tool("prepare_design", { input: { revision, changes: { studio } } });
  const preview = await tool("preview_design", { input: { candidateId } });
  try {
    const response = await page.goto(preview.previewUrl);
    assert.equal(response.status(), 200);
    const caption = page.getByText("Site · Forest", { exact: true });
    await caption.waitFor();
    assert.equal(await caption.evaluate(el => getComputedStyle(el).fontSize), "29px");
    await page.getByRole("link", { name: "Sampling in the forest", exact: true }).waitFor();
    assert.equal(await page.locator(".studio-card").count(), 1);
    assert.equal(await page.locator('[data-studio-id="credit"]').count(), 0);
    assert.doesNotMatch(await response.text(), /Private caption|Site · Marsh/);
  } finally {
    await tool("revoke_design_preview", { id: preview.id });
  }
  console.log("Passed MCP field filtering, card arguments, conditional visibility and style in a private preview.");
}

export async function checkFieldEditor(admin) {
  const fields = admin.locator("details").filter({ has: admin.getByText("Post fields", { exact: true }) }).last();
  await fields.locator("summary").first().click();
  await fields.getByRole("combobox", { name: "Post", exact: true }).selectOption("sampling");
  await fields.getByRole("textbox", { name: "Field name" }).fill("station");
  await fields.getByRole("button", { name: "Add field", exact: true }).click();
  await fields.getByRole("textbox", { name: "station", exact: true }).waitFor();
  await admin.getByRole("button", { name: "Undo", exact: true }).click();
  assert.ok(await admin.getByRole("button", { name: "Save design", exact: true }).isDisabled());
  await fields.locator("summary").first().click();
  console.log("Passed post picker, field creation and undo.");
}
