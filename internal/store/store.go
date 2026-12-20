package store

import (
	"database/sql"
	"embed"
	"errors"
	"fmt"
	_ "modernc.org/sqlite"
	"slices"
	"time"
)

//go:embed migrations/*.sql
var migrations embed.FS

func Open(path string) (*sql.DB, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)

	if err = migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}
func migrate(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err = tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version > 2 {
		return fmt.Errorf("unknown database version %d", version)
	}
	for n := version + 1; n <= 2; n++ {
		raw, err := migrations.ReadFile(fmt.Sprintf("migrations/%03d.sql", n))
		if err != nil {
			return err
		}
		if _, err = tx.Exec(string(raw)); err != nil {
			return err
		}
	}
	return tx.Commit()
}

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

func Validate(ts []Ticket) error {
	nodes := map[string]*Ticket{}
	for i := range ts {
		t := &ts[i]
		if t.Start != "" || t.End != "" {
			_, a := time.Parse(time.DateOnly, t.Start)
			_, b := time.Parse(time.DateOnly, t.End)
			if a != nil || b != nil || t.Start > t.End {
				return errors.New("invalid date range")
			}
		}
		if t.Priority < 0 || t.Priority > 4 {
			return errors.New("invalid priority")
		}
		t.Deps = append(append([]string{}, t.Local...), t.GitHub...)
		slices.Sort(t.Deps)
		t.Deps = slices.Compact(t.Deps)
		nodes[t.ID] = t
	}
	seen := map[string]int{}
	var visit func(string) error
	visit = func(id string) error {
		if seen[id] == 1 {
			return errors.New("dependency cycle at #" + id)
		}
		if seen[id] == 2 {
			return nil
		}
		if nodes[id] == nil {
			return errors.New("unknown prerequisite")
		}
		seen[id] = 1
		for _, d := range nodes[id].Deps {
			if err := visit(d); err != nil {
				return err
			}
		}
		seen[id] = 2
		return nil
	}
	for id := range nodes {
		if err := visit(id); err != nil {
			return err
		}
	}
	return nil
}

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
			old = append(old, t)
		}
	}
	return old
}
