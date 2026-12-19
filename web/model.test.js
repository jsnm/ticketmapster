import test from "node:test";
import assert from "node:assert/strict";
import { layout, example } from "./model.js";
test("longest path wins even in reverse order", () => {
  assert.equal(layout(example().reverse()).at(-1)[0].id, "8");
});
test("reject cycles and dangling edges", () => {
  assert.throws(() => layout([{ id: "1", deps: ["1"] }]), /cycle/);
  assert.throws(() => layout([{ id: "1", deps: ["2"] }]), /Missing/);
});
