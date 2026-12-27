package editor

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net/http"
	"strconv"

	"github.com/metadata-driven/mdd"
	"github.com/metadata-driven/mdd/meta"
)

func (n navigator) serveLookup(w http.ResponseWriter, r *http.Request) {
	var request struct {
		Path      string            `json:"path"`
		Attribute string            `json:"attribute"`
		Values    map[string]string `json:"values"`
	}
	if mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mediaType != "application/json" {
		writeError(w, http.StatusUnsupportedMediaType, "Send lookup parameters as JSON.")
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxEditBody)
	data, err := io.ReadAll(r.Body)
	var sizeError *http.MaxBytesError
	if errors.As(err, &sizeError) {
		writeError(w, http.StatusRequestEntityTooLarge, "The form is too large.")
		return
	}
	if err != nil || json.Unmarshal(data, &request) != nil || request.Attribute == "" {
		writeError(w, http.StatusBadRequest, "Provide a record path and attribute.")
		return
	}
	_, parts := panelPath(request.Path)
	if len(parts) == 0 || len(parts)%2 != 0 {
		writeError(w, http.StatusBadRequest, "Invalid record path.")
		return
	}
	page, err := readPageRequest(r.URL.Query())
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	result := struct {
		Items      []listItem `json:"items"`
		NextCursor string     `json:"nextCursor,omitempty"`
	}{Items: []listItem{}}
	var available bool
	err = n.executeReadOnly(r.Context(), func(ctx dataContext) {
		target := resolveTarget(ctx, parts)
		if target == nil || target.record == nil {
			return
		}
		field := target.record.Attr(request.Attribute)
		if field == nil || !target.canEdit(ctx, field) {
			return
		}
		info := field.Meta().Type()
		if info.Set || !info.IsRef() {
			return
		}
		available = true
		if info.IsEnum() {
			items := info.Enum.Items()
			result.Items = make([]listItem, 0, len(items))
			for _, item := range items {
				result.Items = append(result.Items, enumItem(item))
			}
			return
		}
		var drafts []pendingEdit
		if field.Meta().LookupQuery() != "" {
			for name, text := range request.Values {
				input := target.record.Attr(name)
				if input == nil || input.Meta().Type().IsFile() || !target.canEdit(ctx, input) {
					panic(mdd.NewHTTPError(http.StatusBadRequest, "Invalid lookup input."))
				}
				value, err := parseEditValue(ctx, input.Meta().Type(), text)
				if err != nil {
					panic(mdd.NewHTTPError(http.StatusUnprocessableEntity, input.Meta().Title()+": "+err.Error()))
				}
				drafts = append(drafts, pendingEdit{name, input, value})
			}
		}
		// Drafts only affect the lookup query. Evaluate permissions and labels
		// against the original objects, including self-references.
		originals := make([]any, len(drafts))
		for i, draft := range drafts {
			originals[i] = target.record.Get(draft.key)
			draft.field.SetValue(draft.value)
		}
		choices := field.Lookup()
		for i, draft := range drafts {
			draft.field.SetValue(originals[i])
		}
		result.Items, result.NextCursor = recordPage(choices, page, recordItem)
	})
	if err != nil {
		log.Printf("Read lookup %q: %v", request.Attribute, err)
		writeExecutionError(w, err, "The available choices could not be loaded.")
		return
	}
	if !available {
		writeError(w, http.StatusNotFound, "This attribute does not have selectable values.")
		return
	}
	writeJSON(w, http.StatusOK, result)
}

func enumItem(item meta.EnumItem) listItem {
	return listItem{
		ID: strconv.FormatInt(item.ID(), 10),
		itemContent: itemContent{
			Title: item.Title(), Description: item.Description(), Icon: item.Icon(),
		},
	}
}

func referenceSelection(ctx dataContext, info meta.TypeInfo, data any) []listItem {
	var selected []listItem
	for _, id := range referenceIDs(info, data) {
		if info.IsEnum() {
			if item := info.Enum.ItemByID(id); item != nil {
				selected = append(selected, enumItem(item))
				continue
			}
		} else if record := ctx.NewSet(info.Model.Path()).Get(id); !record.Deleted() {
			selected = append(selected, recordItem(record))
			continue
		}
		key := strconv.FormatInt(id, 10)
		selected = append(selected, listItem{ID: key, itemContent: itemContent{Title: "#" + key}})
	}
	return selected
}

func referenceIDs(info meta.TypeInfo, data any) []int64 {
	if data == nil {
		return nil
	}
	values := []any{data}
	if info.Collection {
		values, _ = data.([]any)
	}
	ids := make([]int64, 0, len(values))
	for _, value := range values {
		id, err := strconv.ParseInt(fmt.Sprint(value), 10, 64)
		if err == nil && id > 0 {
			ids = append(ids, id)
		}
	}
	return ids
}
