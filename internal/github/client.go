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

// Label is a GitHub issue label.
type Label struct {
	Name  string `json:"name"`
	Color string `json:"color"`
}

// Comment is one issue comment with GitHub-rendered, sanitized HTML.
type Comment struct {
	Author  string `json:"author"`
	Created string `json:"created"`
	HTML    string `json:"html"`
	URL     string `json:"url"`
}

// Detail is an issue's description and first page of comments.
type Detail struct {
	Title    string    `json:"title"`
	State    string    `json:"state"`
	Author   string    `json:"author"`
	Created  string    `json:"created"`
	URL      string    `json:"url"`
	HTML     string    `json:"html"`
	Labels   []Label   `json:"labels"`
	Count    int       `json:"commentCount"`
	Comments []Comment `json:"comments"`
}

type user struct {
	Login string
}

// get decodes one GitHub API response, asking for rendered HTML bodies.
func (g Client) get(ctx context.Context, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, "GET", g.base+"/repos/"+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "TicketMapster")
	req.Header.Set("Accept", "application/vnd.github.html+json")
	res, err := g.client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == 200:
		return json.NewDecoder(io.LimitReader(res.Body, 8<<20)).Decode(out)
	case (res.StatusCode == 403 || res.StatusCode == 429) && res.Header.Get("X-RateLimit-Remaining") == "0":
		return fmt.Errorf("GitHub rate limit reached; try again later")
	default:
		return fmt.Errorf("GitHub returned %s", res.Status)
	}
}

// Detail fetches an issue's rendered description and up to 100 comments.
func (g Client) Detail(ctx context.Context, repo, number string) (Detail, error) {
	var raw struct {
		Title, State string
		User         user
		Created      string `json:"created_at"`
		URL          string `json:"html_url"`
		HTML         string `json:"body_html"`
		Labels       []Label
		Comments     int
	}
	if err := g.get(ctx, repo+"/issues/"+number, &raw); err != nil {
		return Detail{}, err
	}
	d := Detail{Title: raw.Title, State: raw.State, Author: raw.User.Login, Created: raw.Created, URL: raw.URL, HTML: raw.HTML, Labels: raw.Labels, Count: raw.Comments, Comments: []Comment{}}
	if d.Labels == nil {
		d.Labels = []Label{}
	}
	if raw.Comments > 0 {
		var comments []struct {
			User    user
			Created string `json:"created_at"`
			HTML    string `json:"body_html"`
			URL     string `json:"html_url"`
		}
		if err := g.get(ctx, repo+"/issues/"+number+"/comments?per_page=100", &comments); err != nil {
			return Detail{}, err
		}
		for _, c := range comments {
			d.Comments = append(d.Comments, Comment{c.User.Login, c.Created, c.HTML, c.URL})
		}
	}
	return d, nil
}
