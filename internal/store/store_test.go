package store

import (
	"database/sql"
	"path/filepath"
	"testing"
)

func TestUpgrade(t *testing.T) {
	path := filepath.Join(t.TempDir(), "v1.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := migrations.ReadFile("migrations/001.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec(string(raw)); err != nil {
		t.Fatal(err)
	}
	if _, err = db.Exec("INSERT INTO projects VALUES('local','x/y',9,'[]')"); err != nil {
		t.Fatal(err)
	}
	db.Close()
	for range 2 {
		db, err = Open(path)
		if err != nil {
			t.Fatal(err)
		}
		var revision int
		if err = db.QueryRow("SELECT revision FROM projects WHERE owner='local' AND repo='x/y'").Scan(&revision); err != nil || revision != 9 {
			t.Fatalf("revision %d: %v", revision, err)
		}
		if _, err = db.Exec("DELETE FROM sessions"); err != nil {
			t.Fatal(err)
		}
		db.Close()
	}
}
