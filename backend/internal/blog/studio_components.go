package blog

import (
	_ "embed"
	"encoding/json"
	"fmt"
	"html/template"
	"slices"
	"strings"
)

//go:embed studio-parts.json
var studioPartsJSON []byte

type studioPart struct {
	Kinds    []string `json:"kinds"`
	Hide     bool     `json:"hide,omitempty"`
	Selector string   `json:"selector,omitempty"`
}

// Public designs name parts. Only the bundled manifest supplies selectors.
var studioParts = map[string]studioPart{}
var studioPartSelectors = map[string]string{}

func init() {
	if err := json.Unmarshal(studioPartsJSON, &studioParts); err != nil {
		panic(err)
	}
	for key, part := range studioParts {
		studioPartSelectors[key] = part.Selector
		if studioPartSelectors[key] == "" {
			panic("missing studio selector: " + key)
		}
	}
}

func validateStudioParts(node Row, styles Row) {
	validateStudioGroups(node, styles)
	allowed := func(part string) bool { return slices.Contains(studioParts[part].Kinds, node.str("kind")) }
	for part := range object(node["parts"]) {
		if !allowed(part) {
			fail(400, "parts: unknown part for "+node.str("kind")+": "+part)
		}
	}
	raw, ok := node["hiddenParts"]
	if !ok {
		return
	}
	hidden, ok := raw.([]any)
	if !ok || len(hidden) > 80 {
		fail(400, "hiddenParts: expected a list of optional parts")
	}
	seen := map[string]bool{}
	for _, v := range hidden {
		part, _ := v.(string)
		if seen[part] || !allowed(part) || !studioParts[part].Hide {
			fail(400, "hiddenParts: choose distinct optional parts of "+node.str("kind"))
		}
		seen[part] = true
	}
}

func studioHiddenCSS(out *strings.Builder, node Row, selector string) {
	hidden, _ := node["hiddenParts"].([]any)
	for _, v := range hidden {
		part, _ := v.(string)
		if part == "date" || part == "readTime" {
			fmt.Fprintf(out, "%s .article-date-separator{display:none!important}", selector)
		}
		if part == "postIndex" {
			fmt.Fprintf(out, "%s .journal-post{grid-template-columns:minmax(0,1fr)}", selector)
		}
		if studioParts[part].Hide {
			fmt.Fprintf(out, "%s %s{display:none!important}", selector, studioPartSelectors[part])
		}
	}
}

func validateStudioReader(doc Row) {
	if _, ok := doc["reader"]; !ok {
		return
	}
	prefs := studioObject(doc, "reader")
	strict(prefs, "guidePosition", "guideStart")
	optionalEnum(prefs, "guidePosition", "left", "right")
	optionalEnum(prefs, "guideStart", "open", "collapsed")
}

func studioReaderCSS(doc Row) template.CSS {
	prefs := object(doc["reader"])
	var css template.CSS
	if prefs.str("guidePosition") == "left" {
		css += `#public-root .guide-companion{left:max(16px,env(safe-area-inset-left));right:auto;align-items:flex-start}`
	}
	if prefs.str("guideStart") == "collapsed" {
		css += `#public-root{--guide-start:collapsed}`
	}
	return css
}
