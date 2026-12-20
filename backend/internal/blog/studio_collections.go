package blog

import (
	"html"
	"net/url"
	"strconv"
	"strings"
	"time"
)

func (s *studioRenderer) collection(node Row) string {
	node = s.plan.resolveSource(node)
	var b strings.Builder
	id := node.str("id")
	source := object(node["source"])
	items := s.items[id]
	limit := int(source["limit"].(float64))
	groups := studioGroups(items[:min(limit, len(items))], source.str("groupBy"))
	controls := studioCollectionControls(node, items[:min(limit, len(items))])
	for _, group := range groups {
		if group.title != "" {
			b.WriteString(studioWrap("h2", ` class="studio-group-heading"`, html.EscapeString(group.title)))
		}
		for _, item := range group.items {
			b.WriteString(s.card(node, item))
		}
	}
	if b.Len() == 0 {
		b.WriteString(html.EscapeString(node.str("fallback")))
	}
	if source.yes("paginate") {
		b.WriteString(s.collectionPager(node, len(items) > limit))
	}
	return `<section id="collection-` + id + `"` + studioAttrs(node) + ">" + controls + b.String() + "</section>"
}

type studioGroup struct {
	title string
	items []Row
}

func studioGroupLabel(item Row, groupBy string) string {
	date, _ := time.Parse(time.RFC3339Nano, item.str("createdAt"))
	switch groupBy {
	case "year":
		return date.UTC().Format("2006")
	case "month":
		return date.UTC().Format("January 2006")
	case "topic":
		if tags := rssTags(item["tags"]); len(tags) > 0 {
			return tags[0]
		}
		return "Other"
	}
	return ""
}

// Preserve the selected order within groups and order groups by first match.
func studioGroups(items []Row, groupBy string) []studioGroup {
	groups := []studioGroup{}
	index := map[string]int{}
	for _, item := range items {
		label := studioGroupLabel(item, groupBy)
		i, ok := index[label]
		if !ok {
			i = len(groups)
			index[label] = i
			groups = append(groups, studioGroup{title: label})
		}
		groups[i].items = append(groups[i].items, item)
	}
	return groups
}

func studioPageQuery(key string) bool {
	return key == "q" || key == "tag" || key == "page" || strings.HasPrefix(key, "collection-")
}

func (s *studioRenderer) collectionPager(node Row, more bool) string {
	page := studioPageNumber(s.query, node)
	if page == 1 && !more {
		return ""
	}
	key := "collection-" + node.str("id")
	path := "/"
	if s.surface == "page" {
		path = "/pages/" + s.page.CustomSlug
	}
	link := func(number int, label, rel string) string {
		q := url.Values{}
		for k, v := range s.query {
			if studioPageQuery(k) {
				q[k] = v
			}
		}
		q.Set(key, strconv.Itoa(number))
		return `<a rel="` + rel + `" href="` + html.EscapeString(sitePath(path)+"?"+q.Encode()+"#"+key) + `">` + label + "</a>"
	}
	prev, next := "", ""
	if page > 1 {
		prev = link(page-1, "Previous", "prev")
	}
	if more && page < 100000 {
		next = link(page+1, "Next", "next")
	}
	return `<nav class="homepage-pagination" aria-label="Pages for ` + node.str("id") + `">` + prev + "<span>Page " + strconv.Itoa(page) + "</span>" + next + "</nav>"
}

// Whole-card links have a single keyboard target. A copy of the renderer
// turns link and topic leaves into labels, so anchors never contain anchors.
func (s studioRenderer) card(node, item Row) string {
	name := lookString(node, "card", "compact-link")
	card := object(object(s.plan.document["cards"])[name])
	s.wholeCard = node.yes("linkCard")
	s.params = object(node["params"])
	href := html.EscapeString(sitePath("/post/" + url.PathEscape(item.str("slug"))))
	content := s.node(card, item)
	if len(card) == 0 {
		content = studioDefaultCard(name, item, href, s.wholeCard)
	}
	attrs := ` class="studio-card" data-card="` + name + `"` + studioCollectionMeta(node, item)
	if s.wholeCard {
		return studioWrap("a", attrs+` href="`+href+`" aria-label="`+html.EscapeString(item.str("title"))+`"`, content)
	}
	return studioWrap("article", attrs, content)
}

func studioDefaultCard(name string, item Row, href string, whole bool) string {
	title := html.EscapeString(item.str("title"))
	if !whole {
		title = `<a href="` + href + `">` + title + "</a>"
	}
	heading := "<h2>" + title + "</h2>"
	date := "<time>" + publicDate(item.str("createdAt")) + "</time>"
	if name == "compact-link" {
		return heading + date
	}
	cover := studioImage(` class="studio-cover"`, coverImage(item.str("cover")), "")
	excerpt := studioWrap("p", "", html.EscapeString(item.str("excerpt")))
	return cover + heading + date + excerpt
}

func (s *studioRenderer) topics(node, post Row) string {
	topics := rssTags(post["tags"])
	if s.page.Home != nil && post == nil {
		topics = s.page.Home.TopTags
	}
	if s.wholeCard {
		return studioWrap("span", studioAttrs(node), html.EscapeString(strings.Join(topics, " / ")))
	}
	var b strings.Builder
	for _, tag := range topics {
		target := sitePath("/") + "?tag=" + url.QueryEscape(tag) + "#posts"
		b.WriteString(`<a href="` + html.EscapeString(target) + `">` + html.EscapeString(tag) + `</a>`)
	}
	return studioWrap("nav", studioAttrs(node)+` aria-label="Topics"`, b.String())
}

func studioHomeEnabled(theme Row) bool {
	studio := object(theme["studio"])
	return studio["version"] == float64(1) && studio["home"] != nil
}

func includeFeaturedPosts(theme, design Row) bool {
	return studioHomeEnabled(theme) || !homepageHasFeatured(design) || design.yes("includeFeaturedInFeed")
}
