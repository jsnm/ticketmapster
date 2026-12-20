package store

import (
	"errors"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/jsnm/ticketmapster/internal/plan"
)

func TestRejectedUpdatePreservesSnapshot(t *testing.T) {
	db, err := Open(filepath.Join(t.TempDir(), "projects.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	ctx := t.Context()
	initial, err := Sync(ctx, db, "a", "x/y", []plan.Ticket{{ID: "1"}, {ID: "2"}})
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct {
		name  string
		edits []plan.Edit
		want  error
	}{
		{"cycle", []plan.Edit{{ID: "1", Local: []string{"2"}}, {ID: "2", Local: []string{"1"}}}, ErrInvalidPlan},
		{"duplicate", []plan.Edit{{ID: "1"}, {ID: "1"}}, plan.ErrInvalidBatch},
		{"missing", []plan.Edit{{ID: "1", Priority: new(3)}, {ID: "9"}}, plan.ErrUnknownTicket},
	} {
		t.Run(tt.name, func(t *testing.T) {
			_, err := Edit(ctx, db, "a", "x/y", initial.Revision, tt.edits)
			if !errors.Is(err, tt.want) {
				t.Fatalf("Edit = %v, want %v", err, tt.want)
			}
			got, err := List(ctx, db, "a")
			if err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(got, []Project{initial}) {
				t.Errorf("after failed edit got %+v, want %+v", got, initial)
			}
		})
	}
}
