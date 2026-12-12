import test from "node:test";
import assert from "node:assert/strict";
import { assess } from "../src/dao.js";
import { weigh } from "../src/policy.js";

const base = {
  benefit: 60, cost: 5, reversibility: 100, blastRadius: 10,
  infoChance: 0, infoGain: 0, delayCost: 0,
};
function proposal(estimates = {}) {
  return {
    message: "Save the workshop date", changes: [{ key: "date", value: "Friday" }],
    estimates: { ...base, ...estimates }, question: "Is the room available?",
  };
}

test("compares now, expected value after a delay, and doing nothing", () => {
  // Reference cases independently calculated in Wolfram Language.
  const cases = [
    [[60, 5, 100, 10, 0, 0, 0], 51, 51, "act"],
    [[60, 5, 100, 10, 80, 25, 3], 51, 68, "wait"],
    [[20, 10, 75, 30, 10, 10, 1], -12, -12, "decline"],
    [[50, 10, 75, 25, 20, 15, 3], 20, 20, "act"],
    [[20, 10, 75, 30, 80, 25, 3], -12, 5, "wait"],
  ];
  for (const [values, now, wait, outcome] of cases) {
    const estimates = Object.fromEntries(Object.keys(base).map((name, i) => [name, values[i]]));
    const d = assess({}, proposal(estimates));
    assert.equal(d.scores.now, now);
    assert.equal(d.scores.wait, wait);
    assert.equal(d.outcome, outcome);
  }
});

test("higher cost, lower reversibility and wider scope separately constrain action", () => {
  for (const change of [{ cost: 26 }, { reversibility: 74 }, { blastRadius: 26 }]) {
    const d = assess({}, proposal(change));
    assert.equal(d.outcome, "review");
    assert.ok(d.scores.now < weigh(base).now);
  }
  assert.equal(assess({}, proposal({ cost: 25, reversibility: 75, blastRadius: 25 })).outcome, "act");
  assert.equal(assess({}, proposal({ cost: 56 })).outcome, "decline");
});

test("one hundredth of a point matters and delays can erase the information advantage", () => {
  const p = proposal({ infoChance: 1, infoGain: 1 });
  assert.equal(assess({}, p).outcome, "wait");
  p.estimates.delayCost = 1;
  assert.equal(assess({}, p).outcome, "act");
  p.estimates.infoGain = 100;
  assert.equal(assess({}, p).outcome, "act");
});

test("actual effects override low model risk estimates and filter no-ops", () => {
  const p = proposal({ blastRadius: 0 });
  const notes = { date: "Saturday", room: "A" };
  p.changes.push({ key: "room", value: "A" });
  const d = assess(notes, p);
  assert.deepEqual(d.diff, [{ key: "date", before: "Saturday", after: "Friday" }]);
  assert.equal(d.effective.reversibility, 90);
  assert.equal(d.effective.blastRadius, 10);
  assert.equal(d.outcome, "review");
  p.changes[0].value = null;
  assert.equal(assess(notes, p).effective.reversibility, 80);
  assert.equal(assess({}, { ...p, changes: p.changes.slice(0, 1) }).outcome, "answer");
  p.changes = ["a", "b", "c"].map((key) => ({ key, value: "new" }));
  assert.equal(assess({}, p).effective.blastRadius, 30);
  assert.equal(assess({}, p).outcome, "review");
});

test("rejects malformed or unbounded model proposals before deciding", () => {
  for (const invalid of [
    null, {}, { ...proposal(), run: "anything" }, proposal({ cost: -1 }),
    proposal({ benefit: 101 }), proposal({ reversibility: 1.5 }), proposal({ delayCost: "0" }),
    { ...proposal({ infoChance: 1, infoGain: 5 }), question: "" },
    { ...proposal(), message: " " }, { ...proposal(), changes: "string" },
    ...[
      [{ key: "__proto__", value: "x" }], [{ key: "a", value: "x", extra: 42 }],
      [{ key: "../a", value: "x" }], [{ key: "a", value: " " }],
      [{ key: "a", value: "x".repeat(2001) }],
      [{ key: "a", value: "x" }, { key: "a", value: null }],
      [..."abcdef"].map((key) => ({ key, value: "x" })),
    ].map((changes) => ({ ...proposal(), changes })),
  ]) assert.throws(() => assess({}, invalid));
});
