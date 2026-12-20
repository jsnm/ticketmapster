package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jsnm/ticketmapster/internal/plan"
)

// Project is a snapshot of one owner's repository at a particular revision.
type Project struct {
	Repo     string        `json:"repo"`
	Revision int           `json:"revision"`
	Items    []plan.Ticket `json:"items"`
}

var (
	ErrConflict    = errors.New("project changed since last read")
	ErrInvalidPlan = errors.New("invalid plan")
)

// List returns the owner's projects in repository order.
func List(ctx context.Context, db *sql.DB, owner string) ([]Project, error) {
	rows, err := db.QueryContext(ctx, "SELECT repo, revision, tickets FROM projects WHERE owner=? ORDER BY repo", owner)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	projects := []Project{}
	for rows.Next() {
		var p Project
		var raw []byte
		if err := rows.Scan(&p.Repo, &p.Revision, &raw); err != nil {
			return nil, err
		}
		if err := json.Unmarshal(raw, &p.Items); err != nil {
			return nil, err
		}
		projects = append(projects, p)
	}
	return projects, rows.Err()
}

// HasTicket reports whether the owner has imported this issue.
func HasTicket(ctx context.Context, db *sql.DB, owner, repo, id string) (bool, error) {
	var found bool
	err := db.QueryRowContext(ctx, `SELECT EXISTS (
    SELECT 1 FROM projects, json_each(projects.tickets) AS ticket
    WHERE owner = ? AND repo = ? AND ticket.value->>'id' = ?
)`, owner, repo, id).Scan(&found)
	return found, err
}

// Sync merges a completed import with the latest local edits.
func Sync(ctx context.Context, db *sql.DB, owner, repo string, fresh []plan.Ticket) (Project, error) {
	return update(ctx, db, owner, repo, func(p *Project) error {
		p.Items = plan.Merge(p.Items, fresh)
		return nil
	})
}

// Edit applies a batch only if revision still matches the saved project.
func Edit(ctx context.Context, db *sql.DB, owner, repo string, revision int, edits []plan.Edit) (Project, error) {
	return update(ctx, db, owner, repo, func(p *Project) error {
		if p.Revision == 0 {
			return sql.ErrNoRows
		}
		if p.Revision != revision {
			return ErrConflict
		}
		return plan.Apply(p.Items, edits)
	})
}

// update reads, validates and writes a single snapshot in one transaction.
// A new project starts at revision zero until its first successful sync.
func update(ctx context.Context, db *sql.DB, owner, repo string, change func(*Project) error) (Project, error) {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return Project{}, err
	}
	defer tx.Rollback()
	p := Project{Repo: repo}
	var raw []byte
	err = tx.QueryRowContext(ctx, "SELECT revision, tickets FROM projects WHERE owner=? AND repo=?", owner, repo).Scan(&p.Revision, &raw)
	if err == nil {
		if err := json.Unmarshal(raw, &p.Items); err != nil {
			return Project{}, err
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return Project{}, err
	}
	if err := change(&p); err != nil {
		return Project{}, err
	}
	if err := plan.Validate(p.Items); err != nil {
		return Project{}, fmt.Errorf("%w: %w", ErrInvalidPlan, err)
	}
	p.Revision++
	raw, err = json.Marshal(p.Items)
	if err != nil {
		return Project{}, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO projects(owner, repo, revision, tickets) VALUES(?, ?, ?, ?)
ON CONFLICT(owner, repo) DO UPDATE SET
    revision = excluded.revision,
    tickets = excluded.tickets`, owner, repo, p.Revision, string(raw))
	if err != nil {
		return Project{}, err
	}
	if err := tx.Commit(); err != nil {
		return Project{}, err
	}
	return p, nil
}
