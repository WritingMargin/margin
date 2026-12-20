package blog

import (
	"bytes"
	"context"
	"net/http"
	"net/url"
	"strings"

	"golang.org/x/net/html"
)

type reviewThemeKey struct{}

func (a *App) designReviewRoutes() {
	a.mux.HandleFunc("GET /api/settings/design/inspect", a.inspectDesign)
	a.mux.HandleFunc("POST /api/settings/design/canvas", a.designCanvas)
	a.mux.HandleFunc("GET /design-preview/{token}", a.serveDesignReview)
	a.mux.HandleFunc("GET /design-preview/{token}/{path...}", a.serveDesignReview)
}

// Reuse exactly the live renderer, but never serialize a client bootstrap,
// credentials, private articles, analytics or interactive reader forms.
func (a *App) designReviewPage(r *http.Request, theme Row, path string) *html.Node {
	r = r.Clone(context.WithValue(r.Context(), reviewThemeKey{}, theme))
	r.Method = http.MethodGet
	r.URL.Path = path
	r.Header = make(http.Header)
	w := &mcpAPIResponse{header: make(http.Header), status: 200}
	switch {
	case strings.HasPrefix(path, "/pages/") && reviewPath(path):
		r.SetPathValue("slug", strings.TrimPrefix(path, "/pages/"))
		a.studioPageHTML(w, r)
	case path == "/":
		a.homeHTML(w, r)
	case path == "/privacy":
		a.privacyHTML(w, r)
	default:
		slug, found := strings.CutPrefix(path, "/post/")
		if !found || !slugRE.MatchString(slug) {
			fail(404, "Unknown preview page.")
		}
		post := first(a.DB.Must(r.Context(), "SELECT * FROM posts WHERE slug=$1 AND status='published'", slug))
		if post == nil {
			fail(404, "Published article unavailable.")
		}
		content, err := a.Storage.Get(r.Context(), post.str("content_key"))
		if err != nil {
			fail(503, "Article temporarily unavailable.")
		}
		page := a.publishedArticlePage(r, post, nil, string(content), false, false)
		a.recheckReadable(r.Context(), []Row{post})
		a.renderPublic(w, r, page)
	}
	if w.status >= 400 {
		fail(w.status, "Public page unavailable.")
	}
	doc, err := html.Parse(&w.body)
	must(err)
	return doc
}

func (a *App) serveDesignReview(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Robots-Tag", "noindex, nofollow, noarchive")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' https: http: data:; media-src 'self' https:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'")
	token := r.PathValue("token")
	theme := a.designPreviewTheme(r.Context(), token)
	doc := a.designReviewPage(r, theme, "/"+r.PathValue("path"))
	decorateDesignReview(doc, sitePath("/design-preview/"+token))
	a.rewritePreviewAssets(doc, token)
	var output bytes.Buffer
	must(html.Render(&output, doc))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	if r.Method != http.MethodHead {
		_, _ = w.Write(output.Bytes())
	}
}

func reviewAttr(node *html.Node, key string) string {
	for _, attr := range node.Attr {
		if attr.Key == key {
			return attr.Val
		}
	}
	return ""
}

func decorateDesignReview(doc *html.Node, prefix string) {
	var remove []*html.Node
	for node := range doc.Descendants() {
		if node.Type != html.ElementNode {
			continue
		}
		switch node.Data {
		case "script", "iframe", "object", "embed", "base":
			remove = append(remove, node)
		case "link":
			if reviewAttr(node, "rel") != "stylesheet" {
				remove = append(remove, node)
			}
		case "a":
			reviewDestination(node, "href", prefix)
		case "form":
			reviewDestination(node, "action", prefix)
		case "body":
			designReviewNotice(node, prefix)
		}
	}
	for _, node := range remove {
		node.Parent.RemoveChild(node)
	}
}

func reviewDestination(node *html.Node, key, prefix string) {
	href := reviewAttr(node, key)
	if strings.HasPrefix(href, "#") {
		return
	}
	target, err := url.Parse(href)
	if err == nil && target.Host == "" && target.Scheme == "" {
		path := strings.TrimPrefix(target.Path, BasePath())
		if reviewPath(path) {
			target.Path = prefix + path
			target.RawPath = ""
			setHTMLAttribute(node, key, target.String())
			return
		}
	}
	setHTMLAttribute(node, key, "#")
	setHTMLAttribute(node, "inert", "")
	setHTMLAttribute(node, "aria-disabled", "true")
}

func designReviewNotice(node *html.Node, prefix string) {
	if prefix == "" {
		return
	}
	notice := contentsElement("aside", "margin-design-review")
	setHTMLAttribute(notice, "style", "background:#172a28;color:white;padding:12px 16px;text-align:center;font:500 13px/1.5 system-ui,sans-serif")
	notice.AppendChild(&html.Node{Type: html.TextNode, Data: "Private design preview · Published content · Reader actions and analytics are disabled."})
	node.InsertBefore(notice, node.FirstChild)
}
