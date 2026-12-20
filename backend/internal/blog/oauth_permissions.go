package blog

import (
	"net/http"
	"strings"

	"github.com/Usefused/fused-open-core/oauthserver"
)

type oauthPermission struct {
	Scope       string `json:"scope"`
	Name        string `json:"name"`
	Description string `json:"description"`
}

var oauthPermissions = []oauthPermission{
	{"review:assigned", "Review assigned articles", "Read and review only the articles assigned to you when you approve this connection, including their shared source documents. Does not grant access to other articles or publication libraries."},
	{"content:read", "Read content", "Read published posts, private drafts, archives, revision history, writing notes, and the image, video, audio and source document libraries."},
	{"content:draft", "Create and edit drafts", "Create new drafts, edit existing drafts, and stage or discard unpublished changes to live posts. Does not allow publishing, changing the live version, or deleting posts."},
	{"content:publish", "Publish and delete content", "Publish, unpublish, change live or archived posts, archive, restore, and permanently delete posts. Draft editing is a separate permission."},
	{"media:write", "Upload media", "Add images, videos, audio and source documents to the publication’s media libraries."},
	{"design:draft", "Prepare and preview designs", "Read publication designs and history, prepare changes, inspect published content and create or revoke private preview links. Cannot change the live site."},
	{"design:publish", "Publish and restore designs", "Make prepared designs live and restore previous designs. Does not grant access to SEO, reader data or account settings."},
	{"settings:manage", "Change publication design and SEO", "Read and change publication settings, layouts, branding, templates, and search and sharing metadata."},
	{"administration:manage", "Manage readers and services", "Access reader and subscriber data, moderate conversations, manage email and account settings, view analytics, and use paid AI services. Does not grant content, media upload, design, or credential management access."},
}

func validOAuthPermission(scope string) bool {
	for _, permission := range oauthPermissions {
		if permission.Scope == scope {
			return true
		}
	}
	return false
}
func oauthPermissionNames(scopes []string) []string {
	names := []string{}
	for _, permission := range oauthPermissions {
		if hasOAuthScope(scopes, permission.Scope) {
			names = append(names, permission.Name)
		}
	}
	return names
}
func oauthSupportedScopes() []string {
	scopes := []string{}
	for _, permission := range oauthPermissions {
		scopes = append(scopes, permission.Scope)
	}
	return scopes
}
func hasOAuthScope(scopes []string, scope string) bool {
	for _, candidate := range scopes {
		if candidate == scope {
			return true
		}
	}
	return false
}
func legacyOAuthScopes(role string) []string {
	switch role {
	case "reader":
		return []string{"content:read"}
	case "writer":
		return []string{"content:read", "content:draft", "media:write"}
	case "publisher":
		return []string{"content:read", "content:draft", "content:publish", "media:write"}
	case "owner":
		return []string{"content:read", "content:draft", "content:publish", "media:write", "settings:manage", "administration:manage"}
	}
	return nil
}
func oauthScope(value string) ([]string, error) {
	scopes := strings.Fields(value)
	if len(scopes) == 0 {
		return []string{"content:read"}, nil
	}
	if len(scopes) == 1 && validTokenRole(scopes[0]) {
		return legacyOAuthScopes(scopes[0]), nil
	}
	seen := map[string]bool{}
	for _, scope := range scopes {
		if !validOAuthPermission(scope) || seen[scope] {
			return nil, oauthserver.ErrInvalidScope
		}
		seen[scope] = true
	}
	result := []string{}
	for _, permission := range oauthPermissions {
		if seen[permission.Scope] {
			result = append(result, permission.Scope)
		}
	}
	return result, nil
}

// Role is only an internal compatibility hint. OAuth authorization always checks
// the individual capabilities before calling a handler.
func oauthScopeRole(scopes []string) string {
	if hasOAuthScope(scopes, "administration:manage") || hasOAuthScope(scopes, "settings:manage") {
		return "owner"
	}
	if hasOAuthScope(scopes, "content:publish") {
		return "publisher"
	}
	if hasOAuthScope(scopes, "content:draft") || hasOAuthScope(scopes, "media:write") {
		return "writer"
	}
	return "reader"
}

var postWriteOAuthPermissions = map[string]string{
	"GET /api/posts/{id}/polls":                          "content:draft",
	"GET /api/posts/{id}/polls/{poll}":                   "content:draft",
	"GET /api/posts/{id}/reviews/notes/{note}/revisions": "content:draft",
	"GET /api/posts/{id}/reviews":                        "content:draft",
	"POST /api/posts/{id}/reviews":                       "content:draft",
	"DELETE /api/posts/{id}/reviews/{review}":            "content:draft",
	"POST /api/posts/{id}/reviews/notes/{note}/address":  "content:draft",
	"POST /api/posts/{id}/sources":                       "content:draft",
	"POST /api/posts/{id}/writing-notes":                 "content:draft",
	"DELETE /api/posts/{id}":                             "content:publish",
	"PUT /api/posts/{id}/draft":                          "content:draft",
	"DELETE /api/posts/{id}/draft":                       "content:draft",
	"POST /api/posts/{id}/draft/publish":                 "content:publish",
	"POST /api/posts/{id}/polls/{poll}/close":            "content:publish",
	"PUT /api/posts/{id}/simplified":                     "content:draft",
	"GET /api/readers/flags":                             "content:draft",
	"PATCH /api/readers/flags/{id}":                      "content:draft",
	"PUT /api/posts/{id}/author-update":                  "content:publish",
	"POST /api/notes":                                    "content:draft",
	"PUT /api/notes/{id}":                                "content:draft",
	"DELETE /api/notes/{id}":                             "content:draft",
	"POST /api/notes/{id}/share":                         "content:draft",
	"POST /api/notes/{id}/duplicate":                     "content:draft",
}

// Public file delivery checks its capability separately. These protected library
// and design routes must not fall through to administration:manage either.
var assetOAuthPermissions = map[string]string{
	"GET /api/settings/search-engines/discovery":          "settings:manage",
	"GET /api/settings/publishing/google/history":         "settings:manage",
	"POST /api/settings/publishing/google/performance":    "settings:manage",
	"POST /api/settings/publishing/google/sitemap-status": "settings:manage",
	"GET /api/settings/publishing/google/properties":      "settings:manage",
	"POST /api/settings/publishing/google/submit":         "settings:manage",
	"POST /api/settings/publishing/google/inspect":        "settings:manage",

	"GET /api/media": "content:read", "GET /api/media/documents": "content:read",
	"POST /api/media/documents": "media:write", "POST /api/media/sign": "media:write",
	"POST /api/settings/logo": "settings:manage", "POST /api/settings/pwa/icon": "settings:manage",
	"GET /api/settings/pwa": "settings:manage", "PUT /api/settings/pwa": "settings:manage",
	"GET /api/settings/profile": "settings:manage", "PUT /api/settings/profile": "settings:manage",
	"GET /api/settings/media": "settings:manage", "PUT /api/settings/media": "settings:manage",
	"GET /api/settings/simplified": "settings:manage", "PUT /api/settings/simplified": "settings:manage",
}

var designOAuthPermissions = map[string]string{
	"POST /api/settings/design/import":         "design:draft",
	"POST /api/settings/design/export":         "design:draft",
	"POST /api/settings/design/assets":         "design:draft",
	"GET /api/settings/design/assets":          "design:draft",
	"GET /api/settings/design":                 "design:draft",
	"POST /api/settings/design/validate":       "design:draft",
	"POST /api/settings/design/canvas":         "design:draft",
	"GET /api/settings/design/history":         "design:draft",
	"GET /api/settings/design/inspect":         "design:draft",
	"POST /api/settings/design/prepare":        "design:draft",
	"POST /api/settings/design/preview":        "design:draft",
	"DELETE /api/settings/design/preview/{id}": "design:draft",
	"POST /api/settings/design/publish":        "design:publish",
	"POST /api/settings/design/restore":        "design:publish",
}

func explicitOAuthPermission(pattern string) string {
	if permission := designOAuthPermissions[pattern]; permission != "" {
		return permission
	}
	if oauthReviewRoute(pattern) {
		return "review:assigned"
	}
	if permission := postWriteOAuthPermissions[pattern]; permission != "" {
		return permission
	}
	return assetOAuthPermissions[pattern]
}

func oauthRoutePermission(pattern string) string {
	if permission := explicitOAuthPermission(pattern); permission != "" {
		return permission
	}
	if postReadRoutes[pattern] {
		return "content:read"
	}
	switch pattern {
	case "POST /api/posts", "PUT /api/posts/{id}":
		return "content:write"
	case "POST /api/media/images", "DELETE /api/media/images/{id}", "POST /api/media/covers", "POST /api/media/videos", "POST /api/media/audio", "POST /api/media/models", "POST /api/media/preview":
		return "media:write"
	case "GET /api/settings", "PUT /api/settings", "GET /api/settings/templates", "PUT /api/settings/design", "GET /api/settings/seo", "PUT /api/settings/seo":
		return "settings:manage"
	}
	if strings.Contains(pattern, " /api/tokens") || strings.Contains(pattern, " /api/oauth") {
		return ""
	}
	// The administrative capability retains legacy owner access to the remaining
	// protected routes; the separately selectable content/design groups stay gated.
	if pattern != "" && pattern != "/" {
		return "administration:manage"
	}
	return ""
}
func oauthRouteAllowed(scopes []string, pattern string) bool {
	if pattern == "GET /api/analytics/reaction-map" || pattern == "PATCH /api/comments/{id}/pin" {
		return hasOAuthScope(scopes, "content:draft") || hasOAuthScope(scopes, "content:publish") || hasOAuthScope(scopes, "administration:manage")
	}
	if designOAuthPermissions[pattern] != "" && hasOAuthScope(scopes, "settings:manage") {
		return true
	}
	permission := oauthRoutePermission(pattern)
	if permission == "content:write" {
		return hasOAuthScope(scopes, "content:draft") || hasOAuthScope(scopes, "content:publish")
	}
	return permission != "" && hasOAuthScope(scopes, permission)
}
func (a *App) requestOAuthScopes(r *http.Request) ([]string, bool) {
	value := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !strings.HasPrefix(value, "moat_") {
		return nil, false
	}
	principal := a.oauthPrincipal(r, value)
	scopes, _ := principal["scopes"].([]string)
	if principal.str("subject") != "" && !principal.yes("primaryOwner") {
		_, pattern := a.mux.Handler(r)
		if primaryOwnerRoute(r.URL.Path, pattern) {
			return nil, true
		}
	}
	return scopes, true
}

func normalizedOAuthScopes(scopes []string) []string {
	if len(scopes) == 0 {
		return nil
	}
	result, err := oauthScope(strings.Join(scopes, " "))
	if err != nil {
		return nil
	}
	return result
}

func oauthReviewRoute(pattern string) bool {
	switch pattern {
	case "GET /api/public/team/reviews", "POST /api/public/reviews/{invite}/open", "POST /api/public/reviews/{invite}/notes", "POST /api/public/reviews/{invite}/approve", "GET /api/public/reviews/{invite}/notes/{note}/fix":
		return true
	}
	return false
}
