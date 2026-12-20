export const day = 86400000;
export const iso = (n) => new Date(n * day).toISOString().slice(0, 10);
export const num = (date) => Date.parse(date) / day;
export const today = () => {
  const now = new Date();
  return Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / day);
};

export function example() {
  const start = today() - 5;
  return [
    ["Define ticket schema", 0, 2, [], true],
    ["Build GitHub importer", 3, 7, [1]],
    ["Design issue cards", 2, 4, [], true],
    ["Persist sync results", 8, 10, [2]],
    ["Render timeline", 5, 9, [3]],
    ["Connect dependency graph", 10, 12, [3, 5]],
    ["Test end-to-end sync", 13, 15, [4, 6]],
    ["Ship beta", 16, 17, [7]],
  ].map(([title, a, b, deps, done], i) => ({
    id: String(i + 1),
    title,
    start: iso(start + a),
    end: iso(start + b),
    deps: deps.map(String),
    done: !!done,
    priority: [0, 2, 3, 2, 1, 3, 2, 1][i],
  }));
}

// Longest prerequisite chain determines each column.
export function layout(items) {
  const nodes = new Map(items.map((t) => [t.id, t]));
  const ranks = new Map(),
    path = new Set(),
    columns = [];
  function visit(id) {
    if (path.has(id)) throw Error("This dependency would create a cycle.");
    if (ranks.has(id)) return ranks.get(id);
    if (!nodes.has(id)) throw Error("Missing prerequisite #" + id);
    path.add(id);
    const rank = Math.max(0, ...nodes.get(id).deps.map((d) => visit(d) + 1));
    path.delete(id);
    ranks.set(id, rank);
    return rank;
  }
  for (const t of items) (columns[visit(t.id)] ??= []).push(t);
  return columns;
}

const weekend = (n) => [0, 6].includes(new Date(n * day).getUTCDay());
const nextWorkday = (n, skip) => {
  while (skip && weekend(n)) n++;
  return n;
};
// Inclusive end of a run of `length` days starting at `start`.
const finish = (start, length, skip) => {
  let n = start;
  for (let left = length - 1; left > 0; ) {
    n++;
    if (!(skip && weekend(n))) left--;
  }
  return n;
};
const span = (a, b, skip) => {
  let count = 0;
  for (let n = a; n <= b; n++) if (!(skip && weekend(n))) count++;
  return Math.max(1, count);
};

// Open issues whose dates start on or before an open blocker's finish.
export function conflicts(items) {
  const byId = new Map(items.map((t) => [t.id, t]));
  return new Set(
    items
      .filter(
        (t) =>
          !t.done &&
          t.start &&
          t.deps.some((d) => {
            const b = byId.get(d);
            return b && !b.done && b.end && b.end >= t.start;
          }),
      )
      .map((t) => t.id),
  );
}

export const PRIORITIES = ["No priority", "Urgent", "High", "Medium", "Low"];
// Urgent first, no priority last.
const rank = (p) => (p >= 1 && p <= 4 ? p : 5);

/**
 * Proposes dates so open issues start after their open blockers finish and no
 * working day has more than `capacity` open issues in progress.
 *
 * mode "unscheduled" only dates issues without dates, "conflicts" also moves
 * scheduled issues that start before a blocker finishes, and "pack" replans
 * every open issue. Scheduled issues that stay put keep using capacity.
 * Whenever several issues are ready, the highest priority goes first, then
 * the one that can start earliest, then the one blocking the longest chain.
 * Durations of scheduled issues are kept and closed issues never move.
 * Returns [{id, start, end}] for changed issues only.
 */
export function schedule(
  items,
  { mode = "unscheduled", from = today(), days = 2, skipWeekends = true, capacity = Infinity } = {},
) {
  layout(items);
  const skip = skipWeekends;
  const limit = Math.max(1, capacity);
  const byId = new Map(items.map((t) => [t.id, t]));
  const open = items.filter((t) => !t.done);
  const dates = new Map(items.map((t) => [t.id, { start: t.start, end: t.end }]));
  const load = new Map();
  const occupy = (a, b, delta) => {
    for (let n = a; n <= b; n++) if (!(skip && weekend(n))) load.set(n, (load.get(n) || 0) + delta);
  };
  const fits = (a, length) => {
    for (let n = a, left = length; left > 0; n++) {
      if (skip && weekend(n)) continue;
      if ((load.get(n) || 0) >= limit) return false;
      left--;
    }
    return true;
  };
  if (mode !== "pack") for (const t of open) if (t.start) occupy(num(t.start), num(t.end), 1);

  // Longest chain of open work waiting on each issue, to break ties.
  const waiting = new Map();
  const chain = (id) => {
    if (!waiting.has(id))
      waiting.set(id, Math.max(0, ...open.filter((t) => t.deps.includes(id)).map((t) => chain(t.id) + 1)));
    return waiting.get(id);
  };
  const after = (t) => {
    let n = -Infinity;
    for (const d of t.deps) {
      const end = dates.get(d).end;
      if (!byId.get(d).done && end) n = Math.max(n, num(end) + 1);
    }
    return n;
  };
  const earliest = (t) =>
    nextWorkday(Math.max(t.start && mode === "conflicts" ? num(t.start) : from, after(t)), skip);

  const changes = [];
  const pending = new Set(open.map((t) => t.id));
  while (pending.size) {
    const ready = [...pending].map((id) => byId.get(id)).filter((t) => t.deps.every((d) => !pending.has(d)));
    ready.sort(
      (a, b) =>
        rank(a.priority) - rank(b.priority) ||
        earliest(a) - earliest(b) ||
        chain(b.id) - chain(a.id) ||
        a.id.localeCompare(b.id, undefined, { numeric: true }),
    );
    const t = ready[0];
    pending.delete(t.id);
    if (t.start && mode === "unscheduled") continue;
    if (t.start && mode === "conflicts" && after(t) <= num(t.start)) continue;
    const length = t.start ? span(num(t.start), num(t.end), skip) : Math.max(1, days);
    if (t.start && mode !== "pack") occupy(num(t.start), num(t.end), -1);
    let start = earliest(t);
    while (!fits(start, length)) start = nextWorkday(start + 1, skip);
    const end = finish(start, length, skip);
    occupy(start, end, 1);
    const next = { start: iso(start), end: iso(end) };
    dates.set(t.id, next);
    if (next.start !== t.start || next.end !== t.end) changes.push({ id: t.id, ...next });
  }
  return changes;
}

// Working days where more open issues are in progress than the capacity.
export function overloaded(items, capacity, skipWeekends = true) {
  const load = new Map();
  for (const t of items)
    if (!t.done && t.start)
      for (let n = num(t.start); n <= num(t.end); n++)
        if (!(skipWeekends && weekend(n))) load.set(n, (load.get(n) || 0) + 1);
  return new Map([...load].filter(([, count]) => count > capacity));
}
