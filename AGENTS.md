# TicketMapster design constitution

Keep TicketMapster easy to run as one Go binary with an embedded web app and
SQLite. A reader should be able to trace a user action from its route to the
rule it enforces and the test that proves it.

## Keep responsibilities clear

- Let `cmd/ticketmapster` own startup, listeners and shutdown. Return errors
  to `main` so cleanup runs before the process exits.
- Register routes together in `internal/server`. Keep identity in `internal/auth`,
  GitHub wire formats in `internal/github` and project SQL in `internal/store`.
- Keep `internal/plan` independent of HTTP and SQLite. The server validates
  the complete plan even when the UI has already checked an edit.
- Prefer standard Go packages and concrete types. Split files by responsibility.
  Introduce an interface when a caller has a specific need for one.

## Protect each owner's work

- Derive ownership from the authenticated request. Check access before reading
  cached issue details. A cache hit proves nothing about the caller.
- Finish GitHub requests before opening a write transaction. Merge a complete
  import into the latest snapshot so edits made during a slow sync survive.
  Preserve local dates, priority and prerequisites.
- Check the revision and validate the entire edit batch in one transaction.
  A rejected edit must leave both the tickets and the revision unchanged.
- Pass request contexts through network and database calls. Bound input and
  waits. Include useful context in errors and keep secrets and SQL details
  out of responses.
- Treat GitHub as read-only. To add a local planning field, put it on
  `plan.Ticket`, carry it through `Merge`, accept it in edits as a pointer so
  an omitted value is preserved, check it in `Validate` and test a re-sync.
- Anonymous GitHub access allows 60 requests an hour. Prefer data the issue
  list already returns, cache read-only details and report a rate limit as one.

## Keep the web app consistent

- Put planning rules such as layout, scheduling, conflicts and capacity in
  pure functions in `web/model.js` with `node --test` coverage. Let
  `main.jsx` render and wire events. The server still validates every write.
- Use the theme tokens in `style.css`. Define a new color for both light and
  dark themes, and keep rows dense with one accent color.
- Keep it keyboard-first. Give each new action a command menu entry, and a
  single-key shortcut in the footer hints if it is frequent. Mark issue rows
  and cards with `data-nav` and `data-id` so J/K and row shortcuts work.
- Keep browser-only preferences in `localStorage` under `tm:` keys, with the
  repository in the key when the preference is per project. Shared planning
  data belongs on the server.
- Render GitHub HTML only through the `Html` component, which sanitizes it with
  DOMPurify. Never pass other untrusted text to `dangerouslySetInnerHTML`.
- Check UI changes in a browser in light and dark themes and at a narrow width.

## Work safely in the dev environment

- `task dev` hot-reloads the web app but not Go. Restart it after Go changes.
- Leave servers and tsidp you did not start running. The developer may be
  signed in through Tailscale Serve on port 18787. Run one tsidp per
  `data/tsidp`; two nodes sharing that state keep logging each other out.
- `data/` holds real projects, sessions and tsidp state. Never commit it. For
  experiments, run the binary from a temporary directory, because it opens
  `data/projects.db` relative to the working directory. Before editing the
  real database directly, take a `.backup`, write only if the revision still
  matches and increment it.

## Show that changes work

Test rules beside their implementation. For changes that cross a boundary,
exercise it with a temporary SQLite database or an HTTP test server. For a
failed write, read the project back and check what persisted.

Run `task check` for code changes, `task race` for Go changes and `task build`
when packaging or embedded assets change. Report any checks left unverified.
Update the README when setup or API behavior changes.

Commit each atomic piece of functionality straight to `main`, check that each
commit passes on its own, then push. Explain what changed and why.

See the [Go review checklist](docs/go-review.md) for a walkthrough of a plan edit.
