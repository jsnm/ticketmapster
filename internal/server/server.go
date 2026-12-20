package server

import (
	"github.com/jsnm/ticketmapster/internal/auth"
	"github.com/jsnm/ticketmapster/internal/github"
	"github.com/jsnm/ticketmapster/internal/store"
	"github.com/jsnm/ticketmapster/web"

	"context"
	"database/sql"

	"encoding/json"
	"errors"

	"log"

	"net/http"

	"regexp"
	"slices"
	"strings"
	"time"
)

func New(db *sql.DB, gh github.Client, identity *auth.Auth) http.Handler {
	return server{db, gh, identity}.routes()
}

type server struct {
	db       *sql.DB
	gh       github.Client
	identity *auth.Auth
}
type plan struct {
	ID, Start, End string
	Local          []string
	// Priority is left unchanged when omitted.
	Priority *int
}
type project struct {
	Repo     string         `json:"repo"`
	Revision int            `json:"revision"`
	Items    []store.Ticket `json:"items"`
}

var repoName = regexp.MustCompile(`^[a-z0-9-]+/[a-z0-9_.-]+$`)

func respond(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, err error) {
	log.Print(err)
	http.Error(w, "Storage error", 500)
}
func (s server) routes() http.Handler {
	mux := http.NewServeMux()
	root := web.Assets()
	mux.Handle("/", http.FileServer(http.FS(root)))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if err := s.db.PingContext(r.Context()); err != nil {
			fail(w, err)
			return
		}
		respond(w, "ok")
	})
	s.identity.Register(mux, http.HandlerFunc(s.api))
	return mux
}

func (s server) api(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	owner := auth.Owner(r)
	ctx := r.Context()
	if r.Method == "GET" && r.URL.Path == "/api/projects" {
		rows, err := s.db.QueryContext(ctx, "SELECT repo,revision,tickets FROM projects WHERE owner=? ORDER BY repo", owner)
		if err != nil {
			fail(w, err)
			return
		}
		defer rows.Close()
		projects := []project{}
		for rows.Next() {
			var p project
			var raw []byte
			if err = rows.Scan(&p.Repo, &p.Revision, &raw); err != nil {
				fail(w, err)
				return
			}
			if err = json.Unmarshal(raw, &p.Items); err != nil {
				fail(w, err)
				return
			}
			projects = append(projects, p)
		}
		if err = rows.Err(); err != nil {
			fail(w, err)
			return
		}
		respond(w, projects)
		return
	}
	sync := r.Method == "POST" && r.URL.Path == "/api/sync"
	if !sync && !(r.Method == "PUT" && r.URL.Path == "/api/plan") {
		http.NotFound(w, r)
		return
	}
	// Require non-simple same-origin browser requests. No CORS is enabled.
	if r.Header.Get("Content-Type") != "application/json" || r.Header.Get("X-TicketMapster") != "1" {
		http.Error(w, "Invalid request", 403)
		return
	}
	var input struct {
		Repo, ID, Start, End string
		Local                []string
		Priority             *int
		Revision             int
		// Plans applies several date and prerequisite edits atomically.
		Plans []plan
	}
	if json.NewDecoder(http.MaxBytesReader(w, r.Body, 128<<10)).Decode(&input) != nil || !repoName.MatchString(input.Repo) || strings.Trim(strings.Split(input.Repo, "/")[1], ".") == "" {
		http.Error(w, "Use owner/repository", 400)
		return
	}
	var fresh []store.Ticket
	if sync {
		c, cancel := context.WithTimeout(ctx, 90*time.Second)
		defer cancel()
		var err error
		fresh, err = s.gh.Fetch(c, input.Repo)
		if err != nil {
			http.Error(w, err.Error(), 502)
			return
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		fail(w, err)
		return
	}
	defer tx.Rollback()
	p := project{Repo: input.Repo}
	var raw []byte
	err = tx.QueryRowContext(ctx, "SELECT revision,tickets FROM projects WHERE owner=? AND repo=?", owner, p.Repo).Scan(&p.Revision, &raw)
	if errors.Is(err, sql.ErrNoRows) {
		if !sync {
			http.NotFound(w, r)
			return
		}
	} else if err != nil {
		fail(w, err)
		return
	} else if err = json.Unmarshal(raw, &p.Items); err != nil {
		fail(w, err)
		return
	}
	if sync {
		p.Items = store.Merge(p.Items, fresh)
	} else {
		if input.Revision != p.Revision {
			http.Error(w, "Project changed. Reload before editing.", 409)
			return
		}
		plans := input.Plans
		if len(plans) == 0 {
			plans = []plan{{input.ID, input.Start, input.End, input.Local, input.Priority}}
		}
		if len(plans) > len(p.Items) {
			http.Error(w, "Too many plans", 400)
			return
		}
		for _, edit := range plans {
			i := slices.IndexFunc(p.Items, func(t store.Ticket) bool { return t.ID == edit.ID })
			if i < 0 {
				http.NotFound(w, r)
				return
			}
			p.Items[i].Start, p.Items[i].End, p.Items[i].Local = edit.Start, edit.End, edit.Local
			if edit.Priority != nil {
				p.Items[i].Priority = *edit.Priority
			}
		}
	}
	if err = store.Validate(p.Items); err != nil {
		http.Error(w, err.Error(), 422)
		return
	}
	p.Revision++
	raw, err = json.Marshal(p.Items)
	if err != nil {
		fail(w, err)
		return
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO projects(owner,repo,revision,tickets) VALUES(?,?,?,?)
 ON CONFLICT(owner,repo) DO UPDATE SET revision=excluded.revision,tickets=excluded.tickets`, owner, p.Repo, p.Revision, string(raw))
	if err != nil {
		fail(w, err)
		return
	}
	if err = tx.Commit(); err != nil {
		fail(w, err)
		return
	}
	respond(w, p)
}
