import React, { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { today, iso, num, layout, example } from "./model";
import "./style.css";

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const MOD = isMac ? "⌘" : "Ctrl";
const STATES = ["Open", "Blocked", "Closed"];

const state = (t, items) =>
  t.done
    ? "Closed"
    : t.external?.length || items.some((x) => t.deps.includes(x.id) && !x.done)
      ? "Blocked"
      : "Open";
const shortDate = (n) =>
  new Date(iso(n)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const typing = (el) =>
  ["INPUT", "TEXTAREA", "SELECT"].includes(el?.tagName) || el?.isContentEditable;
const projectName = (repo) => (repo === "Demo" ? "Sample project" : repo);
const initials = (name = "") =>
  name
    .replace(/@.*/, "")
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join("") || "?";

function StatusIcon({ status, size = 14 }) {
  const common = { width: size, height: size, viewBox: "0 0 14 14", "aria-hidden": true };
  if (status === "Closed")
    return (
      <svg {...common} className="status Closed">
        <circle cx="7" cy="7" r="6" fill="currentColor" />
        <path d="M4.4 7.2l1.8 1.8 3.4-3.6" fill="none" stroke="var(--panel)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (status === "Blocked")
    return (
      <svg {...common} className="status Blocked">
        <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M4.5 7h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  return (
    <svg {...common} className="status Open">
      <circle cx="7" cy="7" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

const Kbd = ({ children }) => <kbd>{children}</kbd>;

function Empty({ title, children }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

/* ---------- Timeline ---------- */

const DAY = 28;
const LABEL = 340;

function Timeline({ items, edit }) {
  const ref = useRef();
  const now = today();
  const dates = items.filter((t) => t.start);
  const first = Math.min(...dates.map((t) => num(t.start)), now) - 3;
  const last = Math.max(...dates.map((t) => num(t.end)), now, first + 34) + 7;
  const days = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const width = days.length * DAY;
  const x = (n) => (n - first) * DAY;
  const weekend = (n) => [0, 6].includes(new Date(n * 86400000).getUTCDay());
  const months = days
    .filter((n, i) => i === 0 || iso(n).endsWith("-01"))
    .map((n) => ({
      n,
      label: new Date(iso(n)).toLocaleDateString("en-US", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }),
    }));

  useEffect(() => {
    const el = ref.current;
    const label = el?.querySelector(".tl-corner")?.offsetWidth ?? LABEL;
    if (el) el.scrollLeft = Math.max(0, x(now) - Math.max(0, el.clientWidth - label) * 0.3);
  }, []);

  return (
    <div className="tl" ref={ref}>
      <div className="tl-inner" style={{ width: LABEL + width }}>
        <div className="tl-head">
          <div className="tl-corner">Issue</div>
          <div className="tl-scale" style={{ width }}>
            <div className="tl-months">
              {months.map((m) => (
                <span key={m.n} style={{ left: x(m.n) }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div className="tl-days">
              {days.map((n) => (
                <span
                  key={n}
                  style={{ width: DAY }}
                  className={(n === now ? "today " : "") + (weekend(n) ? "weekend" : "")}
                >
                  {Number(iso(n).slice(-2))}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="tl-body">
          <div className="tl-grid" style={{ left: LABEL, width }} aria-hidden="true">
            {days.filter(weekend).map((n) => (
              <i key={n} style={{ left: x(n), width: DAY }} />
            ))}
            <b style={{ left: x(now) + DAY / 2 }} />
          </div>
          {items.map((t) => {
            const s = state(t, items);
            return (
              <button key={t.id} data-nav className="tl-row" onClick={() => edit(t)}>
                <span className="tl-label">
                  <StatusIcon status={s} />
                  <span className="id">#{t.id}</span>
                  <span className="title" title={t.title}>
                    {t.title}
                  </span>
                </span>
                <span className="tl-track" style={{ width }}>
                  {t.start ? (
                    <>
                      <span
                        className={"bar " + s}
                        style={{
                          left: x(num(t.start)) + 2,
                          width: (num(t.end) - num(t.start) + 1) * DAY - 4,
                        }}
                        title={shortDate(num(t.start)) + " – " + shortDate(num(t.end))}
                      />
                      <span className="bar-label" style={{ left: x(num(t.end) + 1) + 6 }}>
                        {t.title}
                        <span>
                          {shortDate(num(t.start))} – {shortDate(num(t.end))}
                        </span>
                      </span>
                    </>
                  ) : (
                    <span className="bar ghost" style={{ left: x(now) + 4 }}>
                      Schedule
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/* ---------- Graph ---------- */

const COL = 264, NODE_W = 220, NODE_H = 64, GAP = 84, PAD = 32;

function Graph({ items, edit }) {
  const [hover, setHover] = useState(null);
  let columns;
  try {
    columns = layout(items);
  } catch (e) {
    return <Empty title="The graph can't be drawn">{e.message}</Empty>;
  }
  const tallest = Math.max(1, ...columns.map((c) => c.length));
  const height = tallest * GAP + PAD * 2;
  const width = PAD * 2 + (columns.length - 1) * COL + NODE_W;
  const pos = {};
  columns.forEach((col, i) =>
    col.forEach((t, j) => {
      pos[t.id] = {
        left: PAD + i * COL,
        top: (height - col.length * GAP) / 2 + j * GAP + (GAP - NODE_H) / 2,
      };
    }),
  );
  const near = new Set(
    hover
      ? [hover, ...items.find((t) => t.id === hover).deps, ...items.filter((t) => t.deps.includes(hover)).map((t) => t.id)]
      : [],
  );
  const edges = items.flatMap((t) =>
    t.deps.map((id) => {
      const a = pos[id], b = pos[t.id];
      const x = a.left + NODE_W, y = a.top + NODE_H / 2, X = b.left, Y = b.top + NODE_H / 2;
      const d =
        X - x > COL
          ? "M" + x + " " + y + " h20 V12 H" + (X - 20) + " V" + Y + " H" + X
          : "M" + x + " " + y + " C" + (x + 40) + " " + y + " " + (X - 40) + " " + Y + " " + X + " " + Y;
      const hi = hover && (id === hover || t.id === hover);
      return { key: id + "-" + t.id, d, cls: hover ? (hi ? "edge hi" : "edge dim") : "edge" };
    }),
  );
  return (
    <div className="graph">
      <div style={{ width, height, position: "relative" }}>
        <svg className="graph-edges" width={width} height={height} aria-hidden="true">
          <defs>
            {["edge", "hi"].map((k) => (
              <marker key={k} id={"arrow-" + k} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                <path d="M1 1L7 4L1 7" fill="none" className={"arrow-" + k} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </marker>
            ))}
          </defs>
          {edges.map((e) => (
            <path key={e.key} d={e.d} className={e.cls} markerEnd={e.cls === "edge hi" ? "url(#arrow-hi)" : "url(#arrow-edge)"} />
          ))}
        </svg>
        {items.map((t) => {
          const s = state(t, items);
          return (
            <button
              key={t.id}
              data-nav
              className={"node" + (hover && !near.has(t.id) ? " dim" : "") + (hover === t.id ? " active" : "")}
              style={pos[t.id]}
              onClick={() => edit(t)}
              onMouseEnter={() => setHover(t.id)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(t.id)}
              onBlur={() => setHover(null)}
            >
              <span className="node-meta">
                <StatusIcon status={s} />
                <span className="id">#{t.id}</span>
                {t.start && <span className="node-date">{shortDate(num(t.end))}</span>}
              </span>
              <span className="node-title" title={t.title}>
                {t.title}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- Dialogs ---------- */

function Modal({ close, children, kind = "center", label }) {
  const ref = useRef();
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    (dialog.querySelector("[data-autofocus]") || dialog).focus();
  }, []);
  return (
    <dialog
      ref={ref}
      tabIndex={-1}
      className={kind}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onMouseDown={(e) => e.target === ref.current && close()}
    >
      {children}
    </dialog>
  );
}

function Palette({ commands, close }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef();
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const list = commands
    .filter((c) => words.every((w) => (c.group + " " + c.label + " " + (c.hint || "")).toLowerCase().includes(w)))
    .slice(0, 60);
  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const run = (c) => {
    close();
    c.run();
  };
  function key(e) {
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, list.length - 1));
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && list[active]) {
      e.preventDefault();
      run(list[active]);
    }
  }
  let group;
  return (
    <Modal close={close} kind="palette" label="Command menu">
      <input
        data-autofocus
        className="palette-input"
        placeholder="Type a command or search issues…"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={key}
        role="combobox"
        aria-expanded="true"
        aria-controls="palette-list"
      />
      <div className="palette-list" id="palette-list" role="listbox" ref={listRef}>
        {list.length === 0 && <p className="palette-empty">No results</p>}
        {list.map((c, i) => {
          const header = c.group !== group && <div className="palette-group">{(group = c.group)}</div>;
          return (
            <React.Fragment key={c.group + c.label}>
              {header}
              <div
                role="option"
                aria-selected={i === active}
                className="palette-item"
                onMouseMove={() => setActive(i)}
                onClick={() => run(c)}
              >
                {c.icon}
                <span className="palette-label">{c.label}</span>
                {c.hint && <span className="palette-hint">{c.hint}</span>}
                {c.key && <Kbd>{c.key}</Kbd>}
              </div>
            </React.Fragment>
          );
        })}
      </div>
    </Modal>
  );
}

function Editor({ ticket, items, save, close, repo }) {
  const [draft, set] = useState(ticket);
  const [error, warn] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const form = useRef();
  const byId = useMemo(() => new Map(items.map((t) => [t.id, t])), [items]);
  const dirty =
    draft.start !== ticket.start || draft.end !== ticket.end || draft.deps.join() !== ticket.deps.join();
  const status = state(ticket, items);
  const fromGitHub = (id) => draft.github?.includes(id);
  const candidates = items
    .filter(
      (t) =>
        t.id !== draft.id &&
        !draft.deps.includes(t.id) &&
        ("#" + t.id + " " + t.title).toLowerCase().includes(q.trim().toLowerCase()),
    )
    .slice(0, 6);

  async function submit(e) {
    e?.preventDefault();
    if (!!draft.start !== !!draft.end || draft.start > draft.end)
      return warn("Choose both dates in order, or clear both.");
    const updated = items.map((t) => (t.id === draft.id ? draft : t));
    setBusy(true);
    try {
      layout(updated);
      await save(draft, updated);
    } catch (e) {
      warn(e.message);
      setBusy(false);
    }
  }
  const add = (id) => {
    set({ ...draft, deps: [...draft.deps, id] });
    setQ("");
  };
  const remove = (id) => set({ ...draft, deps: draft.deps.filter((d) => d !== id) });

  return (
    <Modal close={close} kind="panel" label={"Issue #" + draft.id}>
      <form
        ref={form}
        onSubmit={submit}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") submit(e);
        }}
      >
        <div className="panel-head">
          <span className="crumbs">
            {projectName(repo)} <span>›</span> #{draft.id}
          </span>
          {repo !== "Demo" && (
            <a className="ghost-button" href={"https://github.com/" + repo + "/issues/" + draft.id} target="_blank" rel="noreferrer">
              Open in GitHub ↗
            </a>
          )}
          <button type="button" className="icon-button" onClick={close} aria-label="Close">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="panel-body">
          <h2>{draft.title}</h2>
          <dl className="props">
            <dt>Status</dt>
            <dd>
              <StatusIcon status={status} /> {status}
            </dd>
            <dt>
              <label htmlFor="start">Start</label>
            </dt>
            <dd>
              <input id="start" type="date" value={draft.start} onChange={(e) => set({ ...draft, start: e.target.value })} />
            </dd>
            <dt>
              <label htmlFor="end">Due</label>
            </dt>
            <dd>
              <input id="end" type="date" value={draft.end} onChange={(e) => set({ ...draft, end: e.target.value })} />
              {(draft.start || draft.end) && (
                <button type="button" className="link-button" onClick={() => set({ ...draft, start: "", end: "" })}>
                  Clear
                </button>
              )}
            </dd>
          </dl>

          <h3>Blocked by</h3>
          <ul className="deps">
            {draft.deps.map((id) => {
              const t = byId.get(id);
              return (
                <li key={id}>
                  <StatusIcon status={t ? state(t, items) : "Open"} />
                  <span className="id">#{id}</span>
                  <span className="title">{t?.title || "Unknown issue"}</span>
                  {fromGitHub(id) ? (
                    <span className="tag" title="Synced from GitHub; edit it there">
                      GitHub
                    </span>
                  ) : (
                    <button type="button" className="icon-button small" onClick={() => remove(id)} aria-label={"Remove #" + id}>
                      <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true">
                        <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                      </svg>
                    </button>
                  )}
                </li>
              );
            })}
            {draft.external?.map((name) => (
              <li key={name}>
                <StatusIcon status="Open" />
                <span className="title">{name}</span>
                <span className="tag">External</span>
              </li>
            ))}
            {draft.deps.length === 0 && !draft.external?.length && <li className="muted">Nothing blocks this issue.</li>}
          </ul>
          {items.length > 1 && (
            <div className="picker">
              <input
                placeholder="Add a blocker…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !(e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    if (candidates[0]) add(candidates[0].id);
                  }
                }}
                aria-label="Add a blocker"
              />
              {q && (
                <ul>
                  {candidates.map((t) => (
                    <li key={t.id}>
                      <button type="button" onClick={() => add(t.id)}>
                        <StatusIcon status={state(t, items)} />
                        <span className="id">#{t.id}</span>
                        <span className="title">{t.title}</span>
                      </button>
                    </li>
                  ))}
                  {candidates.length === 0 && <li className="muted">No matching issues</li>}
                </ul>
              )}
            </div>
          )}
        </div>
        <div className="panel-foot">
          <p role="alert">{error}</p>
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!dirty || busy}>
            {busy ? "Saving…" : "Save"} <Kbd>{MOD}↵</Kbd>
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Import({ close, load, repo }) {
  const [busy, set] = useState(false);
  const [error, warn] = useState("");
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
    <Modal close={close} label="Import repository">
      <form onSubmit={submit} className="import">
        <h2>Import a repository</h2>
        <p className="muted">
          Pulls public issues and their GitHub blocked-by links, up to 5,000 entries. Pull requests are skipped. Re-importing
          keeps your dates and local dependencies.
        </p>
        <input
          name="repo"
          required
          data-autofocus
          spellCheck="false"
          autoComplete="off"
          placeholder="owner/repository"
          pattern="[^/\s]+/[^/\s]+"
          title="owner/repository"
          defaultValue={repo === "Demo" ? "" : repo}
          disabled={busy}
          aria-label="Repository"
        />
        <p role="alert">{error}</p>
        <div className="actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Importing…" : "Import"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ---------- Data ---------- */

async function api(path, body) {
  const response = await fetch(
    "/api/" + path,
    body
      ? {
          method: path === "sync" ? "POST" : "PUT",
          headers: { "Content-Type": "application/json", "X-TicketMapster": "1" },
          body: JSON.stringify(body),
        }
      : {},
  );
  if (response.status === 401) {
    const reason = (await response.text()).trim();
    if (reason === "Sign in required") window.dispatchEvent(new Event("signedout"));
    throw Error(reason);
  }
  if (!response.ok) throw Error((await response.text()).trim() || response.statusText);
  return response.json();
}

/* ---------- App ---------- */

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
      <div className="splash">
        <div className="signin">
          <img src="/favicon.png" width="40" height="40" alt="" />
          <h1>Sign in to TicketMapster</h1>
          <p className="muted">Plan GitHub issues on a timeline and dependency graph.</p>
          <a className="primary wide" href="/auth/login">
            Continue with Tailscale
          </a>
        </div>
      </div>
    );
  if (!user)
    return (
      <div className="splash">
        <p className={error ? "error" : "muted"}>{error || "Loading…"}</p>
      </div>
    );
  return <Planner user={user} />;
}

function Planner({ user }) {
  const [db, set] = useState({ repo: "Demo", projects: { Demo: { items: example() } } });
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, warn] = useState("");
  const [view, switchView] = useState(() => (location.hash === "#graph" ? "DAG" : "Gantt"));
  const [modal, open] = useState(null);
  const { repo, projects } = db;
  const { items, revision } = projects[repo];

  useEffect(() => {
    api("projects")
      .then((list) =>
        set((old) => ({
          repo: list[0]?.repo || "Demo",
          projects: { ...old.projects, ...Object.fromEntries(list.map((p) => [p.repo, p])) },
        })),
      )
      .catch((e) => warn("Could not load projects. " + e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    history.replaceState(null, "", view === "DAG" ? "#graph" : "#timeline");
  }, [view]);
  useEffect(() => {
    const follow = () => switchView(location.hash === "#graph" ? "DAG" : "Gantt");
    window.addEventListener("hashchange", follow);
    return () => window.removeEventListener("hashchange", follow);
  }, []);

  function save(p) {
    set((old) => ({ repo: p.repo, projects: { ...old.projects, [p.repo]: p } }));
    open(null);
  }
  async function refresh() {
    if (repo === "Demo" || syncing) return;
    setSyncing(true);
    warn("");
    try {
      save(await api("sync", { repo }));
    } catch (e) {
      warn("Refresh failed. " + e.message);
    } finally {
      setSyncing(false);
    }
  }
  async function logout() {
    try {
      const r = await fetch("/auth/logout", { method: "POST", headers: { "X-TicketMapster": "1" } });
      if (!r.ok) throw Error("Unable to sign out");
      window.location.replace("/");
    } catch (e) {
      warn(e.message);
    }
  }
  const choose = (name) => {
    set((old) => ({ ...old, repo: name }));
    warn("");
  };

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open((m) => (m === "palette" ? null : "palette"));
        return;
      }
      if (modal || typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "t") switchView("Gantt");
      else if (k === "g") switchView("DAG");
      else if (k === "i") open("import");
      else if (k === "r") refresh();
      else if (k === "j" || k === "k" || e.key === "ArrowDown" || e.key === "ArrowUp") {
        const els = [...document.querySelectorAll("[data-nav]")];
        if (!els.length) return;
        e.preventDefault();
        const i = els.indexOf(document.activeElement);
        const next = k === "j" || e.key === "ArrowDown" ? Math.min(i + 1, els.length - 1) : Math.max(i - 1, 0);
        els[i < 0 ? 0 : next].focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const counts = Object.fromEntries(STATES.map((s) => [s, items.filter((t) => state(t, items) === s).length]));
  const Chart = view === "Gantt" ? Timeline : Graph;
  const viewIcon = {
    Gantt: (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path d="M2 3.5h6M4 7h7M3 10.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    ),
    DAG: (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <circle cx="3" cy="7" r="1.8" fill="currentColor" />
        <circle cx="11" cy="3.5" r="1.8" fill="currentColor" />
        <circle cx="11" cy="10.5" r="1.8" fill="currentColor" />
        <path d="M4.5 6.3L9.4 4M4.5 7.7L9.4 10" stroke="currentColor" strokeWidth="1.2" />
      </svg>
    ),
  };
  const commands = [
    { group: "Views", label: "Timeline", key: "T", icon: viewIcon.Gantt, run: () => switchView("Gantt") },
    { group: "Views", label: "Dependency graph", key: "G", icon: viewIcon.DAG, run: () => switchView("DAG") },
    { group: "Actions", label: "Import repository…", key: "I", run: () => open("import") },
    ...(repo !== "Demo" ? [{ group: "Actions", label: "Refresh " + repo + " from GitHub", key: "R", run: refresh }] : []),
    ...(user.mode === "oidc" ? [{ group: "Actions", label: "Sign out", run: logout }] : []),
    ...Object.keys(projects).map((k) => ({ group: "Projects", label: projectName(k), hint: projects[k].items.length + " issues", run: () => choose(k) })),
    ...items.map((t) => ({
      group: "Issues",
      label: t.title,
      hint: "#" + t.id,
      icon: <StatusIcon status={state(t, items)} />,
      run: () => open(t),
    })),
  ];

  return (
    <div className="app">
      <nav className="sidebar" aria-label="Workspace">
        <div className="brand">
          <img width="20" height="20" src="/favicon.png" alt="" />
          TicketMapster
        </div>
        <button className="search" onClick={() => open("palette")}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
            <path d="M9.2 9.2L12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
          Search
          <Kbd>{MOD}K</Kbd>
        </button>
        <div className="section">Projects</div>
        <ul className="projects">
          {Object.keys(projects).map((k) => (
            <li key={k}>
              <button aria-current={k === repo ? "page" : undefined} onClick={() => choose(k)} title={projectName(k)}>
                <span className="dot" style={{ "--hue": [...k].reduce((h, c) => h + c.charCodeAt(0), 0) % 360 }} />
                <span className="name">{projectName(k)}</span>
                <span className="count">{projects[k].items.length}</span>
              </button>
            </li>
          ))}
          <li>
            <button className="muted" onClick={() => open("import")}>
              <span className="plus">+</span>
              <span className="name">Import repository</span>
              <Kbd>I</Kbd>
            </button>
          </li>
        </ul>
        <div className="me">
          <span className="avatar">{initials(user.name)}</span>
          <span className="name" title={user.name}>
            {user.name}
          </span>
          {user.mode === "oidc" && (
            <button className="link-button" onClick={logout}>
              Sign out
            </button>
          )}
        </div>
      </nav>

      <main className="content">
        <header className="topbar">
          <div className="crumbs">
            <span className="muted">{repo === "Demo" ? "Sample" : "GitHub"}</span>
            <span className="sep">›</span>
            <h1>{repo === "Demo" ? "Beta release" : repo}</h1>
          </div>
          <div className="tabs" role="tablist" aria-label="View">
            {["Gantt", "DAG"].map((v) => (
              <button key={v} role="tab" aria-selected={view === v} onClick={() => switchView(v)} title={(v === "Gantt" ? "Timeline" : "Graph") + " (" + (v === "Gantt" ? "T" : "G") + ")"}>
                {viewIcon[v]}
                {v === "Gantt" ? "Timeline" : "Graph"}
              </button>
            ))}
          </div>
          <div className="spacer" />
          <div className="counts" aria-label="Status summary">
            {STATES.map((s) => (
              <span key={s} title={counts[s] + " " + s.toLowerCase()}>
                <StatusIcon status={s} />
                {counts[s]}
              </span>
            ))}
          </div>
          {repo !== "Demo" && (
            <button className="secondary" onClick={refresh} disabled={syncing} title="Refresh from GitHub (R)">
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" className={syncing ? "spin" : ""}>
                <path d="M11.5 7A4.5 4.5 0 1 1 10 3.6M11.5 2v2.5H9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              {syncing ? "Syncing…" : "Refresh"}
            </button>
          )}
        </header>
        {(error || loading) && (
          <div className={error ? "banner error" : "banner"} role={error ? "alert" : "status"}>
            {error || "Loading projects…"}
            {error && (
              <button className="link-button" onClick={() => warn("")}>
                Dismiss
              </button>
            )}
          </div>
        )}
        <section className="view">
          <Chart items={items} edit={open} />
        </section>
        <footer className="hints">
          <span>
            <Kbd>{MOD}K</Kbd> Commands
          </span>
          <span>
            <Kbd>J</Kbd>
            <Kbd>K</Kbd> Move
          </span>
          <span>
            <Kbd>↵</Kbd> Open
          </span>
          <span>
            <Kbd>T</Kbd>
            <Kbd>G</Kbd> Views
          </span>
          <span className="note">
            {view === "DAG" ? "Arrows point from blocker to blocked. " : ""}
            {repo === "Demo" ? "Sample changes last until reload." : "Plans save automatically. GitHub links are read-only."}
          </span>
        </footer>
      </main>

      {modal === "palette" && <Palette commands={commands} close={() => open(null)} />}
      {modal === "import" && (
        <Import repo={repo} close={() => open(null)} load={async (name) => save(await api("sync", { repo: name }))} />
      )}
      {modal && typeof modal === "object" && (
        <Editor
          key={modal.id}
          repo={repo}
          items={items}
          ticket={modal}
          close={() => open(null)}
          save={async (draft, rows) => {
            if (repo === "Demo") return save({ repo, items: rows });
            const local = [
              ...new Set([
                ...(draft.local || []).filter((id) => draft.github?.includes(id)),
                ...draft.deps.filter((id) => !draft.github?.includes(id)),
              ]),
            ];
            save(await api("plan", { repo, revision, id: draft.id, start: draft.start, end: draft.end, local }));
          }}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
