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

/**
 * Proposes dates so every open issue starts after its open blockers finish.
 * mode "unscheduled" only dates issues without dates, "conflicts" also pushes
 * scheduled issues later when a blocker overlaps, and "pack" moves every open
 * issue as early as possible. Durations of scheduled issues are kept. Closed
 * issues never move. Returns [{id, start, end}] for changed issues only.
 */
export function schedule(items, { mode = "unscheduled", from = today(), days = 2, skipWeekends = true } = {}) {
  const byId = new Map(items.map((t) => [t.id, t]));
  const dates = new Map(items.map((t) => [t.id, { start: t.start, end: t.end }]));
  const changes = [];
  for (const t of layout(items).flat()) {
    if (t.done) continue;
    // The first day every open blocker has finished.
    let after = -Infinity;
    for (const d of t.deps) {
      const end = dates.get(d).end;
      if (!byId.get(d).done && end) after = Math.max(after, num(end) + 1);
    }
    let start;
    if (!t.start || mode === "pack") start = nextWorkday(Math.max(from, after), skipWeekends);
    else if (mode === "conflicts" && after > num(t.start)) start = nextWorkday(after, skipWeekends);
    else continue;
    const length = t.start ? span(num(t.start), num(t.end), skipWeekends) : Math.max(1, days);
    const next = { start: iso(start), end: iso(finish(start, length, skipWeekends)) };
    dates.set(t.id, next);
    if (next.start !== t.start || next.end !== t.end) changes.push({ id: t.id, ...next });
  }
  return changes;
}