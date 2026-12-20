package blog

import (
	"html"
	"maps"
	"slices"
	"strings"
)

// Inputs only operate on the already rendered, published page of cards.
// Never add raw source filters, unpublished selections or look-ahead rows.
func studioCollectionControls(node Row, visible []Row) string {
	if len(visible) == 0 {
		return ""
	}
	var tools strings.Builder
	if node.yes("searchable") {
		tools.WriteString(`<input type="search" data-studio-control data-collection-search aria-label="Search this collection" placeholder="Search this page" autocomplete="off">`)
	}
	if node.yes("filterable") {
		tools.WriteString(studioTopicFilter(visible))
	}
	if tools.Len() == 0 {
		return ""
	}
	tools.WriteString(`<button type="button" data-studio-control data-collection-reset hidden>Clear filters</button><span role="status" data-collection-count aria-live="polite"></span>`)
	return `<div data-collection-tools hidden role="search" aria-label="` + interactiveLabel(node, "Collection") + `">` + tools.String() + `</div>`
}

func studioTopicFilter(items []Row) string {
	tags := map[string]bool{}
	for _, item := range items {
		for _, tag := range rssTags(item["tags"]) {
			tags[tag] = true
		}
	}
	if len(tags) == 0 {
		return ""
	}
	var out strings.Builder
	out.WriteString(`<select data-studio-control data-collection-filter aria-label="Filter by topic"><option value="">All topics</option>`)
	for _, tag := range slices.Sorted(maps.Keys(tags)) {
		safe := html.EscapeString(tag)
		out.WriteString(`<option value="` + safe + `">` + safe + `</option>`)
	}
	out.WriteString("</select>")
	return out.String()
}

func studioCollectionMeta(node, item Row) string {
	var attrs string
	if node.yes("searchable") {
		attrs += ` data-collection-title="` + html.EscapeString(item.str("title")) + `"`
	}
	if node.yes("filterable") {
		attrs += ` data-collection-topics="` + html.EscapeString(encode(rssTags(item["tags"]))) + `"`
	}
	return attrs
}
