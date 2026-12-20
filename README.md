# TicketMapster

TicketMapster shows which GitHub issues you can start now and which are waiting on other work. A Go service imports issues and their blockers from the GitHub REST API. You can explore the dependency graph, add prerequisites and schedule work on a Gantt chart. Your edits stay in SQLite and never change the GitHub repository.

**Try it on TicketMapster itself.** [Run the app locally](#development-with-task), choose **Import repository** and enter `jsnm/ticketmapster`. Pick a blocked issue from the [project roadmap](https://github.com/jsnm/ticketmapster/issues), follow its dependencies, then save a start and end date and click **Refresh**. The dates stay in your plan even as GitHub issues change.

## How the GitHub integration works

The [Go client](internal/github/client.go) pages through a public repository’s issues, skips pull requests and fetches blocker lists for issues that may have dependencies. The server merges those changes with your local dates and prerequisites. If a GitHub request fails or the combined dependencies form a cycle, the previous plan stays intact.

[`TestSyncPlan`](internal/server/server_test.go) uses a local HTTP server to simulate GitHub. It puts two dependent issues on separate pages and mixes in a pull request, so you can trace the import without a GitHub account.

## How this was built

I set the scope, design constraints and acceptance criteria. Claude Code wrote most of the implementation. I tested sign-in on a real tailnet with [tsidp](https://github.com/tailscale/tsidp) as the OpenID Connect provider. The [authentication code](internal/auth/auth.go) also supports identity headers from Tailscale Serve.

I use the [project issues](https://github.com/jsnm/ticketmapster/issues) to track known limitations and the work needed before production use. Run `task check` for tests and lint, and `task race` for Go’s race detector.

## Development with Task

Install Go 1.26, Node.js 22.12+ with npm and [Task v3](https://taskfile.dev/). Run these commands from the repository root.

    task setup
    task dev AUTH=local

`task dev` runs the Go server and Vite together. Vite serves React with hot reloading and forwards /api, /auth and /healthz to Go. Go changes still need a restart.

- `task dev` signs in with tsidp. It needs .env.auth (see [Local tsidp development](#local-tsidp-development)). Vite listens on 127.0.0.1:18787, where Tailscale Serve points, and Go listens on the Unix socket data/dev.sock. Open the HTTPS Serve URL.
- `task dev AUTH=local` uses one local identity without sign-in. Go listens on 127.0.0.1:8787 and Vite on http://127.0.0.1:5187. Open the Vite URL.

| Command | Purpose |
| --- | --- |
| `task` | List commands |
| `task setup` or `task deps` | Download and verify Go modules and install frontend dependencies from the lockfile |
| `task test` | Run React model and Go tests |
| `task race` | Run Go tests with the race detector |
| `task fmt` | Format Go files |
| `task lint` | Check formatting and run go vet |
| `task check` | Run tests and lint |
| `task dev` | Run Go and Vite with hot reloading, signing in with tsidp |
| `task dev AUTH=local` | The same with one local identity and no sign-in |
| `task web:build` | Build the React bundle |
| `task build` | Compile the standalone binary |
| `task clean` | Remove the binary and web/dist while preserving SQLite data |

## Build and run without Task

    cd web
    npm ci
    npm test
    npm run build
    cd ..
    go test ./...
    go build -o ticketmapster ./cmd/ticketmapster
    ./ticketmapster

Open http://127.0.0.1:8787. The authentication dependencies use Go 1.26. Build the React bundle before running Go tests. The web package embeds web/dist.

## Planning

Choose **Import repository** and enter `owner/repository`. Click **Refresh** to sync again. GitHub supplies issue title, state and native blockers. Edit local prerequisites and inclusive dates by clicking an issue. Open external blockers appear in the editor and affect status. Only same-repository edges are drawn. Demo edits last until reload. The earlier browser-only prototype's localStorage remains separate.

The client reads up to 50 pages of 100 entries including PRs, skips PRs and fetches blocker lists where needed. Anonymous GitHub rate limits apply. Errors or cycles abort the refresh. Previously imported tickets missing from a refresh are retained. Local dates and edges survive sync. There is no GitHub writeback.

## API

- `GET /healthz` checks SQLite.
- `GET /api/projects` lists the current owner's projects with items and revision.
- `GET /api/issue?repo=owner/repo&id=42` returns a description and up to 100 comments for an imported issue. Details are cached for up to five minutes.
- `POST /api/sync` takes `{"repo":"owner/repo"}` and returns the merged project.
- `PUT /api/plan` saves one edit or an atomic batch. A stale revision returns 409.

A single edit replaces the dates and local prerequisites. Supply both dates or two empty strings. Priority is optional. Omit it to preserve the current value, use 0 to clear it, or choose 1 (urgent) through 4 (low).

```json
{"repo":"owner/repo","revision":1,"id":"42","start":"2026-12-16","end":"2026-12-17","local":["31"]}
```

Auto-schedule sends a nonempty batch with one edit per issue.

```json
{
  "repo": "owner/repo",
  "revision": 2,
  "plans": [
    {"id":"31","start":"2026-12-14","end":"2026-12-15","local":[]},
    {"id":"42","start":"2026-12-16","end":"2026-12-17","local":["31"]}
  ]
}
```

For both write endpoints, use lowercase `owner/repo` names and send one JSON object of at most 128 KiB with `Content-Type: application/json` and `X-TicketMapster: 1`. Project IDs are scoped by owner. The store keeps one JSON snapshot per project in data/projects.db using WAL. Use SQLite backup or stop the server before copying the database.

## Sign in with tsidp

Register a confidential OIDC client in tsidp. Use the public HTTPS origin of the app and the exact callback path /auth/callback. Both the browser and Go server must be able to reach the issuer. Supply the secret through your process environment. Keep credentials out of Vite variables and the repository.

    export OIDC_ISSUER=https://idp.example.ts.net
    export OIDC_CLIENT_ID=your-client-id
    export OIDC_REDIRECT_URL=https://ticketmapster.example.ts.net:8443/auth/callback
    # Export OIDC_CLIENT_SECRET from your secret manager before starting.
    TAILSCALE_SERVE=1 ./ticketmapster

Use your actual hostnames. Point Tailscale Serve at the loopback listener on the same machine if a route is needed.

    tailscale serve --bg --https=8443 http://127.0.0.1:18787

With OIDC configured, the API accepts only an active application session and ignores proxy identity headers. A partial configuration or failed discovery stops startup. The frontend initiates GET /auth/login. The authorization code flow binds the browser to a single-use ten-minute transaction with state, nonce and PKCE. GET /auth/callback sets a secure HTTP-only cookie. GET /api/me returns the sign-in mode and display name. POST /auth/logout requires X-TicketMapster set to 1 and revokes the local session. The upstream identity provider may still be signed in.

Sessions expire after eight hours. SQLite stores hashes of session tokens. Protect the database, which also holds pending login secrets. Back up before upgrading. Schema version 2 adds login and session tables. Earlier projects retain their owners. OIDC keys use issuer and subject, so previous local and Serve projects stay separate. Verify ownership before any manual reassignment.

## Other modes

With all four OIDC variables unset, the default standalone server binds to 127.0.0.1:8787 under one local identity. Never forward this mode. TAILSCALE_SERVE=1 binds to 127.0.0.1:18787 and SERVE_SOCKET selects a Unix socket. Without OIDC, either proxy mode requires Tailscale-User-Login and trusts the proxy. Processes with access to the listener can forge this header. Only use header mode on a trusted host.

## Roadmap

Planned work is tracked in [GitHub issues](https://github.com/jsnm/ticketmapster/issues). Highlights include authenticated and rate-limit-aware GitHub sync, structured logging and metrics, CI with vulnerability scanning, an embedded tsnet mode that takes identity from the tailnet directly, writing dependencies back to GitHub, and a threat model with a review checklist for agent-written changes.

## Source layout

See the [Go review checklist](docs/go-review.md) for a walkthrough of a plan edit and the invariants covered by tests.

- cmd/ticketmapster configures the listener and dependencies. On SIGINT or SIGTERM it gives active requests up to ten seconds to finish.
- internal/auth handles OIDC, session cookies and request identity.
- internal/server serves React and the planning API.
- internal/github imports issues and dependency edges.
- internal/plan merges issues, applies edits and validates the dependency graph.
- internal/store owns SQLite migrations and owner-scoped project transactions.
- web contains React, Vite and the embedded asset package.

## Local tsidp development

Run `task tsidp:install` to build tsidp v0.0.23 under .tools. Go can download the required Go 1.27.5 toolchain automatically. Normal setup stays independent of tsidp.

1. Run `task tsidp:dev` in its own terminal. Follow the printed login URL to enroll ticketmapster-idp in your tailnet. Keep data/tsidp private and persistent. No Funnel is needed.
2. Grant yourself the tsidp admin capability, then visit the issuer URL printed by tsidp and register a confidential client with the exact TicketMapster HTTPS callback. Without the grant, tsidp answers `403 access_denied: application capability not granted`. Add a grant like this to your tailnet policy file, using the tsidp node's Tailscale IP or a tag as the destination (see the [tsidp documentation](https://github.com/tailscale/tsidp/tree/v0.0.23#setting-an-application-capability-grant)):

   ```jsonc
   "grants": [
     {
       "src": ["you@example.com"],
       "dst": ["100.x.y.z"],
       "app": {
         "tailscale.com/cap/tsidp": [{ "allow_admin_ui": true }]
       }
     }
   ]
   ```
3. In the repository root create a private, Git-ignored .env.auth file (mode 600) or export the four variables below. Replace the example hostnames and credentials.
4. Run `task dev` in a second terminal. It requires all four settings, starts Vite on 127.0.0.1:18787 behind the Serve URL configured above and runs Go on data/dev.sock. Sign in and verify /api/me shows oidc. To run the embedded build without Vite, use `TAILSCALE_SERVE=1 go run ./cmd/ticketmapster` with the same variables.

```dotenv
OIDC_ISSUER=https://ticketmapster-idp.example.ts.net
OIDC_CLIENT_ID=replace-me
OIDC_CLIENT_SECRET=replace-me
OIDC_REDIRECT_URL=https://ticketmapster.example.ts.net:8443/auth/callback
```

The issuer and app are separate tailnet endpoints. Use the exact issuer returned by the provider's /.well-known/openid-configuration. Never put the secret in web/ or a VITE_ variable.

### Troubleshooting

- **The app URL does not load.** Serve publishes the app on the port given to `tailscale serve`, 8443 above. Open `https://<machine>.<tailnet>.ts.net:8443/`, not the bare hostname. `tailscale serve status` shows the mapping.
- **`task dev` exits with `context deadline exceeded` fetching openid-configuration.** The server could not reach the issuer at startup. Check that the tsidp node is online with `tailscale status` or `tailscale ping ticketmapster-idp`. If tsidp's node was logged out, its log in data/tsidp asks you to visit a login URL again. Disabling key expiry for the tsidp node avoids repeats.
- **The redirect is rejected.** The client's registered redirect URI, OIDC_REDIRECT_URL and the browser origin must match exactly, including the port.
