package plan

import (
	"slices"
	"strings"
	"testing"
)

func TestValidate(t *testing.T) {
	for _, tt := range []struct {
		name   string
		ticket Ticket
		want   string
	}{
		{"one date", Ticket{Start: "2026-01-01"}, "date"},
		{"reversed", Ticket{Start: "2026-02-01", End: "2026-01-01"}, "date"},
		{"bad priority", Ticket{Priority: -1}, "priority"},
		{"missing prerequisite", Ticket{Local: []string{"3"}}, "unknown"},
		{"mixed cycle", Ticket{Local: []string{"2"}}, "cycle at #1"},
	} {
		t.Run(tt.name, func(t *testing.T) {
			tt.ticket.ID = "1"
			err := Validate([]Ticket{tt.ticket, {ID: "2", GitHub: []string{"1"}}})
			if err == nil || !strings.Contains(err.Error(), tt.want) {
				t.Fatalf("Validate = %v, want error containing %q", err, tt.want)
			}
		})
	}
}

func TestMerge(t *testing.T) {
	old := []Ticket{{ID: "1", Local: []string{"3", "2"}, Priority: 2, Start: "2026-02-01", End: "2026-02-01"}, {ID: "2"}}
	fresh := []Ticket{{ID: "1", Title: "updated", Done: true, GitHub: []string{"2"}}, {ID: "3"}}
	got := Merge(old, fresh)
	if err := Validate(got); err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 || got[1].ID != "2" || got[2].ID != "3" {
		t.Fatalf("merged tickets = %+v", got)
	}
	issue := got[0]
	if issue.Title != "updated" || !issue.Done || issue.Priority != 2 || issue.Start != "2026-02-01" || issue.End != issue.Start || !slices.Equal(issue.Deps, []string{"2", "3"}) || !slices.Equal(issue.Local, []string{"3", "2"}) {
		t.Errorf("merged issue = %+v", issue)
	}
}
