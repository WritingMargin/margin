package blog

import (
	"context"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type visualOptions struct {
	reviewOptions
	Action   string `json:"action"`
	Selector string `json:"selector,omitempty"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
	FullPage bool   `json:"fullPage"`
	Scheme   string `json:"scheme"`
	Media    string `json:"media"`
}

func visualSchema(name string) Row {
	props := Row{}
	schema := Row{"type": "object", "properties": props, "additionalProperties": false}
	if name == "list_design_components" {
		return schema
	}
	props["path"] = Row{"type": "string", "maxLength": 420, "description": "Publication path, e.g. /, /pages/fieldwork or /post/sample"}
	props["candidateId"] = Row{"type": "string", "maxLength": 36, "description": "Prepared design ID. Defaults to the live design."}
	props["width"] = Row{"type": "integer", "minimum": 280, "maximum": 2400, "default": 1440}
	props["height"] = Row{"type": "integer", "minimum": 320, "maximum": 2200, "default": 900}
	props["scheme"] = Row{"type": "string", "enum": []string{"light", "dark"}}
	props["media"] = Row{"type": "string", "enum": []string{"screen", "print"}}
	switch name {
	case "inspect_element", "explain_design_style":
		if name == "explain_design_style" {
			styleReviewSchema(props)
		}
		props["selector"] = Row{"type": "string", "maxLength": 200, "description": "Simple CSS selector. Alternatively pass nodeId and an optional part."}
		props["nodeId"] = Row{"type": "string", "maxLength": 64}
		props["part"] = Row{"type": "string", "maxLength": 64}
	case "audit_responsive_design":
		props["widths"] = Row{"type": "array", "items": props["width"], "minItems": 1, "maxItems": 6, "uniqueItems": true, "description": "Defaults to 320, 390, 768, 1024 and 1440 CSS pixels."}
		delete(props, "width")
	case "test_design_interactions":
		props["steps"] = interactionSchema()
		props["includeScreenshot"] = Row{"type": "boolean"}
		schema["required"] = []string{"steps"}
	case "compare_designs":
		props["beforeCandidateId"] = Row{"type": "string", "maxLength": 36, "description": "Baseline ID. Defaults to live."}
		schema["required"] = []string{"candidateId"}
		fallthrough
	case "render_design":
		props["fullPage"] = Row{"type": "boolean", "description": "Extend capture up to 8192 pixels or 10 megapixels."}
	}
	return schema
}

func (a *App) addVisualTools(server *mcp.Server) {
	descriptions := map[string]string{
		"explain_design_style":     "Trace computed CSS to winning declarations, shared styles, local overrides and ancestor constraints. Use selector or nodeId with optional part, zero-based index and CSS properties.",
		"audit_responsive_design":  "Audit the same public path across up to six widths. Returns per-viewport issues and aggregate counts. Check interactions separately.",
		"test_design_interactions": "Test built-in controls in isolated Chromium. Provide up to 16 ordered click, key, fill, select, focus, hover or check steps. Scope a selector to nodeId, use zero-based index, and assert expect fields after a step. No navigation or submissions.",
		"list_design_components":   "Discover building blocks, component parts, visibility options, bindings, style rules and visual review availability.",
		"render_design":            "Capture a PNG of live or candidate public HTML in an isolated Chromium viewport. Uses local assets only and runs no publication scripts.",
		"audit_design":             "Check rendered text contrast, horizontal overflow, heading order, image loading, alt text and control names at one viewport. Heuristic checks with native studio controls. Check interactions separately.",
		"inspect_element":          "Read computed styles and geometry for up to 20 matching elements. Pass selector or nodeId plus optional part. No custom JavaScript.",
		"compare_designs":          "Compare a candidate with live or another candidate at the same path and viewport. Returns changed pixel counts and three PNGs in order (baseline, candidate, differences in red).",
	}
	destructive := false
	for name, description := range descriptions {
		tool := &mcp.Tool{Name: name, Description: description, InputSchema: visualSchema(name), Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, DestructiveHint: &destructive}}
		mcp.AddTool(server, tool, func(ctx context.Context, _ *mcp.CallToolRequest, args map[string]any) (*mcp.CallToolResult, any, error) {
			return a.visualTool(ctx, name, args), nil, nil
		})
	}
}

var visualID = regexp.MustCompile("^[a-z][a-z0-9-]{0,63}$")

func visualSelector(args Row) string {
	id := args.str("nodeId")
	if id == "" {
		if args["part"] != nil {
			fail(400, "Pass nodeId to inspect a component part.")
		}
		return stringField(args, "selector", 1, 200, true)
	}
	if !visualID.MatchString(id) || args["selector"] != nil {
		fail(400, "Pass either nodeId or selector.")
	}
	selector := "[data-studio-id=\"" + id + "\"]"
	if name := args.str("part"); name != "" {
		if studioPartSelectors[name] == "" {
			fail(400, "Unknown part. Call list_design_components first.")
		}
		selector += " " + studioPartSelectors[name]
	}
	return selector
}

func visualArguments(name string, args Row) visualOptions {
	opts := visualOptions{Action: name, Width: 1440, Height: 900, Scheme: "light", Media: "screen"}
	must(json.Unmarshal([]byte(encode(args)), &opts))
	if name == "explain_design_style" {
		opts.normalizeProperties()
	}
	if name == "inspect_element" || name == "explain_design_style" {
		opts.Selector = visualSelector(args)
	}
	if opts.Width < 280 || opts.Width > 2400 || opts.Height < 320 || opts.Height > 2200 {
		fail(400, "Viewport size outside supported range.")
	}
	return opts
}

func (a *App) visualTheme(ctx context.Context, base designState, id string) Row {
	if id == "" {
		return base.theme
	}
	candidate := a.designSnapshot(ctx, id, true)
	theme := object(candidate["snapshot"])
	preserveDesignIdentity(theme, base.theme)
	return validTheme(theme)
}

func (a *App) visualTool(ctx context.Context, name string, input Row) (result *mcp.CallToolResult) {
	defer func() {
		if value := recover(); value != nil {
			err := responseError(value)
			result = mcpAPIResult(err.Status, Row{"error": err.Message, "code": err.Code})
		}
	}()
	original, ok := ctx.Value(mcpRequestKey{}).(*http.Request)
	if !ok {
		return mcpAPIResult(401, Row{"error": "Missing request authorization."})
	}
	if name == "list_design_components" {
		raw, err := designCapabilitiesResource()
		must(err)
		var catalog Row
		must(json.Unmarshal(raw, &catalog))
		catalog["visualReview"] = Row{"available": designBrowserPath() != "", "browser": "Set MARGIN_DESIGN_BROWSER to the absolute path to Chromium on the server."}
		return mcpAPIResult(200, catalog)
	}
	r := original.Clone(ctx)
	base := a.liveDesign(ctx)
	opts := visualArguments(name, input)
	route := designGrantPath(input)
	page := a.visualDocument(r, a.visualTheme(ctx, base, input.str("candidateId")), route, name == "explain_design_style")
	var previous *visualPage
	if name == "compare_designs" {
		if strings.TrimSpace(input.str("candidateId")) == "" {
			fail(400, "Pass a candidateId to compare.")
		}
		previous = a.visualDocument(r, a.visualTheme(ctx, base, input.str("beforeCandidateId")), route, false)
	}
	withDesignBrowser(ctx, func(b *designBrowser) {
		current := b.review(page, opts)
		current.report["path"], current.report["revision"], current.report["candidateId"] = route, base.revision, input.str("candidateId")
		if previous == nil {
			result = visualResponse(current.report, current.screenshot)
			return
		}
		before := b.measure(previous, opts)
		metrics, diff := compareScreens(before.screenshot, current.screenshot)
		metrics["before"], metrics["after"] = before.report, current.report
		result = visualResponse(metrics, before.screenshot, current.screenshot, diff)
	})
	return result
}

func visualResponse(report Row, images ...[]byte) *mcp.CallToolResult {
	result := mcpAPIResult(200, report)
	for _, data := range images {
		if len(data) > 0 {
			result.Content = append(result.Content, &mcp.ImageContent{MIMEType: "image/png", Data: data})
		}
	}
	return result
}
