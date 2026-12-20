package blog

import (
	"bytes"
	_ "embed"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strings"

	"golang.org/x/net/html"
)

//go:embed design_measure.js
var visualScript string

const designOrigin = "https://render.margin.invalid"

type visualPage struct {
	app       *App
	request   *http.Request
	url       string
	markup    []byte
	permitted map[string]bool
	remaining int
}

func (a *App) visualDocument(r *http.Request, theme Row, route string, trace bool) *visualPage {
	r = r.Clone(r.Context())
	r.Header = make(http.Header)
	r.URL.RawQuery = ""
	doc := a.designReviewPage(r, copyDesign(theme), route)
	decorateDesignReview(doc, "")
	if trace {
		markStudioSources(doc, object(theme["studio"]))
	}
	var output bytes.Buffer
	must(html.Render(&output, doc))
	page := &visualPage{app: a, request: r, url: designOrigin + sitePath(route), markup: output.Bytes(), permitted: map[string]bool{}, remaining: 48 << 20}
	visitThemeRefs(theme, func(_ Row, _, _, ref string) { page.permitted[ref] = true })
	return page
}

// CDP intercepts every request. Only bundled resources, published media and
// design files referenced by this exact presentation may be read.
func (p *visualPage) resource(raw, resource string) ([]byte, string) {
	if resource == "Document" && raw == p.url {
		return p.markup, "text/html; charset=utf-8"
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme+"://"+u.Host != designOrigin || p.remaining <= 0 {
		return nil, ""
	}
	ref, ok := strings.CutPrefix(u.Path, BasePath())
	if !ok || path.Clean(ref) != ref {
		return nil, ""
	}
	data, kind := p.localFile(ref)
	if !allowedResource(resource, kind) || len(data) > p.remaining {
		return nil, ""
	}
	p.remaining -= len(data)
	return data, kind
}

func allowedResource(resource, kind string) bool {
	switch resource {
	case "Stylesheet":
		return kind == "text/css"
	case "Font":
		return strings.HasPrefix(kind, "font/")
	case "Image":
		return strings.HasPrefix(kind, "image/")
	}
	return false
}

func visualMedia(ref string, permitted map[string]bool) bool {
	if strings.HasPrefix(ref, designAssetPrefix) {
		return designAssetRE.MatchString(ref) && permitted[ref]
	}
	return knownThemeURL(ref) && !videoUploadRE.MatchString(ref)
}
func (p *visualPage) localFile(ref string) (data []byte, kind string) {
	// Missing images should be visible to the audit, not abort the whole review.
	defer func() {
		if value := recover(); value != nil {
			if _, ok := value.(*HTTPError); !ok {
				panic(value)
			}
			data = nil
			kind = ""
		}
	}()
	if strings.HasPrefix(ref, "/api/") {
		if !visualMedia(ref, p.permitted) {
			return nil, ""
		}
		file := p.app.themeFileForExport(p.request, ref)
		return file.data, file.kind
	}
	return p.staticFile(ref)
}

func (p *visualPage) staticFile(ref string) (data []byte, kind string) {
	if p.app.Web == nil {
		return nil, ""
	}
	name := strings.TrimPrefix(ref, "/")
	kind, _, _ = mime.ParseMediaType(mime.TypeByExtension(path.Ext(name)))
	switch path.Ext(name) {
	case ".woff2":
		kind = "font/woff2"
	case ".woff":
		kind = "font/woff"
	case ".css":
		kind = "text/css"
	}
	data, err := fs.ReadFile(p.app.Web, name)
	if err != nil {
		return nil, ""
	}
	return mountedWebData(name, data), kind
}

type visualResult struct {
	report     Row
	screenshot []byte
}

func (b *designBrowser) measure(page *visualPage, opts visualOptions) visualResult {
	b.load(page, opts)
	defer b.finish()
	b.enhanceStudio()
	report := b.evaluate(opts)
	b.runReview(opts, report)
	if report["invalidSelector"] == true {
		fail(400, "Invalid selector. Use a CSS selector or a studio node id.")
	}
	report["scope"] = "Public server HTML with bundled styles, local assets and native studio interactions. No remote requests or publication scripts."
	result := visualResult{report: report}
	if opts.IncludeScreenshot {
		result.screenshot = b.viewportCapture()
	} else if opts.Action == "render_design" || opts.Action == "compare_designs" {
		h := opts.Height
		if opts.FullPage {
			actual, _ := report["pageHeight"].(float64)
			h = min(max(h, int(actual)), min(8192, 10000000/opts.Width))
			report["clipped"] = int(actual) > h
		}
		result.screenshot = b.capture(opts.Width, h)
		report["captureHeight"] = h
	}
	return result
}

func compareScreens(before, after []byte) (Row, []byte) {
	a, err := png.Decode(bytes.NewReader(before))
	must(err)
	b, err := png.Decode(bytes.NewReader(after))
	must(err)
	bounds := a.Bounds().Union(b.Bounds())
	diff := image.NewRGBA(bounds)
	changed := 0
	for y := range bounds.Dy() {
		for x := range bounds.Dx() {
			if a.At(x, y) != b.At(x, y) {
				diff.SetRGBA(x, y, color.RGBA{190, 46, 57, 255})
				changed++
			} else {
				gray := color.GrayModel.Convert(b.At(x, y)).(color.Gray).Y/4 + 191
				diff.SetRGBA(x, y, color.RGBA{gray, gray, gray, 255})
			}
		}
	}
	var buf bytes.Buffer
	must(png.Encode(&buf, diff))
	pixels := bounds.Dx() * bounds.Dy()
	return Row{"changedPixels": changed, "totalPixels": pixels, "fractionChanged": float64(changed) / float64(pixels)}, buf.Bytes()
}
