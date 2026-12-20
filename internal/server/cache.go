package server

import (
	"sync"
	"time"

	"github.com/jsnm/ticketmapster/internal/github"
)

// detailCache keeps issue details briefly to spare the GitHub rate limit.
type detailCache struct {
	mu sync.Mutex
	m  map[string]cached
}

type cached struct {
	detail  github.Detail
	expires time.Time
}

const detailTTL = 5 * time.Minute

func (c *detailCache) get(key string) (github.Detail, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	e, ok := c.m[key]
	return e.detail, ok && time.Now().Before(e.expires)
}

func (c *detailCache) put(key string, d github.Detail) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.m == nil {
		c.m = make(map[string]cached)
	}
	now := time.Now()
	if len(c.m) >= 256 {
		for k, e := range c.m {
			if now.After(e.expires) {
				delete(c.m, k)
			}
		}
		if len(c.m) >= 256 {
			clear(c.m)
		}
	}
	c.m[key] = cached{d, now.Add(detailTTL)}
}
