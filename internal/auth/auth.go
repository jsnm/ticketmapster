// Package auth provides mutually exclusive local, Serve and OIDC identities.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"golang.org/x/oauth2"
)

const (
	loginCookie   = "__Host-tm-login"
	sessionCookie = "__Host-tm-session"
)

// Auth authenticates API requests using one configured identity source.
type Auth struct {
	db       *sql.DB
	proxy    bool
	oauth    oauth2.Config
	verifier *oidc.IDTokenVerifier
}

type identityKey struct{}

// Owner returns the owner key inside an authenticated API handler.
func Owner(r *http.Request) string { return r.Context().Value(identityKey{}).(string) }

// Proxy trusts identity headers from a private Tailscale Serve listener.
func Proxy() *Auth { return &Auth{proxy: true} }

// Configure reads OIDC settings, falling back to Serve or local mode only
// when all four settings are absent.
func Configure(db *sql.DB, serve bool) (*Auth, error) {
	issuer := os.Getenv("OIDC_ISSUER")
	id := os.Getenv("OIDC_CLIENT_ID")
	secret := os.Getenv("OIDC_CLIENT_SECRET")
	redirect := os.Getenv("OIDC_REDIRECT_URL")
	if issuer == "" && id == "" && secret == "" && redirect == "" {
		if serve {
			return Proxy(), nil
		}
		return &Auth{}, nil
	}
	if id == "" || secret == "" {
		return nil, errors.New("OIDC client ID and secret required")
	}
	for _, raw := range []string{issuer, redirect} {
		u, err := url.Parse(raw)
		if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
			return nil, errors.New("OIDC issuer and redirect must be absolute HTTPS URLs")
		}
	}
	callback, _ := url.Parse(redirect)
	if callback.Path != "/auth/callback" {
		return nil, errors.New("redirect must end in /auth/callback")
	}
	return discover(db, issuer, id, secret, redirect)
}

func discover(db *sql.DB, issuer, id, secret, redirect string) (*Auth, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	provider, err := oidc.NewProvider(ctx, issuer)
	if err != nil {
		return nil, err
	}
	return &Auth{
		db: db,
		oauth: oauth2.Config{
			ClientID:     id,
			ClientSecret: secret,
			RedirectURL:  redirect,
			Endpoint:     provider.Endpoint(),
			Scopes:       []string{oidc.ScopeOpenID, "profile", "email"},
		},
		verifier: provider.Verifier(&oidc.Config{ClientID: id}),
	}, nil
}

func hash(s string) []byte { h := sha256.Sum256([]byte(s)); return h[:] }

func cookie(w http.ResponseWriter, name, value string, seconds int) {
	http.SetCookie(w, &http.Cookie{Name: name, Value: value, Path: "/", MaxAge: seconds, HttpOnly: true, Secure: true, SameSite: http.SameSiteLaxMode})
}

// Register mounts sign-in endpoints and authenticates requests before calling next.
func (a *Auth) Register(mux *http.ServeMux, next http.Handler) {
	if a.verifier != nil {
		mux.HandleFunc("GET /auth/login", a.login)
		mux.HandleFunc("GET /auth/callback", a.callback)
		mux.HandleFunc("POST /auth/logout", a.logout)
	}
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		owner, label, mode := "local", "Local", "local"
		switch {
		case a.verifier != nil:
			mode = "oidc"
			c, err := r.Cookie(sessionCookie)
			if err == nil {
				err = a.db.QueryRowContext(r.Context(), "SELECT owner,label FROM sessions WHERE digest=? AND expires>unixepoch()", hash(c.Value)).Scan(&owner, &label)
			}
			if err != nil {
				if !errors.Is(err, http.ErrNoCookie) && !errors.Is(err, sql.ErrNoRows) {
					http.Error(w, "Session lookup failed", 500)
					return
				}
				http.Error(w, "Sign in required", 401)
				return
			}
		case a.proxy:
			owner = r.Header.Get("Tailscale-User-Login")
			if owner == "" {
				http.Error(w, "Tailnet user required", 401)
				return
			}
			mode, label = "serve", owner
		default:
			if r.Host != "127.0.0.1:8787" && r.Host != "localhost:8787" {
				http.Error(w, "Unknown host", 403)
				return
			}
		}
		if r.URL.Path == "/api/me" && r.Method == "GET" {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]string{"mode": mode, "name": label})
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), identityKey{}, owner)))
	})
}

func (a *Auth) login(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	browser, state, nonce, pkce := rand.Text(), rand.Text(), rand.Text(), oauth2.GenerateVerifier()
	ctx := r.Context()
	a.db.ExecContext(ctx, "DELETE FROM logins WHERE expires<=unixepoch()")
	a.db.ExecContext(ctx, "DELETE FROM sessions WHERE expires<=unixepoch()")
	_, err := a.db.ExecContext(ctx, "INSERT INTO logins VALUES(?,?,?,?,unixepoch()+600)", hash(browser), state, nonce, pkce)
	if err != nil {
		http.Error(w, "Could not start login", 500)
		return
	}
	cookie(w, loginCookie, browser, 600)
	http.Redirect(w, r, a.oauth.AuthCodeURL(state, oidc.Nonce(nonce), oauth2.S256ChallengeOption(pkce)), http.StatusFound)
}

func (a *Auth) callback(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	fail := func() { http.Error(w, "Login failed or expired. Return to / to sign in again.", 400) }
	browser, err := r.Cookie(loginCookie)
	q := r.URL.Query()
	if err != nil || q.Get("code") == "" || q.Get("state") == "" || q.Get("error") != "" {
		fail()
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	var nonce, pkce string
	err = a.db.QueryRowContext(ctx, "DELETE FROM logins WHERE browser=? AND state=? AND expires>unixepoch() RETURNING nonce,verifier", hash(browser.Value), q.Get("state")).Scan(&nonce, &pkce)
	if err != nil {
		fail()
		return
	}
	cookie(w, loginCookie, "", -1)
	token, err := a.oauth.Exchange(ctx, q.Get("code"), oauth2.VerifierOption(pkce))
	if err != nil {
		fail()
		return
	}
	raw, _ := token.Extra("id_token").(string)
	id, err := a.verifier.Verify(ctx, raw)
	if err != nil || id.Subject == "" || id.Nonce != nonce {
		fail()
		return
	}
	var claims struct{ Name, Email, Azp string }
	if id.Claims(&claims) != nil || (claims.Azp != "" && claims.Azp != a.oauth.ClientID) || (len(id.Audience) > 1 && claims.Azp == "") {
		fail()
		return
	}
	label := claims.Name
	if label == "" {
		label = claims.Email
	}
	if label == "" {
		label = id.Subject
	}
	key, _ := json.Marshal([]string{id.Issuer, id.Subject})
	session := rand.Text()
	tx, err := a.db.BeginTx(ctx, nil)
	if err != nil {
		fail()
		return
	}
	defer tx.Rollback()
	if old, e := r.Cookie(sessionCookie); e == nil {
		if _, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE digest=?", hash(old.Value)); err != nil {
			fail()
			return
		}
	}
	_, err = tx.ExecContext(ctx, "INSERT INTO sessions VALUES(?,?,?,unixepoch()+28800)", hash(session), "oidc:"+string(key), label)
	if err != nil || tx.Commit() != nil {
		fail()
		return
	}
	cookie(w, sessionCookie, session, 28800)
	http.Redirect(w, r, "/", http.StatusSeeOther)
}

func (a *Auth) logout(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	if r.Header.Get("X-TicketMapster") != "1" {
		http.Error(w, "Invalid request", 403)
		return
	}
	if c, err := r.Cookie(sessionCookie); err == nil {
		if _, err = a.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE digest=?", hash(c.Value)); err != nil {
			http.Error(w, "Sign out failed", 500)
			return
		}
	}
	cookie(w, sessionCookie, "", -1)
	w.WriteHeader(204)
}
