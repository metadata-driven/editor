# HTTP API

[MDD Editor](../README.md) serves its API and frontend from the same origin.

The server uses positive `int64` values for record and enum IDs. Zero
represents an unset reference. Keep ID strings intact to preserve precision
in JavaScript.

## Editor access

When an application implements [editor access](../README.md#experimental-editor-access), the server checks each path and operation independently. Inaccessible models, records, sets and fields are omitted. Unreadable paths return HTTP 404. A denied editor root returns HTTP 403. Read-only inputs cannot be changed through direct requests. A denied write returns HTTP 403. Permission checks run before applying the submitted changes.

Related sets inherit restrictions from the parent record, set attribute and target model. The set's metadata limit still counts hidden rows. A model reference requires read access to the referenced model and record. Lookups omit unreadable choices. If an existing selection contains an inaccessible record, the editor hides the whole field to avoid overwriting hidden links.

## Panels

A submodel's full path occupies one URL segment. For example, `/order.line/7/` addresses line 7 directly and `/order/3/lines/7/` also checks membership in order 3's related set. Use the full path in the `model` parameter when creating a submodel record.

`GET /api/panel?path=/user/3/orders/&limit=100` resolves a model, a record, or a set attribute. Its response contains the canonical `path`, `title`, `icon`, and panel `kind`, plus an `items` list and an `actions` list. Panels and items include `description` when it has a value. The root panel always includes `description`. It shows the configuration description and revision separated by an em dash, or just the revision if the description is empty. It includes `intro` when `editor.intro` is set to nonempty text.

Model and collection lists, including model lookups, default to 100 items per request. The server caps `limit` at 200. Pass the response's `nextCursor` string as `cursor` on the next request for the same list. The cursor resumes after the last item in query order. A full page may return a cursor even when the next page is empty. Record panels show ID first, followed by fields and related sets in metadata order.

Each entry in either list has a component `type` and an `attributes` object. Here is a row that links to an order.

```json
{
  "type": "row",
  "attributes": {
    "key": "201",
    "title": "Order@maya#201 128",
    "icon": "✅",
    "location": "/user/3/orders/201/"
  }
}
```

| Type | Behavior |
| --- | --- |
| `row` | Displays a list entry and opens its `location` |
| `field` | Displays a read-only value and optionally links to a reference's `location` |
| `input` | Displays or edits an attribute using its `input` description |
| `button` | Opens a `location` or runs a registered client `action` such as `refresh` or `copy-link` |

Record panels represent an attribute group as an item with `type: "group"`. Its `attributes` contain the group path as `key`, a `title`, an `icon`, an optional `description` and an ordered `items` array of inputs and related rows. Empty groups are omitted. Grouping leaves the field names and submission format unchanged.

The frontend uses the browser's history API for navigation. The frontend and panel API are served from the same origin, so record URLs and their API requests also work when the editor is hosted on its own domain.

## Creating records

When creation is allowed, the **Add** button stays at the bottom of a top-level collection, including an empty one. A related set can use arbitrary filters and limits, so only the model's main collection has a `createPath`.

Opening `/user/new/` loads `GET /api/panel?path=/user/new/`. The record panel includes `createModel` and omits the ID and related sets. Each input uses its attribute name from `attributes.key` until the record has an ID. The editor keeps edits and chosen files in the browser. Cancel closes the form without creating a record.

The new record panel starts with each attribute's `default_value`. On creation, an omitted field keeps its default. A nonempty default satisfies `required`. An explicit value, including `false` or an empty string, takes precedence and is validated as submitted.

For scalar `datetime` fields named `created` or `updated`, the editor displays the current server time in UTC when the value is empty. Both fields are read-only on new records. The editor omits read-only inputs from submissions. During creation the server ignores any supplied timestamps for these fields and lets MDD fill them at save time, even when a unique index makes them required.

`POST /api/records?model=user` accepts up to 32 MiB of `multipart/form-data`. Use the model name from the panel and one part per attribute name. Files, collections and references use the same encoding as updates.

```sh
curl 'http://127.0.0.1:8080/api/records?model=user' \
  -F 'login=maya' -F 'name=Maya Chen'
```

The server checks required fields and validates the submitted values and creation permissions in a writable execution. A validation failure returns HTTP 422 with `fields` keyed by attribute name. A successful creation returns HTTP 201 with a `Location` header and a body such as `{"id":"124","location":"/user/124/"}`. The editor refreshes the list and replaces the form URL with the saved record URL in browser history.

## Deleting records

Saved record panels include `canDelete: true` when deletion is allowed and the record is not predefined in metadata. The editor hides the delete button while the panel shows the save and discard buttons. After confirmation, the editor sends `DELETE /api/records?path=/user/3/` with the record panel's `path` and no body.

The server resolves the path in a writable execution. For a related record such as `/user/3/orders/201/`, it checks membership in the related set, including filters and limits. It calls `Object.Delete()` on the record itself. MDD leaves references to the deleted record unchanged.

Success returns HTTP 204 with no body. The editor closes the record and its child panels, refreshes the list and keeps drafts in panels that remain open. A collection or new record path returns HTTP 400, a missing record returns HTTP 404 and a predefined record returns HTTP 422. If deletion fails, the editor keeps the form and its drafts open.

## Editing attributes

Each record panel tracks its own changes. When a panel has edits, the checkmark in its bottom toolbar saves them and the cross discards them. Other open panels keep their drafts. Navigation that closes a panel with unsaved changes offers **Discard changes** and **Keep editing**. A reload or a jump to another site uses the browser's unsaved-changes warning.

Existing record inputs include an `attrUID`. The `readonly` flag applies to the ID, fields fixed by a predefined item's metadata and fields restricted by editor access. The editor requires input when an attribute declares `required: true` or belongs to a unique index and omits `required`. This includes each attribute in a compound unique index. Set `required: false` to allow empty input. Submitting an empty value for a required input produces a field error.

Existing records use the usual editing rules for both timestamps. MDD preserves an explicit change to `created` and refreshes `updated` before `OnCommit` unless metadata fixes its value.

String and JSON inputs are single-line by default. Set `multiline: true` on an attribute to render its input as a `textarea` that grows to nine lines and then scrolls.

An editable input can include `actions`, an ordered array of action names from the attribute's `btn` list or its type defaults. For example, `{"kind":"number","value":"42","unit":"kg","actions":["clear"]}` renders a number with its evaluated unit and a clear button. The unit is separate from the value, even for read-only inputs. Clients supply button icons, labels and behavior and ignore unsupported actions. Panel-level actions still use button elements.

By default, datetime and required reference inputs have `["pick"]`, optional references have `["clear","pick"]` and optional files have `["clear"]`. An explicit `btn` list replaces these defaults. Empty lists and read-only inputs omit `actions`.

- `pick` opens the date and time picker for `datetime` or the chooser for `reference`. Reference inputs include their `selected` choices and set `multiple` for collections. Clicking the field also opens the chooser. The leading icon links to the displayed record when available.
- `clear` clears the current draft value. It sets booleans to false, clears multiple selections with an empty array and removes files on save. After saving, MDD represents an unset numeric value as zero and an unset datetime as `1970-01-01T00:00` UTC.
- `pick-icon` enables symbol and color pickers for a scalar string. The symbol picker replaces the main icon name or Unicode emoji. The color picker edits the main `color` and `background-color` declarations, including solid colors written with `background`. Both preserve corner badges.

The optional `input.maxLength` limits the complete string in Unicode code points. The symbol picker filters out choices that would exceed this limit after preserving styles and badges. Color changes update the draft immediately. If a color would exceed the limit, the picker shows an error and keeps the last valid value.

### Binary values

For `binary` and `binary(n)`, the panel returns `input.kind` set to `binary` and a lowercase hexadecimal string in `input.value` when the value is nonempty. Read-only fields use the same format. The browser uses `input.attributePath` to remember the selected encoding for each model attribute. It converts Base64 and UTF-8 edits to hex before sending them. Text values in creation, update, and lookup requests use hex without a prefix. The editor accepts either letter case and ignores whitespace. For example, `00 FF 0a` represents three bytes and displays as `00ff0a`. An empty value clears an optional field.

For `binary[]`, `input.multiple` is true and `input.value` contains a JSON array of hex strings, such as `["00ff","0a"]`. Submit the same array format. The limit in `binary(n)[]` applies to each decoded element. Invalid hex, incomplete byte pairs, and values exceeding the byte limit produce a validation error.

Clients that previously sent Base64 text must switch to hex. Raw file uploads remain available for scalar binary fields. The storage format is unchanged.

### Reference choices

`POST /api/lookup?limit=100` accepts a JSON body for a new or existing record. Send the panel path, the reference attribute name and the changed non-file values as strings keyed by attribute name. Keep the same body when passing a `cursor` on subsequent pages.

```json
{"path":"/order/new/","attribute":"user","values":{"paid":"true"}}
```

The editor reconstructs the owner in a read-only context for each request. A lookup can use unsaved values even when required fields are still empty. Before the first save, `{{id}}` evaluates to `0`. A filter such as `where(user={{id}})` can therefore match records with an unset user reference.

The response contains an `items` list with string `id` values and display labels. For a model reference, MDD applies any configured `lookup` to the target set using the owning record as the template context. The response includes `nextCursor` when the model lookup may have more results. For an enum reference, the response includes every item in metadata declaration order in one request. The editor sends only the chosen ID, or a JSON array of IDs for a collection, when saving changes.

### Updating existing records

`POST /api/attributes?path=/user/3/` requires the panel path for each updated record. Repeat `path` once per record for a batch. Use the actual panel path, including the parent records and related sets. The server resolves each path, checks set membership and permissions, and matches attribute UIDs to the resulting records. Missing paths, duplicate records and mismatched UIDs return HTTP 400.

The request accepts a `multipart/form-data` body up to 32 MiB. Each part name is an attribute UID in the form `model_path-id-attribute`. A request can contain one part per attribute across any number of existing records. Send a file part for a `file` field. A scalar `binary` field accepts a hex text part or a raw file part. Use text parts for all other fields, including reference IDs and JSON arrays for collections. An empty text part clears a file or binary field. Fields omitted from the request keep their values.

```sh
curl 'http://127.0.0.1:8080/api/attributes?path=/user/3/&path=/user/3/orders/201/' \
  -F 'user-3-name=Maya Chen' \
  -F 'user-3-avatar=@avatar.png' \
  -F 'order-201-paid=true'
```

The server validates the parts before applying them through `Attribute.SetValue` in one MDD execution. A validation failure returns HTTP 422 with a `fields` object keyed by attribute UID. A successful response reports the number of updated attributes. MDD transaction rules apply across storage sources.
