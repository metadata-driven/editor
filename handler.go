// Package editor serves a web interface for browsing and editing records in an MDD application.
package editor

import (
	"bytes"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/goldic/js"
	"github.com/metadata-driven/mdd"
	"github.com/metadata-driven/mdd/meta"
)

//go:generate npm ci
//go:generate npm run build

//go:embed dist/index.html dist/assets
var frontend embed.FS

//go:embed robots.txt
var robots []byte

type dataContext interface {
	Meta() meta.Config
	NewSet(name string) *mdd.ObjectSet
	AttrByUID(uid string) *mdd.Attribute
}

// WebEditorContext optionally supplies extra panel items and toolbar actions.
// On a request context, subName is empty for the root or names a model.
// On a record, subName is empty for the record or names a set attribute.
type WebEditorContext interface {
	WebEditorElements(subName string) js.Object
}

type navigator struct {
	execute         func(context.Context, func(dataContext)) error
	executeReadOnly func(context.Context, func(dataContext)) error
}

type application[C any] interface {
	Execute(context.Context, func(*C)) error
	ExecuteReadOnly(context.Context, func(*C)) error
}

// ListenAndServe runs a standalone HTTP server for the editor at addr.
func ListenAndServe[C any, P interface {
	*C
	dataContext
}](app application[C], addr string) error {
	handler, err := NewHandler[C, P](app)
	if err != nil {
		return err
	}
	server := &http.Server{
		Addr:              addr,
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}
	return server.ListenAndServe()
}

// NewHandler serves the editor at the origin root using the given MDD application
// and embedded frontend files. Each panel request uses its own application context.
func NewHandler[C any, P interface {
	*C
	dataContext
}](app application[C]) (http.Handler, error) {
	assets, err := fs.Sub(frontend, "dist")
	if err != nil {
		return nil, err
	}
	index, err := fs.ReadFile(assets, "index.html")
	if err != nil {
		return nil, err
	}

	editor := navigator{
		execute: func(c context.Context, fn func(dataContext)) error {
			return app.Execute(c, func(ctx *C) { fn(P(ctx)) })
		},
		executeReadOnly: func(c context.Context, fn func(dataContext)) error {
			return app.ExecuteReadOnly(c, func(ctx *C) { fn(P(ctx)) })
		},
	}
	var auth basicAuth
	var authErr error
	if err := editor.executeReadOnly(context.Background(), func(ctx dataContext) {
		auth, authErr = readBasicAuth(ctx.Meta().Raw())
	}); err != nil {
		return nil, fmt.Errorf("read web editor metadata: %w", err)
	}
	if authErr != nil {
		return nil, authErr
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /robots.txt", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		http.ServeContent(w, r, "robots.txt", time.Time{}, bytes.NewReader(robots))
	})
	mux.HandleFunc("GET /api/panel", editor.servePanel)
	protect := http.NewCrossOriginProtection()
	mux.Handle("POST /api/lookup", protect.Handler(http.HandlerFunc(editor.serveLookup)))
	mux.Handle("POST /api/records", protect.Handler(http.HandlerFunc(editor.createRecord)))
	mux.Handle("DELETE /api/records", protect.Handler(http.HandlerFunc(editor.deleteRecord)))
	mux.Handle("POST /api/attributes", protect.Handler(http.HandlerFunc(editor.saveAttributes)))
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/panel":
			w.Header().Set("Allow", "GET, HEAD")
			writeError(w, http.StatusMethodNotAllowed, "This endpoint only supports GET and HEAD.")
		case "/api/records":
			w.Header().Set("Allow", "POST, DELETE")
			writeError(w, http.StatusMethodNotAllowed, "This endpoint only supports POST and DELETE.")
		case "/api/attributes", "/api/lookup":
			w.Header().Set("Allow", "POST")
			writeError(w, http.StatusMethodNotAllowed, "This endpoint only supports POST.")
		default:
			writeError(w, http.StatusNotFound, "API endpoint not found.")
		}
	})
	mux.Handle("GET /assets/", http.FileServerFS(assets))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, http.StatusText(http.StatusMethodNotAllowed), http.StatusMethodNotAllowed)
			return
		}
		if strings.Contains(path.Base(r.URL.Path), ".") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		http.ServeContent(w, r, "index.html", time.Time{}, bytes.NewReader(index))
	})
	if len(auth) == 0 {
		return mux, nil
	}
	return auth.wrap(mux), nil
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("Encode JSON response: %v", err)
	}
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"message": message})
}

func writeExecutionError(w http.ResponseWriter, err error, fallback string) {
	status := mdd.HTTPStatusCode(err)
	message := fallback
	if status < 500 {
		var clientError *mdd.HTTPError
		if errors.As(err, &clientError) && clientError.StatusCode() == status {
			message = clientError.Error()
		} else if text := http.StatusText(status); text != "" {
			message = text
		}
	}
	writeError(w, status, message)
}
