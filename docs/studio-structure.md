# Page frames and native reading order

Open **Layout → Page frame** to change the outer width, padding, background or positioning of a publication surface. Choose **Frame state** for a responsive, interaction, dark or print variation. The frame can change even when the page still uses Margin’s standard layout. **Reset frame** removes its overrides.

For an article or guide, select its opening or tools block and open **Arrange components**. Choose a component and use the arrows to move it within a group. **Place in → New group** starts a separate row, stack or grid. You can also move an entire group, assign it a shared style or reset the arrangement. **Component parts** controls the style and visibility of individual parts.

## Example

Use this document as the `studio` field in a design. It widens articles, gives guides a separate reading measure and places the heading and deck before the cover. The reading body has a narrower measure than the surrounding article. The metadata row wraps naturally.

```json
{
  "version": 1,
  "frames": {
    "article": { "maxWidth": 1360 },
    "guide": { "maxWidth": 1040 },
    "header": { "bleed": "full", "paddingLeft": 24, "paddingRight": 24 }
  },
  "styles": {
    "intro": { "gap": 24, "compact": { "gap": 12 } },
    "column": { "maxWidth": "72ch" }
  },
  "article": {
    "id": "research",
    "kind": "stack",
    "children": [
      {
        "id": "lead",
        "kind": "opening",
        "groups": [
          { "parts": ["heading", "deck"], "style": "intro" },
          { "parts": ["date", "readTime", "tags"], "layout": "row" },
          { "parts": ["byline", "reviewer"], "layout": "row" },
          { "parts": ["cover"] }
        ]
      },
      { "id": "reading", "kind": "body", "style": "column", "contents": "top" },
      { "id": "actions", "kind": "tools", "groups": [{ "parts": ["downloads", "share"] }] }
    ]
  }
}
```

## Frame scope

| Key | Target |
| --- | --- |
| `home` | Homepage and archive results |
| `article`, `guide` | Main area of that content type, including posts with a custom layout |
| `page` | Main area shared by custom pages |
| `header`, `footer` | Shared public header and footer, including the standard versions |
| `privacy`, `missing` | Main area around the built-in privacy or missing-page content |

Frames accept the same validated properties, tokens and variants as block styles. An explicit frame uses the available width inside the publication gutters by default. Set `maxWidth` to choose a centered measure up to 2400 pixels or a supported relative size. Blocks and native parts inside it can keep their own width limits. A frame applies across its surface. To style just one page, change its root block.

`bleed: "full"` reaches both edges of the publication and takes precedence over width and inline margins in the same state. Use it on frames or blocks centered in a full row. An off-center grid cell or a nested container with its own width can offset the result. `bleed: "content"` returns to the width of the containing block. For a narrower compact layout, combine `bleed: "content"` with a compact maximum width. Check narrow screens and zoom before publishing.

Sign-in, verification, review invitations, subscription management, draft article review and administration stay outside the frame system. The privacy and missing-page frames style Margin’s text and links around their existing structure.

## Placement and reading order

- Use `gridColumns` and `gridRows` for up to 12 columns and 24 rows. Place children with `columnStart`, `rowStart`, `columnSpan` and `rowSpan`. Start and span are independent. Set each to `"auto"` to return to automatic placement, including on compact screens.
- `overlapX` and `overlapY` set the starting inline and block margins from −240 to 240 pixels. Negative values pull adjacent items together. Keep links and reader controls unobstructed.
- Position can be `static`, `relative` or `sticky`. Edge offsets range from 0 to 160 pixels. `zIndex` accepts `"auto"` or an integer from 0 to 12. The publication isolates its stacking order.
- Groups change the actual reading and keyboard order in the server HTML. Grid placement and CSS `order` change visual placement only. Keep the reading order meaningful without CSS.
- Opening groups accept `cover`, `date`, `readTime`, `heading`, `tags`, `byline`, `reviewer` and `deck`. Tool groups accept `share` and `downloads`. Each part can appear once in its own region. Unlisted parts follow in their original order in one final group. Visibility still respects publication settings and available post data.
- Each group has at least one part. The layouts are `stack`, `row` and `grid`. Openings default to a stack and tools to a row. A grid defaults to two columns and collapses to one at the compact breakpoint. Its optional `style` names a shared style.
- Every article and guide layout keeps one opening and one canonical body. Passage anchors, references, equations, annotations, the guide companion and accessible tools remain Margin components. Omitted tools, related posts and discussion regions use their standard positions after the custom blocks.
