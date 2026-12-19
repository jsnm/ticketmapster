package main

import (
	"github.com/jsnm/ticketmapster/internal/auth"
	"github.com/jsnm/ticketmapster/internal/github"
	"github.com/jsnm/ticketmapster/internal/server"
	"github.com/jsnm/ticketmapster/internal/store"
	"log"
	"net"
	"net/http"
	"os"
	"time"
)

func main() {
	if err := os.MkdirAll("data", 0700); err != nil {
		log.Fatal(err)
	}
	db, err := store.Open("data/projects.db")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Close()
	sock := os.Getenv("SERVE_SOCKET")
	serve := sock != "" || os.Getenv("TAILSCALE_SERVE") == "1"
	identity, err := auth.Configure(db, serve)
	if err != nil {
		log.Fatal(err)
	}
	handler := server.New(db, github.New("https://api.github.com", &http.Client{Timeout: 20 * time.Second}), identity)
	var l net.Listener
	if sock != "" {
		l, err = net.Listen("unix", sock)
	} else if serve {
		l, err = net.Listen("tcp", "127.0.0.1:18787")
	} else {
		l, err = net.Listen("tcp", "127.0.0.1:8787")
	}
	if err != nil {
		log.Fatal(err)
	}
	log.Println("TicketMapster listening on", l.Addr())
	srv := http.Server{Handler: handler, ReadTimeout: 10 * time.Second, WriteTimeout: 110 * time.Second, IdleTimeout: 60 * time.Second}
	log.Fatal(srv.Serve(l))
}
