# Go review checklist

Follow one write through the code before reviewing a change. For example, a
`PUT /api/plan` request passes through [authentication](../internal/auth/auth.go),
[request decoding](../internal/server/server.go), and
[the project transaction](../internal/store/projects.go). Inside that transaction,
[Apply and Validate](../internal/plan/plan.go) operate on a private copy. A rejected
batch must leave both the stored tickets and the revision unchanged.

## Package boundaries

- [ ] Can a reader find the route, the operation it calls, and the test for that operation by name?
- [ ] Keep flags, environment wiring, listeners and shutdown in the command. Return errors to the caller so deferred cleanup runs before exit.
- [ ] Keep HTTP status codes in handlers, GitHub response shapes in the client, and project SQL in the store. The planner should import none of those packages.
- [ ] Prefer concrete dependencies until a caller needs a smaller contract. Split a file by responsibility before adding another package.
- [ ] Document ownership, defaults and mutation where they matter. Can a caller tell whether a slice is safe to reuse after a failed operation?

## Requests and state

- [ ] Authenticate before reading a project. Check ownership before serving cached details, even when another user just fetched the same issue.
- [ ] Bound the whole request body. Reject trailing input and ambiguous batches. Keep the browser write headers covered by tests.
- [ ] Propagate the request context through network and SQL calls. Close each response body before fetching another page.
- [ ] Finish all GitHub requests before opening a write transaction. Merge into the latest snapshot so an edit made during a slow import survives.
- [ ] Check the revision and validate the complete graph before committing once. Preserve local dates, priority and prerequisites on refresh.
- [ ] Wrap errors with actionable context. Test error identity with `errors.Is` and keep database details out of HTTP responses.

## Evidence before merging

- [ ] Add a small table test for a rule and a boundary test for an observable failure. Use a temporary SQLite file or an HTTP test server where the real protocol matters.
- [ ] For a failed write, read back the snapshot. For a paginated import, fail a later page and check that no partial result escapes.
- [ ] Exercise cancellation and concurrent access without relying on sleeps. Run `task check`, `task race` and `task build`.
- [ ] Update the API and setup notes if the behavior changed. Record any live integration that still needs verification.
