package blog

import (
	"fmt"
	"maps"
	"slices"
	"strings"
)

// Select the shell, not its contents. Header and footer deliberately cover the
// native navigation and credit as well as their owner-composed equivalents.
var studioFrameSelectors = map[string]string{
	"header":  `#public-root[data-studio] > .public-blog > header`,
	"footer":  `#public-root[data-studio] > .public-blog > footer`,
	"home":    `#public-root[data-studio=home] > .public-blog :is(main.journal-home,main.studio-page)`,
	"article": `#public-root[data-studio=article] > .public-blog > main`,
	"guide":   `#public-root[data-studio=guide] > .public-blog > main`,
	"page":    `#public-root[data-studio=page] > .public-blog > main`,
	"privacy": `#public-root[data-studio=privacy] > .public-blog > main`,
	"missing": `#public-root[data-studio=missing] > .public-blog > main`,
}

func validateStudioFrames(doc Row) {
	if _, ok := doc["frames"]; !ok {
		return
	}
	frames := studioObject(doc, "frames")
	for name := range frames {
		if studioFrameSelectors[name] == "" {
			fail(400, "studio.frames: unknown publication frame "+name)
		}
		validateStudioStyle(studioObject(frames, name), true, doc)
	}
}

func studioFrameActive(doc Row, surface string) bool {
	frames := object(doc["frames"])
	return frames[surface] != nil || frames["header"] != nil || frames["footer"] != nil
}

func (c *studioCompiler) writeFrames(doc Row) {
	c.out.WriteString(studioStructureCSS)
	frames := object(doc["frames"])
	for _, name := range slices.Sorted(maps.Keys(frames)) {
		selector := studioFrameSelectors[name]
		style := object(frames[name])
		c.source = "frames." + name
		c.writeRule(selector, "", "box-sizing:border-box;min-width:0;max-width:none;width:100%;margin-inline:auto;")
		c.apply(selector, "", style)
		for _, state := range studioVariants {
			c.apply(selector, state, object(style[state]))
		}
	}
}

func (c *studioCompiler) writeGroups(node Row, selector string) {
	groups, ok := node["groups"].([]any)
	if !ok {
		return
	}
	c.source = "groups"
	c.writeRule(selector+` [data-studio-group]:where([data-layout="grid"])`, "compact", "grid-template-columns:minmax(0,1fr);")
	for i, item := range groups {
		group := object(item)
		if group["style"] == nil {
			continue
		}
		target := fmt.Sprintf(`%s [data-studio-group="%d"]`, selector, i)
		c.source = "styles." + group.str("style")
		style := object(c.styles[group.str("style")])
		c.apply(target, "", style)
		for _, state := range studioVariants {
			c.apply(target, state, object(style[state]))
		}
	}
}

// The publication container's content box excludes its side gutters. Container
// units keep edge-to-edge blocks relative to the preview or page, without the
// extra width a viewport unit would add for a desktop scrollbar.
const studioStructureCSS = `
#public-root[data-studio]>.public-blog{--studio-gutter:64px;padding-inline:var(--studio-gutter);isolation:isolate}
@media(max-width:1100px){#public-root[data-studio]>.public-blog{--studio-gutter:40px}}
@media(max-width:800px){#public-root[data-studio]>.public-blog{--studio-gutter:22px}}
#public-root[data-studio] [data-studio-grouped]:where(.article-opening){display:flex;flex-direction:column;gap:1rem}
#public-root[data-studio] [data-studio-group]{display:flex;flex-direction:column;min-width:0;gap:1rem;box-sizing:border-box}
#public-root[data-studio] [data-studio-group]:where([data-layout="row"]){flex-flow:row wrap;align-items:center}
#public-root[data-studio] [data-studio-group]:where([data-layout="grid"]){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}
#public-root[data-studio] [data-studio-native]{min-width:0}
#public-root[data-studio] [data-studio-native].article-heading{max-width:none;margin:0;padding:0;border:0;text-align:inherit}
#public-root[data-studio] [data-studio-native]>:is(h1,.post-byline,.article-tags,.article-deck,.article-cover,.review-badge){margin-block:0}
#public-root[data-studio] [data-studio-native]:is([hidden],:empty),#public-root[data-studio] [data-studio-group]:not(:has([data-studio-native]:not([hidden],:empty))){display:none!important}
`

func studioPlacementCSS(out *strings.Builder, style, tokens Row) {
	if raw, ok := style["bleed"]; ok {
		if studioStyleValue("bleed", raw, tokens) == "full" {
			out.WriteString("max-width:none;width:calc(100cqi + 2 * var(--studio-gutter));margin-inline:calc(50% - 50cqi - var(--studio-gutter));")
		} else if style["maxWidth"] == nil {
			out.WriteString("width:100%;max-width:100%;margin-inline:auto;")
		}
	}
}

// A span must not overwrite a separately selected starting track.
func studioPlacementProperty(key, property string) string {
	if key == "columnSpan" || key == "rowSpan" {
		return property + "-end"
	}
	return property
}
