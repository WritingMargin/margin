package blog

import (
	_ "embed"
	"encoding/json"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// The editor, MCP and compiler use the same closed set of declarations. Rules
// contain either a finite choice, a bounded number, or a restricted grammar.
// No string supplied by a publication ever becomes a CSS property name.
//
//go:embed studio-declarations.json
var studioDeclarationJSON []byte

type studioDeclaration struct {
	CSS     string   `json:"css"`
	Min     *float64 `json:"min,omitempty"`
	Max     float64  `json:"max,omitempty"`
	Step    float64  `json:"step,omitempty"`
	Unit    string   `json:"unit,omitempty"`
	Kind    string   `json:"kind,omitempty"`
	Choices []string `json:"choices,omitempty"`
	Pattern string   `json:"pattern,omitempty"`
	pattern *regexp.Regexp
}

var (
	studioDeclarations  = map[string]studioDeclaration{}
	studioDimensions    = map[string][2]float64{}
	studioCSSProperties = map[string]string{}
	studioCSSKeys       = map[string]string{}
	studioVariants      = []string{"wide", "tablet", "compact", "dark", "print", "hover", "focus"}
	studioSize          = regexp.MustCompile(`^([0-9]{1,3}(?:\.[0-9]{1,2})?)(%|rem|vh|vw|ch)$`)
	studioFluid         = regexp.MustCompile(`^clamp\(([0-9]{2,3})px, *([0-9]{1,2}(?:\.[0-9]{1,2})?)vw, *([0-9]{2,3})px\)$`)
)

func init() {
	must(json.Unmarshal(studioDeclarationJSON, &studioDeclarations))
	for key, rule := range studioDeclarations {
		if rule.Min != nil {
			studioDimensions[key] = [2]float64{*rule.Min, rule.Max}
		}
		if rule.Pattern != "" {
			rule.pattern = regexp.MustCompile(rule.Pattern)
			studioDeclarations[key] = rule
		}
		studioCSSProperties[key] = rule.CSS
		// Assets are referenced by their typed fields only. CSS cannot load URLs.
		if rule.Kind != "asset" && rule.Kind != "placement" {
			studioCSSKeys[rule.CSS] = key
		}
	}
}

func studioStyleSize(value string) bool {
	if slices.Contains([]string{"auto", "fit-content", "min-content", "max-content"}, value) {
		return true
	}
	match := studioSize.FindStringSubmatch(value)
	if match == nil {
		return false
	}
	amount, _ := strconv.ParseFloat(match[1], 64)
	return amount <= map[string]float64{"%": 100, "vw": 100, "vh": 100, "rem": 150, "ch": 200}[match[2]]
}

func studioFluidSize(value string) bool {
	match := studioFluid.FindStringSubmatch(value)
	if match == nil {
		return false
	}
	low, _ := strconv.Atoi(match[1])
	width, _ := strconv.ParseFloat(match[2], 64)
	high, _ := strconv.Atoi(match[3])
	return low >= 12 && high <= 120 && low <= high && width > 0 && width <= 20
}

func (rule studioDeclaration) accepts(value any) bool {
	if n, ok := value.(float64); ok {
		return rule.Min != nil && n >= *rule.Min && n <= rule.Max && (rule.Step != 0 || math.Trunc(n) == n)
	}
	s, ok := value.(string)
	if !ok || len(s) > 128 {
		return false
	}
	return rule.acceptsText(s)
}

func (rule studioDeclaration) acceptsText(s string) bool {
	switch rule.Kind {
	case "font":
		return publicFonts[s] != ""
	case "asset":
		return designAssetRE.MatchString(s)
	case "fluid":
		return studioFluidSize(s)
	case "size":
		return studioStyleSize(s)
	}
	return slices.Contains(rule.Choices, s) || (rule.pattern != nil && rule.pattern.MatchString(s))
}

// Resolve references at their point of use, so a spacing token cannot be
// smuggled into a color or used to exceed a property's own limits.
func studioStyleValue(key string, raw any, tokens Row) any {
	rule, ok := studioDeclarations[key]
	if !ok {
		fail(400, "studio: unsupported style property "+key)
	}
	if ref, ok := raw.(string); ok && strings.HasPrefix(ref, "$") {
		if rule.Kind == "asset" {
			fail(400, "Choose an uploaded design asset directly.")
		}
		raw = tokens[ref[1:]]
	}
	if !rule.accepts(raw) {
		fail(400, "studio: invalid value or token for "+key)
	}
	return raw
}

func validateStudioStyle(style Row, allowVariants bool, doc Row) {
	tokens := object(doc["tokens"])
	for key, value := range style {
		if allowVariants && slices.Contains(studioVariants, key) {
			validateStudioStyle(studioObject(style, key), false, doc)
			continue
		}
		studioStyleValue(key, value, tokens)
	}
}

func studioTokenValid(value any) bool {
	for _, rule := range studioDeclarations {
		if rule.Kind != "asset" && rule.accepts(value) {
			return true
		}
	}
	return false
}

var studioBreakpointDefaults = map[string]float64{"compact": 760, "tablet": 1024, "wide": 1280}

func studioBreakpoints(doc Row) map[string]float64 {
	sizes := map[string]float64{}
	points := object(doc["breakpoints"])
	for key, fallback := range studioBreakpointDefaults {
		sizes[key] = fallback
		if n, ok := points[key].(float64); ok {
			sizes[key] = n
		}
	}
	return sizes
}

func validateStudioStyleFields(doc Row, ids map[string]bool) {
	validateStudioFrames(doc)
	tokens := studioMap(doc, "tokens", 64)
	for name, value := range tokens {
		if !studioTokenValid(value) {
			fail(400, "studio.tokens."+name+": expected one literal style value")
		}
	}
	if _, ok := doc["breakpoints"]; ok {
		points := studioObject(doc, "breakpoints")
		strict(points, "compact", "tablet", "wide")
		for key := range points {
			validContentsNumber(points, key, 320, 2560)
		}
		sizes := studioBreakpoints(doc)
		if sizes["compact"] >= sizes["tablet"] || sizes["tablet"] >= sizes["wide"] {
			fail(400, "studio.breakpoints: use increasing compact, tablet and wide widths")
		}
	}
	if _, ok := doc["customCSS"]; ok {
		parseStudioCSS(stringField(doc, "customCSS", 0, 16384, false), tokens, ids)
	}
}
