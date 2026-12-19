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
