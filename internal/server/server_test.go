package server

import (
	"github.com/jsnm/ticketmapster/internal/auth"
	"github.com/jsnm/ticketmapster/internal/github"
	"github.com/jsnm/ticketmapster/internal/store"

	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func TestSyncPlan(t *testing.T) {
	details := 0
	gh := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasSuffix(r.URL.Path, "/issues/1/comments"):
			io.WriteString(w, `[{"user":{"login":"bo"},"created_at":"2026-12-02T00:00:00Z","body_html":"<p>Agreed</p>","html_url":"u"}]`)
		case strings.HasSuffix(r.URL.Path, "/issues/1"):
			details++
			io.WriteString(w, `{"title":"Design","state":"open","user":{"login":"al"},"body_html":"<p>Spec</p>","labels":[{"name":"ui","color":"fff"}],"comments":1}`)
		case strings.HasSuffix(r.URL.Path, "/blocked_by"):
			io.WriteString(w, `[{"number":1,"repository_url":"http://`+r.Host+`/repos/x/y"}]`)
		case r.URL.Query().Get("page") == "1":
			w.Header().Set("Link", `<next>; rel="next"`)
			io.WriteString(w, `[{"number":1,"title":"Design","issue_dependencies_summary":{"total_blocked_by":0}},{"number":99,"pull_request":{}}]`)
		default:
			io.WriteString(w, `[{"number":2,"title":"Ship","issue_dependencies_summary":{"total_blocked_by":1}}]`)
		}
	}))
	defer gh.Close()
	path := filepath.Join(t.TempDir(), "test.db")
	db, err := store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	s := server{db: db, gh: github.New(gh.URL, gh.Client()), identity: auth.Proxy(), details: &detailCache{m: map[string]cached{}}}
	call := func(user, method, path, body string, code int, contains string) {
		t.Helper()
		r := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
		r.Header.Set("Tailscale-User-Login", user)
		r.Header.Set("X-TicketMapster", "1")
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		s.routes().ServeHTTP(w, r)
		if w.Code != code || !strings.Contains(w.Body.String(), contains) || strings.Contains(w.Body.String(), `"99"`) {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
	}
	repo := `{"repo":"x/y"}`
	call("", "GET", "projects", "", 401, "")
	call("a", "POST", "sync", repo, 200, `"github":["1"]`)
	call("b", "GET", "projects", "", 200, "[]")
	call("a", "GET", "issue?repo=x/y&id=1", "", 200, `"comments":[{"author":"bo"`)
	call("a", "GET", "issue?repo=x/y&id=1", "", 200, `Spec`)
	if details != 1 {
		t.Fatalf("issue details fetched %d times, want 1 (cached)", details)
	}
	call("b", "GET", "issue?repo=x/y&id=1", "", 404, "")
	call("a", "GET", "issue?repo=x/y&id=42", "", 404, "")
	call("a", "GET", "issue?repo=x/y&id=../1", "", 400, "")
	plan := `{"repo":"x/y","revision":1,"id":"1","start":"2026-12-01","end":"2026-12-02"}`
	call("b", "PUT", "plan", plan, 404, "")
	call("a", "PUT", "plan", `{"repo":"x/y","revision":1,"id":"1","local":["2"]}`, 422, "cycle")
	call("a", "PUT", "plan", plan, 200, "2026-12-01")
	call("a", "PUT", "plan", plan, 409, "")
	batch := func(id string) string {
		return `{"repo":"x/y","revision":2,"plans":[{"id":"1","start":"2026-12-03","end":"2026-12-04"},{"id":"` + id + `","start":"2026-12-05","end":"2026-12-06","local":[]}]}`
	}
	call("a", "PUT", "plan", batch("7"), 404, "")
	call("a", "PUT", "plan", batch("2"), 200, `"end":"2026-12-06"`)
	call("a", "GET", "projects", "", 200, `"start":"2026-12-03"`)
	call("a", "PUT", "plan", `{"repo":"x/y","revision":3,"id":"1","start":"2026-12-03","end":"2026-12-04","priority":5}`, 422, "priority")
	call("a", "PUT", "plan", `{"repo":"x/y","revision":3,"id":"1","start":"2026-12-03","end":"2026-12-04","priority":1}`, 200, `"priority":1`)
	call("a", "PUT", "plan", `{"repo":"x/y","revision":4,"id":"1","start":"2026-12-03","end":"2026-12-05"}`, 200, `"priority":1`)
	call("a", "POST", "sync", repo, 200, `"priority":1`)
	db.Close()
	s.db, err = store.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	call("a", "GET", "projects", "", 200, `"revision":6`)
}
