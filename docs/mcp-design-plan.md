# A publication designer for Margin and the owner's AI

Proposal based on local `main` at `0dafa4b`. All new tools, fields and layouts below are proposals. This work can start on main independently of the recovered component branch.

## What the owner should experience

> Make this feel like a field journal. Lead with the latest study and a photograph. Put field notes in a narrow column beside it. Give research papers a quiet reading column with the contents alongside. On phones, put the contents behind a disclosure. Leave my guides alone. Show me before publishing.

An owner can give that request to their own MCP client. It reads the current publication, prepares a small design change, and returns private links to the homepage, a real paper and an unchanged guide. The owner can refine it in conversation or in Customise. Publishing applies the reviewed design. Undo restores the previous appearance while keeping subsequent writing, notes and reader settings.

**Give owners control over structure, styling and which published content appears where.** Margin continues to implement reader behaviour. A design is portable data. No uploaded React, JSX, JavaScript, executable templates, package installation, build service or AI subscription. A single Margin binary serves both the standard and customised sites.

## What main already gives us

| Existing implementation | What it means for the plan |
| --- | --- |
| [MCP guide](mcp.md) and [design API](../backend/internal/blog/design_api.go) | `get_blog_design`, `validate_blog_design` and `update_blog_design` already support partial changes and optimistic concurrency. Validation returns a candidate. Updating immediately changes the live site. Arrays are replaced wholesale. |
| [Design schema](../shared/design-config.ts), [editor groups](../shared/design-groups.ts), [generated references](../packaging/generate-authoring.ts) and [Go validation](../backend/internal/blog/validation.go) | Reuse the storage schema, grouped editor mapping and MCP resources. There are already separate homepage, article, guide, comments, branding and footer settings. Keep Go authoritative. |
| [Homepage sections](../backend/internal/blog/template_sections.go) and [bindings](../shared/template-sections.ts) | Today an ordered list allows one each of hero, featured posts and feed, with a required feed. Typed values and published-only content already work. The main creative limit is the fixed structure. |
| [Public templates](../backend/internal/blog/public.html), [theme CSS](../backend/internal/blog/public_style.go) and [browser entry](../src/public-entry.tsx) | Go serves readable HTML. The existing React client replaces `#public-root` with `PublicBlog`. A layout added only to Go would disappear when JavaScript starts. |
| [Customise](../src/designer/useDesigner.ts), [reader settings](../backend/internal/blog/reader_admin.go) and [publication type](../backend/internal/blog/publication.go) | Customise saves a whole theme through `PUT /api/settings`. Other handlers change individual fields in that same row. A draft can clobber newer changes unless these writers participate in revision checks. |

## Design model

Keep today's theme as the baseline and add an optional versioned design document alongside it. A publication with no document follows today's path. Offer opt-in editing per surface, beginning with the homepage. Reuse existing theme fields wherever they already express the intent.

| Layer | Owner controls | Margin guarantees |
| --- | --- | --- |
| Styles | Named colours, bundled typefaces, fluid type sizes, line height, reading measure, spacing, borders, image treatments, dark and print variants | Validated values, usable defaults, reader accessibility preferences and predictable inheritance |
| Structure | Shared header and footer, page regions, nested stacks, grids, split columns, sidebars, rules and responsive collapse | Semantic HTML, stable IDs, finite depth and size, logical reading order, required regions |
| Content | Text, images, links, navigation, topic lists, selected or recent posts, featured collections and reusable card designs | Typed public fields, safe URLs, mounted paths, query limits, fallbacks for missing content |
| Reader features | Placement and supported styling of search, contents, citations, sharing, signup, related posts and discussion | Manuscript, heading anchors, note links, forms, authentication, moderation, guide progress and permission checks |

Use stable node IDs. A card is a reusable composition of image, title, date, excerpt and topic links bound to one post. A collection applies that card to a bounded published query. Support repeated collections with distinct filters and explicit duplicate handling. Keep the paginated search feed independent so a visitor's search never silently rewrites curated sections.

Proposed homepage subtree for the field journal, with IDs used for later edits.

```json
{
  "id": "front",
  "kind": "stack",
  "children": [
    {
      "id": "opening",
      "kind": "grid",
      "columns": { "wide": ["2fr", "1fr"], "compact": ["1fr"] },
      "gap": "space.large",
      "children": [
        { "id": "lead", "kind": "collection", "source": { "tag": "study", "limit": 1 }, "card": "cover-story" },
        { "id": "notes", "kind": "collection", "source": { "tag": "field-notes", "limit": 4 }, "card": "compact-link" }
      ]
    },
    { "id": "archive", "kind": "feed" }
  ]
}
```

Here `cover-story` and `compact-link` are example card definitions bundled with the design. The publisher can change them. A request to make the notes column wider edits `opening.columns` alone. The AI should discover actual public tags and available assets before choosing them. An empty collection collapses or displays its configured fallback.

### Styling beyond presets

Start with stable named parts such as `card.title`, `article.heading`, `figure.caption` and `contents.link`. Allow rules by node ID, part, breakpoint and state. Offer grid sizing, alignment, type scale, spacing, borders, backgrounds, image ratios and hover or focus treatments. Resolve publication defaults, then surface styles, reusable styles and local overrides in that order. Show the winning rule to the editor and AI. Generate scoped CSS with deterministic names in Go.

Treat free-form CSS as a later decision. First try three radically different designs with the rule model. If it falls short, add a CSS editor that parses supported rules into the same data and reports rejected selectors and declarations. Keep arbitrary selectors, remote loads, raw HTML, global overlays and styling of credentials or private state out of the design. Only express interactions through shipped behaviours such as native disclosures, navigation, tabs and filters.

## Delivery sequence

### 1. Give MCP a private preview and undo using today's settings

This is the first release. It makes every existing setting easier to use before changing any layout.

1. Add immutable candidate snapshots and design history for SQLite and PostgreSQL. Store a base revision, validated presentation changes, author, time and schema version. Use the current theme revision initially. Include the active layout revision in the concurrency check once layouts exist.
2. Route Customise and MCP through a shared save transaction. Keep the existing immediate-update API for compatibility. Make Customise submit its base revision and changed fields. Account for legacy whole-theme writes, publication type changes and reader settings. A stale publish returns a conflict with changed paths. Never silently rebase.
3. Render a short-lived, revocable preview of a specific candidate through the public page path, using published content or labelled samples. Prevent indexing, caching, analytics and writes. Simulate reader actions visibly. Keep navigation inside the preview and avoid leaking access links to external resources. No browser service is required on the host.
4. Publish by candidate ID and expected live revision. Verify that the candidate still validates and the reviewed design is unchanged. Record the prior presentation in the same transaction. Restore by creating a new revision. Preserve current operational fields such as comment permissions, and leave manuscripts, publication identity and reader data alone.

**Pass when** an agent can preview two alternatives, publish one, hit a deliberate concurrent-edit conflict and undo successfully. A second visitor sees no draft changes. A prior revision remains readable after a server restart.

### 2. Prove layout freedom on the homepage

Add the style and layout document, typed bindings, reusable card definitions and node edits. Begin with stacks, responsive grids, text, images, links, collections and exactly one feed. Allow a custom header and footer. Translate existing homepage options into an editable starting point on request. Keep the saved original available and do no bulk rewrite.

**Rendering decision.** Have Go resolve the layout and render its ordinary HTML and scoped CSS once. For opted-in pages, leave that structure in the DOM. Adapt the existing [browser entry](../src/public-entry.tsx) to enhance only designated Margin-owned regions. Start with the existing [interactive feed](../src/blog/useHomepage.ts) as one region. Keep existing first-party reader code where needed. No author-supplied React, second layout interpreter in the browser or new runtime for custom designs.

Prove this boundary before extending it. Search, tag filters, pagination, browser history and mobile navigation must continue to work. Reuse the current feed's query state and URLs. Batch collection queries, cap returned data and avoid a query per card. Cache compiled structure and styles by design revision, resolving content at request time so publishing a post never requires a design rebuild.

**Pass when** the same publication can become a single-column essay journal, a photographic magazine and a research index using MCP alone. Test all three with identical posts, no posts, missing images, long titles and a mounted base path. Compare initial HTML with the page after browser startup.

### 3. Extend to articles and guides without breaking reading

Expose opening, byline, metadata, cover, contents, body, reading tools, related posts and discussion as named regions. Start with the reading area as one protected unit so the existing [reader context](../src/blog/BlogArticle.tsx) remains intact. Allow a separate title treatment, full-width figures, a contents rail that collapses on mobile and distinct guide layouts. Keep exactly one canonical body. Avoid duplicate hidden copies for different breakpoints.

Keep review attribution, simplified-version notices, citation anchors and reader preferences intact. Offer reusable typography for equations, tables, code, references and captions. Add selection by content type first, then optional per-post layout IDs with a default fallback. Extend to search and topic results, privacy and missing pages. Keep sign-in, review access and consent flows engine-owned.

**Pass when** a reader can follow the same passage URL, reopen a private note and resume a guide after redesign and rollback. The manuscript, citations, downloads and feeds remain unchanged. The article and references are readable with scripts disabled.

### 4. Make designs easy to keep and share

Add style inspection and section editing to Customise using the same operations as MCP. Support portable, versioned design exports with asset references, missing-asset reports and migrations. Preserve unknown newer design versions for recovery and render the last compatible layout. Keep existing grouped exports, included presets and Central templates working. Import a shared design as a draft and show its changes before activation.

## Proposed MCP workflow

Extend [the existing allowlist](../backend/internal/blog/mcp_schema.go), OpenAPI and generated CLI references together. Keep `margin://design/guide` and `margin://design/schema`. Add a capability resource listing installed layout types, supported properties, public bindings, limits, examples and renderer version. Expose only public summaries and asset metadata needed for design.

| Agent action | Interface |
| --- | --- |
| Read current design | Existing `get_blog_design` and `validate_blog_design` retain their current semantics. |
| Prepare or refine | Proposed `prepare_design` takes a base revision, optional prior candidate and theme patch. Later add `insert`, `move`, `set`, `remove` and `duplicate` by node ID. Return a new candidate, concise diff, affected surfaces, warnings and actionable errors by path. |
| Inspect | Proposed `preview_design` returns private URLs for requested pages. `inspect_design` returns headings, links, resolved styles, empty regions and structural warnings. Use the agent's own browser for screenshots, overflow and interaction checks. Mark visual checks as unverified when no browser ran. |
| Apply or reverse | Proposed `publish_design`, `list_design_history`, `restore_design` and `revoke_design_preview`. Publication and restoration require explicit owner intent and an expected live revision. |

Offer a design-only OAuth connection with separate draft and publish permissions. The draft permission must exclude the existing immediate-update tool, whole-settings writes and every other live write route. Enforce this on the server as well as in tool discovery. Preserve existing owner and authorised `settings:manage` flows. A useful default is an AI that can prepare and preview changes while the owner publishes from Customise.

## Release checks

- Run shared valid and invalid fixtures through Go validation, editor schema, MCP and imports. Test missing IDs, cycles, excessive depth, invalid styles and bindings, and protected regions.
- Exercise both database backends, two simultaneous editors, expiry and revocation, legacy saves, asset deletion, export/import and rollback after new posts arrive.
- Extend [citation browser tests](../tests/passage-citation-browser.mjs) and [research browser tests](../tests/peer-research-browser.mjs). Check keyboard navigation, focus, print, zoom, reduced motion, dark mode and widths of 320, 390, 768 and 1440 pixels. Verify live and preview layout agreement, initial HTML and no-script reading.
- Run the full design loop over MCP against a packaged binary with no Node on its execution path. Compare response time, HTML size, layout movement and query count against main before enabling custom layouts by default.

**Decision after the homepage proof** — show the three designs side by side. If they still look like the same theme, inspect which structural or styling constraints caused that. Extend the smallest reusable primitive that solves the problem before adding more templates or opening an executable extension system.
