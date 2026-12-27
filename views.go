package editor

import (
	"encoding/hex"
	"encoding/json"
	"fmt"
	"hash/crc32"
	"log"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/metadata-driven/mdd"
	"github.com/metadata-driven/mdd/meta"
)

const (
	defaultPageLimit = 100
	maxPageLimit     = 200
)

type panelTarget struct {
	access  Access
	record  mdd.Object
	records *mdd.ObjectSet
	label   itemContent
	owner   any
	subName string
}

type pageRequest struct {
	limit  int
	cursor string
}

type panel struct {
	Path        string    `json:"path"`
	Title       string    `json:"title"`
	Description string    `json:"description,omitempty"`
	Intro       string    `json:"intro,omitempty"`
	Icon        string    `json:"icon"`
	Kind        string    `json:"kind"`
	Items       []element `json:"items"`
	Actions     []element `json:"actions"`
	NextCursor  string    `json:"nextCursor,omitempty"`
	CreatePath  string    `json:"createPath,omitempty"`
	CreateModel string    `json:"createModel,omitempty"`
	CanDelete   bool      `json:"canDelete,omitempty"`
}

type element struct {
	Type       string     `json:"type"`
	Attributes attributes `json:"attributes"`
}

type listItem struct {
	ID string `json:"id"`
	itemContent
}

type itemContent struct {
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	Icon        string `json:"icon,omitempty"`
	Location    string `json:"location,omitempty"`
}

type attributes struct {
	Key string `json:"key"`
	itemContent
	Value  string     `json:"value,omitempty"`
	Action string     `json:"action,omitempty"`
	Tone   string     `json:"tone,omitempty"`
	Input  *editInput `json:"input,omitempty"`
	Items  []element  `json:"items,omitempty"`
}

func panelPath(address string) (string, []string) {
	cleaned := path.Clean(address)
	if !strings.HasPrefix(address, "/") || (address != cleaned && (cleaned == "/" || address != cleaned+"/")) ||
		strings.ContainsAny(address, "\\?#") || len(address) > 2048 {
		return "", nil
	}
	parts := []string{}
	if cleaned != "/" {
		parts = strings.Split(strings.TrimPrefix(cleaned, "/"), "/")
		address = cleaned + "/"
	}

	return address, parts
}

func (n navigator) servePanel(w http.ResponseWriter, r *http.Request) {
	params := r.URL.Query()
	address := params.Get("path")
	if address == "" {
		address = "/"
	}
	address, parts := panelPath(address)
	if address == "" {
		writeError(w, http.StatusBadRequest, "Invalid panel path.")
		return
	}

	page, err := readPageRequest(params)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}

	var result *panel
	if err := n.executeReadOnly(r.Context(), func(ctx dataContext) {
		result = resolve(ctx, address, parts, page)
	}); err != nil {
		log.Printf("Read panel %q: %v", address, err)
		writeExecutionError(w, err, "The panel could not be loaded.")
		return
	}
	if result == nil {
		writeError(w, http.StatusNotFound, "This path does not point to an available record or collection.")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func readPageRequest(params url.Values) (pageRequest, error) {
	page := pageRequest{limit: defaultPageLimit}
	if raw := params.Get("limit"); raw != "" {
		limit, err := strconv.ParseUint(raw, 10, 64)
		if err != nil || limit == 0 {
			return pageRequest{}, fmt.Errorf("Limit must be a positive integer.")
		}
		page.limit = int(min(limit, maxPageLimit))
	}
	if cursor := params.Get("cursor"); cursor != "0" {
		page.cursor = cursor
	}
	return page, nil
}

func resolve(ctx dataContext, address string, parts []string, page pageRequest) *panel {
	config := ctx.Meta()
	if len(parts) == 0 {
		if !accessFor(ctx, "").allows(Read) {
			denyAccess()
		}
		description := config.Revision().String()
		if text := strings.TrimSpace(config.Description()); text != "" {
			description = text + " — " + description
		}
		result := newPanel(address, config.Title(), description, projectIcon(config), "models")
		result.Intro = strings.TrimSpace(config.Raw().GetObj("editor").GetStr("intro"))
		var visible []meta.Model
		for _, model := range config.Models() {
			if accessFor(ctx, model.Name()).allows(Read) {
				visible = append(visible, model)
			}
		}
		models, next := slicePage(visible, page, meta.Model.Name)
		result.NextCursor = next
		for _, model := range models {
			row := collectionLabel(model)
			row.Location = "/" + model.Name() + "/"
			row.Description = model.Raw().GetStr("set_description")
			result.Items = append(result.Items, element{"row", attributes{Key: model.Name(), itemContent: row}})
		}
		result.addElements(ctx, "", page.cursor == "")
		return result
	}

	target := resolveTarget(ctx, parts)
	if target == nil {
		return nil
	}
	if target.record != nil {
		result := recordPanel(ctx, address, target)
		if result.CreateModel == "" {
			result.addElements(target.record, "", true)
		}
		return result
	}

	label := target.label
	result := newPanel(address, label.Title, label.Description, label.Icon, "collection")
	if len(parts) == 1 && target.newRecord(ctx) != nil {
		result.CreatePath = address + "new/"
	}
	result.Items, result.NextCursor = recordPage(target.records, page, func(record mdd.Object) element {
		item := recordItem(record)
		item.Location = address + item.ID + "/"
		item.Icon = firstText(item.Icon, "layers")
		return element{"row", attributes{Key: item.ID, itemContent: item.itemContent}}
	})
	result.addElements(target.owner, target.subName, page.cursor == "")
	return result
}

func editorModel(ctx dataContext, name string) meta.Model {
	model := ctx.Meta().Model(name)
	if model == nil || model.Name() != name || model.Source() == nil {
		return nil
	}
	return model
}

func creationField(attr meta.Attribute) bool {
	return attr.Name() != "id" && !attr.Type().Set
}

func automaticTimestamp(attr meta.Attribute) bool {
	return attr.IsCreated() || attr.IsUpdated()
}

// Check the same defaults for the Add button, the form and the actual creation.
func (t *panelTarget) newRecord(ctx dataContext) *panelTarget {
	if !t.access.allows(Read | Create) {
		return nil
	}
	record := t.records.Add()
	target := &panelTarget{record: record, access: t.access & accessFor(record, "")}
	if !target.access.allows(Read | Create) {
		return nil
	}
	for _, field := range record.Attrs() {
		attr := field.Meta()
		if creationField(attr) && attr.Required() && !automaticTimestamp(attr) &&
			emptyInputValue(attr.Type(), attr.DefaultValue()) && !target.canEdit(ctx, field) {
			return nil
		}
	}
	return target
}

// Resolve the same owner, permissions and collection membership for all editor endpoints.
func resolveTarget(ctx dataContext, parts []string) *panelTarget {
	if len(parts) == 0 {
		return nil
	}
	model := editorModel(ctx, parts[0])
	if model == nil {
		return nil
	}
	access := modelAccess(ctx, model)
	if !access.allows(Read) {
		return nil
	}
	label := collectionLabel(model)
	records := ctx.NewSet(model.SetName())
	var owner any = ctx
	subName := model.Name()

	for index := 1; ; index += 2 {
		if index == len(parts) {
			return &panelTarget{access: access, records: records, label: label, owner: owner, subName: subName}
		}
		if index == 1 && len(parts) == 2 && parts[index] == "new" {
			target := panelTarget{access: access, records: records}
			return target.newRecord(ctx)
		}

		id, err := strconv.ParseInt(parts[index], 10, 64)
		if err != nil || id <= 0 || parts[index] != strconv.FormatInt(id, 10) {
			return nil
		}
		var record mdd.Object
		if index == 1 {
			record = records.Get(id)
			if record.Deleted() {
				return nil
			}
		} else if records.Limit() == 0 {
			record = records.Filter("id", id).First()
		} else {
			// A related record must be a member of the full metadata query, including its limit.
			for entry := range records.All() {
				if entry.ID() == id {
					record = entry
					break
				}
			}
		}
		if record == nil {
			return nil
		}
		access &= accessFor(record, "")
		if !access.allows(Read) {
			return nil
		}
		target := &panelTarget{access: access, record: record}
		if index+1 == len(parts) {
			return target
		}

		field := record.Attr(parts[index+1])
		if field == nil {
			return nil
		}
		attr := field.Meta()
		if setTarget(attr) == nil {
			return nil
		}
		access = target.fieldAccess(ctx, field)
		if !access.allows(Read) {
			return nil
		}
		records = field.ObjectSet()
		owner, subName = record, attr.Name()
		label = itemContent{
			Title:       attr.Title(),
			Description: attr.Description(),
			Icon:        firstText(attr.Icon(), collectionLabel(records.Model()).Icon),
		}
	}
}

func (p *panel) addElements(owner any, subName string, includeItems bool) {
	provider, ok := owner.(EditorContext)
	if !ok {
		return
	}
	raw := provider.EditorElements(subName)
	if len(raw) == 0 {
		return
	}
	var extra struct {
		Items   []element    `json:"items"`
		Actions []attributes `json:"actions"`
	}
	data, err := json.Marshal(raw)
	if err == nil {
		err = json.Unmarshal(data, &extra)
	}
	if err != nil {
		log.Printf("Read EditorElements for %q: %v", p.Path, err)
		return
	}
	if includeItems {
		for i, item := range extra.Items {
			if item.Type == "row" || item.Type == "field" {
				item.Attributes.Key = "custom-item-" + strconv.Itoa(i)
				p.Items = append(p.Items, item)
			}
		}
	}
	for i, action := range extra.Actions {
		if action.Location == "" && action.Action == "" {
			continue
		}
		action.Key = "custom-action-" + strconv.Itoa(i)
		action.Title = firstText(action.Title, action.Action, action.Location)
		p.Actions = append(p.Actions, element{"button", action})
	}
}

func recordPage[T any](set *mdd.ObjectSet, page pageRequest, item func(mdd.Object) T) ([]T, string) {
	remaining := set.Limit()
	if page.cursor != "" {
		rawID, rawRemaining, bounded := strings.Cut(page.cursor, ":")
		id, err := strconv.ParseInt(rawID, 10, 64)
		if err != nil || id <= 0 || bounded != (remaining > 0) {
			panic(mdd.NewHTTPError(http.StatusBadRequest, "Invalid record cursor."))
		}
		set.SetCursor(id)
		if bounded {
			count, err := strconv.ParseInt(rawRemaining, 10, 64)
			if err != nil || count <= 0 || count > remaining {
				panic(mdd.NewHTTPError(http.StatusBadRequest, "Invalid record cursor."))
			}
			remaining = count
		}
	}
	items := make([]T, 0, page.limit)
	// Advance past hidden rows without exposing their IDs in the cursor.
	// The query limit counts all rows, including hidden ones.
	for {
		limit := int64(page.limit)
		if remaining > 0 {
			limit = min(limit, remaining)
		}
		var scanned, lastID int64
		for record := range set.SetLimit(limit).All() {
			scanned++
			lastID = record.ID()
			if !accessFor(record, "").allows(Read) {
				continue
			}
			items = append(items, item(record))
			if len(items) == page.limit {
				if remaining == 0 {
					return items, strconv.FormatInt(lastID, 10)
				}
				if scanned == remaining {
					return items, ""
				}
				return items, fmt.Sprintf("%d:%d", lastID, remaining-scanned)
			}
		}
		if scanned < limit || scanned == remaining {
			return items, ""
		}
		if remaining > 0 {
			remaining -= scanned
		}
		set.SetCursor(lastID)
	}
}

func slicePage[T any](items []T, page pageRequest, key func(T) string) ([]T, string) {
	if page.cursor != "" {
		index := slices.IndexFunc(items, func(item T) bool { return key(item) == page.cursor })
		if index < 0 {
			panic(mdd.NewHTTPError(http.StatusBadRequest, "Invalid list cursor."))
		}
		items = items[index+1:]
	}
	if len(items) <= page.limit {
		return items, ""
	}
	return items[:page.limit], key(items[page.limit-1])
}

func recordPanel(ctx dataContext, address string, target *panelTarget) *panel {
	record := target.record
	var result *panel
	isNew := record.IsNew()
	if isNew {
		model := record.Meta()
		result = newPanel(address, "New "+model.Title(), "", firstText(model.Icon(), "layers"), "record")
		result.CreateModel = model.Name()
	} else {
		label := recordItem(record)
		result = newPanel(address, label.Title, label.Description, firstText(label.Icon, "layers"), "record")
		result.CanDelete = target.access.allows(Delete) && !record.IsPredefined()
	}
	now := time.Now()
	for _, field := range record.Attrs() {
		attr := field.Meta()
		info := attr.Type()
		if isNew && !creationField(attr) {
			continue
		}
		access := target.fieldAccess(ctx, field)
		if !access.allows(Read) {
			continue
		}
		if info.Set {
			if info.Model == nil {
				continue
			}
			result.Items = append(result.Items, element{"row", attributes{
				Key: attr.Name(),
				itemContent: itemContent{
					Title:       attr.Title(),
					Description: attr.Description(),
					Icon:        firstText(attr.Icon(), collectionLabel(info.Model).Icon),
					Location:    address + attr.Name() + "/",
				},
			}})
			continue
		}
		value := attributes{Key: attr.Name(), itemContent: itemContent{Title: attr.Title(), Description: attr.Description()}}
		data := panelFieldValue(record, field)
		automatic := automaticTimestamp(attr)
		if automatic && emptyInputValue(info, data) {
			// Preview the time without changing the object or its eventual write time.
			data = now
		}
		var selected []listItem
		if info.IsRef() {
			selected = referenceSelection(ctx, info, data)
			titles := make([]string, 0, len(selected))
			for _, item := range selected {
				titles = append(titles, item.Title)
			}
			value.Value = strings.Join(titles, ", ")
			if !info.Collection && len(selected) != 0 {
				value.Location = selected[0].Location
				if info.IsEnum() {
					value.Tone = "neutral"
				}
			}
		} else {
			value.Value, value.Tone = displayValue(info, data)
		}
		value.Input = inputFor(field, data, selected, !access.canEdit(field, isNew))
		item := element{"input", value}
		if attr.Name() == "id" {
			result.Items = slices.Insert(result.Items, 0, item)
		} else {
			result.Items = append(result.Items, item)
		}
	}
	result.Items = groupAttributes(result.Items, record.Meta().Groups())
	return result
}

func groupAttributes(items []element, groups []meta.Group) []element {
	if len(groups) == 0 {
		return items
	}
	byName := make(map[string]meta.Group)
	for _, group := range groups {
		for _, attr := range group.Attrs() {
			byName[attr.Name()] = group
		}
	}
	result := make([]element, 0, len(items))
	for _, item := range items {
		group := byName[item.Attributes.Key]
		if group == nil {
			result = append(result, item)
			continue
		}
		// Group members are contiguous in metadata declaration order.
		if len(result) == 0 || result[len(result)-1].Attributes.Key != group.Path() {
			result = append(result, element{"group", attributes{
				Key: group.Path(),
				itemContent: itemContent{
					Title:       firstText(group.Title(), group.Name()),
					Description: group.Description(),
					Icon:        firstText(group.Icon(), "list"),
				},
			}})
		}
		section := &result[len(result)-1].Attributes
		section.Items = append(section.Items, item)
	}
	return result
}

func panelFieldValue(record mdd.Object, field *mdd.Attribute) any {
	attr := field.Meta()
	info := attr.Type()
	if info.PrimitiveTypeName() != meta.TypeBinary {
		return field.Value()
	}
	if !info.Collection {
		return hex.EncodeToString(mdd.Attr[[]byte](record, attr.Name()))
	}

	// Read typed bytes so the storage encoding never reaches the editor.
	items := mdd.Attr[[][]byte](record, attr.Name())
	if items == nil {
		return nil
	}
	values := make([]any, len(items))
	for i, item := range items {
		if item != nil {
			values[i] = hex.EncodeToString(item)
		}
	}
	return values
}

func setTarget(attr meta.Attribute) meta.Model {
	if attr == nil {
		return nil
	}
	info := attr.Type()
	if info.Set {
		return info.Model
	}
	return nil
}

func displayValue(info meta.TypeInfo, data any) (value, tone string) {
	if data == nil {
		return "", ""
	}
	if list, ok := data.([]any); ok && info.Collection {
		info.Collection = false
		values := make([]string, 0, len(list))
		for _, item := range list {
			if value, _ := displayValue(info, item); value != "" {
				values = append(values, value)
			}
		}
		return strings.Join(values, ", "), ""
	}
	switch value := data.(type) {
	case bool:
		if value {
			return "Yes", "positive"
		}
		return "No", "neutral"
	case time.Time:
		if value.IsZero() {
			return "", ""
		}
		return value.UTC().Format("02 Jan 2006, 15:04 UTC"), ""
	case mdd.File:
		return "File", ""
	case []byte:
		if len(value) == 0 {
			return "", ""
		}
		return fmt.Sprintf("%d bytes", len(value)), ""
	}
	if info.PrimitiveTypeName() == meta.TypeNumber {
		return formatDecimal(data, info.Scale), ""
	}
	return fmt.Sprint(data), ""
}

func formatDecimal(value any, scale int) string {
	text := fmt.Sprint(value)
	whole, fraction, _ := strings.Cut(text, ".")
	if scale > len(fraction) {
		return whole + "." + fraction + strings.Repeat("0", scale-len(fraction))
	}
	return text
}

func newPanel(address, title, description, icon, kind string) *panel {
	return &panel{
		Path: address, Title: title, Description: description, Icon: icon, Kind: kind,
		Items: []element{}, Actions: []element{},
	}
}

func projectIcon(config meta.Config) string {
	if icon := config.Icon(); strings.TrimSpace(icon) != "" {
		return icon
	}
	title := firstText(strings.TrimSpace(config.Title()), strings.TrimSpace(config.Name()))
	initial := 'M'
	for _, letter := range title {
		if unicode.IsLetter(letter) {
			initial = unicode.ToUpper(letter)
			break
		}
	}
	backgrounds := [...]string{"#995f00", "#2569bb", "#784eae", "#087b68", "#a14578", "#b54d26", "#467835", "#526c8c"}
	background := backgrounds[crc32.ChecksumIEEE([]byte(title))%uint32(len(backgrounds))]
	return fmt.Sprintf("%c; background:%s; color:#fff", initial, background)
}

func collectionLabel(model meta.Model) itemContent {
	raw := model.Raw()
	description, _ := raw["set_description"].(string)
	icon, _ := raw["set_icon"].(string)
	return itemContent{
		Title:       model.SetTitle(),
		Description: description,
		Icon:        firstText(icon, model.Icon(), "layers"),
	}
}

func recordItem(record mdd.Object) listItem {
	id := strconv.FormatInt(record.ID(), 10)
	model := record.Meta()
	return listItem{
		ID: id,
		itemContent: itemContent{
			Title:       firstText(record.String(), record.UID()),
			Description: record.Description(),
			Icon:        firstText(record.Icon(), model.Icon()),
			Location:    "/" + model.Name() + "/" + id + "/",
		},
	}
}

func firstText(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
