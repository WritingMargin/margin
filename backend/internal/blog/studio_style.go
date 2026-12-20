package blog

import (
	"fmt"
	"html/template"
	"maps"
	"slices"
	"strconv"
	"strings"
)

// Scoped to the public document. Native reader markup is retained for both
// scripts-disabled pages and interactive content mounted in the same region.
const studioBaseCSS = `
#public-root[data-studio] :is(.studio-frame,.studio-page){width:100%;min-width:0;max-width:var(--publication-width,1120px);margin-inline:auto}
#public-root[data-studio] .studio-frame{padding-block:1.5rem}
#public-root[data-studio] .public-nav{height:auto;min-height:4.5rem;border:0}
#public-root[data-studio] .public-nav>div{font-size:13px;margin-left:auto;gap:1.35rem}
#public-root[data-studio] :is(.public-nav,.public-footer){max-width:var(--studio-width,var(--publication-width))}
#public-root[data-studio] .public-footer-credit{margin-top:1em;border:0;padding:0}
#public-root[data-studio] :is(.studio-card,.studio-frame,.public-nav) a:hover{text-decoration:underline;text-underline-offset:.22em}
#public-root[data-studio] .studio-card time{font:13px/1.5 var(--font-sans,sans-serif);color:var(--blog-muted)}
#public-root[data-studio] :where(h1,h2,h3)[data-studio-kind=text]{font:400 1.6rem/1.18 var(--heading-font,var(--article-font));letter-spacing:-.025em;text-wrap:balance}
#public-root[data-studio] :where(h1)[data-studio-kind=text]{font-size:clamp(2.25rem,5vw,4rem)}
#public-root[data-studio] :where(p)[data-studio-kind=text]{line-height:1.65}
#public-root[data-studio] [data-studio-kind=rule]{margin:0}
#public-root[data-studio] .newsletter-signup-modern{max-width:var(--studio-width,52rem);margin:2.5rem auto;padding:0;gap:2rem;grid-template-columns:repeat(auto-fit,minmax(min(100%,18rem),1fr));background:none;border:0;border-radius:0;color:inherit;overflow:visible}
#public-root[data-studio] :is(.newsletter-icon-tile,.newsletter-kicker){display:none}
#public-root[data-studio] .newsletter-signup-panel{padding:0;border:0;background:none}
#public-root[data-studio] .newsletter-signup :is(h3,label,p:not(.newsletter-inline-error),.newsletter-small-note){color:inherit}
#public-root[data-studio] .newsletter-signup-story h2{font:400 1.65rem/1.2 var(--heading-font,var(--article-font));letter-spacing:-.02em;margin:0 0 .6em;color:inherit}
#public-root[data-studio] .newsletter-signup-modern :is(input,label,.newsletter-small-note){font-size:13px}
#public-root[data-studio] .newsletter-signup .newsletter-primary-button{background:var(--blog-text);color:var(--blog-background);border-color:transparent}
#public-root[data-studio] .newsletter-signup :focus-visible{outline:2px solid var(--blog-text);outline-offset:2px}
#public-root[data-studio] .studio-page{display:block;margin-block:1.5rem}
#public-root[data-studio] :is([data-studio-id],[data-margin-region],.studio-card){min-width:0;box-sizing:border-box;overflow-wrap:anywhere}
#public-root[data-studio] :is([data-studio-kind=stack],[data-studio-kind=collection],.studio-card){display:flex;flex-direction:column;gap:1rem}
#public-root[data-studio] [data-studio-kind=grid]{display:grid;align-items:start;gap:1rem}
#public-root[data-studio] [data-studio-kind=text]{margin:0;white-space:pre-line}
#public-root[data-studio] :is([data-studio-kind=image],.studio-cover){display:block;width:100%;height:auto;object-fit:cover}
#public-root[data-studio] :where(.studio-card h2:not([data-studio-id])){margin:0;line-height:1.2;font-family:var(--heading-font)}
#public-root[data-studio] :where(.studio-card a){color:inherit}
#public-root[data-studio] [data-studio-kind=topics]{display:flex;flex-wrap:wrap;gap:.75em}
#public-root[data-studio] [data-studio-kind=rule]{width:100%;border:0;border-top:1px solid var(--theme-border)}
#public-root[data-studio] [data-margin-region=body]{width:100%;max-width:var(--reading-width,100%);margin-inline:auto}
#public-root[data-studio] [data-margin-region=body]:is([data-contents=left],[data-contents=right]){max-width:100%}
#public-root[data-studio] [data-margin-region=body] .markdown-body{max-width:100%}
#public-root[data-studio] :is([data-margin-region],[data-studio-kind=collection]):empty{display:none}
#public-root[data-studio] .studio-contents{min-width:0}
#public-root[data-studio] .studio-contents summary{cursor:pointer;font:600 .85rem/2 var(--font-sans,sans-serif)}
#public-root[data-studio] .studio-contents .article-toc{position:static}
@media screen and (min-width:761px){
 #public-root[data-studio] :is(.article-toc-left,.article-toc-right)>.studio-contents:has([data-sticky=true]){position:sticky;top:24px}
 #public-root[data-studio] .article-toc-right>.studio-contents{grid-column:2;grid-row:1}
}
#public-root[data-studio] [data-studio-id] a:focus-visible{outline:2px solid currentColor;outline-offset:3px}
@media print{#public-root[data-studio] [data-studio-kind=grid]{display:block}}
`

// Only the managed feed gets archive defaults. Honour configured cards,
// filter borders, spacing, columns and scale. The author owns the rest.
const studioArchiveCSS = `
@media(max-width:609px){
 #public-root[data-studio=home] .public-nav{min-height:3.5rem}
 #public-root[data-studio] .studio-page{margin-block:1rem}
}
.studio-page .template-post-feed{container-type:inline-size}
.studio-page .journal-posts{padding-bottom:1rem}
.studio-page .journal-filters:not([data-feed-border]),.studio-page .journal-filters[data-feed-border=""]{border:0}
.studio-page .journal-tag-filters{gap:1.2rem}
#public-root .studio-page :is(.journal-tag-filters>*,.journal-topic-menu-trigger){display:flex;align-items:center;font:500 13px/1.4 var(--font-sans,sans-serif);min-height:40px;padding:0;border:0;background:transparent;color:var(--blog-muted)}
#public-root .studio-page .journal-tag-filters :is(.selected,:hover){color:var(--blog-text);text-decoration:underline;text-underline-offset:.45em}
.studio-page .journal-filters :is(button,a):focus-visible{outline:2px solid currentColor;outline-offset:-2px}
#public-root .studio-page .journal-search input{font-size:14px;padding-block:.55rem;background:none}
.studio-page[data-card-style=classic] .journal-layout-list .journal-post{border:0;display:flow-root;padding-block:var(--story-padding,1.4rem)}
.studio-page[data-show-numbers=true] .journal-layout-list .journal-post{display:grid;grid-template-columns:2.4rem minmax(0,1fr)}
.studio-page .journal-post-body h2{margin:0;letter-spacing:-.02em;line-height:1.24;text-wrap:pretty}
.studio-page .journal-post-body p{margin:.5rem 0 0;line-height:1.65;font-size:15px;max-width:66ch}
.studio-page .journal-post-body :is(p,.eyebrow):empty{display:none}
.studio-page .journal-post-body .eyebrow,.studio-page .journal-post-meta{letter-spacing:normal;font-size:13px;line-height:1.6;color:var(--blog-muted);text-transform:none}
.studio-page .journal-post-body .eyebrow{display:block;margin-bottom:.35rem}
.studio-page .journal-post-meta{margin-top:.5rem}
.studio-page .journal-post-meta>span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
@container (min-width:610px){
 .studio-page .journal-layout-list .journal-post-body:not(:has(img)){display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:2rem}
 .studio-page .journal-layout-list .journal-post-body:not(:has(img))>*{grid-column:1}
 .studio-page .journal-layout-list .journal-post-body:not(:has(img)) .journal-post-meta{grid-column:2;grid-row:1;align-self:start;margin-top:0}
}
@container (max-width:609px){
 #public-root .studio-page .journal-search input{font-size:16px}
 .studio-page .template-post-feed .journal-filters{flex-wrap:wrap;row-gap:var(--feed-gap,.2rem);padding-block:var(--feed-padding,.4rem)}
 .studio-page .journal-topic-navigation{flex-basis:100%}
 .studio-page .journal-tag-filters{gap:.9rem}
 .studio-page .journal-post-body h2{font-size:clamp(21px,5.5cqi,25px)}
}
`

const studioReadingCSS = `
#public-root[data-studio] .public-article{margin-block:1.5rem 3.5rem}
#public-root[data-studio] .article-topbar .back-link{font-size:13px}
#public-root[data-studio] .article-opening{margin-bottom:.5rem}
#public-root[data-studio] .article-meta{font-size:12px;letter-spacing:normal}
#public-root[data-studio] .studio-contents summary{font-size:14px;line-height:2.75;font-weight:500}
#public-root[data-studio] .studio-contents .article-toc{padding:.65rem 0;border:0}
#public-root[data-studio] .article-actions{margin:0;gap:4px;flex-wrap:wrap;position:relative}
@media(max-width:480px){
 #public-root[data-studio] .article-actions .article-share{position:static}
}
#public-root[data-studio] :is(.article-share,.article-downloads)>summary{border-color:transparent;background:none;font-size:13px;white-space:nowrap;overflow-wrap:normal}
#public-root[data-studio] :is(.article-share,.article-downloads)>summary:hover{background:var(--blog-surface)}
#public-root[data-studio] .related-stories{margin:1.5rem 0;padding:0;border:0}
#public-root[data-studio] :is(.related-stories-heading>span,.related-story-link,.public-comments>.eyebrow){display:none}
#public-root[data-studio] .related-stories-heading h2{font:500 .9rem/1.4 var(--font-sans,sans-serif);letter-spacing:normal;margin:0 0 1rem}
#public-root[data-studio] .related-story{border:0;background:none;transform:none}
#public-root[data-studio] .related-story>div{padding:0}
#public-root[data-studio] .related-story img{margin-bottom:1rem}
#public-root[data-studio] .related-story h3{font:400 1.45rem/1.25 var(--heading-font,var(--article-font));margin:.25rem 0}
#public-root[data-studio] .related-story:hover h3{text-decoration:underline;text-underline-offset:.2em}
#public-root[data-studio] .related-story-meta{font-size:13px}
#public-root[data-studio] .public-comments{margin-top:1rem;padding-top:1.5rem}
#public-root[data-studio] .public-comments h2{margin:0 0 .6rem}
`

func studioGap(node Row) string {
	if gap, ok := node["gap"].(float64); ok {
		return fmt.Sprintf("%gpx", gap)
	}
	return map[string]string{"space.small": "8px", "space.medium": "16px", "space.large": "32px"}[node.str("gap")]
}

func studioColumnCSS(node Row, key string) string {
	sizes, _ := object(node["columns"])[key].([]any)
	if len(sizes) == 0 {
		return "minmax(0,1fr)"
	}
	tracks := make([]string, len(sizes))
	for i, size := range sizes {
		tracks[i] = "minmax(0," + size.(string) + ")"
	}
	return strings.Join(tracks, " ")
}

type studioCompiler struct {
	// In the private explanation renderer only, tag rules with their authored layer.
	trace          bool
	source         string
	out            strings.Builder
	tokens, styles Row
	sizes          map[string]float64
	fonts          map[string]bool
}

func (c *studioCompiler) value(key string, raw any) string {
	value := studioStyleValue(key, raw, c.tokens)
	s, _ := value.(string)
	switch key {
	case "font":
		return publicFonts[s]
	case "fontAsset":
		name := "studio-" + hash(s)[:20]
		if !c.fonts[name] {
			fmt.Fprintf(&c.out, `@font-face{font-family:"%s";src:url("%s");font-display:swap;}`, name, sitePath(s))
			c.fonts[name] = true
		}
		return `"` + name + `",sans-serif`
	case "backgroundImage":
		return `url("` + sitePath(s) + `")`
	case "imageRatio":
		return map[string]string{"auto": "auto", "landscape": "16/9", "portrait": "3/4", "square": "1"}[s]
	case "gridAutoFlow":
		return strings.ReplaceAll(s, "-", " ")
	}
	if n, ok := value.(float64); ok {
		return studioNumericCSS(key, n)
	}
	return s
}

func studioNumericCSS(key string, n float64) string {
	number := strconv.FormatFloat(n, 'f', -1, 64)
	switch key {
	case "gridRows":
		return "repeat(" + number + ",minmax(0,auto))"
	case "gridColumns":
		return "repeat(" + number + ",minmax(0,1fr))"
	case "columnSpan", "rowSpan":
		return "span " + number
	case "lift":
		return "0 -" + number + "px"
	}
	return number + studioDeclarations[key].Unit
}

func studioExtraCSS(css *strings.Builder, key, value string) {
	switch key {
	case "fontSize":
		fmt.Fprintf(css, "--body-size:%s;", value)
	case "lineHeight":
		fmt.Fprintf(css, "--body-leading:%s;", value)
	case "font", "fontAsset":
		fmt.Fprintf(css, "--article-font:%s;--heading-font:%s;", value, value)
	case "color":
		fmt.Fprintf(css, "--blog-text:%s;", value)
	case "background":
		fmt.Fprintf(css, "--blog-background:%s;", value)
	case "transition":
		css.WriteString("transition-property:color,background-color,border-color,box-shadow,scale,translate;")
	}
}

var studioMotion = []string{"lift", "scale", "easing", "transition"}

func (c *studioCompiler) declarations(style Row) (string, string) {
	var base, motion strings.Builder
	if style["maxWidth"] != nil {
		base.WriteString("width:100%;margin-inline:auto;")
	}
	studioBorderDefaults(&base, style)
	// Emit the shorthand first so that a per-edge width remains authoritative.
	if width := style["borderWidth"]; width != nil {
		fmt.Fprintf(&base, "border-width:%s;", c.value("borderWidth", width))
	}
	for _, key := range slices.Sorted(maps.Keys(style)) {
		property := studioCSSProperties[key]
		if property == "" || key == "borderWidth" || key == "bleed" {
			continue
		}
		output := &base
		if slices.Contains(studioMotion, key) {
			output = &motion
		}
		value := c.value(key, style[key])
		property = studioPlacementProperty(key, property)
		fmt.Fprintf(output, "%s:%s;", property, value)
		studioExtraCSS(output, key, value)
	}
	studioPlacementCSS(&base, style, c.tokens)
	return base.String(), motion.String()
}

// A border on one edge should not expose the browser's default medium
// borders on the remaining three edges. Preserve an explicit border style.
func studioBorderDefaults(base *strings.Builder, style Row) {
	if style["borderStyle"] != nil {
		return
	}
	if style["borderWidth"] != nil {
		base.WriteString("border-style:solid;")
		return
	}
	for _, edge := range []string{"Top", "Right", "Bottom", "Left"} {
		if style["border"+edge+"Width"] != nil {
			fmt.Fprintf(base, "border-%s-style:solid;", strings.ToLower(edge))
		}
	}
}

func (c *studioCompiler) writeRule(selector, variant, css string) {
	if css == "" {
		return
	}
	css = c.withSource(css, variant)
	c.writeVariant(selector, variant, css)
}

func (c *studioCompiler) withSource(css, variant string) string {
	if c.trace && c.source != "" {
		origin := c.source
		if variant != "" {
			origin += "." + variant
		}
		css += ";--margin-origin:" + origin + ";"
	}
	return css
}
func (c *studioCompiler) writeVariant(selector, variant, css string) {
	switch variant {
	case "compact", "tablet":
		fmt.Fprintf(&c.out, "@media(max-width:%gpx){%s{%s}}", c.sizes[variant], selector, css)
	case "wide":
		fmt.Fprintf(&c.out, "@media(min-width:%gpx){%s{%s}}", c.sizes[variant], selector, css)
	case "dark":
		fmt.Fprintf(&c.out, "@media(prefers-color-scheme:dark){%s{%s}}", selector, css)
	case "print":
		fmt.Fprintf(&c.out, "@media print{%s{%s}}", selector, css)
	case "hover":
		fmt.Fprintf(&c.out, "%s:hover{%s}", selector, css)
	case "focus":
		fmt.Fprintf(&c.out, "%s:focus-within{%s}", selector, css)
	default:
		fmt.Fprintf(&c.out, "%s{%s}", selector, css)
	}
}

func (c *studioCompiler) apply(selector, variant string, style Row) {
	if len(style) == 0 {
		return
	}
	base, motion := c.declarations(style)
	c.writeRule(selector, variant, base)
	if motion != "" && variant != "print" {
		c.out.WriteString("@media screen and (prefers-reduced-motion:no-preference){")
		c.writeRule(selector, variant, motion)
		c.out.WriteByte('}')
	}
}

func studioSelectorFor(id string) string {
	return `#public-root[data-studio] [data-studio-id="` + id + `"]`
}

func (c *studioCompiler) writeNode(node Row) {
	selector := studioSelectorFor(node.str("id"))
	c.source = "columns"
	if node.str("kind") == "grid" {
		c.writeRule(selector, "", "grid-template-columns:"+studioColumnCSS(node, "wide"))
		c.writeRule(selector, "compact", "grid-template-columns:"+studioColumnCSS(node, "compact"))
	}
	named, local := object(c.styles[node.str("style")]), object(node["css"])
	shared := "styles." + node.str("style")
	c.source = shared
	c.apply(selector, "", named)
	if gap := studioGap(node); gap != "" {
		c.source = "gap"
		c.writeRule(selector, "", "gap:"+gap)
	}
	c.source = "css"
	c.apply(selector, "", local)
	for _, key := range studioVariants {
		c.source = shared
		c.apply(selector, key, object(named[key]))
		c.source = "css"
		c.apply(selector, key, object(local[key]))
	}
	studioHiddenCSS(&c.out, node, selector)
	c.writeGroups(node, selector)
	parts := object(node["parts"])
	for _, part := range slices.Sorted(maps.Keys(parts)) {
		target := selector + " " + studioPartSelectors[part]
		style := object(c.styles[parts.str(part)])
		c.source = "styles." + parts.str(part)
		c.apply(target, "", style)
		for _, variant := range studioVariants {
			c.apply(target, variant, object(style[variant]))
		}
	}
}

func studioSheet(nodes []Row, doc Row) template.CSS {
	return studioSheetMode(nodes, doc, false)
}
func studioSheetMode(nodes []Row, doc Row, trace bool) template.CSS {
	c := studioCompiler{trace: trace, tokens: object(doc["tokens"]), styles: object(doc["styles"]), sizes: studioBreakpoints(doc), fonts: map[string]bool{}}
	c.out.WriteString(studioBaseCSS)
	c.writeFrames(doc)
	ids := map[string]bool{}
	for _, node := range nodes {
		ids[node.str("id")] = true
		c.writeNode(node)
	}
	for index, rule := range parseStudioCSS(doc.str("customCSS"), c.tokens, ids) {
		c.source = fmt.Sprintf("customCSS[%d]", index)
		c.apply(studioSelectorFor(rule.id), rule.state, rule.style)
	}
	return template.CSS(c.out.String()) // #nosec G203 -- reconstructed from validated IDs, numeric ranges, finite choices and local asset IDs only.
}
