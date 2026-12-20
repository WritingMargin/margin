package blog

import (
	_ "embed"
	"encoding/base64"
	"maps"
	"strings"

	"golang.org/x/net/html"
)

//go:embed design_cascade.js
var cascadeScript string

//go:embed design_steps.js
var interactionReviewScript string

type reviewOptions struct {
	Widths            []int    `json:"widths,omitempty"`
	Properties        []string `json:"properties,omitempty"`
	Index             int      `json:"index"`
	Steps             []Row    `json:"steps,omitempty"`
	IncludeScreenshot bool     `json:"includeScreenshot,omitempty"`
}

func styleReviewSchema(props Row) {
	props["index"] = Row{"type": "integer", "minimum": 0, "maximum": 4999}
	props["properties"] = Row{"type": "array", "minItems": 1, "maxItems": 12, "uniqueItems": true, "items": Row{"type": "string", "maxLength": 64, "pattern": "^[a-zA-Z][a-zA-Z0-9-]*$"}}
}

func (opts *reviewOptions) normalizeProperties() {
	if len(opts.Properties) == 0 {
		opts.Properties = []string{"width", "max-width", "display", "gap", "font-size", "color"}
	}
	for i, key := range opts.Properties {
		if mapped := studioCSSProperties[key]; mapped != "" {
			opts.Properties[i] = studioPlacementProperty(key, mapped)
		}
	}
}

func interactionSchema() Row {
	flag := Row{"type": "boolean"}
	value := Row{"type": "string", "maxLength": 256}
	expectations := Row{"visible": flag, "focused": flag, "open": flag, "selected": flag, "expanded": flag, "count": Row{"type": "integer", "minimum": 0, "maximum": 5000}, "value": value, "text": Row{"type": "string", "maxLength": 256, "description": "Case-sensitive substring."}}
	step := Row{
		"action":   Row{"type": "string", "enum": []string{"click", "key", "hover", "focus", "select", "fill", "check"}},
		"selector": Row{"type": "string", "minLength": 1, "maxLength": 200},
		"nodeId":   Row{"type": "string", "pattern": "^[a-z][a-z0-9-]{0,63}$"},
		"index":    Row{"type": "integer", "minimum": 0, "maximum": 4999},
		"value":    value,
		"key":      Row{"type": "string", "enum": []string{"ArrowLeft", "ArrowRight", "ArrowDown", "ArrowUp", "Home", "End", "Enter", "Escape", "Space", "Tab"}},
		"expect":   Row{"type": "object", "additionalProperties": false, "properties": expectations, "minProperties": 1},
	}
	return Row{"type": "array", "minItems": 1, "maxItems": 16, "items": Row{"type": "object", "additionalProperties": false, "required": []string{"action"}, "properties": step,
		"anyOf": []Row{{"required": []string{"nodeId"}}, {"required": []string{"selector"}}}}}
}

// Trace markers belong only in the detached inspection document. Never mutate
// cached publication plans or insert diagnostic labels into the public CSS.
func markStudioSources(doc *html.Node, studio Row) {
	if len(studio) == 0 {
		return
	}
	studio = expandedStudio(copyDesign(studio))
	plan := studioPlan{document: studio, collections: map[string][]Row{}}
	nodes := plan.layoutNodes()
	plain := string(studioSheet(nodes, studio))
	marked := string(studioSheetMode(nodes, studio, true))
	for node := range doc.Descendants() {
		if node.Data == "style" && node.FirstChild != nil && strings.Contains(node.FirstChild.Data, plain) {
			node.FirstChild.Data = strings.Replace(node.FirstChild.Data, plain, marked, 1)
			return
		}
	}
}

func (b *designBrowser) review(page *visualPage, opts visualOptions) visualResult {
	if opts.Action != "audit_responsive_design" {
		return b.measure(page, opts)
	}
	if len(opts.Widths) == 0 {
		opts.Widths = []int{320, 390, 768, 1024, 1440}
	}
	opts.Action = "audit_design"
	total := 0
	reports := []Row{}
	for _, width := range opts.Widths {
		opts.Width = width
		isolated := *page
		report := b.measure(&isolated, opts).report
		count, _ := report["issueCount"].(float64)
		total += int(count)
		reports = append(reports, report)
	}
	return visualResult{report: Row{"widths": opts.Widths, "viewports": reports, "passed": total == 0, "issueCount": total}}
}

func (b *designBrowser) enhanceStudio() {
	// Only execute the bundled runtime. Prevent default external actions even
	// when a link is activated by keyboard or a form implicitly submitted.
	b.evaluateExpression(`(() => {
        document.addEventListener("click", e=>{ if(e.target.closest("a,area")) e.preventDefault(); },true);
        document.addEventListener("submit", e=>e.preventDefault(),true);
        const root = document.querySelector("#public-root[data-studio]");
        // Static privacy and error pages keep their script-free navigation.
        if (root && !["privacy","missing"].includes(root.dataset.studio)) {
            (` + studioInteractionScript + `)(root);
        }
        return {};
    })()`)
}

func (b *designBrowser) runReview(opts visualOptions, report Row) {
	switch opts.Action {
	case "explain_design_style":
		maps.Copy(report, b.evaluateExpression("("+cascadeScript+")("+encode(opts)+")"))
	case "test_design_interactions":
		results := []Row{}
		passed := true
		for _, step := range opts.Steps {
			result := b.reviewStep(step)
			if result["invalidSelector"] == true {
				fail(400, "Invalid selector in interaction step.")
			}
			passed = passed && result["passed"] == true
			results = append(results, result)
		}
		report["passed"], report["steps"] = passed, results
	}
}

var reviewKeyCodes = map[string]int{"Enter": 13, "Space": 32, "Tab": 9, "Escape": 27, "ArrowLeft": 37, "ArrowUp": 38, "ArrowRight": 39, "ArrowDown": 40, "End": 35, "Home": 36}

func (b *designBrowser) reviewStep(step Row) Row {
	js := "(" + interactionReviewScript + ")(" + encode(step)
	ready := b.evaluateExpression(js + ",false)")
	if ready["ready"] != true {
		return ready
	}
	switch step.str("action") {
	case "click", "hover":
		event := Row{"x": ready["x"], "y": ready["y"], "type": "mouseMoved"}
		b.call("Input.dispatchMouseEvent", event)
		if step.str("action") == "click" {
			event["button"], event["clickCount"] = "left", 1
			for _, phase := range []string{"mousePressed", "mouseReleased"} {
				event["type"] = phase
				b.call("Input.dispatchMouseEvent", event)
			}
		}
	case "key":
		code := step.str("key")
		key := code
		if code == "Space" {
			key = " "
		}
		for _, phase := range []string{"rawKeyDown", "keyUp"} {
			b.call("Input.dispatchKeyEvent", Row{"type": phase, "key": key, "code": code, "windowsVirtualKeyCode": reviewKeyCodes[code]})
		}
	}
	return b.evaluateExpression(js + ",true)")
}

func (b *designBrowser) viewportCapture() []byte {
	data := b.call("Page.captureScreenshot", Row{"format": "png"})
	screenshot, err := base64.StdEncoding.DecodeString(data.str("data"))
	must(err)
	return screenshot
}
