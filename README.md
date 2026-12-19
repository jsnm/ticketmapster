# TicketMapster

Plan GitHub issues on a Gantt chart or dependency graph. One Go process embeds React and stores each user's projects in SQLite. Public repository imports are read-only.

## Development with Task

Install Go 1.26, Node.js 22.12+ with npm and [Task v3](https://taskfile.dev/). Run these commands from the repository root.

    task setup
    task dev

Open http://127.0.0.1:8787 with default settings. Restart task dev after edits to rebuild the embedded frontend. The server inherits your authentication and listener settings.

| Command | Purpose |
| --- | --- |
| `task` | List commands |
| `task setup` or `task deps` | Download and verify Go modules and install frontend dependencies from the lockfile |
| `task test` | Run React model and Go tests |
| `task race` | Run Go tests with the race detector |
| `task fmt` | Format Go files |
| `task lint` | Check formatting and run go vet |
| `task check` | Run tests and lint |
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

Choose Import issues and enter owner/repository. Repeat to refresh. GitHub supplies issue title, state and native blockers. Edit local prerequisites and inclusive dates by clicking an issue. Open external blockers appear in the editor and affect status. Only same-repository edges are drawn. Demo edits last until reload. The earlier browser-only prototype's localStorage remains separate.

The client reads up to 50 pages of 100 entries including PRs, skips PRs and fetches blocker lists where needed. Anonymous GitHub rate limits apply. Errors or cycles abort the refresh. Previously imported tickets missing from a refresh are retained. Local dates and edges survive sync. There is no GitHub writeback.

## API

- GET /healthz checks SQLite.
- GET /api/projects lists the current owner's projects with items and revision.
- POST /api/sync takes {"repo":"owner/repo"} and returns the merged project.
- PUT /api/plan accepts {"repo":"owner/repo","revision":1,"id":"42","start":"2026-12-16","end":"2026-12-17","local":["31"]}. Supply both dates or two empty strings. A stale revision returns 409.

Writes require Content-Type application/json and X-TicketMapster set to 1. Project IDs are scoped by owner. The store keeps one JSON snapshot per project in data/projects.db using WAL. Use SQLite backup or stop the server before copying the database.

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

## Source layout

- cmd/ticketmapster configures the listener and dependencies.
- internal/auth handles OIDC, session cookies and request identity.
- internal/server serves React and the planning API.
- internal/github imports issues and dependency edges.
- internal/store owns SQLite migrations, planning validation and merging.
- web contains React, Vite and the embedded asset package.

## Local tsidp development

Run `task tsidp:install` to build tsidp v0.0.23 under .tools. Go can download the required Go 1.27.5 toolchain automatically. Normal setup stays independent of tsidp.

1. Run `task tsidp:dev` in its own terminal. Follow the printed login URL to enroll ticketmapster-idp in your tailnet. Keep data/tsidp private and persistent. No Funnel is needed.
2. Visit the issuer URL printed by tsidp. Register a confidential client with the exact TicketMapster HTTPS callback. The [tsidp admin capability](https://github.com/tailscale/tsidp/tree/v0.0.23#setting-an-application-capability-grant) is required for admin access.
3. In the repository root create a private, Git-ignored .env.auth file (mode 600) or export the four variables below. Replace the example hostnames and credentials.
4. Run `task dev:auth` in a second terminal. It requires all four settings, builds React and starts Go on 127.0.0.1:18787. Leave SERVE_SOCKET unset. Use the HTTPS Serve URL configured above. Sign in and verify /api/me shows oidc.

```dotenv
OIDC_ISSUER=https://ticketmapster-idp.example.ts.net
OIDC_CLIENT_ID=replace-me
OIDC_CLIENT_SECRET=replace-me
OIDC_REDIRECT_URL=https://ticketmapster.example.ts.net:8443/auth/callback
```

The issuer and app are separate tailnet endpoints. Use the exact issuer returned by the provider's /.well-known/openid-configuration. Never put the secret in web/ or a VITE_ variable.
