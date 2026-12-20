// Package github reads public issues and their blockers from the GitHub REST API.
package github

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"

	"github.com/jsnm/ticketmapster/internal/plan"
)

// Client reads from a single GitHub API endpoint.
type Client struct {
	base   string
	client *http.Client
}

// New returns a client using the given API base URL and HTTP transport.
func New(base string, c *http.Client) Client {
	return Client{base: strings.TrimRight(base, "/"), client: c}
}

type issue struct {
	Number       int
	Title, State string
	PR           *struct{} `json:"pull_request"`
	Repo         string    `json:"repository_url"`
	Summary      *struct {
		Total int `json:"total_blocked_by"`
	} `json:"issue_dependencies_summary"`
}

func (g Client) list(ctx context.Context, path string) ([]issue, error) {
	var result []issue
	for page := 1; page <= 50; page++ {
		query := fmt.Sprintf("%s?per_page=100&page=%d", path, page)
		if strings.HasSuffix(path, "/issues") {
			query += "&state=all"
		}
		var batch []issue
		headers, err := g.get(ctx, query, "application/vnd.github+json", 32<<20, &batch)
		if err != nil {
			return nil, fmt.Errorf("list %s page %d: %w", path, page, err)
		}
		result = append(result, batch...)
		if !strings.Contains(headers.Get("Link"), `rel="next"`) {
			return result, nil
		}
	}
	return nil, fmt.Errorf("repository exceeds the 5,000 entry limit")
}

// Fetch imports issues and open external blockers, skipping pull requests.
func (g Client) Fetch(ctx context.Context, repo string) ([]plan.Ticket, error) {
	issues, err := g.list(ctx, repo+"/issues")
	if err != nil {
		return nil, err
	}
	var result []plan.Ticket
	seen := map[int]bool{}
	for _, i := range issues {
		if i.PR != nil || seen[i.Number] {
			continue
		}
		seen[i.Number] = true
		t := plan.Ticket{ID: strconv.Itoa(i.Number), Title: i.Title, Done: i.State == "closed"}
		if i.Summary == nil || i.Summary.Total > 0 {
			blockers, err := g.list(ctx, repo+"/issues/"+t.ID+"/dependencies/blocked_by")
			if err != nil {
				return nil, err
			}
			for _, b := range blockers {
				id := strconv.Itoa(b.Number)
				name := strings.TrimPrefix(b.Repo, g.base+"/repos/")
				if strings.EqualFold(name, repo) {
					t.GitHub = append(t.GitHub, id)
				} else if b.State != "closed" {
					t.External = append(t.External, name+"#"+id)
				}
			}
		}
		result = append(result, t)
	}
	if len(result) == 0 {
		return nil, fmt.Errorf("no issues found")
	}
	return result, nil
}

// get decodes one response and returns its headers for pagination.
func (g Client) get(ctx context.Context, path, accept string, limit int64, out any) (http.Header, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, g.base+"/repos/"+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "TicketMapster")
	req.Header.Set("Accept", accept)
	res, err := g.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusOK:
		err := json.NewDecoder(io.LimitReader(res.Body, limit)).Decode(out)
		return res.Header, err
	case http.StatusForbidden, http.StatusTooManyRequests:
		if res.Header.Get("X-RateLimit-Remaining") == "0" {
			return nil, fmt.Errorf("GitHub rate limit reached, try again later")
		}
	}
	return nil, fmt.Errorf("GitHub returned %s", res.Status)
}
