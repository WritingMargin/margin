package blog

import (
	"html/template"
	"maps"
	"slices"
	"strings"
)

// Conditions and bindings use the same publication context. Non-post surfaces
// resolve standalone expressions against their latest published post.
func (s *studioRenderer) dynamicPost(post Row) Row {
	if post == nil {
		post = selectTemplatePost(s.items["@latest"], "latest")
	}
	if post.str("status") != "published" {
		return nil
	}
	return post
}

func (s *studioRenderer) metadata(post Row) Row {
	if post == nil {
		return nil
	}
	return object(object(s.plan.document["metadata"])[post.str("slug")])
}

func studioDynamicUsesLatest(node Row) bool {
	if node["when"] != nil || node["variants"] != nil {
		return true
	}
	for _, field := range []string{"text", "alt", "href", "src"} {
		if strings.HasPrefix(object(node[field]).str("bind"), "meta.") {
			return true
		}
	}
	return false
}

func studioFieldMatches(filter, fields Row) bool {
	field := filter.str("field")
	if field == "" {
		return true
	}
	value, ok := fields[field].(string)
	if _, exact := filter["equals"]; exact {
		return ok && value == filter.str("equals")
	}
	return strings.TrimSpace(value) != ""
}

func studioMatches(when, post, fields Row) bool {
	if t := when.str("contentType"); t != "" && post.str("contentType") != t {
		return false
	}
	if tag := when.str("tag"); tag != "" && !slices.Contains(rssTags(post["tags"]), strings.TrimSpace(tag)) {
		return false
	}
	if _, ok := when["featured"]; ok && when.yes("featured") != post.yes("featured") {
		return false
	}
	return studioFieldMatches(when, fields)
}

func (s *studioRenderer) dynamicNode(node, post Row) Row {
	if node["when"] == nil && node["variants"] == nil {
		return node
	}
	post = s.dynamicPost(post)
	fields := s.metadata(post)
	matches := func(when Row) bool {
		return post != nil && (studioMatches(when, post, fields) != when.yes("not"))
	}
	if node["when"] != nil && !matches(object(node["when"])) {
		return nil
	}
	variants, _ := node["variants"].([]any)
	for _, raw := range variants {
		variant := object(raw)
		if matches(object(variant["when"])) {
			node = maps.Clone(node)
			node["@variant"] = variant.str("style")
			break
		}
	}
	return node
}

func studioDynamicAttr(node Row) string {
	if style := node.str("@variant"); style != "" {
		return ` data-studio-variant="` + style + `"`
	}
	return ""
}

func studioDynamicCSS(nodes []Row, doc Row) template.CSS {
	c := studioCompiler{tokens: object(doc["tokens"]), styles: object(doc["styles"]), sizes: studioBreakpoints(doc), fonts: map[string]bool{}}
	for _, node := range nodes {
		variants, _ := node["variants"].([]any)
		for _, raw := range variants {
			name := object(raw).str("style")
			target := studioSelectorFor(node.str("id")) + `[data-studio-variant="` + name + `"]`
			style := object(c.styles[name])
			c.apply(target, "", style)
			for _, state := range studioVariants {
				c.apply(target, state, object(style[state]))
			}
		}
	}
	return template.CSS(c.out.String()) // #nosec G203 -- same validated selectors and compiler as studioSheet.
}

func (s *studioRenderer) dynamicContent(bind string, post Row) string {
	if field, ok := strings.CutPrefix(bind, "meta."); ok {
		return s.metadata(post).str(field)
	}
	switch bind {
	case "content.slug":
		return post.str("slug")
	case "content.type":
		return post.str("contentType")
	case "content.featured":
		if post.yes("featured") {
			return "Featured"
		}
	case "content.updated":
		if post.str("updatedAt") != "" {
			return publicDate(post.str("updatedAt"))
		}
	default:
		return studioValue(Row{"bind": bind}, s.page.Theme, post)
	}
	return ""
}

func studioResolvedValue(binding Row, value, key string) string {
	if value == "" || (studioDynamicName.MatchString(binding.str("bind")) && !studioBindingURL(value, key)) {
		value = binding.str("fallback")
	}
	if value == "" || key == "href" || key == "src" {
		return value
	}
	return binding.str("prefix") + value + binding.str("suffix")
}

// One level of typed parameter substitution. Never interpret metadata,
// fallbacks or the resolved value as a second expression.
func (s *studioRenderer) dynamicValue(value any, post Row, key string) string {
	if literal, ok := value.(string); ok {
		return literal
	}
	post = s.dynamicPost(post)
	binding := object(value)
	bind := binding.str("bind")
	if name, ok := strings.CutPrefix(bind, "param."); ok {
		arg := s.params[name]
		text, literal := arg.(string)
		if !literal {
			field := object(arg)
			text = studioResolvedValue(field, s.dynamicContent(field.str("bind"), post), key)
		}
		return studioResolvedValue(binding, text, key)
	}
	return studioResolvedValue(binding, s.dynamicContent(bind, post), key)
}
