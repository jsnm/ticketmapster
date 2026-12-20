import React, { useState, useEffect, useRef, useMemo } from "react";
import { createRoot } from "react-dom/client";
import DOMPurify from "dompurify";
import { today, iso, num, layout, example, schedule, conflicts, overloaded, PRIORITIES } from "./model";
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

function PriorityIcon({ priority = 0 }) {
  const label = PRIORITIES[priority] || PRIORITIES[0];
  const common = { width: 14, height: 14, viewBox: "0 0 14 14", className: "priority p" + priority, role: "img", "aria-label": label };
  if (priority === 1)
    return (
      <svg {...common}>
        <title>{label}</title>
        <rect x="1" y="1" width="12" height="12" rx="3" fill="currentColor" />
        <path d="M7 3.8v3.9M7 9.6v.6" stroke="var(--panel)" strokeWidth="1.7" strokeLinecap="round" />
      </svg>
    );
  if (!priority)
    return (
      <svg {...common}>
        <title>{label}</title>
        {[2, 6, 10].map((x) => (
          <rect key={x} x={x - 0.75} y="6.25" width="2.5" height="1.5" rx="0.75" fill="currentColor" />
        ))}
      </svg>
    );
  const lit = 5 - priority;
  return (
    <svg {...common}>
      <title>{label}</title>
      {[0, 1, 2].map((i) => (
        <rect key={i} x={1.5 + i * 4} y={9 - i * 3} width="3" height={4 + i * 3} rx="1" fill="currentColor" opacity={i < lit ? 1 : 0.3} />
      ))}
    </svg>
  );
}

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

function Timeline({ items, edit, plan, clashes, over, capacity }) {
  const ref = useRef();
  const [drag, setDrag] = useState(null);
  const moved = useRef(false);
  const now = today();
  const dates = items.filter((t) => t.start);
  const first = Math.min(...dates.map((t) => num(t.start)), now) - 3;
  const last = Math.max(...dates.map((t) => num(t.end)), now, first + 34) + 7;
  const days = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const width = days.length * DAY;
  const x = (n) => (n - first) * DAY;
  const weekend = (n) => [0, 6].includes(new Date(n * 86400000).getUTCDay());
  // Earliest start first, then earliest finish and priority; unscheduled last.
  const rows = [...items].sort(
    (a, b) =>
      (a.start ? 0 : 1) - (b.start ? 0 : 1) ||
      (a.start || "").localeCompare(b.start || "") ||
      (a.end || "").localeCompare(b.end || "") ||
      ((a.priority || 5) - (b.priority || 5)) ||
      a.id.localeCompare(b.id, undefined, { numeric: true }),
  );
  const months = days
    .filter((n, i) => i === 0 || iso(n).endsWith("-01"))
    .map((n) => ({
      n,
      label: new Date(iso(n)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }),
    }));

  useEffect(() => {
    const el = ref.current;
    const label = el?.querySelector(".tl-corner")?.offsetWidth ?? LABEL;
    if (el) el.scrollLeft = Math.max(0, x(now) - Math.max(0, el.clientWidth - label) * 0.3);
  }, []);

  // Dragging: move a bar, resize either edge, or draw dates on an unscheduled row.
  const dayAt = (e, track) => first + Math.floor((e.clientX - track.getBoundingClientRect().left) / DAY);
  function begin(e, t, kind) {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const track = e.currentTarget.closest(".tl-track");
    track.setPointerCapture(e.pointerId);
    const at = dayAt(e, track);
    const start = t.start ? num(t.start) : at;
    const end = t.start ? num(t.end) : at;
    moved.current = false;
    setDrag({ id: t.id, kind, at, start, end, from: { start, end } });
  }
  function update(e) {
    if (!drag) return;
    const delta = dayAt(e, e.currentTarget) - drag.at;
    if (delta) moved.current = true;
    const { start, end } = drag.from;
    let next;
    if (drag.kind === "move") next = { start: start + delta, end: end + delta };
    else if (drag.kind === "start") next = { start: Math.min(start + delta, end), end };
    else if (drag.kind === "end") next = { start, end: Math.max(end + delta, start) };
    else next = { start: Math.min(drag.at, drag.at + delta), end: Math.max(drag.at, drag.at + delta) };
    setDrag({ ...drag, ...next });
  }
  function finishDrag() {
    if (!drag) return;
    const changed = drag.kind === "create" || drag.start !== drag.from.start || drag.end !== drag.from.end;
    if (changed) {
      moved.current = true;
      plan(drag.id, iso(drag.start), iso(drag.end)).finally(() => setDrag(null));
    } else setDrag(null);
  }
  useEffect(() => {
    if (!drag) return;
    const cancel = (e) => e.key === "Escape" && (setDrag(null), (moved.current = true));
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [drag]);

  return (
    <div className={"tl" + (drag ? " dragging" : "")} ref={ref}>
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
                  className={
                    (n === now ? "today " : "") +
                    (weekend(n) ? "weekend " : "") +
                    (drag && n >= drag.start && n <= drag.end ? "picked " : "") +
                    (over.has(n) ? "over" : "")
                  }
                  title={over.has(n) ? over.get(n) + " issues in progress, capacity " + capacity : undefined}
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
          {rows.map((t) => {
            const s = state(t, items);
            const live = drag?.id === t.id;
            const start = live ? drag.start : t.start && num(t.start);
            const end = live ? drag.end : t.start && num(t.end);
            const clash = clashes.has(t.id);
            return (
              <button
                key={t.id}
                data-nav
                data-id={t.id}
                className={"tl-row" + (live ? " live" : "")}
                onClick={() => {
                  if (moved.current) return (moved.current = false);
                  edit(t);
                }}
              >
                <span className="tl-label">
                  <PriorityIcon priority={t.priority} />
                  <StatusIcon status={s} />
                  <span className="id">#{t.id}</span>
                  <span className="title" title={t.title}>
                    {t.title}
                  </span>
                </span>
                <span
                  className="tl-track"
                  style={{ width }}
                  onPointerDown={(e) => !t.start && !t.done && begin(e, t, "create")}
                  onPointerMove={update}
                  onPointerUp={finishDrag}
                  onPointerCancel={() => setDrag(null)}
                >
                  {start !== "" ? (
                    <>
                      <span
                        className={"bar " + s + (clash ? " conflict" : "")}
                        style={{ left: x(start) + 2, width: (end - start + 1) * DAY - 4 }}
                        title={clash ? "Starts before a blocker finishes" : undefined}
                        onPointerDown={(e) => !t.done && begin(e, t, "move")}
                      >
                        {!t.done && (
                          <>
                            <i className="grip start" onPointerDown={(e) => begin(e, t, "start")} />
                            <i className="grip end" onPointerDown={(e) => begin(e, t, "end")} />
                          </>
                        )}
                      </span>
                      <span className="bar-label" style={{ left: x(end + 1) + 6 }}>
                        {clash && <span className="clash">Conflict</span>}
                        {t.title}
                        <span className="dates">
                          {shortDate(start)} – {shortDate(end)}
                          {" · "}
                          {end - start + 1}d
                        </span>
                      </span>
                    </>
                  ) : (
                    !t.done && (
                      <span className="bar ghost" style={{ left: x(now) + 4 }}>
                        Drag to schedule
                      </span>
                    )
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

// Issues with no blockers and nothing waiting on them sit in a tray so the
// graph only shows dependency chains.
function Graph({ items, edit, clashes, repo }) {
  const [showLoose, setShowLoose] = useState(() => localStorage.getItem("tm:showIndependent") === "1");
  const toggle = () =>
    setShowLoose((on) => {
      localStorage.setItem("tm:showIndependent", on ? "0" : "1");
      return !on;
    });
  const ids = new Set(items.map((t) => t.id));
  const linked = new Set();
  for (const t of items)
    for (const d of t.deps)
      if (ids.has(d)) {
        linked.add(t.id);
        linked.add(d);
      }
  const chained = items.filter((t) => linked.has(t.id));
  const loose = items.filter((t) => !linked.has(t.id));
  // Count separate chains with union-find.
  const parent = new Map(chained.map((t) => [t.id, t.id]));
  const root = (id) => (parent.get(id) === id ? id : root(parent.get(id)));
  for (const t of chained) for (const d of t.deps) if (parent.has(d)) parent.set(root(t.id), root(d));
  const chains = new Set(chained.map((t) => root(t.id))).size;
  return (
    <div className="graph-view">
      <div className="graph-bar">
        <span>
          {chained.length} issue{chained.length === 1 ? "" : "s"} in {chains} chain{chains === 1 ? "" : "s"}
        </span>
        {loose.length > 0 && (
          <button className="ghost-button" aria-expanded={showLoose} onClick={toggle}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className={showLoose ? "chev open" : "chev"}>
              <path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {loose.length} independent
          </button>
        )}
      </div>
      {showLoose && loose.length > 0 && (
        <div className="graph-tray">
          {loose.map((t) => (
            <button key={t.id} data-nav data-id={t.id} className="chip" onClick={() => edit(t)} title={t.title}>
              <PriorityIcon priority={t.priority} />
              <StatusIcon status={state(t, items)} />
              <span className="id">#{t.id}</span>
              <span className="title">{t.title}</span>
            </button>
          ))}
        </div>
      )}
      {chained.length ? (
        <DependencyGraph items={chained} all={items} edit={edit} clashes={clashes} repo={repo} />
      ) : (
        <Empty title="No dependencies yet">Add blockers to an issue to see chains here.</Empty>
      )}
    </div>
  );
}

function DependencyGraph({ items, all, edit, clashes, repo }) {
  const [hover, setHover] = useState(null);
  // Collapsed chains are remembered per project, keyed by their member issues.
  const storeKey = "tm:folded:" + repo;
  const [folded, setFolded] = useState(() => new Set(JSON.parse(localStorage.getItem(storeKey) || "[]")));
  useEffect(() => setFolded(new Set(JSON.parse(localStorage.getItem(storeKey) || "[]"))), [storeKey]);
  // Split into connected chains, largest first, each laid out in its own band.
  const byId = new Map(items.map((t) => [t.id, t]));
  const parent = new Map(items.map((t) => [t.id, t.id]));
  const root = (id) => (parent.get(id) === id ? id : root(parent.get(id)));
  for (const t of items) for (const d of t.deps) if (parent.has(d)) parent.set(root(t.id), root(d));
  const groups = new Map();
  for (const t of items) {
    const r = root(t.id);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(t);
  }
  let chains;
  try {
    chains = [...groups.values()]
      .map((members) => ({ members, columns: layout(members) }))
      .sort((a, b) => b.members.length - a.members.length || a.members[0].id.localeCompare(b.members[0].id, undefined, { numeric: true }));
  } catch (e) {
    return <Empty title="The graph can't be drawn">{e.message}</Empty>;
  }
  const HEAD = 34;
  const pos = {};
  const bands = [];
  let y = 0;
  let width = 0;
  chains.forEach((chain, n) => {
    const key = chain.members.map((t) => t.id).sort().join();
    const lead = [...chain.members].sort((a, b) => (a.priority || 5) - (b.priority || 5))[0];
    const open = !folded.has(key);
    const tallest = Math.max(1, ...chain.columns.map((c) => c.length));
    const body = open ? tallest * GAP + 16 : 0;
    bands.push({ key, top: y, count: chain.members.length, open, lead, n });
    if (open)
      chain.columns.forEach((col, i) =>
        col.forEach((t, j) => {
          pos[t.id] = {
            left: PAD + i * COL,
            top: y + HEAD + (body - col.length * GAP) / 2 + j * GAP + (GAP - NODE_H) / 2,
            band: y + HEAD,
          };
        }),
      );
    width = Math.max(width, PAD * 2 + (chain.columns.length - 1) * COL + NODE_W);
    y += HEAD + body;
  });
  const height = y + PAD;
  const fold = (key) =>
    setFolded((old) => {
      const next = new Set(old);
      next.has(key) ? next.delete(key) : next.add(key);
      localStorage.setItem(storeKey, JSON.stringify([...next]));
      return next;
    });
  const near = new Set(
    hover && byId.has(hover)
      ? [hover, ...byId.get(hover).deps, ...items.filter((t) => t.deps.includes(hover)).map((t) => t.id)]
      : [],
  );
  const edges = items.flatMap((t) =>
    t.deps
      .filter((id) => pos[id] && pos[t.id])
      .map((id) => {
        const a = pos[id], b = pos[t.id];
        const x = a.left + NODE_W, y1 = a.top + NODE_H / 2, X = b.left, Y = b.top + NODE_H / 2;
        const d =
          X - x > COL
            ? "M" + x + " " + y1 + " h20 V" + (a.band + 4) + " H" + (X - 20) + " V" + Y + " H" + X
            : "M" + x + " " + y1 + " C" + (x + 40) + " " + y1 + " " + (X - 40) + " " + Y + " " + X + " " + Y;
        const hi = hover && (id === hover || t.id === hover);
        return { key: id + "-" + t.id, d, cls: hover ? (hi ? "edge hi" : "edge dim") : "edge" };
      }),
  );
  return (
    <div className="graph">
      <div style={{ width: Math.max(width, 480), height, position: "relative" }}>
        {bands.map((band) => (
          <div key={band.key} className="band" style={{ top: band.top, height: HEAD }}>
            <button className="band-head" aria-expanded={band.open} onClick={() => fold(band.key)}>
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className={band.open ? "chev open" : "chev"}>
                <path d="M4.5 3l3 3-3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Chain {band.n + 1}
              <span className="muted">
                {band.count} issues · led by #{band.lead.id} {band.lead.title}
              </span>
            </button>
          </div>
        ))}
        <svg className="graph-edges" width={Math.max(width, 480)} height={height} aria-hidden="true">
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
        {items
          .filter((t) => pos[t.id])
          .map((t) => {
            const s = state(t, all);
            return (
              <button
                key={t.id}
                data-nav
                data-id={t.id}
                className={"node" + (hover && !near.has(t.id) ? " dim" : "") + (hover === t.id ? " active" : "") + (clashes.has(t.id) ? " conflict" : "")}
                style={{ left: pos[t.id].left, top: pos[t.id].top }}
                onClick={() => edit(t)}
                onMouseEnter={() => setHover(t.id)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(t.id)}
                onBlur={() => setHover(null)}
              >
                <span className="node-meta">
                  <PriorityIcon priority={t.priority} />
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

// Renders HTML from GitHub. GitHub already sanitizes rendered Markdown; this
// sanitizes again, drops inline styles and opens links in a new tab.
DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  }
});
const Html = ({ html }) => (
  <div className="markdown" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(html || "", { FORBID_ATTR: ["style"] }) }} />
);
const longDate = (s) =>
  s ? new Date(s).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

function IssueBody({ repo, id }) {
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (repo === "Demo") return;
    let live = true;
    setDetail(null);
    setError("");
    api("issue?repo=" + encodeURIComponent(repo) + "&id=" + encodeURIComponent(id))
      .then((d) => live && setDetail(d))
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [repo, id]);
  if (repo === "Demo") return <p className="muted">Sample issues have no description.</p>;
  if (error) return <p className="error">Couldn't load the description. {error}</p>;
  if (!detail)
    return (
      <div className="skeleton" aria-label="Loading description">
        <i />
        <i />
        <i />
      </div>
    );
  return (
    <>
      <p className="byline">
        {detail.author && <strong>{detail.author}</strong>} opened this {longDate(detail.created) && "on " + longDate(detail.created)}
        {detail.labels.map((l) => (
          <span key={l.name} className="label" style={{ "--label": "#" + (/^[0-9a-f]{6}$/i.test(l.color) ? l.color : "888888") }}>
            {l.name}
          </span>
        ))}
      </p>
      {detail.html ? <Html html={detail.html} /> : <p className="muted">No description provided.</p>}
      <h3>
        Comments <span className="muted">{detail.commentCount}</span>
      </h3>
      {detail.comments.length === 0 && <p className="muted">No comments yet.</p>}
      <ol className="comments">
        {detail.comments.map((c, i) => (
          <li key={c.url || i}>
            <p className="byline">
              <span className="avatar small">{initials(c.author)}</span>
              <strong>{c.author}</strong>
              <a href={c.url} target="_blank" rel="noopener noreferrer" className="muted">
                {longDate(c.created)}
              </a>
            </p>
            <Html html={c.html} />
          </li>
        ))}
      </ol>
      {detail.commentCount > detail.comments.length && (
        <a href={detail.url} target="_blank" rel="noopener noreferrer">
          See all {detail.commentCount} comments on GitHub ↗
        </a>
      )}
    </>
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
    draft.start !== ticket.start ||
    draft.end !== ticket.end ||
    (draft.priority || 0) !== (ticket.priority || 0) ||
    draft.deps.join() !== ticket.deps.join();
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
    <Modal close={close} kind="panel wide" label={"Issue #" + draft.id}>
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
        <div className="panel-split">
        <article className="panel-main">
          <h2>{draft.title}</h2>
          <IssueBody repo={repo} id={draft.id} />
        </article>
        <aside className="panel-side">
          <dl className="props">
            <dt>Status</dt>
            <dd>
              <StatusIcon status={status} /> {status}
            </dd>
            <dt>
              <label htmlFor="priority">Priority</label>
            </dt>
            <dd>
              <PriorityIcon priority={draft.priority || 0} />
              <select id="priority" value={draft.priority || 0} onChange={(e) => set({ ...draft, priority: Number(e.target.value) })}>
                {[1, 2, 3, 4, 0].map((p) => (
                  <option key={p} value={p}>
                    {PRIORITIES[p]}
                  </option>
                ))}
              </select>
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
        </aside>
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

function Scheduler({ items, close, apply, initialMode, capacity: saved, remember }) {
  const [mode, setMode] = useState(initialMode);
  const [capacity, setCapacity] = useState(saved);
  const [from, setFrom] = useState(iso(today()));
  const [days, setDays] = useState(2);
  const [skip, setSkip] = useState(true);
  const [busy, setBusy] = useState(false);
  const byId = new Map(items.map((t) => [t.id, t]));
  let changes = [];
  let error = "";
  try {
    if (!from) throw Error("Choose a start date.");
    changes = schedule(items, {
      mode,
      from: num(from),
      days: Math.max(1, Math.min(60, Number(days) || 1)),
      skipWeekends: skip,
      capacity: Math.max(1, Math.min(50, Number(capacity) || 1)),
    });
  } catch (e) {
    error = e.message;
  }
  const range = (d) => shortDate(num(d.start)) + " – " + shortDate(num(d.end));
  const modes = [
    ["unscheduled", "Unscheduled only", "Date issues that have no dates. Scheduled issues stay put."],
    ["conflicts", "Fix conflicts", "Also push issues that start before a blocker finishes."],
    ["pack", "Replan everything", "Reschedule every open issue by priority and capacity."],
  ];
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    remember(Math.max(1, Math.min(50, Number(capacity) || 1)));
    await apply(changes);
    setBusy(false);
  }
  return (
    <Modal close={close} kind="center wide" label="Auto-schedule">
      <form onSubmit={submit} className="scheduler">
        <h2>Auto-schedule</h2>
        <p className="muted">
          Issues start after their open blockers finish, highest priority first, with no more than the set number in
          progress at once. Closed issues never move.
        </p>
        <div className="modes" role="radiogroup" aria-label="What to schedule">
          {modes.map(([key, label, about]) => (
            <label key={key} className={mode === key ? "on" : ""}>
              <input type="radio" name="mode" value={key} checked={mode === key} onChange={() => setMode(key)} {...(mode === key ? { "data-autofocus": true } : {})} />
              <strong>{label}</strong>
              <span>{about}</span>
            </label>
          ))}
        </div>
        <div className="options">
          <label>
            Start no earlier than
            <input type="date" value={from} required onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            In progress at once
            <span className="suffix">
              <input type="number" min="1" max="50" value={capacity} onChange={(e) => setCapacity(e.target.value)} />
              issues
            </span>
          </label>
          <label>
            Length of new work
            <span className="suffix">
              <input type="number" min="1" max="60" value={days} onChange={(e) => setDays(e.target.value)} />
              days
            </span>
          </label>
          <label className="check">
            <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
            Skip weekends
          </label>
        </div>
        <h3>{changes.length ? changes.length + (changes.length === 1 ? " issue changes" : " issues change") : "Nothing to change"}</h3>
        {changes.length > 0 && (
          <ul className="preview">
            {changes.map((c) => {
              const t = byId.get(c.id);
              return (
                <li key={c.id}>
                  <PriorityIcon priority={t.priority} />
                  <StatusIcon status={state(t, items)} />
                  <span className="id">#{c.id}</span>
                  <span className="title">{t.title}</span>
                  <span className="old">{t.start ? range(t) : "Unscheduled"}</span>
                  <span className="arrow">→</span>
                  <span className="new">{range(c)}</span>
                </li>
              );
            })}
          </ul>
        )}
        <p role="alert">{error}</p>
        <div className="actions">
          <button type="button" className="secondary" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={!changes.length || busy}>
            {busy ? "Applying…" : "Apply"}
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
          <img src="/icon.svg" width="40" height="40" alt="" />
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
  const clashes = useMemo(() => conflicts(items), [items]);
  const [hideClosed, setHideClosed] = useState(() => localStorage.getItem("tm:hideClosed") === "1");
  const [capacity, setCapacity] = useState(2);
  useEffect(() => {
    setCapacity(Number(localStorage.getItem("tm:capacity:" + repo)) || 2);
  }, [repo]);
  const rememberCapacity = (n) => {
    localStorage.setItem("tm:capacity:" + repo, String(n));
    setCapacity(n);
  };
  const toggleClosed = () =>
    setHideClosed((on) => {
      localStorage.setItem("tm:hideClosed", on ? "0" : "1");
      return !on;
    });
  const over = useMemo(() => overloaded(items, capacity), [items, capacity]);
  // Closed issues never block, so hiding them only drops edges to them.
  const visible = useMemo(() => {
    if (!hideClosed) return items;
    const open = new Set(items.filter((t) => !t.done).map((t) => t.id));
    return items.filter((t) => !t.done).map((t) => ({ ...t, deps: t.deps.filter((d) => open.has(d)) }));
  }, [items, hideClosed]);
  const closedCount = items.length - items.filter((t) => !t.done).length;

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
  // Each change is {id} plus any of start, end and priority.
  async function applyPlans(changes) {
    if (!changes.length) return;
    const byId = new Map(items.map((t) => [t.id, t]));
    if (repo === "Demo") {
      const next = new Map(changes.map((c) => [c.id, c]));
      return save({ repo, items: items.map((t) => (next.has(t.id) ? { ...t, ...next.get(t.id) } : t)) });
    }
    try {
      const plans = changes.map((c) => {
        const t = { ...byId.get(c.id), ...c };
        return { id: t.id, start: t.start, end: t.end, local: t.local || [], priority: t.priority || 0 };
      });
      save(await api("plan", { repo, revision, plans }));
    } catch (e) {
      warn("Could not save the schedule. " + e.message);
    }
  }
  const plan = (id, start, end) => applyPlans([{ id, start, end }]);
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
      else if (k === "s") open("schedule");
      else if (k === "h") toggleClosed();
      else if (/^[0-4]$/.test(k) && document.activeElement?.dataset.id) {
        const t = items.find((x) => x.id === document.activeElement.dataset.id);
        if (t && (t.priority || 0) !== Number(k)) applyPlans([{ id: t.id, priority: Number(k) }]);
      }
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
    { group: "Actions", label: "Auto-schedule…", key: "S", run: () => open("schedule") },
    ...(clashes.size ? [{ group: "Actions", label: "Fix " + clashes.size + " schedule conflict" + (clashes.size === 1 ? "" : "s"), run: () => open("schedule:conflicts") }] : []),
    { group: "Actions", label: hideClosed ? "Show closed issues" : "Hide closed issues", key: "H", run: toggleClosed },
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
          <img width="20" height="20" src="/icon.svg" alt="" />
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
          {clashes.size > 0 && (
            <button className="clash-chip" onClick={() => open("schedule:conflicts")} title="Issues that start before a blocker finishes">
              {clashes.size} conflict{clashes.size === 1 ? "" : "s"}
            </button>
          )}
          <button
            className="secondary"
            aria-pressed={hideClosed}
            onClick={toggleClosed}
            title={(hideClosed ? "Show" : "Hide") + " closed issues (H)"}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M1.5 7S3.5 3 7 3s5.5 4 5.5 4-2 4-5.5 4-5.5-4-5.5-4z" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
              <circle cx="7" cy="7" r="1.7" fill="currentColor" />
              {hideClosed && <path d="M2 12L12 2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />}
            </svg>
            {hideClosed ? closedCount + " closed hidden" : "Hide closed"}
          </button>
          <button className="secondary" onClick={() => open("schedule")} title="Auto-schedule (S)">
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <rect x="1.75" y="2.75" width="10.5" height="9.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="M1.75 5.75h10.5M4.5 1.5v2.5M9.5 1.5v2.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            Schedule
          </button>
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
          {visible.length ? (
            <Chart
              items={visible}
              edit={(t) => open(items.find((x) => x.id === t.id))}
              plan={plan}
              clashes={clashes}
              over={over}
              capacity={capacity}
              repo={repo}
            />
          ) : (
            <Empty title="Everything is closed">Press H to show closed issues.</Empty>
          )}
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
          <span>
            <Kbd>S</Kbd> Schedule
          </span>
          <span>
            <Kbd>0</Kbd>–<Kbd>4</Kbd> Priority
          </span>
          <span className="note">
            {view === "DAG" ? "Arrows point from blocker to blocked. " : "Drag bars to move or resize. "}
            {repo === "Demo" ? "Sample changes last until reload." : "Plans save automatically. GitHub links are read-only."}
          </span>
        </footer>
      </main>

      {modal === "palette" && <Palette commands={commands} close={() => open(null)} />}
      {typeof modal === "string" && modal.startsWith("schedule") && (
        <Scheduler
          items={items}
          initialMode={modal === "schedule:conflicts" ? "conflicts" : clashes.size ? "conflicts" : "unscheduled"}
          close={() => open(null)}
          apply={applyPlans}
          capacity={capacity}
          remember={rememberCapacity}
        />
      )}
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
            save(
              await api("plan", {
                repo,
                revision,
                id: draft.id,
                start: draft.start,
                end: draft.end,
                local,
                priority: draft.priority || 0,
              }),
            );
          }}
        />
      )}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
