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

Set `editor.auth` in the application's metadata to require a username and password for the editor and its API. The editor reads the setting from `meta.Config.Raw()` when the handler starts.

```yaml
editor:
  auth:
    - admin: 'basic:your-password'
```

Each entry maps one username to a `basic:` credential. Serve the editor over HTTPS when exposing it through a reverse proxy. `GET` and `HEAD` requests to `/robots.txt` are public. If `editor.auth` is omitted, the editor applies no authentication of its own.

Use `editor.Username(ctx)` in a context method or `editor.Username(u.Context())` on a generated model to read the username verified for this request. It returns an empty string when Basic authentication is disabled or the context is outside an authenticated editor request. The editor stores only the verified name in the request context. To read it without importing the editor package, use `username, ok := ctx.Value("editor.username").(string)`. Reserve this key for the editor so other middleware cannot supply a conflicting identity.

### Experimental editor access

Implement the optional `editor.EditorAccess` interface on the application context, a registered model type, or both. Each receiver without this method grants `editor.Full`. Only the editor calls this method. Other MDD code and storage operations are unaffected.

```go
func (ctx *Context) EditorAccess(name string) editor.Access {
    switch name {
    case "session":
        return editor.None
    case "user":
        return editor.Read | editor.Write | editor.Create
    }
    return editor.Full
}

func (u *User) EditorAccess(name string) editor.Access {
    switch name {
    case "":
        if !u.IsNew() && u.IsRootUser() {
            return editor.Read
        }
    case "token":
        return editor.None
    case "login":
        return editor.Read | editor.Create
    case "orders":
        return editor.Read
    }
    return editor.Full
}
```

| Receiver | Empty name | Nonempty name |
| --- | --- | --- |
| Application context | Entire editor | Model path, e.g. `"user"` or `"order.line"` |
| Record | Current record | Attribute or related set name, e.g. `"orders"` |

`editor.Access` is a `uint8` bit mask. Combine flags with `|`. The editor intersects masks with `&` along the entire panel path. A child cannot add a permission that its parent lacks. MDD's own restrictions still apply.

| Mask | Effect |
| --- | --- |
| `editor.None` | Hide this item and deny access. |
| `editor.Read` | Show the item. Required for every other operation. |
| `editor.Write` | Change existing values. |
| `editor.Create` | Create a record and supply initial values. |
| `editor.Delete` | Delete a saved record. |
| `editor.Full` | Grant all four flags. |

In this example, users can provide a login during creation. After saving, the login becomes read-only. The editor evaluates creation permissions on a new object with its defaults, before applying submitted values. Use `IsNew()` to distinguish it. The Add button is unavailable if a required field has no default and cannot be supplied. Keep the method free of side effects. It can run on each row, each attribute and each request.

A set restriction applies to that navigation path. In the [address book](example/main.go), contacts opened through a team are read-only. Opening the same contact directly allows editing. To restrict a record on every path, put the rule on the record itself or on its model in the context.

The editor checks panels, lookups and writes on the server. Application code still controls presentation strings, icons, units, custom `EditorElements` and error messages. Avoid including hidden values in them.

### Extend a panel

The application context and concrete record types can implement the optional `editor.EditorContext` interface by defining `EditorElements(subName string) js.Object` with `github.com/goldic/js`.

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

Each prefix in a URL has a panel. On desktop, the models panel starts at 13 rem and the other panels at 17 rem. The three rightmost panels stay open. Earlier panels show only icons. Hover briefly over one to expand it to its saved width. Moving keyboard focus into the panel expands it immediately.

Scroll vertically within a panel to browse its contents. When the panels no longer fit, scroll horizontally over any panel to move the entire row. On mobile the current panel fills the viewport, and **Back** opens its parent.

Drag a panel’s right edge to resize it, or focus the divider and use the left and right arrow keys. Double-click the divider or press Enter to restore the default. The browser remembers widths in `localStorage` by panel path, treating record IDs and `new` as the same placeholder. For example, `/user/1/` and `/user/2/` share a width, while `/user/` and `/user/1/orders/` each have their own.

Record forms place labels beside their inputs when the form is at least 26 rem wide. Narrower forms stack labels above inputs. Hints and validation errors stay below the corresponding input.

To delete a saved record, select the trash icon at the bottom of its panel and confirm **Delete**. The icon stays hidden while the panel has unsaved changes. The editor returns to the list after deletion. Deleting from a related list removes the record itself. New forms and records predefined in metadata have no delete button.

Declare a group inside a model's `attrs` to show its fields in a collapsible section. The [contact example](example/meta.yaml) uses `group: Timestamps` as the section heading. An optional `title` overrides that heading. Set `name` to keep the section’s saved state stable when reordering groups. Otherwise the parser assigns a name such as `group_1`. Groups start collapsed. The browser remembers each group's state across records of the same model. Validation errors reveal the affected groups without changing that preference.

Use the menu on a binary field to switch between **HEX**, **Base64**, and **UTF-8**. Each attribute remembers its display format in this browser. Changing the format preserves unsaved edits. If a value cannot be displayed as UTF-8 without loss, use HEX or Base64. Scalar fields also support uploading and downloading raw bytes. For collections, enter a JSON array of strings in the selected format. Only grant editor access to people who can view the full contents of these fields, including stored hashes.

The root panel shows the configuration title and icon. It appends the revision to the description, for example `Address book — 1.2.3`. If the description is empty, the panel shows just `1.2.3`. If `icon` is empty, the editor uses the project's initial in white on a background selected from a palette by the project title. The root icon also supplies the favicon. Model rows use `set_description` when provided.
The root panel lists only root models. Models open their records using the configured set. An omitted, empty, or null `set` uses the local model name.

For submodels, the editor uses the full model path in links, `EditorAccess` and `EditorElements` on the context. For example, `/order.line/` lists lines across all orders and `/order/3/lines/` lists the lines of order 3. On the record, the related set name remains `lines`.

On desktop, the workspace next to the root panel shows the project title. Set `editor.intro` in the application metadata to add an introduction below it.

```yaml
editor:
  intro: Manage countries and currencies.
```

### Input buttons

Set `btn` on an attribute to choose its extra buttons in display order. For example, any string field can offer the icon picker.

```yaml
attrs:
  - name: symbol
    btn: [pick-icon]

  - name: birthday
    type: datetime
    btn: [clear, pick]

  - name: weight
    type: number(8,2)
    unit: kg
    btn: [clear]
```

`pick` opens the date and time picker or the reference chooser, including enum and multiple selections. `clear` clears a nonempty field, switches a boolean off or marks a file for removal. The form still checks required values when saving. Read-only inputs keep their units and hide edit buttons.

Omit `btn` to use the defaults. Dates and references have `pick`. Optional references and files also allow `clear`. An explicit list replaces the defaults. Use `btn: []` to hide the extra buttons.

### Built-in icons

Add `btn: [pick-icon]` to each string attribute that stores an icon, including existing `icon`, `set_icon` and `to_icon` fields. You can type a value or select one from Lucide, Font Awesome Free or Emoji. Search emoji by name or keyword in English or Russian, or browse by category. Emoji use your system font.

Choosing a symbol replaces the main icon and keeps style declarations and corner badges. For example, choosing `table` for `database; background-color:white` gives `table; background-color:white`. Use **Save changes** to commit the edit. Close the picker with Escape or the close button to leave the field unchanged.

Use **Choose icon colors** next to the icon picker to set the **Icon** and **Background** colors independently. Pick a swatch, open the system color picker or type a CSS color such as `#2563eb`. **Reset** clears the selected color. Changes update the draft immediately. Select **OK** to close the palette. Emoji keep their system colors, so the picker opens on **Background** for emoji.

Open `/?icons` on your editor server to search the icon library. For the example application, open [the icon library](http://127.0.0.1:8080/?icons). Select an icon to copy its name. Names are case-sensitive.

| Library | Metadata example |
| --- | --- |
| Lucide | `icon: database` |
| Font Awesome Free Solid | `icon: fa-solid:database` |
| Font Awesome Free Regular | `icon: fa-regular:star` |
| Font Awesome Free Brands | `icon: fa-brands:github` |

The models list uses each model's `icon` unless you specify `set_icon`. You can use the same names in `to_icon`, groups and panel actions. Emoji and styled icons such as `icon: 'table; color:#2569bb'` also work.

The editor serves all icons locally. The build collects the complete Lucide and Font Awesome Free sets from the installed packages. Common icons load with the editor. The browser loads other icons in small groups as needed.

## Develop the frontend

The React source is in [src/](src/). After changing it, run the following commands from the repository root with Node.js 22.12+ and npm installed.

```sh
go generate .
go run ./example
```

`go generate .` runs `npm ci` and `npm run build`. The build generates the icon index and SVG data in `src/generated/` before Vite bundles the frontend. For subsequent edits, run `npm run build` and restart the Go application to embed the new files. Commit [dist/](dist/) with the source changes.

To develop against a local MDD runtime, include both modules in your Go workspace. Run `GOWORK=off go build ./...` to check the published dependencies.

## License

MDD Editor is licensed under the [MIT License](LICENSE). Bundled libraries and fonts retain their [respective licenses](dist/assets/licenses.txt).
