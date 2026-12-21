package blog

import (
	_ "embed"
	"encoding/json"
	"maps"
	"slices"
)

//go:embed content-design-defaults.json
var contentDesignDefaultsJSON []byte

// Match shared/article-theme.ts without writing inherited styles back into settings.
var articleDefaults = object(defaultTheme()["article"])

func articleAppearance(theme Row) Row {
	article := maps.Clone(object(theme["article"]))
	home := object(theme["homepage"])
	pins, explicit := article["styleOverrides"].([]any)
	// Existing templates saved all three colors and a heading typeface.
	if !explicit && article.str("background") != "" && article.str("text") != "" && article.str("accent") != "" && article.str("headingFont") != "" {
		pins = []any{"font", "border", "radius", "headingFont"}
	}
	for _, key := range []string{"background", "text", "accent", "font", "headingFont", "headingScale", "spacing", "border", "radius"} {
		value, exists := home[key]
		if exists && article[key] == articleDefaults[key] && !slices.Contains(pins, any(key)) {
			article[key] = value
		}
	}
	return article
}

func themeForContent(theme Row, kind string) Row {
	result := maps.Clone(theme)
	if kind != "guide" {
		result["article"] = map[string]any(articleAppearance(theme))
		return result
	}
	design := object(theme[kind])
	if len(design) == 0 {
		defaults := Row{}
		must(json.Unmarshal(contentDesignDefaultsJSON, &defaults))
		design = object(defaults[kind])
	}
	result["article"] = map[string]any(design)
	return result
}

func contentSingular(theme, item Row) string {
	switch item.str("contentType") {
	case "guide":
		return "guide"
	default:
		return publicationCopy(theme).Singular
	}
}
