package main

import (
	"context"
	"io"
	"net"
	"net/http"
	"testing"
	"time"
)

func TestShutdownDrainsRequest(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	draining := make(chan struct{})
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		cancel()
		select {
		case <-draining:
			io.WriteString(w, "finished")
		case <-r.Context().Done():
			return
		}
	})}
	srv.RegisterOnShutdown(func() { close(draining) })
	done := make(chan error, 1)
	go func() { done <- serveHTTP(ctx, srv, ln) }()
	client := &http.Client{Timeout: 5 * time.Second}
	res, err := client.Get("http://" + ln.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(res.Body)
	if err != nil || string(body) != "finished" {
		t.Fatalf("response = %q, %v", body, err)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
