// Package plan combines GitHub issues with local scheduling decisions.
package plan

import (
	"errors"
	"slices"
	"time"
)

// Ticket is a GitHub issue with its local dates, priority and prerequisites.
type Ticket struct {
	ID       string   `json:"id"`
	Title    string   `json:"title"`
	Done     bool     `json:"done"`
	Start    string   `json:"start"`
	End      string   `json:"end"`
	Local    []string `json:"local"`
	GitHub   []string `json:"github"`
	External []string `json:"external"`
	Deps     []string `json:"deps"`
	// Priority is local planning data: 0 none, 1 urgent, 2 high, 3 medium, 4 low.
	Priority int `json:"priority"`
}

// Validate rebuilds each ticket's sorted, unique dependencies and checks the graph.
// Discard the working copy on error.
func Validate(ts []Ticket) error {
	nodes := map[string]*Ticket{}
	for i := range ts {
		t := &ts[i]
		if t.Start != "" || t.End != "" {
			_, startErr := time.Parse(time.DateOnly, t.Start)
			_, endErr := time.Parse(time.DateOnly, t.End)
			if startErr != nil || endErr != nil || t.Start > t.End {
				return errors.New("invalid date range")
			}
		}
		if t.Priority < 0 || t.Priority > 4 {
			return errors.New("invalid priority")
		}
		t.Deps = make([]string, 0, len(t.Local)+len(t.GitHub))
		t.Deps = append(t.Deps, t.Local...)
		t.Deps = append(t.Deps, t.GitHub...)
		slices.Sort(t.Deps)
		t.Deps = slices.Compact(t.Deps)
		nodes[t.ID] = t
	}
	const (
		visiting = 1
		visited  = 2
	)
	seen := map[string]int{}
	var visit func(string) error
	visit = func(id string) error {
		if seen[id] == visiting {
			return errors.New("dependency cycle at #" + id)
		}
		if seen[id] == visited {
			return nil
		}
		if nodes[id] == nil {
			return errors.New("unknown prerequisite")
		}
		seen[id] = visiting
		for _, d := range nodes[id].Deps {
			if err := visit(d); err != nil {
				return err
			}
		}
		seen[id] = visited
		return nil
	}
	for _, t := range ts {
		if err := visit(t.ID); err != nil {
			return err
		}
	}
	return nil
}

// Merge updates old in place, retaining local edits and tickets missing from fresh.
// Call Validate on the result before saving it.
func Merge(old, fresh []Ticket) []Ticket {
	idx := map[string]int{}
	for i, t := range old {
		idx[t.ID] = i
	}
	for _, t := range fresh {
		if i, ok := idx[t.ID]; ok {
			t.Start, t.End, t.Local, t.Priority = old[i].Start, old[i].End, old[i].Local, old[i].Priority
			old[i] = t
		} else {
			idx[t.ID] = len(old)
			old = append(old, t)
		}
	}
	return old
}

// Edit replaces a ticket's dates and local prerequisites.
// A nil Priority preserves the previous value.
type Edit struct {
	ID, Start, End string
	Local          []string
	Priority       *int
}

var (
	ErrUnknownTicket = errors.New("unknown ticket")
	ErrInvalidBatch  = errors.New("expected one edit per selected ticket")
)

// Apply edits a working copy of tickets. Discard it on error and call Validate
// before saving, since a batch can introduce a cycle across several tickets.
func Apply(tickets []Ticket, edits []Edit) error {
	if len(edits) == 0 || len(edits) > len(tickets) {
		return ErrInvalidBatch
	}
	byID := make(map[string]*Ticket, len(tickets))
	for i := range tickets {
		byID[tickets[i].ID] = &tickets[i]
	}
	for _, edit := range edits {
		t, ok := byID[edit.ID]
		if !ok {
			return ErrUnknownTicket
		}
		if t == nil {
			return ErrInvalidBatch
		}
		byID[edit.ID] = nil // Already edited in this batch.
		t.Start, t.End, t.Local = edit.Start, edit.End, edit.Local
		if edit.Priority != nil {
			t.Priority = *edit.Priority
		}
	}
	return nil
}
