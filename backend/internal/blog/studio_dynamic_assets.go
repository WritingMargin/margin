package blog

import "strings"

func studioDataField(row Row, field string) bool {
	switch field {
	case "params":
		return row.str("kind") == "collection"
	case "props":
		return row.str("kind") == "component" || object(row["root"]).str("kind") != ""
	case "metadata", "parameters":
		return row["version"] == float64(1)
	}
	return false
}

// Report the original storage location so remapping a packaged image updates
// its source, while the card's binding and unrelated captions stay intact.
func visitDynamicAssets(doc Row, visit func(parent Row, key, field, ref string)) {
	images := map[string]bool{}
	forImage := func(parent Row, key string) {
		ref := parent.str(key)
		if ref != "" && studioBindingURL(ref, "src") {
			visit(parent, key, "src", ref)
		}
	}
	bound := func(value any) {
		if name, ok := strings.CutPrefix(object(value).str("bind"), "meta."); ok {
			images[name] = true
		}
	}
	nodeAsset := func(node Row) {
		bound(node["src"])
		forStudioImageInput(doc, node, func(args Row, key string) {
			bound(args[key])
			if _, ok := args[key].(string); ok {
				forImage(args, key)
			} else {
				forImage(object(args[key]), "fallback")
			}
		})
	}
	studioDynamicTrees(doc, func(node Row, _ string) {
		nodeAsset(node)
		for _, fill := range object(node["slots"]) {
			walkComponentSource(object(fill), nodeAsset)
		}
	})
	visitComponentAssets(doc, nodeAsset, forImage)
	for _, fields := range object(doc["metadata"]) {
		for key := range object(fields) {
			if images[key] {
				forImage(object(fields), key)
			}
		}
	}
}

func visitComponentAssets(doc Row, nodeAsset func(Row), forImage func(Row, string)) {
	for _, raw := range object(doc["components"]) {
		spec := object(raw)
		for _, prop := range object(spec["props"]) {
			if object(prop).str("type") == "image" {
				forImage(object(prop), "default")
			}
		}
		walkComponentSource(object(spec["root"]), nodeAsset)
	}
}

// User-defined names (including "image" and "src") are not asset types.
// Read the corresponding input declaration before visiting a prop or argument.
func forStudioImageInput(doc, node Row, visit func(Row, string)) {
	switch node.str("kind") {
	case "component":
		def := object(object(doc["components"])[node.str("component")])
		props := object(def["props"])
		args := object(node["props"])
		for key := range args {
			if object(props[key]).str("type") == "image" {
				visit(args, key)
			}
		}
	case "collection":
		defs := object(object(doc["parameters"])[node.str("card")])
		args := object(node["params"])
		for key := range args {
			if defs.str(key) == "image" {
				visit(args, key)
			}
		}
	}
}
