# Reusable publication components

A component is a named layout with inputs and places for other blocks. For example, a research summary can use the same typography, spacing and citation link in a homepage list and a sidebar. Changing the definition updates all instances. Each placement keeps its own values and any style overrides.

Open **Layout → Library** to manage shared components and queries. In MCP, inspect `margin://design/schema` and `list_design_components` for the current building blocks, then call `get_blog_design` to obtain the live revision. Send the following document as `input.changes.studio` in `prepare_design` on a publication with a standard homepage. It uses the latest published title and URL in one summary and a fixed title with a custom action in the other.

```json
{
  "version": 1,
  "components": {
    "summary": {
      "props": {
        "title": {"type": "text", "required": true},
        "destination": {"type": "link", "default": "/"},
        "illustration": {"type": "image"}
      },
      "root": {
        "kind": "stack", "id": "summary-layout", "gap": 16,
        "css": {"padding": 24, "compact": {"padding": 12}},
        "children": [
          {"kind": "image", "id": "plate", "src": {"bind": "prop.illustration"}, "alt": ""},
          {"kind": "text", "id": "title", "as": "h2", "text": {"bind": "prop.title"}},
          {"kind": "slot", "id": "action", "slot": "action", "children": [
            {"kind": "link", "id": "read", "text": "Read the study", "href": {"bind": "prop.destination"}}
          ]}
        ]
      }
    }
  },
  "home": {
    "kind": "stack", "id": "front", "children": [
      {"kind": "text", "id": "masthead", "as": "h1", "text": {"bind": "blog.title"}},
      {
        "kind": "component", "id": "latest", "component": "summary",
        "props": {
          "title": {"bind": "content.title", "fallback": "Field research"},
          "destination": {"bind": "content.url", "fallback": "/"},
          "illustration": {"bind": "content.cover"}
        }
      },
      {
        "kind": "component", "id": "updates", "component": "summary",
        "props": {"title": "Follow new studies"},
        "slots": {"action": {"kind": "link", "id": "subscribe", "text": "RSS feed", "href": "/rss.xml"}},
        "css": {"compact": {"padding": 16}}
      }
    ]
  }
}
```

## Authoring rules

- Use `prop.name` inside the definition for a declared text, link or image input. Instances accept literals, built-in content values, post fields, enclosing card parameters and forwarded inputs from a parent component. The type is checked at each step.
- The default supplies an omitted argument. Set `required` when the instance must provide a value if there is no default. Use a binding’s `fallback` when a published post lacks data. A missing optional input with no fallback omits the corresponding text, image or link. Every root and container must still be valid after expansion.
- A slot accepts one block, including a stack or grid of multiple blocks. If the caller omits it, the slot renders its single fallback child or disappears if there is none. Supplied blocks read the caller’s inputs. A fallback reads the component’s own inputs.
- Shared styles, conditional variants, labels and responsive CSS work on components. Instance CSS merges into the root CSS, including individual responsive states. Put a [named query](studio-queries.md) on an instance to repeat the component for published posts.
- Reference definitions by `components.NAME` in MCP layout operations. For example, use `{"op":"set","surface":"components.summary","id":"title","changes":{"css":{"fontSize":30}}}` to change both headings. Target an instance by its placement ID to change only that placement.
- In the rendered page the root keeps the instance ID. Its children use names such as `latest--title` and `updates--action--subscribe`. Long names are shortened deterministically to 64 characters. Use `inspect_element` and `explain_design_style` on the rendered ID.
- Definitions support up to 12 inputs and 12 slots each. A design can have 24 definitions and up to eight nested component references. Circular references are invalid. Expanded layouts must respect the ordinary 160-block and eight-level limits, required article regions and query limits. Unused definitions and slot fallbacks are checked too.

Private previews and exports retain the authored design. The public page receives rendered HTML and scoped styles. A portable theme carries referenced local image defaults, arguments and fallback assets.
