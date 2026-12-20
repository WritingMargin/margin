package blog

import (
	"encoding/json"
	"strings"
)

func operationSurface(studio, op Row) Row {
	group, key, nested := strings.Cut(op.str("surface"), ".")
	if nested && group == "components" {
		return objectField(objectField(objectField(studio, group), key), "root")
	}
	if nested && (group == "cards" || group == "overrides" || group == "pages") {
		return objectField(objectField(studio, group), key)
	}
	return objectField(studio, enumField(op, "surface", "home", "article", "guide", "header", "footer"))
}

// Operations edit one surface at a time. They are applied to the detached
// candidate, then the complete theme must pass the ordinary server validator.
func applyDesignOperations(theme Row, operations []any) {
	if len(operations) > 64 {
		fail(400, "At most 64 layout edits fit in one request.")
	}
	studio := objectField(theme, "studio")
	for _, item := range operations {
		op := object(item)
		root := operationSurface(studio, op)
		editDesignNode(root, op)
		// A sequence of duplicate operations must never grow without bound.
		if len(encode(studio)) > 256<<10 {
			fail(400, "The edited design exceeds 256 KiB.")
		}
	}
}

type designMatch struct {
	node, parent Row
	index        int
}

func designFind(root Row, id string) designMatch {
	match, ok := findDesignChild(root, nil, 0, id)
	if !ok {
		fail(400, "Unknown layout node: "+id)
	}
	return match
}

func findDesignChild(node, parent Row, index int, id string) (designMatch, bool) {
	if node.str("id") == id {
		return designMatch{node, parent, index}, true
	}
	children, _ := node["children"].([]any)
	for i, item := range children {
		if found, ok := findDesignChild(object(item), node, i, id); ok {
			return found, true
		}
	}
	return designMatch{}, false
}

func (m designMatch) detach() {
	if m.parent == nil {
		fail(400, "Replace the surface in changes to edit its root.")
	}
	children := m.parent["children"].([]any)
	m.parent["children"] = append(children[:m.index], children[m.index+1:]...)
}

func editDesignNode(root, op Row) {
	if op.str("op") == "insert" {
		strict(op, "op", "surface", "parent", "index", "node")
		insertDesignNode(root, op, objectField(op, "node"))
		return
	}
	match := designFind(root, stringField(op, "id", 1, 64, false))
	switch op.str("op") {
	case "replace":
		strict(op, "op", "surface", "id", "node")
		replacement := objectField(op, "node")
		clear(match.node)
		for k, value := range replacement {
			match.node[k] = value
		}
	case "set":
		strict(op, "op", "surface", "id", "changes")
		patch := objectField(op, "changes")
		for _, key := range []string{"id", "kind", "children"} {
			if _, exists := patch[key]; exists {
				fail(400, "set cannot replace a node's "+key)
			}
		}
		mergeDesignPatch(match.node, patch)
	case "remove":
		strict(op, "op", "surface", "id")
		match.detach()
	case "move":
		strict(op, "op", "surface", "id", "parent", "index")
		// Resolve the destination after detaching. An ancestor cannot be
		// inserted beneath itself, even through a nested destination.
		match.detach()
		insertDesignNode(root, op, match.node)
	case "duplicate":
		strict(op, "op", "surface", "id", "parent", "index", "newId")
		var clone map[string]any
		must(json.Unmarshal([]byte(encode(match.node)), &clone))
		renameDesignCopy(clone, stringField(op, "newId", 1, 64, false))
		insertDesignNode(root, op, clone)
	default:
		fail(400, "Unknown layout operation")
	}
}

func renameDesignCopy(node Row, id string) {
	node["id"] = id
	children, _ := node["children"].([]any)
	for _, item := range children {
		child := object(item)
		renameDesignCopy(child, id+"-"+child.str("id"))
	}
}

func insertDesignNode(root, op, node Row) {
	parent := designFind(root, stringField(op, "parent", 1, 64, false)).node
	enumField(parent, "kind", "grid", "stack", "tabs", "accordion", "gallery", "navigation", "slot")
	children, _ := parent["children"].([]any)
	index := len(children)
	if raw, exists := op["index"]; exists {
		value, ok := raw.(float64)
		if !ok || value < 0 || value > float64(index) || value != float64(int(value)) {
			fail(400, "index must be an insertion position in the destination")
		}
		index = int(value)
	}
	children = append(children, nil)
	copy(children[index+1:], children[index:])
	children[index] = map[string]any(node)
	parent["children"] = children
}
