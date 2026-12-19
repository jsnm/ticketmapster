import test from "node:test";
import assert from "node:assert/strict";
import { layout, example, schedule, conflicts, num } from "./model.js";
test("longest path wins even in reverse order", () => {
  assert.equal(layout(example().reverse()).at(-1)[0].id, "8");
});
test("reject cycles and dangling edges", () => {
  assert.throws(() => layout([{ id: "1", deps: ["1"] }]), /cycle/);
  assert.throws(() => layout([{ id: "1", deps: ["2"] }]), /Missing/);
});

const issue = (id, deps = [], start = "", end = "", done = false) => ({ id, title: id, deps, start, end, done });
// 2026-12-14 is a Monday.
const monday = num("2026-12-14");

test("schedule chains unscheduled issues after their blockers", () => {
  const items = [issue("1"), issue("2", ["1"]), issue("3", ["1", "2"])];
  const plan = schedule(items, { from: monday, days: 2, skipWeekends: false });
  assert.deepEqual(plan, [
    { id: "1", start: "2026-12-14", end: "2026-12-15" },
    { id: "2", start: "2026-12-16", end: "2026-12-17" },
    { id: "3", start: "2026-12-18", end: "2026-12-19" },
  ]);
});

test("schedule skips weekends", () => {
  const items = [issue("1"), issue("2", ["1"])];
  const plan = schedule(items, { from: num("2026-12-17"), days: 2, skipWeekends: true });
  assert.deepEqual(plan, [
    { id: "1", start: "2026-12-17", end: "2026-12-18" },
    { id: "2", start: "2026-12-21", end: "2026-12-22" },
  ]);
});

test("modes keep, push or pack scheduled issues", () => {
  const items = [issue("1", [], "2026-12-14", "2026-12-16"), issue("2", ["1"], "2026-12-15", "2026-12-15"), issue("3", [], "2026-12-20", "2026-12-21")];
  const opts = { from: monday, skipWeekends: false };
  assert.deepEqual(schedule(items, { ...opts, mode: "unscheduled" }), []);
  assert.deepEqual(conflicts(items), new Set(["2"]));
  assert.deepEqual(schedule(items, { ...opts, mode: "conflicts" }), [{ id: "2", start: "2026-12-17", end: "2026-12-17" }]);
  assert.deepEqual(schedule(items, { ...opts, mode: "pack" }), [
    { id: "3", start: "2026-12-14", end: "2026-12-15" },
    { id: "2", start: "2026-12-17", end: "2026-12-17" },
  ]);
});

test("fixing conflicts leaves past work without conflicts alone", () => {
  const items = [issue("1", [], "2026-12-01", "2026-12-03"), issue("2", ["1"], "2026-12-02", "2026-12-02")];
  assert.deepEqual(schedule(items, { mode: "conflicts", from: monday, skipWeekends: false }), [{ id: "2", start: "2026-12-04", end: "2026-12-04" }]);
});

test("closed blockers and closed issues do not move anything", () => {
  const items = [issue("1", [], "2026-12-20", "2026-12-25", true), issue("2", ["1"])];
  assert.deepEqual(schedule(items, { from: monday, days: 1, skipWeekends: false }), [{ id: "2", start: "2026-12-14", end: "2026-12-14" }]);
  assert.equal(conflicts(items).size, 0);
});
