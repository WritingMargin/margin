package blog

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/base64"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode"

	"golang.org/x/net/html"
)

const (
	designAssetPrefix   = "/api/public/design-assets/"
	maxDesignAssetBytes = 4 << 20
	maxThemeBytes       = 8 << 20
	maxThemeFiles       = 32
)

const designAssetID = `[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}`

var designAssetRE = regexp.MustCompile("^" + designAssetPrefix + designAssetID + "$")
var designVideoRE = regexp.MustCompile("^" + designAssetPrefix + designAssetID + `\.(?:mp4|webm)$`)

func libraryRef(ref string) bool {
	return designAssetRE.MatchString(ref) || designVideoRE.MatchString(ref)
}

type themeFile struct {
	id, name, kind string
	data           []byte
}

func (f themeFile) address() string {
	return designAssetPrefix + f.id
}
func (f themeFile) key() string { return "assets/design/" + f.id }
func (f themeFile) metadata() Row {
	return Row{"id": f.id, "name": f.name, "contentType": f.kind, "url": f.address(), "size": len(f.data)}
}
func themeBody(w http.ResponseWriter, r *http.Request, limit int64) Row {
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if kind != "application/json" {
		fail(400, "Expected application/json.")
	}
	return body(w, parseJSONRequestBody(w, r, limit))
}
func themeFileName(input Row) string {
	name := stringField(input, "name", 1, 160, true)
	if name == "." || name == ".." || strings.ContainsAny(name, "/\\:") || strings.IndexFunc(name, unicode.IsControl) >= 0 {
		fail(400, "Use a file name without a directory.")
	}
	return name
}

func decodeThemeFile(input Row, video bool) themeFile {
	name := themeFileName(input)
	kind := stringField(input, "contentType", 1, 64, false)
	raw, ok := input["data"].(string)
	if !ok || raw == "" || strings.ContainsAny(raw, "\r\n") {
		fail(400, "Supply standard base64 file data.")
	}
	if len(raw) > base64.StdEncoding.EncodedLen(maxDesignAssetBytes) {
		fail(413, "Each design file must be at most 4 MiB.")
	}
	data, err := base64.StdEncoding.Strict().DecodeString(raw)
	if err != nil {
		fail(400, "Invalid base64 file data.")
	}
	validateThemeFile(data, kind, video)
	id := uuid()
	if video {
		id += "." + strings.TrimPrefix(kind, "video/")
	}
	return themeFile{id, name, kind, data}
}

// @Summary Upload a private design file
// @ID uploadDesignAsset
// @Description Upload a PNG, JPEG, WebP, GIF or single-face WOFF2 file up to 4 MiB as standard base64 without a data URL prefix. Use the returned URL unchanged for logo, artworkImage, image src, backgroundImage or fontAsset. Uploading does not publish the file.
// @Tags Design
// @Security BearerAuth
// @Accept json
// @Param input body APIUploadDesignAsset true "Upload a private design file"
// @Produce json
// @Success 201 {object} APIDesignAsset
// @Failure 400 {object} APIError
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Failure 413 {object} APIError
// @Router /api/settings/design/assets [post]
func (a *App) uploadDesignAsset(w http.ResponseWriter, r *http.Request) {
	input := themeBody(w, r, 6<<20)
	strict(input, "name", "contentType", "data")
	file := decodeThemeFile(input, false)
	a.commitThemeFiles(r.Context(), []themeFile{file}, nil)
	send(w, 201, file.metadata())
}

// Files use immutable, server-generated keys. A rejected package cannot
// overwrite an existing file or leave a partial library or candidate behind.
func (a *App) commitThemeFiles(ctx context.Context, files []themeFile, save func(*sql.Tx)) {
	var written []string
	defer func() {
		for _, key := range written {
			_ = a.Storage.Remove(context.WithoutCancel(ctx), key)
		}
	}()
	for _, file := range files {
		must(a.Storage.Put(ctx, file.key(), file.data))
		written = append(written, file.key())
	}
	tx, err := a.DB.SQL.BeginTx(ctx, nil)
	must(err)
	defer tx.Rollback()
	for _, file := range files {
		query := "INSERT INTO design_assets(id,object_key,content_type,name,size_bytes) VALUES($1,$2,$3,$4,$5)"
		a.execInteraction(ctx, tx, query, file.id, file.key(), file.kind, file.name, len(file.data))
	}
	if save != nil {
		save(tx)
	}
	must(tx.Commit())
	written = nil
}

// @Summary List design library files
// @ID listDesignAssets
// @Description Return canonical local URLs, names, content types and sizes in bytes. This private library is independent of post attachments.
// @Tags Design
// @Security BearerAuth
// @Produce json
// @Success 200 {object} APIDesignAssets
// @Failure 401 {object} APIError
// @Failure 403 {object} APIError
// @Router /api/settings/design/assets [get]
func (a *App) listDesignAssets(w http.ResponseWriter, r *http.Request) {
	assets := []Row{}
	for _, item := range a.DB.Must(r.Context(), "SELECT id,name,content_type,size_bytes FROM design_assets ORDER BY created_at DESC,id") {
		assets = append(assets, Row{"id": item["id"], "name": item["name"], "contentType": item["content_type"], "size": item["size_bytes"], "url": designAssetPrefix + item.str("id")})
	}
	w.Header().Set("Cache-Control", "private, no-store")
	send(w, 200, Row{"assets": assets})
}

func (a *App) designFileAccess(r *http.Request, address string) {
	// When a preview token is supplied, never fall back to an owner cookie or
	// another design. Revocation and expiry must also apply to subresources.
	if r.URL.Query().Has("design_preview") {
		theme := a.designPreviewTheme(r.Context(), r.URL.Query().Get("design_preview"))
		if !usesDesignFile(theme, address) {
			assetMissing()
		}
		return
	}
	if usesDesignFile(a.settings(r.Context()), address) || a.privateMediaAllowed(r, "settings:manage") {
		return
	}
	if a.authenticated(r) {
		if scopes, ok := a.requestOAuthScopes(r); ok && hasOAuthScope(scopes, "design:draft") {
			return
		}
	}
	assetMissing()
}
func usesDesignFile(theme Row, address string) bool {
	used := false
	visitThemeRefs(theme, func(parent Row, key, field, ref string) {
		if ref != address {
			return
		}
		switch field {
		case "artworkImage":
			used = used || publishedDesignImage(theme, address) || hasHomeImageBinding(theme)
		case "artworkVideo", "video":
			used = used || publishedDesignVideo(theme, address)
		default:
			used = true
		}
	})
	return used
}

// Custom page bindings may intentionally reuse homepage artwork even when
// the standard hero has been replaced or hidden.
func hasHomeImageBinding(value any) bool {
	if items, ok := value.([]any); ok {
		for _, item := range items {
			if hasHomeImageBinding(item) {
				return true
			}
		}
		return false
	}
	for key, item := range object(value) {
		if (key == "image" || key == "src") && object(item).str("bind") == "homepage.image" {
			return true
		}
		if hasHomeImageBinding(item) {
			return true
		}
	}
	return false
}

func (a *App) readDesignAsset(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	address := designAssetPrefix + id
	if !libraryRef(address) {
		assetMissing()
	}
	a.designFileAccess(r, address)
	row := first(a.DB.Must(r.Context(), "SELECT object_key,content_type FROM design_assets WHERE id=$1", id))
	if row == nil {
		assetMissing()
	}
	data, err := a.Storage.Get(r.Context(), row.str("object_key"))
	must(err)
	a.designFileAccess(r, address)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
	if designVideoRE.MatchString(address) {
		w.Header().Set("Content-Type", row.str("content_type"))
		http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
		return
	}
	sendImage(w, row.str("content_type"), data)
}

// Match the complete local URL. A mere substring match would append the bearer
// secret to an external URL containing a local path.
func (a *App) rewritePreviewAssets(doc *html.Node, token string) {
	suffix := "?design_preview=" + url.QueryEscape(token)
	local := func(path string) bool { return libraryRef(strings.TrimPrefix(path, BasePath())) }
	cssURL := regexp.MustCompile(`url\(["']?(/[^"'()[:space:]]+)["']?\)`)
	rewrite := func(css string) string {
		return cssURL.ReplaceAllStringFunc(css, func(raw string) string {
			path := cssURL.FindStringSubmatch(raw)[1]
			if !local(path) {
				return raw
			}
			return strings.Replace(raw, path, path+suffix, 1)
		})
	}
	for node := range doc.Descendants() {
		if node.Type == html.TextNode && node.Parent.Data == "style" {
			node.Data = rewrite(node.Data)
		}
		for i, attr := range node.Attr {
			if attr.Key == "src" && local(attr.Val) {
				node.Attr[i].Val += suffix
			}
			if attr.Key == "style" {
				node.Attr[i].Val = rewrite(attr.Val)
			}
		}
	}
}
