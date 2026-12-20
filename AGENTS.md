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

## Show that changes work

Test rules beside their implementation. For changes that cross a boundary,
exercise it with a temporary SQLite database or an HTTP test server. For a
failed write, read the project back and check what persisted.

Run `task check` for code changes, `task race` for Go changes and `task build`
when packaging or embedded assets change. Report any checks left unverified.
Update the README when setup or API behavior changes.

See the [Go review checklist](docs/go-review.md) for a walkthrough of a plan edit.
