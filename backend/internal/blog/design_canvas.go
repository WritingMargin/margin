package blog

import (
	"bytes"
	"context"
	"html/template"
	"net/http"

	"golang.org/x/net/html"
)

// The editor renders unsaved form state without minting preview URLs or
// recording a snapshot per keystroke. Only the authenticated editor receives
// this document. The separate review endpoint serves shareable previews.
func (a *App) designCanvas(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	input := body(w, r)
	strict(input, "design", "path", "sample")
	theme := validTheme(objectField(input, "design"))
	a.requireDesignAssets(r.Context(), theme)
	r = r.Clone(r.Context())
	r.URL.RawQuery = ""
	var doc *html.Node
	if _, sample := input["sample"]; sample {
		kind := enumField(input, "sample", "article", "guide")
		doc = a.sampleCanvas(r, theme, kind)
	} else {
		doc = a.designReviewPage(r, theme, designGrantPath(input))
	}
	decorateDesignReview(doc, "")
	prepareCanvas(doc)
	var output bytes.Buffer
	must(html.Render(&output, doc))
	send(w, 200, Row{"html": output.String()})
}

// A publication may have no published guide or article of the requested
// type yet. Render a labelled example, without ever loading a private draft.
func (a *App) sampleCanvas(r *http.Request, theme Row, kind string) *html.Node {
	r = r.Clone(context.WithValue(r.Context(), reviewThemeKey{}, theme))
	r.Method = http.MethodGet
	r.Header = make(http.Header)
	row := Row{"id": uuid(), "status": "published", "slug": "sample", "content_type": kind, "toc": "top", "created_at": "2026-04-08T09:00:00Z", "tags": []string{"Field notes"}}
	row["title"] = "Where the forest holds its water"
	content := "The ground along the ridge was already dry. Under the trees, just a few steps away, the soil was dark with rain.\n\n## Below the canopy\n\nWe paired six shaded plots with six clearings on the same slope. At each site we recorded the depth of the leaf litter and the moisture in the soil beneath it.\n\n## In the clearing\n\nThe difference between plots was most visible in the afternoon."
	if kind == "guide" {
		row["title"] = "How to measure rainfall"
		content = "Use a simple rain gauge to compare rainfall across sites.\n\n## Choose a site\n\nFind a patch of open ground away from branches and buildings.\n\n## Place the gauge\n\nKeep the rim level and record its height.\n\n## Read the scale\n\nTake a reading at the same hour each morning."
	}
	item := post(row)
	item["content"] = content
	sampleTheme := themeForContent(a.publicTheme(r), kind)
	page := publicPage{Theme: sampleTheme, Post: item, Title: item.str("title"), Canonical: a.publicationOrigin(r) + "/post/sample", Status: http.StatusOK}
	if activeStudio(page) == "" {
		page.Body = template.HTML(sectionedArticle(content, page.Canonical, true, "top", contentsDesign(sampleTheme), "")) // #nosec G203 -- static sample with the same safe renderer as a publication.
	}
	w := &mcpAPIResponse{header: make(http.Header), status: 200}
	a.renderPublic(w, r, page)
	doc, err := html.Parse(&w.body)
	must(err)
	return doc
}

func prepareCanvas(doc *html.Node) {
	for node := range doc.Descendants() {
		if node.Type != html.ElementNode {
			continue
		}
		switch node.Data {
		case "head":
			policy := contentsElement("meta", "")
			setHTMLAttribute(policy, "http-equiv", "Content-Security-Policy")
			setHTMLAttribute(policy, "content", "default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https: http:; font-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'")
			node.InsertBefore(policy, node.FirstChild)
		case "a", "form":
			setHTMLAttribute(node, "tabindex", "-1")
		case "button", "input", "select", "textarea":
			setHTMLAttribute(node, "disabled", "")
		}
	}
}
