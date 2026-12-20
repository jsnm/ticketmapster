// Package web embeds the production frontend.
package web

import (
	"embed"
	"io/fs"
)

//go:embed dist
var files embed.FS

// Assets returns the built site rooted at its index page.
func Assets() fs.FS {
	root, err := fs.Sub(files, "dist")
	if err != nil {
		panic(err)
	}
	return root
}
