package blog

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
)

//go:embed studio-groups.json
var studioGroupJSON []byte

var studioGroupParts = func() map[string][]string {
	var parts map[string][]string
	must(json.Unmarshal(studioGroupJSON, &parts))
	return parts
}()

func validateStudioGroups(node, styles Row) {
	raw, exists := node["groups"]
	if !exists {
		return
	}
	allowed := studioGroupParts[node.str("kind")]
	groups, ok := raw.([]any)
	if !ok || len(groups) == 0 || len(groups) > len(allowed) {
		fail(400, "groups: choose non-empty groups for an opening or reader tools")
	}
	seen := map[string]bool{}
	for _, group := range groups {
		validateStudioGroup(object(group), styles, allowed, seen)
	}
}

func validateStudioGroup(group, styles Row, allowed []string, seen map[string]bool) {
	strict(group, "layout", "parts", "style")
	optionalEnum(group, "layout", "stack", "row", "grid")
	if _, ok := group["style"]; ok && styles[group.str("style")] == nil {
		fail(400, "groups: unknown shared style")
	}
	parts, ok := group["parts"].([]any)
	if !ok || len(parts) == 0 || len(parts) > len(allowed) {
		fail(400, "groups: choose at least one part per group")
	}
	for _, value := range parts {
		part, _ := value.(string)
		if seen[part] || !slices.Contains(allowed, part) {
			fail(400, "groups: use each native part once in its own region")
		}
		seen[part] = true
	}
}

// Groups change DOM order, including for keyboard navigation. Omitted slots
// remain in their original order at the end, so partial edits cannot discard
// the title, author, review attribution or an existing download action.
func studioGroupedRegion(page publicPage, node Row, attrs string) string {
	kind := node.str("kind")
	flow := "stack"
	var out strings.Builder
	if kind == "tools" {
		flow = "row"
		out.WriteString("<div" + attrs + ` data-studio-grouped><div class="article-actions article-actions-ending">`)
	} else {
		out.WriteString("<header" + attrs + ` data-studio-grouped class="article-opening">`)
	}
	groups := node["groups"].([]any)
	seen := map[string]bool{}
	for i, item := range groups {
		group := object(item)
		parts := group["parts"].([]any)
		fmt.Fprintf(&out, `<div data-studio-group="%d" data-layout="%s">`, i, lookString(group, "layout", flow))
		for _, v := range parts {
			part := v.(string)
			seen[part] = true
			writeStudioPart(&out, page, node, part)
		}
		out.WriteString("</div>")
	}
	if len(seen) < len(studioGroupParts[kind]) {
		fmt.Fprintf(&out, `<div data-studio-group="%d" data-layout="%s">`, len(groups), flow)
		for _, part := range studioGroupParts[kind] {
			if !seen[part] {
				writeStudioPart(&out, page, node, part)
			}
		}
		out.WriteString("</div>")
	}
	if kind == "tools" {
		out.WriteString("</div></div>")
	} else {
		out.WriteString("</header>")
	}
	return out.String()
}

func studioGroupPartHidden(node Row, part string) bool {
	hidden, _ := node["hiddenParts"].([]any)
	if slices.Contains(hidden, any(part)) {
		return true
	}
	return (part == "date" || part == "tags" || part == "readTime") && slices.Contains(hidden, any("metadata"))
}

func writeStudioPart(out *strings.Builder, page publicPage, node Row, part string) {
	fmt.Fprintf(out, `<div data-studio-native="%s"`, part)
	if studioGroupPartHidden(node, part) {
		out.WriteString(" hidden")
	}
	switch part {
	case "heading":
		out.WriteString(` class="article-heading"`)
	case "date", "readTime":
		out.WriteString(` class="article-meta"`)
	}
	out.WriteByte('>')
	must(publicTemplate.ExecuteTemplate(out, node.str("kind")+"-"+part, page))
	out.WriteString("</div>")
}
