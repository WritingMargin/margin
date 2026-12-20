package blog

import (
	"maps"
	"strings"
)

func validateComponentProp(def Row) {
	strict(def, "type", "required", "default")
	kind := enumField(def, "type", "text", "link", "image")
	if _, ok := def["required"]; ok {
		booleanField(def, "required")
	}
	if _, ok := def["default"]; ok {
		literal := stringField(def, "default", 0, 2048, false)
		validateStudioArgument(literal, kind)
	}
}

func (b *componentBuilder) arguments(def studioComponent, args Row, caller *componentScope) Row {
	values := Row{}
	for key := range args {
		if def.props[key] == nil {
			fail(400, "unknown component input "+key)
		}
	}
	for key, raw := range def.props {
		field := object(raw)
		kind := field.str("type")
		value := field["default"]
		if argument, ok := args[key]; ok {
			value = b.resolveProp(argument, kind, caller)
			if value == nil {
				value = field["default"]
			}
		}
		if field.yes("required") && (value == nil || value == "") {
			fail(400, "missing required component input "+key)
		}
		if value != nil {
			b.validateArgument(value, kind)
			values[key] = value
		}
	}
	return values
}

// A component placed in a reusable collection card can also consume its
// enclosing card's typed parameters. Each boundary checks its own input type.
func (b *componentBuilder) validateArgument(value any, kind string) {
	binding := object(value)
	if name, ok := strings.CutPrefix(binding.str("bind"), "param."); ok {
		if b.cardParams.str(name) != kind {
			fail(400, "choose a card parameter of type "+kind)
		}
		checked := maps.Clone(binding)
		checked["bind"] = "meta." + name
		validateStudioArgument(checked, kind)
		return
	}
	validateStudioArgument(value, kind)
}

func (b *componentBuilder) resolveFields(node Row, env *componentScope) bool {
	if env.name == "" {
		return true
	}
	visible := true
	for key, kind := range map[string]string{"text": "text", "href": "link", "src": "image", "alt": "text"} {
		if !strings.HasPrefix(object(node[key]).str("bind"), "prop.") {
			continue
		}
		value := b.resolveProp(node[key], kind, env)
		if value == nil {
			if key != "alt" {
				visible = false
			}
			value = ""
		}
		node[key] = value
	}
	if node.str("kind") == "collection" && node["params"] != nil {
		b.resolveParams(node, env)
	}
	return visible
}

func (b *componentBuilder) resolveParams(node Row, env *componentScope) {
	params := maps.Clone(studioMap(node, "params", 12))
	types := object(object(b.doc["parameters"])[node.str("card")])
	for name, value := range params {
		params[name] = b.resolveProp(value, types.str(name), env)
		if params[name] == nil {
			delete(params, name)
		}
	}
	node["params"] = params
}

// Bind once at compile time. A literal stays a literal even if its content
// looks like a binding. A live binding is evaluated by the normal renderer.
func (b *componentBuilder) resolveProp(raw any, kind string, env *componentScope) any {
	ref := object(raw)
	if raw == nil {
		fail(400, "invalid component input")
	}
	key, forwarded := strings.CutPrefix(ref.str("bind"), "prop.")
	if !forwarded {
		return raw
	}
	spec := object(b.library[env.name].props[key])
	if spec.str("type") != kind || kind == "" {
		fail(400, "choose a component input of type "+kind+": "+key)
	}
	check := maps.Clone(ref)
	check["bind"] = "meta." + key
	validateStudioArgument(check, kind)
	value := env.props[key]
	if value == nil || value == "" {
		value = ref["fallback"]
	}
	if value == nil || value == "" {
		return nil
	}
	if text, ok := value.(string); ok {
		return ref.str("prefix") + text + ref.str("suffix")
	}
	return mergeComponentBinding(ref, object(value))
}

func mergeComponentBinding(ref, value Row) Row {
	merged := maps.Clone(value)
	if _, ok := merged["fallback"]; !ok && ref["fallback"] != nil {
		merged["fallback"] = ref["fallback"]
	}
	if ref["prefix"] != nil {
		merged["prefix"] = ref.str("prefix") + merged.str("prefix")
	}
	if ref["suffix"] != nil {
		merged["suffix"] = merged.str("suffix") + ref.str("suffix")
	}
	return merged
}
