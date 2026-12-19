package auth

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/go-jose/go-jose/v4"
	"github.com/go-jose/go-jose/v4/jwt"
	"github.com/jsnm/ticketmapster/internal/store"
	"golang.org/x/oauth2"
)

func TestOIDC(t *testing.T) {
	db, err := store.Open(filepath.Join(t.TempDir(), "auth.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	signer, err := jose.NewSigner(jose.SigningKey{Algorithm: jose.RS256, Key: key}, nil)
	if err != nil {
		t.Fatal(err)
	}
	// The simulated authorization code carries the nonce and PKCE challenge.
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		issuer := "http://" + r.Host
		w.Header().Set("Content-Type", "application/json")
		enc := json.NewEncoder(w)
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			enc.Encode(map[string]string{"issuer": issuer, "authorization_endpoint": issuer + "/authorize", "token_endpoint": issuer + "/token", "jwks_uri": issuer + "/keys"})
		case "/keys":
			enc.Encode(jose.JSONWebKeySet{Keys: []jose.JSONWebKey{{Key: &key.PublicKey, Use: "sig", Algorithm: "RS256"}}})
		case "/token":
			nonce, challenge, _ := strings.Cut(r.FormValue("code"), ".")
			if challenge != oauth2.S256ChallengeFromVerifier(r.FormValue("code_verifier")) {
				w.WriteHeader(400)
				return
			}
			token, e := jwt.Signed(signer).Claims(map[string]any{"iss": issuer, "sub": "alice", "aud": "app", "exp": time.Now().Unix() + 600, "iat": time.Now().Unix(), "nonce": nonce, "name": "Alice"}).Serialize()
			if e != nil {
				t.Error(e)
				return
			}
			enc.Encode(map[string]string{"access_token": "test", "token_type": "Bearer", "id_token": token})
		default:
			http.NotFound(w, r)
		}
	}))
	defer provider.Close()
	a, err := discover(db, provider.URL, "app", "secret", "https://app.test/auth/callback")
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	a.Register(mux, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.Contains(Owner(r), "alice") {
			t.Error("unexpected owner")
		}
	}))
	call := func(method, path string, c *http.Cookie, status int) *http.Response {
		t.Helper()
		r := httptest.NewRequest(method, "https://app.test"+path, nil)
		r.Header.Set("Tailscale-User-Login", "spoof")
		if method == "POST" {
			r.Header.Set("X-TicketMapster", "1")
		}
		if c != nil {
			r.AddCookie(c)
		}
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("%s got %d %s", path, w.Code, w.Body.String())
		}
		return w.Result()
	}
	call("GET", "/api/me", nil, 401)
	login := func(bad bool) *http.Cookie {
		t.Helper()
		res := call("GET", "/auth/login", nil, 302)
		loc, e := res.Location()
		if e != nil {
			t.Fatal(e)
		}
		q := loc.Query()
		if q.Get("code_challenge_method") != "S256" || q.Get("nonce") == "" {
			t.Fatal(q)
		}
		browser := res.Cookies()[0]
		nonce := q.Get("nonce")
		if bad {
			nonce = "wrong"
		}
		callback := "/auth/callback?" + url.Values{"state": {q.Get("state")}, "code": {nonce + "." + q.Get("code_challenge")}}.Encode()
		call("GET", callback, nil, 400)
		call("GET", "/auth/callback?state=wrong&code=x", browser, 400)
		if bad {
			call("GET", callback, browser, 400)
			return nil
		}
		res = call("GET", callback, browser, 303)
		call("GET", callback, browser, 400)
		for _, c := range res.Cookies() {
			if c.Name == sessionCookie && c.HttpOnly && c.Secure && c.SameSite == http.SameSiteLaxMode {
				return c
			}
		}
		t.Fatal("missing secure session")
		return nil
	}
	login(true)
	session := login(false)
	call("GET", "/api/me", session, 200)
	call("GET", "/api/projects", session, 200)
	call("POST", "/auth/logout", session, 204)
	call("GET", "/api/me", session, 401)
	session = login(false)
	if _, err = db.Exec("UPDATE sessions SET expires=0"); err != nil {
		t.Fatal(err)
	}
	call("GET", "/api/me", session, 401)
}
func TestPartialConfig(t *testing.T) {
	t.Setenv("OIDC_CLIENT_SECRET", "")
	t.Setenv("OIDC_CLIENT_ID", "configured")
	if _, err := Configure(nil, true); err == nil {
		t.Fatal("unexpected fallback")
	}
}
