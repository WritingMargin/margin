package blog

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"fmt"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"testing/fstest"

	"modernc.org/sqlite"
)

// Count SQL round trips without changing production instrumentation.
type studioBenchmarkDriver struct {
	driverImpl driver.Driver
	queries    atomic.Int64
}

type studioBenchmarkConn struct {
	driver.Conn
	queries *atomic.Int64
}

func (d *studioBenchmarkDriver) Driver() driver.Driver { return d.driverImpl }

func (d *studioBenchmarkDriver) Connect(context.Context) (driver.Conn, error) {
	c, err := d.driverImpl.Open(":memory:")
	if err != nil {
		return nil, err
	}
	return &studioBenchmarkConn{c, &d.queries}, nil
}

func (c *studioBenchmarkConn) QueryContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Rows, error) {
	c.queries.Add(1)
	return c.Conn.(driver.QueryerContext).QueryContext(ctx, query, args)
}

func (c *studioBenchmarkConn) ExecContext(ctx context.Context, query string, args []driver.NamedValue) (driver.Result, error) {
	return c.Conn.(driver.ExecerContext).ExecContext(ctx, query, args)
}

func studioBenchApp(b *testing.B, theme Row) (*App, *studioBenchmarkDriver) {
	b.Helper()
	count := &studioBenchmarkDriver{driverImpl: &sqlite.Driver{}}
	db := &Database{SQL: sql.OpenDB(count), Kind: "sqlite", dsn: ":memory:"}
	b.Cleanup(func() { db.SQL.Close() })
	if err := db.initialize(); err != nil {
		b.Fatal(err)
	}
	ctx := b.Context()
	db.Must(ctx, "INSERT INTO settings(id,theme) VALUES(1,$1)", encode(theme))
	for i := range 24 {
		slug := fmt.Sprintf("study-%02d", i)
		db.Must(ctx, `INSERT INTO posts(id,title,slug,excerpt,status,tags,featured,content_key,revision,toc) VALUES($1,$2,$1,'Public introduction','published','["study"]',$3,'paper','v1','left')`, slug, "Published study "+slug, i == 0)
	}
	store := &testStorage{objects: map[string][]byte{"paper": []byte("# Sampling\n\n" + strings.Repeat("A short paragraph of manuscript text.\n\n", 80))}}
	web := fstest.MapFS{"public-manifest.json": {Data: []byte(`{"src/public-entry.tsx":{"file":"entry.js","css":["entry.css"]}}`)}}
	return &App{DB: db, Storage: store, Web: web}, count
}

// Run with go test -run '^$' -bench BenchmarkStudioRender -benchmem .
// Both pages include the public JSON bootstrap and render against the same 24 posts.
func BenchmarkStudioRender(b *testing.B) {
	b.Setenv("MARGIN_BASE_PATH", "")
	for _, layout := range []string{"builtin", "studio"} {
		theme := defaultTheme()
		if layout == "studio" {
			theme = studioFixtureTheme(b)
		}
		app, count := studioBenchApp(b, theme)
		for _, path := range []string{"/", "/post/study-00"} {
			b.Run(layout+path, func(b *testing.B) {
				r := httptest.NewRequest("GET", "http://blog.test"+path, nil)
				handler := app.homeHTML
				if path != "/" {
					handler = app.articleHTML
					r.SetPathValue("slug", "study-00")
				}
				render := func() int {
					w := httptest.NewRecorder()
					handler(w, r)
					if w.Code != 200 {
						b.Fatalf("render status %d", w.Code)
					}
					return w.Body.Len()
				}
				size := render()
				count.queries.Store(0)
				for b.Loop() {
					render()
				}
				b.ReportMetric(float64(size), "HTML-B/op")
				b.ReportMetric(float64(count.queries.Load())/float64(b.N), "queries/op")
			})
		}
	}
}
