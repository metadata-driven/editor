package editor

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"fmt"
	"net/http"
	"strings"

	"github.com/goldic/js"
)

type basicAuth map[string][sha256.Size]byte

const usernameKey = "editor.username"

// Username returns the name verified by the editor's Basic authentication.
// The same name is available as ctx.Value("editor.username").
// Username returns an empty string when the key is absent.
func Username(ctx context.Context) string {
	name, _ := ctx.Value(usernameKey).(string)
	return name
}

func readBasicAuth(raw js.Object) (basicAuth, error) {
	// Never silently disable authentication when the configuration was not migrated.
	if _, exists := raw["webeditor"]; exists {
		return nil, fmt.Errorf("rename the webeditor section to editor")
	}
	value, exists := raw["editor"]
	if !exists {
		return nil, nil
	}
	editor, ok := value.(js.Object)
	if !ok {
		return nil, fmt.Errorf("editor must be a mapping")
	}
	value, exists = editor["auth"]
	if !exists {
		return nil, nil
	}
	entries, ok := value.([]any)
	if !ok || len(entries) == 0 {
		return nil, fmt.Errorf("editor.auth must be a non-empty list")
	}
	credentials := make(basicAuth, len(entries))
	for index, entry := range entries {
		account, ok := entry.(js.Object)
		if !ok || len(account) != 1 {
			return nil, fmt.Errorf("editor.auth[%d] must map one username to a credential", index)
		}
		for name, value := range account {
			credential, _ := value.(string)
			password, basic := strings.CutPrefix(credential, "basic:")
			if strings.TrimSpace(name) == "" || strings.Contains(name, ":") || !basic || strings.TrimSpace(password) == "" {
				return nil, fmt.Errorf("editor.auth[%d] must have a valid username and a non-empty basic password", index)
			}
			if _, duplicate := credentials[name]; duplicate {
				return nil, fmt.Errorf("editor.auth[%d] repeats a username", index)
			}
			credentials[name] = sha256.Sum256([]byte(password))
		}
	}
	return credentials, nil
}

func (auth basicAuth) wrap(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/robots.txt" && (r.Method == http.MethodGet || r.Method == http.MethodHead) {
			next.ServeHTTP(w, r)
			return
		}
		user, password, ok := r.BasicAuth()
		expected, found := auth[user]
		provided := sha256.Sum256([]byte(password))
		if subtle.ConstantTimeCompare(provided[:], expected[:]) != 1 || !ok || !found {
			w.Header().Set("WWW-Authenticate", `Basic realm="MDD Editor"`)
			http.Error(w, http.StatusText(http.StatusUnauthorized), http.StatusUnauthorized)
			return
		}
		ctx := context.WithValue(r.Context(), usernameKey, user)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}
