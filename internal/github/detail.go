package github

import "context"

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

func (g Client) getHTML(ctx context.Context, path string, out any) error {
	_, err := g.get(ctx, path, "application/vnd.github.html+json", 8<<20, out)
	return err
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
	if err := g.getHTML(ctx, repo+"/issues/"+number, &raw); err != nil {
		return Detail{}, err
	}
	d := Detail{
		Title: raw.Title, State: raw.State, Author: raw.User.Login,
		Created: raw.Created, URL: raw.URL, HTML: raw.HTML,
		Labels: raw.Labels, Count: raw.Comments, Comments: []Comment{},
	}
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
		if err := g.getHTML(ctx, repo+"/issues/"+number+"/comments?per_page=100", &comments); err != nil {
			return Detail{}, err
		}
		for _, c := range comments {
			d.Comments = append(d.Comments, Comment{c.User.Login, c.Created, c.HTML, c.URL})
		}
	}
	return d, nil
}
