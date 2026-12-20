package blog

import (
	"regexp"
	"strings"
)

var studioDynamicName = regexp.MustCompile(`^(?:meta|param)\.[a-z][a-z0-9-]{0,63}$`)
var studioPublicLink = regexp.MustCompile(`^/(?:post/[a-z0-9]+(?:-[a-z0-9]+)*|pages/[a-z0-9]+(?:-[a-z0-9]+)*|privacy|rss\.xml)?(?:[?#].*)?$`)

// Post fields are plain text and can be used in multiple contexts. When used
// as URLs require public reader destinations or canonical image identifiers.
func studioBindingURL(value, key string) bool {
	switch key {
	case "src":
		if strings.HasPrefix(value, "/") {
			return logoRE.MatchString(value) || coverRE.MatchString(value) || assetRE.MatchString(value) || designAssetRE.MatchString(value)
		}
		return safeTemplateURL(value, true)
	case "href":
		return safeTemplateURL(value, false) && (!strings.HasPrefix(value, "/") || studioPublicLink.MatchString(value))
	}
	return true
}

func validStudioValue(value any, variables []string, max int, kind string) {
	if literal, ok := value.(string); ok {
		validTemplateLiteral(literal, max, kind)
		return
	}
	binding := object(value)
	if kind == "text" {
		strict(binding, "bind", "fallback", "prefix", "suffix")
		for _, key := range []string{"prefix", "suffix"} {
			if _, ok := binding[key]; ok {
				stringField(binding, key, 0, 100, false)
			}
		}
	} else {
		strict(binding, "bind", "fallback")
	}
	if !studioDynamicName.MatchString(binding.str("bind")) {
		enumField(binding, "bind", variables...)
	}
	if _, ok := binding["fallback"]; ok {
		fallback := stringField(binding, "fallback", 0, max, false)
		validTemplateLiteral(fallback, max, kind)
		if studioDynamicName.MatchString(binding.str("bind")) {
			validateStudioParamURL(fallback, kind)
		}
	}
}

func validateStudioParamURL(value, kind string) {
	if (kind == "image" && !studioBindingURL(value, "src")) || (kind == "link" && !studioBindingURL(value, "href")) {
		fail(400, "Choose a public image or reader destination.")
	}
}

func validateStudioArgument(value any, kind string) {
	switch kind {
	case "text":
		validStudioValue(value, studioTextVariables, 2000, kind)
	case "image":
		validStudioValue(value, templateImageVariables, 2048, kind)
	case "link":
		validStudioValue(value, templateLinkVariables, 2048, kind)
	default:
		fail(400, "params: unknown card parameter")
	}
	if strings.HasPrefix(object(value).str("bind"), "param.") {
		fail(400, "params: a parameter cannot reference a parameter")
	}
	literal, ok := value.(string)
	if !ok {
		literal = object(value).str("fallback")
	}
	validateStudioParamURL(literal, kind)
}

func validateStudioDynamic(doc Row) {
	if _, ok := doc["metadata"]; ok {
		validateStudioMetadata(studioObject(doc, "metadata"))
	}
	definitions := studioMap(doc, "parameters", 16)
	for name := range definitions {
		if object(doc["cards"])[name] == nil {
			fail(400, "parameters: choose a shared card")
		}
		fields := studioMap(definitions, name, 12)
		for field := range fields {
			enumField(fields, field, "text", "link", "image")
		}
	}
	studioDynamicTrees(doc, func(node Row, card string) {
		validateStudioDynamicNode(node, doc, object(definitions[card]))
	})
}

func validateStudioMetadata(metadata Row) {
	if len(metadata) > 128 {
		fail(400, "metadata: use at most 128 posts")
	}
	for slug := range metadata {
		if !validStudioPageSlug(slug) {
			fail(400, "metadata: invalid post slug")
		}
		fields := studioMap(metadata, slug, 24)
		for key := range fields {
			stringField(fields, key, 0, 2048, false)
		}
	}
}

func studioDynamicTrees(doc Row, visit func(node Row, card string)) {
	walk := func(root Row, card string) {
		var nodes []Row
		walkStudio(root, &nodes)
		for _, node := range nodes {
			visit(node, card)
		}
	}
	for _, surface := range []string{"home", "article", "guide", "header", "footer"} {
		walk(object(doc[surface]), "")
	}
	for _, surface := range []string{"overrides", "pages"} {
		for _, root := range object(doc[surface]) {
			walk(object(root), "")
		}
	}
	for name, root := range object(doc["cards"]) {
		walk(object(root), name)
	}
}

func validateStudioDynamicNode(node, doc, definitions Row) {
	defer studioValidationPath(node.str("id"))
	if _, ok := node["when"]; ok {
		if !studioConditionalBlock(node) {
			fail(400, "when: cannot hide native regions or collections")
		}
		validateStudioCondition(studioObject(node, "when"))
	}
	if _, ok := node["variants"]; ok {
		validateStudioStyleVariants(node, object(doc["styles"]))
	}
	for key, kind := range map[string]string{"text": "text", "alt": "text", "href": "link", "src": "image"} {
		name, ok := strings.CutPrefix(object(node[key]).str("bind"), "param.")
		if ok && definitions.str(name) != kind {
			fail(400, key+": wrong or missing card parameter type")
		}
	}
	if node.str("kind") == "collection" {
		validateStudioCollectionFields(node, doc)
	}
}

func validateStudioCollectionFields(node, doc Row) {
	definitions := object(object(doc["parameters"])[node.str("card")])
	for key, value := range studioMap(node, "params", 12) {
		validateStudioArgument(value, definitions.str(key))
	}
	validateSourceFilter(object(node["source"]))
}

func validateSourceFilter(source Row) {
	if _, ok := source["filter"]; ok {
		filter := studioObject(source, "filter")
		strict(filter, "field", "equals")
		validateStudioFieldFilter(filter)
	}
}

func studioConditionalBlock(node Row) bool {
	switch node.str("kind") {
	case "grid", "stack":
		children, _ := node["children"].([]any)
		for _, child := range children {
			if !studioConditionalBlock(object(child)) {
				return false
			}
		}
		return true
	case "link", "text", "image", "topics", "rule":
		return true
	}
	return false
}

func validateStudioStyleVariants(node, styles Row) {
	for _, raw := range studioList(node, "variants", 6) {
		variant := object(raw)
		strict(variant, "when", "style")
		if styles[variant.str("style")] == nil {
			fail(400, "variants: select a shared style")
		}
		validateStudioCondition(studioObject(variant, "when"))
	}
}

func validateStudioFieldFilter(filter Row) {
	if !templateID.MatchString(filter.str("field")) {
		fail(400, "field: choose a metadata field")
	}
	if _, ok := filter["equals"]; ok {
		stringField(filter, "equals", 0, 2048, false)
	}
}

func validateStudioCondition(when Row) {
	strict(when, "field", "equals", "featured", "contentType", "tag", "not")
	if len(when) == 0 || (len(when) == 1 && when["not"] != nil) {
		fail(400, "when: choose at least one condition")
	}
	optionalEnum(when, "contentType", "article", "guide")
	if _, ok := when["tag"]; ok {
		stringField(when, "tag", 1, 50, true)
	}
	for _, key := range []string{"featured", "not"} {
		if _, ok := when[key]; ok {
			booleanField(when, key)
		}
	}
	_, field := when["field"]
	_, equals := when["equals"]
	if field || equals {
		validateStudioFieldFilter(when)
	}
}
