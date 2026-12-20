package blog

import (
	_ "embed"
	"fmt"
	"html"
	"html/template"
	"slices"
	"strings"
)

// The public bundle imports this same module. The isolated browser only
// evaluates this built-in function, never script from a publication.
//
//go:embed studio_interactions.js
var studioInteractionModule string

var studioInteractionScript = strings.TrimPrefix(studioInteractionModule, "export default ")

//go:embed studio_interactions.css
var studioInteractionStyles string

var studioInteractionCSS = template.CSS(studioInteractionStyles) // #nosec G203 -- embedded first-party stylesheet.

func validateStudioInteractive(node Row) {
	if _, ok := node["label"]; ok {
		node["label"] = stringField(node, "label", 1, 80, true)
	}
	for _, key := range []string{"searchable", "filterable"} {
		if _, ok := node[key]; ok {
			booleanField(node, key)
		}
	}
	switch node.str("kind") {
	case "tabs", "accordion", "gallery", "navigation":
		items := studioList(node, "children", 12)
		for _, item := range items {
			validateInteractiveItem(node.str("kind"), object(item))
		}
	}
}

func validateInteractiveItem(kind string, item Row) {
	if kind == "navigation" && item.str("kind") != "link" {
		fail(400, "Navigation can contain links only.")
	}
	var descendants []Row
	walkStudio(item, &descendants)
	image := false
	for _, node := range descendants {
		switch node.str("kind") {
		case "image":
			image = true
		case "opening", "body", "tools", "related", "comments", "newsletter", "feed":
			fail(400, "Keep feed, signup and reader sections outside interactive blocks.")
		}
	}
	if kind == "gallery" && (!image || !galleryItem(item.str("kind"))) {
		fail(400, "Each slide needs an image, either by itself or inside a stack or grid.")
	}
}
func galleryItem(kind string) bool { return kind == "image" || kind == "stack" || kind == "grid" }

type studioPanel struct {
	label, content string
	selected       bool
}

func (s *studioRenderer) interactive(node, post Row) string {
	items := s.panels(node, post)
	if len(items) == 0 {
		return interactiveEmpty(node)
	}
	id := node.str("id")
	if s.repeatIndex > 0 {
		// The underscore lies outside the studio ID alphabet. Keep data-studio-id
		// unchanged for shared styles and give linked DOM controls distinct IDs.
		id = fmt.Sprintf("%s_%d", id, s.repeatIndex)
	}
	switch node.str("kind") {
	case "accordion":
		return studioAccordion(node, items)
	case "gallery":
		return studioGallery(node, items)
	case "navigation":
		return studioNavigation(node, items, id, studioBreakpoints(s.plan.document)["compact"])
	default:
		return studioTabs(node, items, id)
	}
}

func interactiveEmpty(node Row) string {
	if empty := queryEmpty(node); empty != "" {
		return empty
	}
	for _, child := range node["children"].([]any) {
		if empty := queryEmpty(object(child)); empty != "" {
			return empty
		}
	}
	return ""
}

func (s studioRenderer) panels(node, post Row) []studioPanel {
	children := node["children"].([]any)
	posts := []Row{post}
	repeated := repeatsStudioQuery(node)
	if repeated {
		posts = s.items[node.str("id")]
	}
	items := make([]studioPanel, 0, len(children))
	for i, item := range posts {
		if repeated {
			s.repeatIndex = i + 1
		}
		for _, raw := range children {
			child := object(raw)
			if repeatsStudioQuery(child) {
				items = append(items, s.queryPanels(child)...)
			} else {
				items = append(items, s.panel(child, item, repeated))
			}
		}
	}
	if initial, ok := node["initial"].(float64); ok && int(initial) < len(items) {
		items[int(initial)].selected = true
	}
	// A missing binding should not shift the configured opening panel.
	return slices.DeleteFunc(items, func(p studioPanel) bool { return p.content == "" })
}

func (s studioRenderer) queryPanels(child Row) []studioPanel {
	var items []studioPanel
	template := queryTemplate(child)
	for i, post := range s.items[child.str("id")] {
		s.repeatIndex = i + 1
		items = append(items, s.panel(template, post, true))
	}
	return items
}

func (s *studioRenderer) panel(child, post Row, repeated bool) studioPanel {
	label := child.str("label")
	if repeated && label == "" {
		label = post.str("title")
	}
	return studioPanel{label: html.EscapeString(label), content: s.node(child, post)}
}

func panelName(item studioPanel, noun string, index int) string {
	if item.label != "" {
		return item.label
	}
	return fmt.Sprintf("%s %d", noun, index+1)
}

func interactiveLabel(node Row, fallback string) string {
	return html.EscapeString(lookString(node, "label", fallback))
}

func studioTabs(node Row, items []studioPanel, groupID string) string {
	var buttons, panels strings.Builder
	for i, item := range items {
		label := panelName(item, "Tab", i)
		id := fmt.Sprintf("%s-%d", groupID, i+1)
		fmt.Fprintf(&buttons, `<button type="button" data-studio-control id="studio-tab-%s" role="tab" aria-controls="studio-panel-%s" aria-selected="%t">%s</button>`, id, id, item.selected, label)
		fmt.Fprintf(&panels, `<div id="studio-panel-%s" data-tab-panel><h3 data-tab-heading>%s</h3>%s</div>`, id, label, item.content)
	}
	return `<div` + studioAttrs(node) + `><div role="tablist" aria-label="` + interactiveLabel(node, "Sections") + `" hidden>` + buttons.String() + `</div>` + panels.String() + `</div>`
}

func studioAccordion(node Row, items []studioPanel) string {
	var body strings.Builder
	for i, item := range items {
		open := ""
		if item.selected {
			open = " open"
		}
		fmt.Fprintf(&body, `<details%s><summary>%s</summary><div>%s</div></details>`, open, panelName(item, "Section", i), item.content)
	}
	return studioWrap("section", studioAttrs(node)+` aria-label="`+interactiveLabel(node, "Details")+`"`, body.String())
}

func studioGallery(node Row, items []studioPanel) string {
	var slides strings.Builder
	for i, item := range items {
		caption := studioWrap("figcaption", "", item.label)
		fmt.Fprintf(&slides, `<figure data-gallery-slide data-initial="%t" aria-label="%d of %d">%s%s</figure>`, item.selected, i+1, len(items), item.content, caption)
	}
	controls := `<div data-gallery-controls hidden><button type="button" data-studio-control data-gallery-previous aria-label="Previous slide"><span aria-hidden="true">←</span></button><span data-gallery-position role="status" aria-atomic="true"></span><button type="button" data-studio-control data-gallery-next aria-label="Next slide"><span aria-hidden="true">→</span></button></div>`
	return studioWrap("section", studioAttrs(node)+` aria-label="`+interactiveLabel(node, "Gallery")+`"`, controls+slides.String())
}

func studioNavigation(node Row, items []studioPanel, groupID string, compact float64) string {
	var links strings.Builder
	for _, item := range items {
		links.WriteString(item.content)
	}
	label := interactiveLabel(node, "Menu")
	id := "studio-menu-" + groupID
	toggle := fmt.Sprintf(`<button type="button" data-studio-control data-nav-toggle data-compact="%g" aria-controls="%s" aria-expanded="false" hidden>%s<span aria-hidden="true"></span></button>`, compact, id, label)
	return studioWrap("nav", studioAttrs(node)+` aria-label="`+label+`"`, toggle+`<div data-nav-links id="`+id+`">`+links.String()+`</div>`)
}
