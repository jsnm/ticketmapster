package github

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestFetchPageFailure(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("page") == "1" {
			w.Header().Set("Link", `<next>; rel="next"`)
			io.WriteString(w, `[{"number":1}]`)
			return
		}
		w.Header().Set("X-RateLimit-Remaining", "0")
		w.WriteHeader(http.StatusForbidden)
	}))
	defer srv.Close()
	issues, err := New(srv.URL, srv.Client()).Fetch(t.Context(), "x/y")
	if issues != nil || err == nil || !strings.Contains(err.Error(), "page 2: GitHub rate limit") {
		t.Fatalf("Fetch = %v, %v, want no issues and page 2 rate limit error", issues, err)
	}
}
