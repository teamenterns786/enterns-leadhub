import test from "node:test";
import assert from "node:assert/strict";
import { splitCommission } from "../src/lib/commission.mjs";

test("default 50/20/30 split", () => {
  assert.deepEqual(splitCommission(10000), { artist: 5000, salesperson: 2000, company: 3000 });
});
test("custom split and rounding preserve total", () => {
  assert.deepEqual(splitCommission(101, { artist: 45, salesperson: 25, company: 30 }),
    { artist: 45, salesperson: 25, company: 31 });
});
test("reject invalid amounts and percentages", () => {
  assert.throws(() => splitCommission(-1), RangeError);
  assert.throws(() => splitCommission(1.5), RangeError);
  assert.throws(() => splitCommission(100, { artist: 50, salesperson: 20, company: 40 }), RangeError);
});
