// Command example runs MDD Editor with an in-memory address book.
package main

import (
	"context"
	_ "embed"
	"log"

	"github.com/metadata-driven/editor"
	"github.com/metadata-driven/mdd"
	"github.com/metadata-driven/mdd/meta"
)

type Context struct{ mdd.Context }

type Team struct{ mdd.Object }

//go:embed meta.yaml
var metadata []byte

func (ctx *Context) EditorAccess(name string) editor.Access {
	if name == "team" {
		return editor.Read | editor.Create | editor.Write
	}
	return editor.Full
}

func (t *Team) EditorAccess(name string) editor.Access {
	if name == "contacts" {
		return editor.Read
	}
	return editor.Full
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	cfg := meta.MustParseYAML(metadata)
	mdd.RegisterModel[Team](cfg, "team")
	app, err := mdd.NewApp[mdd.Application[Context]](cfg)
	if err != nil {
		return err
	}
	defer app.Close()

	if err := app.Execute(context.Background(), func(ctx *Context) {
		team := ctx.NewSet("teams").Add()
		team.Set("name", "Engineering")
		contact := ctx.NewSet("contacts").Add()
		contact.Set("name", "Maya Chen")
		contact.Set("team", team.ID())
	}); err != nil {
		return err
	}

	const addr = "127.0.0.1:8080"
	log.Print("Open http://" + addr)
	return editor.ListenAndServe(app, addr)
}
