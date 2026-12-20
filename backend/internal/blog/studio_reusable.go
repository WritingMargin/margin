package blog

import (
	"fmt"
	"hash/fnv"
	"maps"
	"slices"
)

// A component instance lowers to ordinary Studio nodes. The stored document
// stays in authoring form, so editing a definition updates every instance.
type studioComponent struct {
	root, props Row
	slots       map[string]bool
}
type componentLibrary map[string]studioComponent

// Each instance creates a lexical scope. Supplied slot contents belong to
// the caller while fallback children and prop bindings belong to the callee.
type componentScope struct {
	name, prefix string
	props, slots Row
	caller       *componentScope
	sample       bool
	filled       map[string]bool
}

type componentBuilder struct {
	doc        Row
	library    componentLibrary
	cardParams Row
	visits     int
	nodes      int
}

func expandedStudio(doc Row) Row {
	return studioWithComponents(doc, false)
}

func studioWithComponents(doc Row, validate bool) Row {
	if _, ok := doc["components"]; !ok {
		return doc
	}
	doc = copyDesign(doc)
	defs := studioMap(doc, "components", 24)
	delete(doc, "components")
	library := componentLibrary{}
	for _, name := range slices.Sorted(maps.Keys(defs)) {
		library[name] = readStudioComponent(defs, name)
	}
	if validate {
		for _, name := range slices.Sorted(maps.Keys(library)) {
			library.validateSample(name, doc)
		}
	}
	build := componentBuilder{doc: doc, library: library}
	for _, key := range []string{"home", "article", "guide", "header", "footer"} {
		if _, ok := doc[key]; ok {
			doc[key] = build.root(studioObject(doc, key), key)
		}
	}
	for _, key := range []string{"pages", "overrides", "cards"} {
		roots := object(doc[key])
		for _, name := range slices.Sorted(maps.Keys(roots)) {
			if key == "cards" {
				build.cardParams = object(object(doc["parameters"])[name])
			}
			roots[name] = build.root(studioObject(roots, name), key+"."+name)
		}
	}
	return doc
}

func (b *componentBuilder) root(node Row, path string) Row {
	defer studioValidationPath(path)
	expanded := b.expand(node, &componentScope{}, "", "")
	if expanded == nil {
		fail(400, "a layout must have a root block")
	}
	return expanded
}

func readStudioComponent(definitions Row, name string) studioComponent {
	defer studioValidationPath("components." + name)
	raw := studioObject(definitions, name)
	strict(raw, "root", "props")
	c := studioComponent{root: studioObject(raw, "root"), props: studioMap(raw, "props", 12), slots: map[string]bool{}}
	if c.root.str("kind") == "slot" {
		fail(400, "a slot cannot be the root of a component")
	}
	for prop := range c.props {
		validateComponentProp(studioObject(c.props, prop))
	}
	ids := map[string]bool{}
	walkComponentSource(c.root, func(node Row) {
		id := node.str("id")
		if !templateID.MatchString(id) || ids[id] {
			fail(400, "use unique lowercase block ids within each component")
		}
		ids[id] = true
		if node.str("kind") == "slot" {
			c.declareSlot(node)
		}
	})
	return c
}

func (c studioComponent) declareSlot(node Row) {
	strict(node, "id", "kind", "slot", "children")
	name := node.str("slot")
	if !templateID.MatchString(name) || c.slots[name] || len(c.slots) >= 12 {
		fail(400, "use up to 12 uniquely named slots per component")
	}
	c.slots[name] = true
	if _, ok := node["children"]; ok {
		studioList(node, "children", 1)
	}
}

// Traverse unexpanded definitions and filled slots without following references.
func walkComponentSource(node Row, visit func(Row)) {
	if len(node) == 0 {
		return
	}
	visit(node)
	children, _ := node["children"].([]any)
	for _, raw := range children {
		walkComponentSource(object(raw), visit)
	}
	for _, raw := range object(node["slots"]) {
		walkComponentSource(object(raw), visit)
	}
}

// Check unused definitions too, including fallback branches hidden by fills.
// Inputs and unfilled slots receive type-correct examples in this isolated pass.
func (library componentLibrary) validateSample(name string, doc Row) {
	defer studioValidationPath("components." + name)
	c := library[name]
	b := componentBuilder{doc: doc, library: library}
	env := &componentScope{name: name, prefix: "sample", props: Row{}, sample: true}
	for key, raw := range c.props {
		env.props[key] = componentSampleValue(object(raw).str("type"))
	}
	root := b.expand(c.root, env, "", "sample")
	surface := "home"
	var nodes []Row
	walkStudio(root, &nodes)
	for _, node := range nodes {
		if slices.Contains(studioPageRegions["article"], node.str("kind")) && node.str("kind") != "newsletter" {
			surface = "article"
		}
	}
	v := studioValidation{doc: doc, styles: object(doc["styles"]), cards: object(doc["cards"]), ids: map[string]bool{}}
	v.node(root, "components."+name+".root", surface, 1, map[string]bool{})
	var queries studioSelection
	queries.add(root)
	if len(queries.nodes) > 8 {
		fail(400, "use at most eight queries or collections in a component")
	}
	for _, node := range nodes {
		validateStudioDynamicNode(node, doc, nil)
		validateQueryUse(node, object(doc["queries"]), "")
	}
}

func componentSampleValue(kind string) string {
	switch kind {
	case "link":
		return "/"
	case "image":
		return "https://example.org/x.jpg"
	}
	return "Sample"
}

func componentSampleSlot(id, parent string) Row {
	switch parent {
	case "navigation":
		return Row{"id": id, "kind": "link", "href": "/", "text": "Sample"}
	case "gallery":
		return Row{"id": id, "kind": "image", "src": componentSampleValue("image")}
	}
	return Row{"id": id, "kind": "text", "text": "Sample"}
}

func scopedStudioID(prefix, id string) string {
	if !templateID.MatchString(id) {
		fail(400, "use a lowercase block id")
	}
	if prefix == "" {
		return id
	}
	scoped := prefix + "--" + id
	if len(scoped) <= 64 {
		return scoped
	}
	digest := fnv.New32a()
	_, _ = digest.Write([]byte(scoped))
	return fmt.Sprintf("%s--%08x", scoped[:54], digest.Sum32())
}

func (b *componentBuilder) expand(raw Row, env *componentScope, parent, rootID string) Row {
	// Count visits as well as final nodes. Repeated empty slots and long
	// reference chains must not bypass the final renderer's 160-node limit.
	b.visits++
	if b.visits > 2048 {
		fail(400, "too many component references")
	}
	id := scopedStudioID(env.prefix, raw.str("id"))
	if rootID != "" {
		id = rootID
	}
	switch raw.str("kind") {
	case "component":
		return b.instance(raw, env, parent, id)
	case "slot":
		return b.fill(raw, env, parent, id)
	}
	node := maps.Clone(raw)
	node["id"] = id
	if !b.resolveFields(node, env) {
		return nil
	}
	b.nodes++
	if b.nodes > 160 {
		fail(400, "use at most 160 expanded blocks")
	}
	if _, exists := node["children"]; exists {
		children := []any{}
		for _, child := range studioList(node, "children", 32) {
			if next := b.expand(object(child), env, node.str("kind"), ""); next != nil {
				children = append(children, next)
			}
		}
		node["children"] = children
	}
	return node
}

func (b *componentBuilder) fill(node Row, env *componentScope, parent, id string) Row {
	if env.name == "" {
		fail(400, "slots are only valid inside components")
	}
	key := node.str("slot")
	if _, exists := env.slots[key]; exists {
		env.filled[key] = true
		outer := *env.caller
		outer.prefix = id
		return b.expand(studioObject(env.slots, key), &outer, parent, "")
	}
	if _, exists := node["children"]; exists {
		inner := *env
		inner.prefix = id
		return b.expand(object(studioList(node, "children", 1)[0]), &inner, parent, "")
	}
	if env.sample {
		return componentSampleSlot(id, parent)
	}
	return nil
}

func (b *componentBuilder) instance(node Row, caller *componentScope, parent, id string) Row {
	defer studioValidationPath(id)
	strict(node, append(slices.Clone(studioCommonFields), "component", "props", "slots")...)
	name := node.str("component")
	def, ok := b.library[name]
	if !ok {
		fail(400, "unknown component "+name)
	}
	checkComponentChain(caller, name)
	env := &componentScope{name: name, prefix: id, caller: caller, slots: studioMap(node, "slots", 12), filled: map[string]bool{}}
	for key := range env.slots {
		if !def.slots[key] {
			fail(400, "unknown slot "+key)
		}
	}
	env.props = b.arguments(def, studioMap(node, "props", 12), caller)
	root := b.expand(def.root, env, parent, id)
	if root == nil {
		fail(400, "provide the input for the component's root block")
	}
	if len(env.filled) != len(env.slots) {
		fail(400, "a supplied slot is hidden by another slot")
	}
	applyComponentOverrides(root, node, b.doc)
	return root
}

func checkComponentChain(caller *componentScope, name string) {
	depth := 1
	for env := caller; env != nil && env.name != ""; env = env.caller {
		if env.name == name {
			fail(400, "cyclic component reference "+name)
		}
		depth++
		if depth > 8 {
			fail(400, "use up to eight nested components")
		}
	}
}

func applyComponentOverrides(root, node, doc Row) {
	for _, key := range studioCommonFields {
		if _, ok := node[key]; ok && key != "kind" && key != "css" && key != "id" {
			root[key] = node[key]
		}
	}
	if _, exists := node["css"]; exists {
		css := studioObject(node, "css")
		validateStudioStyle(css, true, doc)
		root["css"] = mergeDesignPatch(copyDesign(object(root["css"])), css)
	}
}
