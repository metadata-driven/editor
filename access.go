package editor

import (
	"net/http"

	"github.com/metadata-driven/mdd"
	"github.com/metadata-driven/mdd/meta"
)

// EditorAccess optionally restricts access in the editor. On an application
// context, name is empty for the editor or is a model path. On a record, name is
// empty for the record or names an attribute, including a related set.
// Implementations should be side-effect free and return Full for unrestricted names.
type EditorAccess interface {
	EditorAccess(name string) Access
}

// Access is a mask of editor permissions. Each level can only remove permissions.
type Access uint8

const (
	Read   Access = 1 << iota // View records and fields.
	Write                     // Edit existing records.
	Create                    // Create records and supply their initial values.
	Delete                    // Delete existing records.

	None Access = 0
	Full        = Read | Write | Create | Delete
)

func (a Access) allows(required Access) bool {
	return a&required == required
}

func accessFor(owner any, name string) Access {
	if provider, ok := owner.(EditorAccess); ok {
		return provider.EditorAccess(name)
	}
	return Full
}

func modelAccess(ctx dataContext, model meta.Model) Access {
	return accessFor(ctx, "") & accessFor(ctx, model.Path())
}

func (t *panelTarget) canEdit(ctx dataContext, field *mdd.Attribute) bool {
	return t.fieldAccess(ctx, field).canEdit(field, t.record.IsNew())
}

func (t *panelTarget) fieldAccess(ctx dataContext, field *mdd.Attribute) Access {
	attr := field.Meta()
	access := t.access & accessFor(t.record, attr.Name())
	if !access.allows(Read) {
		return None
	}
	info := attr.Type()
	if info.Model == nil {
		return access
	}
	target := modelAccess(ctx, info.Model)
	if info.Set {
		return access & target
	}
	// A reference only needs read access to its target. Hide the whole field
	// if editing a partial selection could silently remove inaccessible links.
	if !target.allows(Read) {
		return None
	}
	for _, id := range referenceIDs(info, field.Value()) {
		record := ctx.NewSet(info.Model.Path()).Get(id)
		if !record.Deleted() && !accessFor(record, "").allows(Read) {
			return None
		}
	}
	return access
}

func (a Access) canEdit(field *mdd.Attribute, creating bool) bool {
	if !field.Writable() {
		return false
	}
	if creating {
		return !automaticTimestamp(field.Meta()) && a.allows(Read|Create)
	}
	return a.allows(Read | Write)
}

func denyAccess() {
	panic(mdd.NewHTTPError(http.StatusForbidden, "Access denied."))
}
