// Command ticketmapster serves a GitHub issue planner backed by SQLite.
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jsnm/ticketmapster/internal/auth"
	"github.com/jsnm/ticketmapster/internal/github"
	"github.com/jsnm/ticketmapster/internal/server"
	"github.com/jsnm/ticketmapster/internal/store"
)

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() error {
	if err := os.MkdirAll("data", 0700); err != nil {
		return err
	}
	db, err := store.Open("data/projects.db")
	if err != nil {
		return fmt.Errorf("open projects: %w", err)
	}
	defer db.Close()

	network, addr := "tcp", "127.0.0.1:8787"
	socket := os.Getenv("SERVE_SOCKET")
	serve := socket != "" || os.Getenv("TAILSCALE_SERVE") == "1"
	if socket != "" {
		network, addr = "unix", socket
	} else if serve {
		addr = "127.0.0.1:18787"
	}
	identity, err := auth.Configure(db, serve)
	if err != nil {
		return fmt.Errorf("configure identity: %w", err)
	}
	gh := github.New("https://api.github.com", &http.Client{Timeout: 20 * time.Second})
	srv := &http.Server{
		Handler:      server.New(db, gh, identity),
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 110 * time.Second,
		IdleTimeout:  60 * time.Second,
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	ln, err := net.Listen(network, addr)
	if err != nil {
		return err
	}
	log.Println("TicketMapster listening on", ln.Addr())
	return serveHTTP(ctx, srv, ln)
}

// serveHTTP waits for active requests to finish before run closes SQLite.
func serveHTTP(ctx context.Context, srv *http.Server, ln net.Listener) error {
	done := make(chan error, 1)
	go func() { done <- srv.Serve(ln) }()
	var serveErr error
	select {
	case serveErr = <-done:
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdown); err != nil {
		srv.Close()
		return errors.Join(serveErr, fmt.Errorf("shutdown: %w", err))
	}
	if errors.Is(serveErr, http.ErrServerClosed) {
		return nil
	}
	return serveErr
}
