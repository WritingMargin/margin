package blog

import (
	"bytes"
	"context"
	"github.com/modelcontextprotocol/go-sdk/mcp"
	"image"
	"image/color"
	"image/png"
	"os"
	"testing"
)

func TestDesignVisualDiscoveryAndLimits(t *testing.T) {
	a, _ := coreFixture(t)
	t.Setenv("MARGIN_DESIGN_BROWSER", "")
	owner := mcpTestSession(t, a, roleToken(t, a, "owner"))
	catalog := mcpCall(t, owner, "list_design_components", Row{}, 200)
	if object(catalog["visualReview"])["available"] != false || object(catalog["nativeParts"])["postTitle"] == nil {
		t.Fatal("component catalog missing")
	}
	mcpCall(t, owner, "render_design", Row{}, 503)
	mcpCall(t, owner, "audit_responsive_design", Row{"widths": []int{320, 960}}, 503)
	mcpCall(t, owner, "explain_design_style", Row{"nodeId": "intro"}, 503)
	mcpCall(t, owner, "test_design_interactions", Row{"steps": []Row{{"action": "check", "selector": "main"}}}, 503)
	mcpCall(t, owner, "explain_design_style", Row{"part": "heading"}, 400)
	mcpCall(t, owner, "inspect_element", Row{"part": "heading"}, 400)
	mcpCall(t, owner, "audit_design", Row{"path": "https://example.com/"}, 400)
	for _, role := range []string{"reader", "writer", "publisher"} {
		session := mcpTestSession(t, a, roleToken(t, a, role))
		tools, err := session.ListTools(context.Background(), nil)
		must(err)
		for _, tool := range tools.Tools {
			if tool.Name == "render_design" || tool.Name == "upload_design_asset" {
				t.Fatal("unexpected design access", role)
			}
		}
	}
}

func TestDesignBrowserOffline(t *testing.T) {
	a, _ := coreFixture(t)
	p := visualPage{app: a, url: designOrigin + "/", remaining: 10000}
	for _, ref := range []string{"http://localhost", "file:///etc/hosts", designOrigin + "/api/settings", designOrigin + "/api/public/design-assets/00000000-0000-0000-0000-000000000000", designOrigin + "/assets/../admin"} {
		if data, _ := p.resource(ref, "Image"); data != nil {
			t.Fatal("unexpected visual resource", ref)
		}
	}
	if os.Getenv("MARGIN_DESIGN_BROWSER") == "" {
		return
	}
	session := mcpTestSession(t, a, roleToken(t, a, "owner"))
	res, err := session.CallTool(context.Background(), &mcp.CallToolParams{Name: "render_design", Arguments: Row{"width": 390, "height": 844}})
	if err != nil {
		t.Fatal(err)
	}
	if res.IsError || len(res.Content) != 2 {
		t.Fatal(res.StructuredContent)
	}
	img := res.Content[1].(*mcp.ImageContent)
	config, err := png.DecodeConfig(bytes.NewReader(img.Data))
	if err != nil || config.Width != 390 || config.Height != 844 {
		t.Fatal("invalid visual", err)
	}
}

func TestVisualDifference(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 3, 2))
	var before, after bytes.Buffer
	must(png.Encode(&before, img))
	img.Set(0, 0, color.White)
	must(png.Encode(&after, img))
	metrics, _ := compareScreens(before.Bytes(), after.Bytes())
	if metrics["changedPixels"] != 1 || metrics["totalPixels"] != 6 {
		t.Fatal(metrics)
	}
}
