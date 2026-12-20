package blog

import (
	"regexp"
	"strconv"
	"strings"
)

// customCSS is deliberately a small, completely consumed grammar. Rebuild both
// selector and declaration from typed values. Neither chunk is emitted as CSS.
type studioScopedRule struct {
	id, state string
	style     Row
}

var (
	studioSelector    = regexp.MustCompile(`^#([a-z][a-z0-9-]{0,63})(?::(hover|focus|focus-within))?$`)
	studioCSSNumber   = regexp.MustCompile(`^-?[0-9]{1,4}(?:\.[0-9]{1,4})?$`)
	studioCSSVariable = regexp.MustCompile(`^var\(--([a-z][a-z0-9-]{0,63})\)$`)
)

func parseStudioCSS(text string, tokens Row, ids map[string]bool) []studioScopedRule {
	var rules []studioScopedRule
	for text = strings.TrimSpace(text); text != ""; {
		selector, tail, open := strings.Cut(text, "{")
		body, rest, closeBrace := strings.Cut(tail, "}")
		match := studioSelector.FindStringSubmatch(strings.TrimSpace(selector))
		if !open || !closeBrace || match == nil || len(rules) >= 64 {
			fail(400, "studio.customCSS: use up to 64 #block-id { property: value; } rules with optional :hover or :focus-within")
		}
		if !ids[match[1]] {
			fail(400, "studio.customCSS: unknown block #"+match[1])
		}
		state := match[2]
		if state == "focus-within" {
			state = "focus"
		}
		rules = append(rules, studioScopedRule{match[1], state, parseStudioDeclarations(body, tokens)})
		text = strings.TrimSpace(rest)
	}
	return rules
}

func parseStudioDeclarations(body string, tokens Row) Row {
	style := Row{}
	for _, field := range strings.Split(body, ";") {
		if strings.TrimSpace(field) == "" {
			continue
		}
		property, value, ok := strings.Cut(field, ":")
		key := studioCSSKeys[strings.TrimSpace(property)]
		if !ok || key == "" || style[key] != nil {
			fail(400, "studio.customCSS: unsupported or repeated property "+property)
		}
		parsed := parseStudioCSSValue(studioDeclarations[key], strings.TrimSpace(value))
		style[key] = studioStyleValue(key, parsed, tokens)
	}
	if len(style) == 0 {
		fail(400, "studio.customCSS: expected at least one declaration")
	}
	return style
}

func parseStudioCSSValue(rule studioDeclaration, value string) any {
	if match := studioCSSVariable.FindStringSubmatch(value); match != nil {
		return "$" + match[1]
	}
	if rule.Min == nil {
		return value
	}
	amount, hasUnit := strings.CutSuffix(value, rule.Unit)
	if (hasUnit || amount == "0") && studioCSSNumber.MatchString(amount) {
		number, _ := strconv.ParseFloat(amount, 64)
		return number
	}
	return value
}
