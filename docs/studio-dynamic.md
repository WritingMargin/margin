# Per-post design fields and reusable cards

For an illustrated archive, open **Layout → Post fields**, choose a published post, and add a field such as `station` or `illustration`. Enter text or choose artwork from the design library. Use the same field names on the other posts. Fields belong to the design and follow the post slug. If the slug changes, move its fields to the new slug. Treat every value as public, including artwork in an exported design.

Create a card and open **Card inputs** to define its text, image and link inputs. Inside the card, select the input as the source for a block. Choose the card on a collection, then open **Values for this card** to connect each input to a post field, a built-in value or a fixed value. A different collection can reuse the same card with different inputs. **Filter posts** can limit the collection to posts with an illustration. **Post conditions** lets you add text before and after a value, show a caption only when it has a credit, or apply a shared style to featured posts.

## Example for MCP

Supply the following object as `input.changes.studio` to `prepare_design`, using the revision returned by `get_blog_design`. Replace the example slug and image URL first. Preview the candidate before publishing. To change one caption later, send only the matching entry under `studio.metadata`.

```json
{
  "version": 1,
  "metadata": {
    "rainfall": {
      "station": "North marsh",
      "illustration": "https://example.org/marsh.jpg",
      "credit": "A. Field"
    }
  },
  "styles": { "lead": { "fontSize": 28 } },
  "parameters": { "study": { "art": "image", "label": "text", "destination": "link" } },
  "cards": {
    "study": {
      "id": "study-card", "kind": "stack", "gap": 12,
      "children": [
        { "id": "drawing", "kind": "image", "src": { "bind": "param.art" }, "alt": { "bind": "content.title" } },
        { "id": "credit", "kind": "text", "when": { "field": "credit" }, "text": { "bind": "meta.credit", "prefix": "Drawing by " } },
        {
          "id": "caption", "kind": "link", "text": { "bind": "param.label", "fallback": "Read study" },
          "href": { "bind": "param.destination" },
          "variants": [{ "when": { "featured": true }, "style": "lead" }]
        }
      ]
    }
  },
  "home": {
    "id": "illustrated", "kind": "collection", "card": "study",
    "source": { "limit": 6, "filter": { "field": "illustration" }, "paginate": true },
    "params": {
      "art": { "bind": "meta.illustration" },
      "label": { "bind": "meta.station" },
      "destination": { "bind": "content.url" }
    }
  }
}
```

## How values resolve

- On an article or guide, expressions use that post. In a card they use each result. Standalone blocks on a homepage or custom page use the latest published post. Drafts never supply values.
- Built-in text sources include `content.title`, `content.description`, `content.date`, `content.updated`, `content.topics`, `content.type`, `content.slug` and `content.featured`. Featured posts return “Featured”. Other posts use the fallback. Use `content.cover` for images and `content.url` for links.
- `meta.name` reads a public post field. `param.name` reads a typed input inside its own card. An absent value uses the binding's `fallback`. Text supports a literal `prefix` and `suffix` of up to 100 characters each. Empty values produce no extra text. Expressions never execute code or expand embedded markup.
- `when` combines `contentType`, `featured`, `tag` and `field` with AND. Add `equals` for an exact field comparison, or omit it to test for a nonblank value. Set `not` to invert the combined test. Conditional visibility is limited to decorative blocks and groups of those blocks. A collection's `source.filter` checks a field before sorting and pagination. Up to six style variants are evaluated in order. The first match wins.
- Use lowercase names beginning with a letter and containing letters, digits or hyphens. A design can supply fields for up to 128 slugs, with 24 fields per post and 2,048 characters per value. Each reusable card can declare up to 12 inputs.
- For dynamic links use HTTP(S), anchors or reader paths such as `/post/rainfall` or `/pages/map`. For local images, use a canonical uploaded image path. An invalid URL from post metadata uses the fallback. Image fields and typed image inputs participate in preview permissions and portable theme remapping.
