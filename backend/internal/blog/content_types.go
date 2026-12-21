package blog

import "maps"

// Historical rows and revision snapshots predate content types.
func postContentType(row Row) string {
	if row.str("content_type") == "guide" {
		return "guide"
	}
	return "article"
}

func validContentDesigns(theme Row) {
	article := objectField(theme, "article")
	if raw, exists := article["styleOverrides"]; exists {
		keys, ok := raw.([]any)
		if !ok || len(keys) > 4 {
			fail(400, "Invalid article style overrides")
		}
		for _, key := range keys {
			enumField(Row{"styleOverrides": key}, "styleOverrides", "font", "border", "radius", "headingFont")
		}
		article = maps.Clone(article)
		delete(article, "styleOverrides")
	}
	validArticle(article)
	for _, kind := range []string{"guide"} {
		if _, exists := theme[kind]; exists {
			validArticle(objectField(theme, kind))
		}
	}
}
