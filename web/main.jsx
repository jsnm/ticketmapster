import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import { today, iso, num, layout, example } from "./model";
import "./style.css";

const dateLabel = (n) =>
  new Date(iso(n)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const state = (t, items) =>
  t.done
    ? "Closed"
    : t.external?.length || items.some((x) => t.deps.includes(x.id) && !x.done)
      ? "Blocked"
      : "Open";

function Timeline({ items, edit }) {
  const dates = items.filter((t) => t.start);
  const first = Math.min(...dates.map((t) => num(t.start)), today()) - 1;
  const last =
    Math.max(...dates.map((t) => num(t.end)), today() + 1, first + 20) + 1;
  const count = last - first + 1;
  const step = Math.ceil(count / 25);
  const pct = (n) => (100 * n) / count + "%";
  return (
    <div className="scroll">
      <div className="timeline">
        <div className="row axis">
          <strong>Issue</strong>
          <div className="track">
            {Array.from({ length: Math.ceil(count / step) }, (_, i) => {
              const n = first + i * step;
              return (
                <span
                  key={n}
                  style={{ left: pct(i * step) }}
                  className={n === today() ? "now" : ""}
                >
                  {i === 0 || step > 1 || iso(n).endsWith("01")
                    ? dateLabel(n)
                    : iso(n).slice(-2)}
                </span>
              );
            })}
          </div>
        </div>
        {items.map((t) => (
          <button
            key={t.id}
            className="row"
            title={t.title}
            onClick={() => edit(t)}
          >
            <strong>
              <small>#{t.id}</small> {t.title}
            </strong>
            <div className="track" style={{ "--tick": pct(step) }}>
              <i style={{ left: pct(today() - first + 0.5) }} />
              {t.start ? (
                <b
                  className={state(t, items)}
                  style={{
                    left: pct(num(t.start) - first),
                    width: pct(num(t.end) - num(t.start) + 1),
                  }}
                  title={t.start + " – " + t.end}
                >
                  {state(t, items)}
                </b>
              ) : (
                <em>+ Schedule</em>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function Graph({ items, edit }) {
  const columns = layout(items);
  const positions = {};
  const height = Math.max(...columns.map((c) => c.length)) * 116 + 48;
  columns.forEach((col, i) =>
    col.forEach((t, j) => {
      positions[t.id] = {
        left: 24 + i * 274,
        top: (height - col.length * 116) / 2 + j * 116 + 14,
      };
    }),
  );
  const width = columns.length * 274;
  return (
    <div className="scroll grid">
      <div style={{ width, height, position: "relative" }}>
        <svg width={width} height={height} aria-hidden="true">
          <defs>
            <marker
              id="arrow"
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3"
              orient="auto"
            >
              <path d="M0 0L6 3L0 6Z" fill="#8190aa" />
            </marker>
          </defs>
          {items.flatMap((t) =>
            t.deps.map((id) => {
              const a = positions[id],
                b = positions[t.id];
              const x = a.left + 220,
                y = a.top + 44,
                X = b.left,
                Y = b.top + 44;
              const d =
                X - x > 60
                  ? "M" +
                    x +
                    " " +
                    y +
                    " h24 V" +
                    10 +
                    " H" +
                    (X - 24) +
                    " V" +
                    Y +
                    " H" +
                    X
                  : "M" +
                    x +
                    " " +
                    y +
                    " C" +
                    (x + 34) +
                    " " +
                    y +
                    " " +
                    (X - 34) +
                    " " +
                    Y +
                    " " +
                    X +
                    " " +
                    Y;
              return (
                <path
                  key={id + "-" + t.id}
                  d={d}
                  fill="none"
                  stroke="#8190aa"
                  strokeWidth="1.5"
                  markerEnd="url(#arrow)"
                />
              );
            }),
          )}
        </svg>
        {items.map((t) => (
          <button
            title={t.title}
            className="node"
            key={t.id}
            style={positions[t.id]}
            onClick={() => edit(t)}
          >
            <small>#{t.id}</small>
            <label className={state(t, items)}>{state(t, items)}</label>
            <strong>{t.title}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}

function Modal({ close, children }) {
  const ref = useRef();
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <button className="exit" onClick={close} aria-label="Close">
        ×
      </button>
      {children}
    </dialog>
  );
}

function Editor({ ticket, items, save, close, repo }) {
  const [draft, set] = useState(ticket),
    [error, warn] = useState("");
  async function submit(e) {
    e.preventDefault();
    if (!!draft.start !== !!draft.end || draft.start > draft.end)
      return warn("Choose both dates in order, or clear both.");
    const updated = items.map((t) => (t.id === draft.id ? draft : t));
    try {
      layout(updated);
      await save(draft, updated);
    } catch (e) {
      warn(e.message);
    }
  }
  return (
    <Modal close={close}>
      <form onSubmit={submit}>
        <small>
          {repo} / #{draft.id}
        </small>
        <h2>{draft.title}</h2>
        {repo !== "Demo" && (
          <a
            href={"https://github.com/" + repo + "/issues/" + draft.id}
            target="_blank"
            rel="noreferrer"
          >
            View on GitHub ↗
          </a>
        )}
        <section>
          {["start", "end"].map((k) => (
            <label key={k}>
              {k === "start" ? "Start" : "Finish"}
              <input
                type="date"
                value={draft[k]}
                onChange={(e) => set({ ...draft, [k]: e.target.value })}
              />
            </label>
          ))}
        </section>
        <h3>Depends on</h3>
        {draft.external?.length > 0 && (
          <p>External blockers: {draft.external.join(", ")}</p>
        )}
        <div className="choices">
          {items
            .filter((t) => t.id !== draft.id)
            .map((t) => (
              <label key={t.id}>
                <input
                  type="checkbox"
                  disabled={draft.github?.includes(t.id)}
                  checked={draft.deps.includes(t.id)}
                  onChange={(e) =>
                    set({
                      ...draft,
                      deps: e.target.checked
                        ? [...draft.deps, t.id]
                        : draft.deps.filter((id) => id !== t.id),
                    })
                  }
                />
                #{t.id} {t.title}{" "}
                {draft.github?.includes(t.id) ? " · GitHub" : ""}
              </label>
            ))}
          {items.length === 1 && "No other issues yet."}
        </div>
        <p role="alert">{error}</p>
        <button className="primary">Save changes</button>
      </form>
    </Modal>
  );
}

function Import({ close, load, repo }) {
  const [busy, set] = useState(false),
    [error, warn] = useState("");
  async function submit(e) {
    e.preventDefault();
    const name = e.target.repo.value.trim().toLowerCase();
    set(true);
    try {
      await load(name);
    } catch (e) {
      set(false);
      warn(e.message);
    }
  }
  return (
    <Modal close={close}>
      <form onSubmit={submit}>
        <h2>Import GitHub issues</h2>
        <p>
          Import public issues and GitHub blockers (up to 5,000 entries). Pull
          requests are skipped. Refreshing keeps your dates and dependencies.
        </p>
        <label>
          Repository
          <input
            name="repo"
            required
            placeholder="owner/repository"
            defaultValue={repo === "Demo" ? "" : repo}
            disabled={busy}
          />
        </label>
        <p role="alert">{error}</p>
        <button className="primary" disabled={busy}>
          {busy ? "Importing…" : "Import issues"}
        </button>
      </form>
    </Modal>
  );
}

async function api(path, body) {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method: path === "sync" ? "POST" : "PUT",
          headers: {
            "Content-Type": "application/json",
            "X-TicketMapster": "1",
          },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (response.status === 401) {
    const reason = (await response.text()).trim();
    if (reason === "Sign in required")
      window.dispatchEvent(new Event("signedout"));
    throw Error(reason);
  }
  if (!response.ok) throw Error(await response.text());
  return response.json();
}
function App() {
  const [user, setUser] = useState();
  const [error, warn] = useState("");
  useEffect(() => {
    const expire = () => setUser(null);
    window.addEventListener("signedout", expire);
    api("me")
      .then(setUser)
      .catch((e) => warn(e.message));
    return () => window.removeEventListener("signedout", expire);
  }, []);
  if (user === null)
    return (
      <main>
        <img src="/favicon.png" width="64" alt="" />
        <h1>TicketMapster</h1>
        <p>Sign in to open your projects.</p>
        <a className="primary" href="/auth/login">
          Sign in with Tailscale
        </a>
      </main>
    );
  if (!user) return <main>{error || "Loading account…"}</main>;
  return <Planner user={user} />;
}
function Planner({ user }) {
  async function logout() {
    try {
      const r = await fetch("/auth/logout", {
        method: "POST",
        headers: { "X-TicketMapster": "1" },
      });
      if (!r.ok) throw Error("Unable to sign out");
      window.location.replace("/");
    } catch (e) {
      warn(e.message);
    }
  }

  const [db, set] = useState({
    repo: "Demo",
    projects: { Demo: { items: example() } },
  });
  const [message, warn] = useState("Loading projects…");
  const [view, switchView] = useState("Gantt"),
    [modal, open] = useState(null);
  const { repo, projects } = db;
  const { items, revision } = projects[repo];
  useEffect(() => {
    api("projects")
      .then((list) => {
        set((old) => ({
          repo: list[0]?.repo || "Demo",
          projects: {
            ...old.projects,
            ...Object.fromEntries(list.map((p) => [p.repo, p])),
          },
        }));
        warn("");
      })
      .catch((e) => warn("Could not load projects. " + e.message));
  }, []);
  function save(p) {
    set((old) => ({
      repo: p.repo,
      projects: { ...old.projects, [p.repo]: p },
    }));
    open(null);
  }
  const Chart = view === "Gantt" ? Timeline : Graph;
  return (
    <>
      <header>
        <div>
          <img width="35" height="35" src="/favicon.png" alt="" /> TicketMapster
        </div>
        <select
          aria-label="Repository"
          value={repo}
          onChange={(e) => set({ ...db, repo: e.target.value })}
        >
          {Object.keys(projects).map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
        <button className="primary" onClick={() => open("import")}>
          ＋ Import issues
        </button>
        <small>{user.name}</small>
        {user.mode === "oidc" && <button onClick={logout}>Sign out</button>}
      </header>
      <main>
        {message && <p role="alert">{message}</p>}
        <small>{repo === "Demo" ? "SAMPLE PROJECT" : "GITHUB ISSUES"}</small>
        <article>
          <h1>{repo === "Demo" ? "Beta release" : repo}</h1>
          <nav>
            {["Gantt", "DAG"].map((v) => (
              <button
                key={v}
                aria-pressed={view === v}
                onClick={() => switchView(v)}
              >
                {v}
              </button>
            ))}
          </nav>
        </article>
        <aside>
          {items.length} issues{" "}
          {["Open", "Blocked", "Closed"].map((s) => (
            <span key={s}>
              <u className={s} />
              {items.filter((t) => state(t, items) === s).length} {s}
            </span>
          ))}
        </aside>
        <Chart items={items} edit={open} />
        <footer>
          Click an issue to edit dates and prerequisites.{" "}
          {view === "DAG" ? "Arrows point from prerequisite to dependent." : ""}{" "}
          {repo === "Demo"
            ? "Demo changes last until reload."
            : "Saved in SQLite. GitHub dependencies are read-only."}
        </footer>
      </main>
      {modal === "import" ? (
        <Import
          repo={repo}
          close={() => open(null)}
          load={async (name) => save(await api("sync", { repo: name }))}
        />
      ) : (
        modal && (
          <Editor
            repo={repo}
            items={items}
            ticket={modal}
            close={() => open(null)}
            save={async (draft, rows) => {
              if (repo === "Demo") return save({ repo, items: rows });
              const local = [
                ...new Set([
                  ...(draft.local || []).filter((id) =>
                    draft.github?.includes(id),
                  ),
                  ...draft.deps.filter((id) => !draft.github?.includes(id)),
                ]),
              ];
              save(
                await api("plan", {
                  repo,
                  revision,
                  id: draft.id,
                  start: draft.start,
                  end: draft.end,
                  local,
                }),
              );
            }}
          />
        )
      )}
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
