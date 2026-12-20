# Shared content queries

A content query selects published posts. Save the selection once under `studio.queries` and reference it by name from the blocks that should follow it. Publishing a matching article changes the results on the next page load. The layout and post body stay separate.

## Example

This design uses the same posts to build a gallery, an index of links and a set of reading suggestions at the end of each article. Add a public image cover to each post tagged `photography`. The gallery uses each title as its caption and omits missing images. The list and suggestions still include posts without a cover.

```json
{
  "version": 1,
  "queries": {
    "photographs": { "tag": "photography", "limit": 6, "sort": "newest" },
    "archive": { "limit": 10, "sort": "updated", "paginate": true, "groupBy": "year" }
  },
  "home": {
    "id": "journal",
    "kind": "stack",
    "children": [
      {"id":"title","kind":"text","as":"h1","text":"Field photographs"},
      {
        "id": "plates",
        "kind": "gallery",
        "label": "Photographs",
        "query": "photographs",
        "empty": "The next series is in preparation.",
        "children": [
          {"id":"plate","kind":"image","src":{"bind":"content.cover"},"alt":{"bind":"content.title"}}
        ]
      },
      {
        "id": "index",
        "kind": "grid",
        "columns": {"wide":["1fr","1fr"],"compact":["1fr"]},
        "children": [
          {"id":"item","kind":"link","query":"photographs","text":{"bind":"content.title"},"href":{"bind":"content.url"}}
        ]
      },
      {"id":"past","kind":"link","text":"Full archive","href":"/pages/archive"}
    ]
  },
  "article": {
    "id": "paper",
    "kind": "stack",
    "children": [
      {"id":"start","kind":"opening"},
      {"id":"prose","kind":"body"},
      {"id":"suggestion","kind":"link","query":"photographs","text":{"bind":"content.title"},"href":{"bind":"content.url"}}
    ]
  },
  "pages": {
    "archive": {"id":"all","kind":"collection","query":"archive","searchable":true}
  }
}
```

For MCP, call `get_blog_design` and send this object as `input.changes.studio` to `prepare_design` with the current revision. Use `inspect_design` and `preview_design` to check the public results. When visual review is available, try `test_design_interactions` on the candidate. Click `[data-gallery-next]` inside the `plates` node and check the text of `[data-gallery-slide]:not([hidden])`. Use two or more posts with covers for this check.

## How blocks consume a query

* **Text, links, images, topics, rules, stacks and grids** repeat once per result. Place `query` on the item inside a grid to make a single grid of results. To render a complete group for every result, put it on the group.
* **Reusable components** follow the same rules as their root block. A prop bound to `content.title` or `meta.station` resolves against each selected post. Static props and slot contents are available to every copy. The surrounding article returns to its own post context after the repeated block.
* **Galleries, tabs, navigation and accordions** keep one set of controls. Put `query` on the container to generate its children for each post, or on a child to mix repeated items with fixed ones. The published title supplies the item label unless the child specifies `label`. Set `initial` to the zero-based position in the resulting list. If that position is absent, tabs and galleries show the first available item.
* **Collections** accept either a named `query` or a local `source`. They retain their own card, parameters, search, filter and pagination cursor. Use `fallback` for an empty collection. For other repeated blocks, use `empty` for an optional plain-text message of up to 500 characters.

## Selection and limits

Each query uses the collection source fields. Set `limit` from 1 to 12. Filter by `contentType`, `tag`, `featured`, `slugs`, `exclude` or a [post field](studio-dynamic.md) with `filter`. For example, `{"field":"site","equals":"South"}` checks the exact value. Omitting `equals` selects posts with a non-empty field. An explicit slug list keeps its order unless `sort` is set to `newest`, `oldest`, `title` or `updated`.

Use `offset` to skip up to 1,000 results. A source with `duplicates:"skip"` excludes posts selected by earlier blocks in header, page and footer order. This happens before evaluating item-level visibility. A hidden item or a missing image can therefore reduce the result count. Collections support `groupBy` and `paginate` on the homepage and custom pages. Use a separate query without grouping or pagination for other block types.

A publication can define 16 named queries. A rendered page can contain eight selections including shared navigation, footer and inline collections. An interactive list can have up to 12 items after expansion. The validator uses each query's limit to calculate that maximum. A repeated block cannot contain another query, a collection or a native reader region. Collection cards already receive the current post, so they cannot issue their own queries.

The server compiles the layout once and resolves data per request. Repeated references to a name and page share the same result set except when skipping duplicates depends on selection order. Drafts and unpublished rows are excluded before ordering or pagination. Only rendered public values reach readers.
