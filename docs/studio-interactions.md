# Interactive publication layouts

In **Layout**, select a stack or grid in the **Outline** and choose **Add block**. Give the block a short, descriptive name. Try its controls in the canvas at both desktop and phone widths. Selecting a child in the outline reveals it for editing.

Margin supplies the behavior. A design stores content, labels and options, and never needs author-supplied JavaScript.

## Choose a block

| Block | What to put inside | Reader controls |
| --- | --- | --- |
| Tabs | One child per tab. Use a stack to group several blocks in a panel. | Select a tab or use Left, Right, Home and End while a tab has focus. |
| Accordion | One child per section. Give each section a summary that makes sense while collapsed. | Enter or Space toggles a section. Up, Down, Home and End move between summaries. Several sections can stay open. |
| Gallery | One image per slide, or a stack or grid containing an image and supporting content. Supply alt text for informative images. | Previous and Next wrap around. Left, Right, Home and End work inside the gallery. Slides advance only on request. |
| Navigation | Links only. **Menu label** names the compact menu. | Links appear directly on wide screens. At the compact breakpoint, the menu button shows or hides them. Escape closes it and returns focus to the button. |

Each block accepts 1–12 children. For tabs, accordions and galleries, use the labels section to name the children and **Show first** to choose an initial item. The first tab or slide appears by default. Accordions start with every section collapsed unless you choose a section to open.

Keep the feed, opening, body, reader tools, related posts, comments and newsletter outside these blocks. Interactive blocks cannot go inside reusable cards.

With JavaScript disabled, readers can still see all tab panels, slides and links. Accordion sections open using the browser’s native disclosure control.

## Filter a collection

Select a collection and expand **Reader filters**. Enable **Search this collection**, **Filter by topic**, or both. Give the group a name if several collections appear on the same page.

Search matches the title and displayed card text without regard to case. The topic selector lists topics from the rendered posts and disappears when there are none. A card must match both active filters. The result count updates as readers type. **Clear filters** restores all cards.

Filtering only affects published cards on the current page of that collection. It does not query the archive, send search terms to the server or save a reader preference. Without JavaScript all cards remain visible.

## Prepare a design through MCP

Read the current revision with `get_blog_design`. The following example is the `input.changes` value for `prepare_design` on a new homepage. For an existing layout, first merge the new nodes into the existing children. Replacing a children array removes its previous contents.

```json
{
  "studio": {
    "version": 1,
    "home": {
      "id": "field-notes",
      "kind": "stack",
      "children": [
        {
          "id": "places",
          "kind": "tabs",
          "label": "Observation sites",
          "children": [
            { "id": "east", "kind": "text", "label": "East ridge", "text": "At dawn" },
            { "id": "west", "kind": "text", "label": "West ridge", "text": "At dusk" }
          ]
        },
        {
          "id": "reports",
          "kind": "collection",
          "source": { "limit": 6 },
          "searchable": true,
          "filterable": true
        }
      ]
    }
  }
}
```

Use unique node IDs. Each optional `label` is 1–80 characters. The optional `initial` field on `tabs`, `accordion` and `gallery` is a zero-based child index. For example, `"initial": 1` opens the second child.

### Verify the candidate

Call `test_design_interactions` with the returned candidate ID. This example selects the second tab at phone width and verifies that exactly one visible panel contains the expected text.

```json
{
  "candidateId": "<candidate ID>",
  "width": 390,
  "height": 844,
  "steps": [
    {
      "nodeId": "places",
      "selector": "[role=tab]",
      "index": 1,
      "action": "click",
      "expect": { "selected": true }
    },
    {
      "nodeId": "places",
      "selector": "[role=tabpanel]:not([hidden])",
      "action": "check",
      "expect": { "count": 1, "text": "At dusk" }
    }
  ]
}
```

Scope each step to a block with `nodeId`. Other useful selectors include `summary` for accordion sections, `[data-gallery-next]` and `[data-gallery-position]` for slides, `[data-nav-toggle]` for the compact menu, and `[data-collection-search]`, `[data-collection-filter]` and `.studio-card:not([hidden])` for collection filtering.

See [custom page layouts](writing.md#custom-page-layouts) for layout rules and [visual design review](mcp.md#visual-design-review) for browser setup and candidate review.
