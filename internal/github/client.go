package github

import (
	"github.com/jsnm/ticketmapster/internal/store"

	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
)

type Client struct {
	base   string
	client *http.Client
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
		url := fmt.Sprintf("%s/repos/%s?per_page=100&page=%d", g.base, path, page)
		if strings.HasSuffix(path, "/issues") {
			url += "&state=all"
		}
		req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("User-Agent", "TicketMapster")
		req.Header.Set("Accept", "application/vnd.github+json")
		res, err := g.client.Do(req)
		if err != nil {
			return nil, err
		}
		if res.StatusCode != 200 {
			res.Body.Close()
			return nil, fmt.Errorf("GitHub returned %s", res.Status)
		}
		var batch []issue
		err = json.NewDecoder(io.LimitReader(res.Body, 32<<20)).Decode(&batch)
		res.Body.Close()
		if err != nil {
			return nil, err
		}
		result = append(result, batch...)
		if !strings.Contains(res.Header.Get("Link"), `rel="next"`) {
			return result, nil
		}
	}
	return nil, fmt.Errorf("repository exceeds the 5,000 entry limit")
}

func (g Client) Fetch(ctx context.Context, repo string) ([]store.Ticket, error) {
	issues, err := g.list(ctx, repo+"/issues")
	if err != nil {
		return nil, err
	}
	var result []store.Ticket
	seen := map[int]bool{}
	for _, i := range issues {
		if i.PR != nil || seen[i.Number] {
			continue
		}
		seen[i.Number] = true
		t := store.Ticket{ID: strconv.Itoa(i.Number), Title: i.Title, Done: i.State == "closed"}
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

func New(base string, c *http.Client) Client { return Client{base, c} }
