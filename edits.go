package editor

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"mime/multipart"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/goldic/js"
	"github.com/metadata-driven/mdd"
	"github.com/metadata-driven/mdd/driver"
	"github.com/metadata-driven/mdd/meta"
)

const maxEditBody = 32 << 20

var textLineEndings = strings.NewReplacer("\r\n", "\n", "\r", "\n")

type pendingEdit struct {
	key   string
	field *mdd.Attribute
	value any
}

type editInput struct {
	AttributePath string        `json:"attributePath,omitempty"`
	UID           string        `json:"attrUID,omitempty"`
	Kind          string        `json:"kind"`
	Value         string        `json:"value,omitempty"`
	ReadOnly      bool          `json:"readonly,omitempty"`
	Required      bool          `json:"required,omitempty"`
	Multiple      bool          `json:"multiple,omitempty"`
	Multiline     bool          `json:"multiline,omitempty"`
	Selected      []listItem    `json:"selected,omitempty"`
	Actions       []inputAction `json:"actions,omitempty"`
}

type inputAction struct {
	Action    string `json:"action,omitempty"`
	Label     string `json:"label,omitempty"`
	Icon      string `json:"icon,omitempty"`
	Title     string `json:"title,omitempty"`
	MaxLength int    `json:"maxLength,omitempty"`
}

func inputFor(field *mdd.Attribute, data any, selected []listItem, readOnly bool) *editInput {
	attr := field.Meta()
	info := attr.Type()
	input := &editInput{
		UID: field.UID(), Kind: info.PrimitiveTypeName(), ReadOnly: readOnly, Required: !readOnly && attr.Required(),
		Multiline: attr.Multiline(),
	}
	if input.Kind == meta.TypeBinary {
		input.AttributePath = attr.Path()
	}
	if unit := field.Unit(); unit != "" {
		input.Actions = append(input.Actions, inputAction{Label: unit})
	}
	if info.IsRef() {
		input.Kind = "reference"
		input.Multiple = info.Collection
		input.Selected = selected
		if !input.ReadOnly {
			if !input.Required {
				input.Actions = append(input.Actions, inputAction{Action: "clear-reference", Icon: "x", Title: "Clear value"})
			}
			input.Actions = append(input.Actions, inputAction{Action: "pick-reference", Icon: "chevron-down", Title: "Choose a value"})
		}
		if input.Multiple {
			ids := make([]string, 0, len(selected))
			for _, item := range selected {
				ids = append(ids, item.ID)
			}
			encoded, _ := json.Marshal(ids)
			input.Value = string(encoded)
		} else if len(selected) != 0 {
			input.Value = selected[0].ID
		}
		return input
	}
	if info.Collection || input.Kind == meta.TypeJSON {
		if input.Kind == meta.TypeBinary {
			input.Multiple = true
		} else {
			input.Kind = "json"
		}
		if data != nil && !(info.PrimitiveTypeName() == meta.TypeJSON && data == "") {
			if encoded, err := json.Marshal(data); err == nil {
				input.Value = string(encoded)
			}
		}
		return input
	}
	switch input.Kind {
	case meta.TypeFile:
		return input
	case meta.TypeBinary:
		input.Value = data.(string)
	case meta.TypeDatetime:
		if !input.ReadOnly {
			input.Actions = append(input.Actions, inputAction{
				Action: "pick-date", Icon: "calendar", Title: "Choose date and time",
			})
		}
		if value, ok := data.(time.Time); ok && !value.IsZero() {
			// Match the datetime-local control's normalization of zero seconds.
			input.Value = strings.TrimSuffix(value.UTC().Format("2006-01-02T15:04:05"), ":00")
		}
	case meta.TypeString:
		if !input.ReadOnly && (attr.Name() == "icon" || attr.Name() == "set_icon" || attr.Name() == "to_icon") {
			input.Actions = append(input.Actions, inputAction{
				Action: "pick-icon", Icon: "shapes", Title: "Choose an icon", MaxLength: info.Length,
			})
		}
		if data != nil {
			input.Value = textLineEndings.Replace(fmt.Sprint(data))
			if !input.Multiline {
				input.Value = strings.ReplaceAll(input.Value, "\n", " ")
			}
		}
	default:
		if data != nil {
			input.Value = fmt.Sprint(data)
		}
	}
	return input
}

func emptyInputValue(info meta.TypeInfo, value any) bool {
	switch value := value.(type) {
	case nil:
		return true
	case string:
		if info.IsFile() || info.PrimitiveTypeName() == meta.TypeBinary {
			return value == ""
		}
		return strings.TrimSpace(value) == ""
	case int:
		return value == 0 && info.StorageType() == meta.TypeID
	case int64:
		return value == 0 && info.StorageType() == meta.TypeID
	case time.Time:
		return value.IsZero()
	case []byte:
		return len(value) == 0
	case map[string]any:
		return len(value) == 0
	case js.Object:
		return len(value) == 0
	case []any:
		if info.IsRef() {
			info.Collection = false
			return !slices.ContainsFunc(value, func(item any) bool {
				return !emptyInputValue(info, item)
			})
		}
		return len(value) == 0
	default:
		return false
	}
}

func (n navigator) createRecord(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("model")
	if name == "" {
		writeError(w, http.StatusBadRequest, "Provide a model name.")
		return
	}
	n.saveForm(w, r, name)
}

func (n navigator) deleteRecord(w http.ResponseWriter, r *http.Request) {
	address, parts := panelPath(r.URL.Query().Get("path"))
	if len(parts) == 0 || len(parts)%2 != 0 || parts[len(parts)-1] == "new" {
		writeError(w, http.StatusBadRequest, "Provide an existing record path.")
		return
	}
	if err := n.execute(r.Context(), func(ctx dataContext) {
		target := resolveTarget(ctx, parts)
		if target == nil || target.record == nil {
			panic(mdd.NewNotFoundError("This record is not available."))
		}
		if !target.access.allows(Delete) {
			denyAccess()
		}
		target.record.Delete()
	}); err != nil {
		log.Printf("Delete record %q: %v", address, err)
		writeExecutionError(w, err, "The record could not be deleted.")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (n navigator) saveAttributes(w http.ResponseWriter, r *http.Request) {
	n.saveForm(w, r, "")
}

func (n navigator) saveForm(w http.ResponseWriter, r *http.Request, createModel string) {
	mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || mediaType != "multipart/form-data" {
		writeError(w, http.StatusUnsupportedMediaType, "Send edits as multipart/form-data.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxEditBody)
	if err := r.ParseMultipartForm(2 << 20); err != nil {
		var sizeError *http.MaxBytesError
		if errors.As(err, &sizeError) || errors.Is(err, multipart.ErrMessageTooLarge) {
			writeError(w, http.StatusRequestEntityTooLarge, "The form is too large.")
		} else {
			writeError(w, http.StatusBadRequest, "The multipart form could not be read.")
		}
		return
	}
	form := r.MultipartForm
	defer form.RemoveAll()

	keys := make([]string, 0, len(form.File)+len(form.Value))
	for key := range form.Value {
		keys = append(keys, key)
	}
	for key := range form.File {
		if _, exists := form.Value[key]; !exists {
			keys = append(keys, key)
		}
	}
	if len(keys) == 0 && createModel == "" {
		writeError(w, http.StatusBadRequest, "The form contains no changes.")
		return
	}
	slices.Sort(keys)

	fields := make(map[string]string)
	edits := make([]pendingEdit, 0, len(keys))
	defer func() {
		for _, edit := range edits {
			if file, ok := edit.value.(mdd.File); ok {
				_ = file.Close()
			}
		}
	}()

	var id string
	invalidForm := mdd.NewHTTPError(http.StatusUnprocessableEntity, "Correct the highlighted fields and try again.")
	err = n.execute(r.Context(), func(ctx dataContext) {
		var collection *panelTarget
		var targets map[string]*panelTarget
		var attrs map[string]meta.Attribute
		if createModel != "" {
			collection = resolveTarget(ctx, []string{createModel})
			if collection == nil {
				panic(mdd.NewNotFoundError("This model is not available."))
			}
			if !collection.access.allows(Create) {
				denyAccess()
			}
			attrs = make(map[string]meta.Attribute)
			for _, attr := range collection.records.Model().Attrs() {
				name := attr.Name()
				if !creationField(attr) {
					continue
				}
				attrs[name] = attr
				if attr.Required() && !automaticTimestamp(attr) && len(form.Value[name])+len(form.File[name]) == 0 &&
					emptyInputValue(attr.Type(), attr.DefaultValue()) {
					fields[name] = "This field is required."
				}
			}
		} else {
			targets = updateTargets(ctx, r.URL.Query()["path"])
		}
		for _, key := range keys {
			var field *mdd.Attribute
			var attr meta.Attribute
			if collection != nil {
				attr = attrs[key]
				if attr == nil {
					fields[key] = "This attribute cannot be set on a new record."
					continue
				}
				if automaticTimestamp(attr) {
					continue
				}
			} else {
				index := strings.LastIndexByte(key, '-')
				if index <= 0 || targets[key[:index]] == nil {
					panic(mdd.NewHTTPError(http.StatusBadRequest, "Attribute UID does not match a record path."))
				}
				target := targets[key[:index]]
				field = target.record.Attr(key[index+1:])
				if field == nil || field.UID() != key {
					fields[key] = "This attribute or record does not exist."
					continue
				}
				if !field.Writable() {
					fields[key] = "This attribute is read-only."
					continue
				}
				if !target.fieldAccess(ctx, field).allows(Read | Write) {
					denyAccess()
				}
				attr = field.Meta()
			}
			values, files := form.Value[key], form.File[key]
			if len(values)+len(files) != 1 {
				fields[key] = "Send exactly one value for this attribute."
				continue
			}
			var value any
			var err error
			info := attr.Type()
			if len(files) != 0 {
				value, err = parseUpload(info, files[0])
			} else {
				value, err = parseEditValue(ctx, info, values[0])
			}
			if err != nil {
				fields[key] = err.Error()
				continue
			}
			emptyFile := len(files) != 0 && info.IsFile() && files[0].Size == 0
			if attr.Required() && (emptyFile || emptyInputValue(info, value)) {
				fields[key] = "This field is required."
				continue
			}
			edits = append(edits, pendingEdit{key, field, value})
		}
		var created *panelTarget
		if collection != nil {
			// Resolve references before Add: a database read can flush a pending new record.
			created = collection.newRecord(ctx)
			if created == nil {
				denyAccess()
			}
			for _, key := range keys {
				if attr := attrs[key]; attr == nil || automaticTimestamp(attr) {
					continue
				}
				field := created.record.Attr(key)
				if !created.canEdit(ctx, field) {
					denyAccess()
				}
			}
		}
		if len(fields) != 0 {
			panic(invalidForm)
		}
		for _, edit := range edits {
			if created != nil {
				edit.field = created.record.Attr(edit.key)
			}
			edit.field.SetValue(edit.value)
		}
		if created != nil {
			id = strconv.FormatInt(created.record.ID(), 10)
		}
	})
	if errors.Is(err, invalidForm) {
		writeJSON(w, http.StatusUnprocessableEntity, map[string]any{
			"message": invalidForm.Error(),
			"fields":  fields,
		})
		return
	}
	if err != nil {
		log.Printf("Save form: %v", err)
		writeExecutionError(w, err, "The changes could not be saved.")
		return
	}
	if createModel != "" {
		location := "/" + createModel + "/" + id + "/"
		w.Header().Set("Location", location)
		writeJSON(w, http.StatusCreated, map[string]string{"id": id, "location": location})
		return
	}
	writeJSON(w, http.StatusOK, map[string]int{"updated": len(edits)})
}

// Match each UID to its actual panel path, including all related set restrictions.
func updateTargets(ctx dataContext, paths []string) map[string]*panelTarget {
	if len(paths) == 0 {
		panic(mdd.NewHTTPError(http.StatusBadRequest, "Provide a record path."))
	}
	targets := make(map[string]*panelTarget, len(paths))
	for _, path := range paths {
		_, parts := panelPath(path)
		if len(parts) == 0 || len(parts)%2 != 0 || parts[len(parts)-1] == "new" {
			panic(mdd.NewHTTPError(http.StatusBadRequest, "Provide an existing record path."))
		}
		target := resolveTarget(ctx, parts)
		if target == nil {
			panic(mdd.NewNotFoundError("This record is not available."))
		}
		if !target.access.allows(Write) {
			denyAccess()
		}
		uid := target.record.UID()
		if targets[uid] != nil {
			panic(mdd.NewHTTPError(http.StatusBadRequest, "Provide only one path per record."))
		}
		targets[uid] = target
	}
	return targets
}

func parseUpload(info meta.TypeInfo, header *multipart.FileHeader) (any, error) {
	if info.IsFile() {
		return mdd.NewFile(func() (io.ReadCloser, error) { return header.Open() }), nil
	}
	if info.Collection || info.PrimitiveTypeName() != meta.TypeBinary {
		return nil, errors.New("This attribute does not accept a file.")
	}
	if info.Length > 0 && header.Size > int64(info.Length) {
		return nil, fmt.Errorf("The file must be at most %d bytes.", info.Length)
	}
	file, err := header.Open()
	if err != nil {
		return nil, errors.New("The upload could not be opened.")
	}
	defer file.Close()
	data, err := io.ReadAll(file)
	if err != nil {
		return nil, errors.New("The upload could not be read.")
	}
	return data, nil
}

func parseEditValue(ctx dataContext, info meta.TypeInfo, text string) (any, error) {
	kind := info.StorageType()
	if !info.Collection && kind != meta.TypeJSON {
		if kind == meta.TypeString {
			// Multipart form fields use CRLF. Text areas use LF in the editor.
			text = textLineEndings.Replace(text)
		}
		return parseScalar(ctx, info, text)
	}
	text = strings.TrimSpace(text)
	if text == "" {
		return nil, nil
	}
	if !json.Valid([]byte(text)) {
		return nil, errors.New("Enter valid JSON.")
	}
	decoder := json.NewDecoder(strings.NewReader(text))
	decoder.UseNumber()
	var data any
	if err := decoder.Decode(&data); err != nil {
		return nil, errors.New("Enter valid JSON.")
	}
	if !info.Collection || data == nil {
		return data, nil
	}
	items, ok := data.([]any)
	if !ok {
		return nil, errors.New("Enter a JSON array.")
	}
	info.Collection = false
	allowNumber := kind == meta.TypeInt || kind == meta.TypeID || kind == meta.TypeNumber
	for i, item := range items {
		switch item := item.(type) {
		case nil:
			continue
		case json.Number, string:
			if _, numeric := item.(json.Number); numeric && !allowNumber {
				return nil, fmt.Errorf("Item %d must be a string.", i+1)
			}
			value, err := parseScalar(ctx, info, fmt.Sprint(item))
			if err != nil {
				return nil, fmt.Errorf("Item %d: %w", i+1, err)
			}
			items[i] = value
		default:
			return nil, fmt.Errorf("Item %d has an invalid type.", i+1)
		}
	}
	return items, nil
}

func parseScalar(ctx dataContext, info meta.TypeInfo, text string) (any, error) {
	kind := info.StorageType()
	if kind == meta.TypeString {
		if info.Length > 0 && utf8.RuneCountInString(text) > info.Length {
			return nil, fmt.Errorf("Enter at most %d characters.", info.Length)
		}
		return text, nil
	}

	if kind == meta.TypeBinary {
		text = strings.Map(func(r rune) rune {
			if unicode.IsSpace(r) {
				return -1
			}
			return r
		}, text)
		if len(text)%2 != 0 {
			return nil, errors.New("Enter two hexadecimal digits per byte.")
		}
		if info.Length > 0 && hex.DecodedLen(len(text)) > info.Length {
			return nil, fmt.Errorf("The value must be at most %d bytes.", info.Length)
		}
		value, err := hex.DecodeString(text)
		if err != nil {
			return nil, errors.New("Use only hexadecimal digits (0–9, a–f).")
		}
		return value, nil
	}
	text = strings.TrimSpace(text)
	if text == "" {
		return nil, nil
	}
	switch kind {
	case meta.TypeID:
		id, err := strconv.ParseInt(text, 10, 64)
		if err != nil || id < 0 {
			return nil, errors.New("Enter a valid ID.")
		}
		if info.IsEnum() {
			if id == 0 {
				return nil, nil
			}
			if item := info.Enum.ItemByID(id); item != nil {
				return item, nil
			}
			return nil, errors.New("Choose an available option.")
		}
		if info.IsModel() && id != 0 {
			record := ctx.NewSet(info.Model.Path()).Get(id)
			if !modelAccess(ctx, info.Model).allows(Read) || record.Deleted() || !accessFor(record, "").allows(Read) {
				return nil, errors.New("The referenced record is not available.")
			}
		}
		return id, nil
	case meta.TypeBool:
		if value, err := strconv.ParseBool(text); err == nil {
			return value, nil
		}
		return nil, errors.New("Enter true or false.")
	case meta.TypeInt:
		if value, err := strconv.ParseInt(text, 10, 64); err == nil {
			return value, nil
		}
		return nil, errors.New("Enter a whole number in the supported range.")
	case meta.TypeNumber:
		return parseDecimal(info, text)
	case meta.TypeDatetime:
		if value, err := driver.ParseTime(text); err == nil {
			return value, nil
		}
		for _, layout := range []string{"2006-01-02T15:04", "2006-01-02T15:04:05"} {
			if value, err := time.Parse(layout, text); err == nil {
				return value, nil
			}
		}
		return nil, errors.New("Enter a valid date and time.")
	case meta.TypeFile:
		return nil, errors.New("Choose a file to upload.")
	default:
		return nil, errors.New("This attribute type cannot be edited.")
	}
}

func parseDecimal(info meta.TypeInfo, text string) (string, error) {
	if _, err := json.Marshal(json.Number(text)); err != nil || strings.ContainsAny(text, "eE") {
		return "", errors.New("Enter a decimal number.")
	}
	whole, fraction, _ := strings.Cut(strings.TrimPrefix(text, "-"), ".")
	if info.Precision > 0 && (len(strings.TrimLeft(whole, "0")) > info.Precision-info.Scale ||
		len(strings.TrimRight(fraction, "0")) > info.Scale) {
		return "", fmt.Errorf("Enter at most %d digits before and %d after the decimal point.", info.Precision-info.Scale, info.Scale)
	}
	return text, nil
}
