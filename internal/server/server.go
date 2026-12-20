// Package server serves the embedded web app and authenticated planning API.
package server

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jsnm/ticketmapster/internal/auth"
	"github.com/jsnm/ticketmapster/internal/github"
	"github.com/jsnm/ticketmapster/internal/plan"
	"github.com/jsnm/ticketmapster/internal/store"
	"github.com/jsnm/ticketmapster/web"
)

type server struct {
	db      *sql.DB
	gh      github.Client
	details detailCache
}

// New returns a handler with identity checks applied to every API route.
func New(db *sql.DB, gh github.Client, identity *auth.Auth) http.Handler {
	s := &server{db: db, gh: gh}
	api := http.NewServeMux()
	api.HandleFunc("GET /api/projects", s.projects)
	api.HandleFunc("GET /api/issue", s.issue)
	api.HandleFunc("POST /api/sync", s.sync)
	api.HandleFunc("PUT /api/plan", s.edit)

	mux := http.NewServeMux()
	mux.Handle("/", http.FileServerFS(web.Assets()))
	mux.HandleFunc("GET /healthz", s.health)
	identity.Register(mux, api)
	return mux
}

func respond(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("writing JSON response: %v", err)
	}
}

func fail(w http.ResponseWriter, err error) {
	log.Printf("storage: %v", err)
	http.Error(w, "Storage error", http.StatusInternalServerError)
}

func (s *server) health(w http.ResponseWriter, r *http.Request) {
	if err := s.db.PingContext(r.Context()); err != nil {
		fail(w, err)
		return
	}
	respond(w, "ok")
}

func (s *server) projects(w http.ResponseWriter, r *http.Request) {
	projects, err := store.List(r.Context(), s.db, auth.Owner(r))
	if err != nil {
		fail(w, err)
		return
	}
	respond(w, projects)
}

var repoName = regexp.MustCompile(`^[a-z0-9-]+/[a-z0-9_.-]+$`)

func validRepo(repo string) bool {
	_, name, _ := strings.Cut(repo, "/")
	return repoName.MatchString(repo) && strings.Trim(name, ".") != ""
}

type writeRequest struct {
	Repo     string
	Revision int
	plan.Edit
	Plans []plan.Edit
}

// readWrite requires a non-simple browser request and exactly one JSON value.
func readWrite(w http.ResponseWriter, r *http.Request) (writeRequest, bool) {
	var in writeRequest
	if r.Header.Get("Content-Type") != "application/json" || r.Header.Get("X-TicketMapster") != "1" {
		http.Error(w, "Invalid request", http.StatusForbidden)
		return in, false
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 128<<10))
	if err != nil || json.Unmarshal(body, &in) != nil {
		http.Error(w, "Invalid JSON", http.StatusBadRequest)
		return in, false
	}
	if !validRepo(in.Repo) {
		http.Error(w, "Use owner/repository", http.StatusBadRequest)
		return in, false
	}
	return in, true
}

func (s *server) sync(w http.ResponseWriter, r *http.Request) {
	in, ok := readWrite(w, r)
	if !ok {
		return
	}
	// Keep network requests outside the transaction so edits can proceed.
	ctx, cancel := context.WithTimeout(r.Context(), 90*time.Second)
	defer cancel()
	fresh, err := s.gh.Fetch(ctx, in.Repo)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	p, err := store.Sync(r.Context(), s.db, auth.Owner(r), in.Repo, fresh)
	writeProject(w, r, p, err)
}

func (s *server) edit(w http.ResponseWriter, r *http.Request) {
	in, ok := readWrite(w, r)
	if !ok {
		return
	}
	if in.Plans == nil {
		in.Plans = []plan.Edit{in.Edit}
	} else if in.ID != "" {
		http.Error(w, "Use either id or plans", http.StatusBadRequest)
		return
	}
	p, err := store.Edit(r.Context(), s.db, auth.Owner(r), in.Repo, in.Revision, in.Plans)
	writeProject(w, r, p, err)
}

func writeProject(w http.ResponseWriter, r *http.Request, p store.Project, err error) {
	switch {
	case err == nil:
		respond(w, p)
	case errors.Is(err, sql.ErrNoRows), errors.Is(err, plan.ErrUnknownTicket):
		http.NotFound(w, r)
	case errors.Is(err, store.ErrConflict):
		http.Error(w, "Project changed. Reload before editing.", http.StatusConflict)
	case errors.Is(err, plan.ErrInvalidBatch):
		http.Error(w, err.Error(), http.StatusBadRequest)
	case errors.Is(err, store.ErrInvalidPlan):
		http.Error(w, err.Error(), http.StatusUnprocessableEntity)
	default:
		fail(w, err)
	}
}

// issue returns the GitHub description and comments of an issue in one of the
// caller's imported projects, so the endpoint cannot fetch arbitrary repos.
func (s *server) issue(w http.ResponseWriter, r *http.Request) {
	repo, id := r.URL.Query().Get("repo"), r.URL.Query().Get("id")
	if n, err := strconv.Atoi(id); err != nil || n <= 0 || !validRepo(repo) {
		http.Error(w, "Use repo=owner/repository&id=number", http.StatusBadRequest)
		return
	}
	found, err := store.HasTicket(r.Context(), s.db, auth.Owner(r), repo, id)
	if err != nil {
		fail(w, err)
		return
	}
	if !found {
		http.NotFound(w, r)
		return
	}
	key := repo + "#" + id
	if d, ok := s.details.get(key); ok {
		respond(w, d)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	d, err := s.gh.Detail(ctx, repo, id)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	s.details.put(key, d)
	respond(w, d)
}
