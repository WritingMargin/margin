package blog

import (
	"testing"
	"testing/fstest"
)

func TestEquationExports(t *testing.T) {
	body := "At $5 or $10, $$x_1 + x_2 < y$$ and `$$literal$$`.\n\n```math\n\\frac{a}{b}\n```"
	markup := rssMarkdown(body, "https://blog.test/post/paper")
	containsHTML(t, markup, "$5 or $10", `<code class="language-math">x_1 + x_2 &lt; y</code>`, "<code>$$literal$$</code>", `<pre><code class="language-math">\frac{a}{b}`)
	excludesHTML(t, rssMarkdown("$$<script>alert(1)</script>$$", "https://blog.test/"), "<script>")

	a, _ := coreFixture(t)
	a.Web = fstest.MapFS{"public-manifest.json": {Data: []byte(`{"src/markdown/print-math.ts":{"file":"public-assets/math.js"}}`)}}
	readableFixturePost(t, a, "published", "paper", body)
	printed := request(t, a, "GET", "/post/paper/print?download=pdf", nil, false)
	expectStatus(t, printed, 200)
	containsHTML(t, printed.Body.String(), `src="/public-assets/math.js"`, `class="language-math"`)
}
