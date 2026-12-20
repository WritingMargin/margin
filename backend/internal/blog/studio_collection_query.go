package blog

import (
	"maps"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"strings"
)

// Build one statement per page. LIMIT and OFFSET are applied to each curated
// selection after removing earlier displayed posts (not its look-ahead row).
type studioQuery struct {
	args                    []any
	sqlite                  bool
	metadata                Row
	tables, rows, displayed []string
}

func (q *studioQuery) parameter(value any) string {
	q.args = append(q.args, value)
	return "$" + strconv.Itoa(len(q.args))
}

func (q *studioQuery) slugs(raw []any) string {
	values := make([]string, len(raw))
	for i, slug := range raw {
		values[i] = q.parameter(slug)
	}
	return "(" + strings.Join(values, ",") + ")"
}

func (q *studioQuery) where(source Row) string {
	where := "status='published'"
	if tag := source.str("tag"); tag != "" {
		items := "jsonb_array_elements_text(posts.tags) AS topic(value)"
		if q.sqlite {
			items = "json_each(posts.tags) AS topic"
		}
		where += " AND EXISTS (SELECT 1 FROM " + items + " WHERE topic.value=" + q.parameter(tag) + ")"
	}
	if kind := source.str("contentType"); kind != "" {
		where += " AND content_type=" + q.parameter(kind)
	}
	if _, ok := source["featured"]; ok {
		where += " AND featured=" + q.parameter(source.yes("featured"))
	}
	if items, ok := source["slugs"].([]any); ok {
		where += " AND slug IN " + q.slugs(items)
	}
	if items, ok := source["exclude"].([]any); ok {
		where += " AND slug NOT IN " + q.slugs(items)
	}
	if source.str("duplicates") == "skip" && len(q.displayed) > 0 {
		where += " AND id NOT IN (" + strings.Join(q.displayed, " UNION ALL ") + ")"
	}
	return where + q.filter(object(source["filter"]))
}

// Resolve the bounded document map before pagination. Only matching slugs
// enter the query, as parameters against the public posts table.
func (q *studioQuery) filter(filter Row) string {
	if len(filter) == 0 {
		return ""
	}
	var slugs []any
	for _, slug := range slices.Sorted(maps.Keys(q.metadata)) {
		if studioFieldMatches(filter, object(q.metadata[slug])) {
			slugs = append(slugs, slug)
		}
	}
	if len(slugs) == 0 {
		return " AND 1=0"
	}
	return " AND slug IN " + q.slugs(slugs)
}

func (q *studioQuery) order(source Row) string {
	switch source.str("sort") {
	case "newest":
		return "created_at DESC,id ASC"
	case "oldest":
		return "created_at ASC,id ASC"
	case "title":
		return "LOWER(title) ASC,id ASC"
	case "updated":
		return "updated_at DESC,id ASC"
	}
	slugs, _ := source["slugs"].([]any)
	if len(slugs) == 0 {
		return "created_at DESC,id ASC"
	}
	order := "CASE slug"
	for i, slug := range slugs {
		order += " WHEN " + q.parameter(slug) + " THEN " + strconv.Itoa(i)
	}
	return order + " END"
}

func studioPageNumber(query url.Values, node Row) int {
	if !object(node["source"]).yes("paginate") {
		return 1
	}
	n, err := strconv.Atoi(query.Get("collection-" + node.str("id")))
	if err != nil || n < 1 || n > 100000 {
		return 1
	}
	return n
}

func studioQueryPages(query url.Values, nodes []Row) url.Values {
	values := url.Values{}
	for _, node := range nodes {
		if page := studioPageNumber(query, node); page > 1 {
			values.Set("collection-"+node.str("id"), strconv.Itoa(page))
		}
	}
	return values
}

func (q *studioQuery) add(node Row, page int) {
	source := object(node["source"])
	size := int(source["limit"].(float64))
	offset, _ := source["offset"].(float64)
	take := size
	if source.yes("paginate") {
		take++
	}
	index := strconv.Itoa(len(q.tables))
	name := "collection_" + index
	where, order := q.where(source), q.order(source)
	// Rank only the bounded page. Its explicit ordinal keeps the UNION ALL
	// ordering stable across PostgreSQL and SQLite query planners.
	window := "SELECT id,title,slug,excerpt,cover,tags,status,featured,content_type,created_at,updated_at FROM posts WHERE " + where +
		" ORDER BY " + order + " LIMIT " + q.parameter(take) + " OFFSET " + q.parameter(int(offset)+(page-1)*size)
	q.tables = append(q.tables, name+" AS (SELECT *,ROW_NUMBER() OVER (ORDER BY "+order+") AS ordinal FROM ("+window+") AS picked)")
	q.rows = append(q.rows, "SELECT "+index+" AS collection_slot,* FROM "+name)
	q.displayed = append(q.displayed, "SELECT id FROM "+name+" WHERE ordinal<="+strconv.Itoa(size))
}

// Share a named result set across layouts on this request only. A paginated
// section can have its own cursor. Skip-duplicate queries are order dependent
// and must always be evaluated against the preceding selections.
func (q *studioQuery) selections(nodes []Row, query url.Values) [][]string {
	type reference struct {
		name string
		page int
	}
	shared := map[reference]int{}
	slots := make([][]string, 0, len(nodes))
	for _, node := range nodes {
		key := reference{node.str("query"), studioPageNumber(query, node)}
		if key.name != "" && object(node["source"]).str("duplicates") != "skip" {
			if index, ok := shared[key]; ok {
				slots[index] = append(slots[index], node.str("id"))
				continue
			}
			shared[key] = len(slots)
		}
		q.add(node, key.page)
		slots = append(slots, []string{node.str("id")})
	}
	return slots
}

func (a *App) studioCollections(r *http.Request, nodes []Row, doc Row) map[string][]Row {
	result := map[string][]Row{}
	if len(nodes) == 0 {
		return result
	}
	q := studioQuery{metadata: object(doc["metadata"]), sqlite: a.DB.Kind == "sqlite"}
	slots := q.selections(nodes, r.URL.Query())
	sql := "WITH " + strings.Join(q.tables, ",") + " " + strings.Join(q.rows, " UNION ALL ") + " ORDER BY collection_slot,ordinal"
	for _, row := range a.DB.Must(r.Context(), sql, q.args...) {
		item := post(row)
		for _, key := range slots[int(row["collection_slot"].(int64))] {
			result[key] = append(result[key], item)
		}
	}
	return result
}
