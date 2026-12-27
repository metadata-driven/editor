# MDD Editor

[![Go Reference](https://pkg.go.dev/badge/github.com/metadata-driven/editor.svg)](https://pkg.go.dev/github.com/metadata-driven/editor)

MDD Editor is a web interface for [MDD for Go](https://github.com/metadata-driven/mdd) applications. It builds lists, forms, and reference pickers from your [metadata](https://github.com/metadata-driven/spec). You can browse related records side by side, share links to individual records, and create, edit or delete records using your application's validation and transaction logic.

The Go module includes the compiled frontend. Go 1.26 or newer is all you need to run it.

## Try the editor

```sh
go run github.com/metadata-driven/editor/example@latest
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080) and select **Contacts**. Add a contact, choose a team, and save. The [example](example/) stores its address book in memory and resets when you stop the server.

## Connect an application

```sh
go get github.com/metadata-driven/editor
```

Import `github.com/metadata-driven/editor` and pass your initialized MDD application to the editor.

```go
if err := editor.ListenAndServe(app, "127.0.0.1:8080"); err != nil {
    log.Fatal(err)
}
```

**By default, anyone who can reach the editor can edit and delete records.** Keep it on a trusted interface or configure authentication and HTTPS before exposing it to other users.

To use your own HTTP server, mount the handler at the origin root.

```go
handler, err := editor.NewHandler(app)
if err != nil {
    return err
}
mux.Handle("/", handler)
```

An application that embeds `mdd.Application[Context]` provides both required methods. The editor uses `ExecuteReadOnly` for metadata, panels, and lookups. It calls `Execute` to save changes. See the [HTTP API](docs/api.md) for request formats, pagination, and validation errors.

### Experimental HTTP Basic authentication

Set `webeditor.auth` in the application's metadata to require a username and password for the editor and its API. The editor reads the setting from `meta.Config.Raw()` when the handler starts.

```yaml
webeditor:
  auth:
    - admin: 'basic:your-password'
```

Each entry maps one username to a `basic:` credential. Serve the editor over HTTPS when exposing it through a reverse proxy. `GET` and `HEAD` requests to `/robots.txt` are public. If `webeditor.auth` is omitted, the editor applies no authentication of its own.

### Extend a panel

The application context and concrete record types can implement the optional `editor.WebEditorContext` interface by defining `WebEditorElements(subName string) js.Object` with `github.com/goldic/js`.

| Panel path | Receiver | `subName` |
| --- | --- | --- |
| `/` | Application context | `""` |
| `/user/` | Application context | `"user"` |
| `/user/1/` | User 1 | `""` |
| `/user/1/orders/` | User 1 | `"orders"` |
| `/user/1/orders/456/` | Order 456 | `""` |

Return `nil` for a panel that needs no additions, or return an object with actions and items.

```json
{
  "actions": [{"title": "Open order", "icon": "receipt", "location": "/user/1/orders/456/"}],
  "items": [{"type": "field", "attributes": {"title": "Source", "value": "Example"}}]
}
```

Each `actions` entry becomes a toolbar button. Use `location` for internal navigation or `action` for `refresh` and `copy-link`. Other named actions appear disabled unless they have a `location`. Optional `items` entries use the [`row` or `field` component format](docs/api.md#panels). The editor appends them to the panel body on the first page and generates keys for the added items and buttons.

## Navigate an application

Each prefix in a URL has a panel. On desktop, the models panel starts at 13 rem and the other panels at 17 rem. Scroll vertically within a panel to browse its contents. When the panels no longer fit, scroll horizontally over any panel to move the entire row. On mobile the current panel fills the viewport, and **Back** opens its parent.

Drag a panel’s right edge to resize it, or focus the divider and use the left and right arrow keys. Double-click the divider or press Enter to restore the default. The browser remembers widths in `localStorage` by panel path, treating record IDs and `new` as the same placeholder. For example, `/user/1/` and `/user/2/` share a width, while `/user/` and `/user/1/orders/` each have their own.

Record forms place labels beside their inputs when the form is at least 26 rem wide. Narrower forms stack labels above inputs. Hints and validation errors stay below the corresponding input.

To delete a saved record, select the trash icon at the bottom of its panel and confirm **Delete**. The icon stays hidden while the panel has unsaved changes. The editor returns to the list after deletion. Deleting from a related list removes the record itself. New forms and records predefined in metadata have no delete button.

Declare a group inside a model's `attrs` to show its fields in a collapsible section. See [the contact example](example/meta.yaml) for `group`, `title`, `icon`, `description` and nested `attrs`. Groups start collapsed. The browser remembers each group's state across records of the same model. Validation errors reveal the affected groups without changing that preference.

Use the menu on a binary field to switch between **HEX**, **Base64**, and **UTF-8**. Each attribute remembers its display format in this browser. Changing the format preserves unsaved edits. If a value cannot be displayed as UTF-8 without loss, use HEX or Base64. Scalar fields also support uploading and downloading raw bytes. For collections, enter a JSON array of strings in the selected format. Only grant editor access to people who can view the full contents of these fields, including stored hashes.

The root panel shows the configuration title and icon. It appends the revision to the description, for example `Address book — 1.2.3`. If the description is empty, the panel shows just `1.2.3`. If `icon` is empty, the editor uses the project's initial in white on a background selected from a palette by the project title. The root icon also supplies the favicon. Model rows use `set_description` when provided.
Models open their records using the configured set. An omitted, empty, or null `set` uses the model name.

On desktop, the workspace next to the root panel shows the project title. Set `webeditor.intro` in the application metadata to add an introduction below it.

```yaml
webeditor:
  intro: Manage countries and currencies.
```

## Develop the frontend

The React source is in [src/](src/). After changing it, run the following commands from the repository root with Node.js 22.12+ and npm installed.

```sh
go generate .
go run ./example
```

`go generate .` runs `npm ci` and `npm run build`. For subsequent edits, run `npm run build` and restart the Go application to embed the new files. Commit [dist/](dist/) with the source changes.

To develop against a local MDD runtime, include both modules in your Go workspace. Run `GOWORK=off go build ./...` to check the published dependencies.

## License

MDD Editor is licensed under the [MIT License](LICENSE). Bundled libraries and fonts retain their [respective licenses](dist/assets/licenses.txt).
