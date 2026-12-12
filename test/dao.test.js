import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Dao } from "../src/dao.js";

function write(key, value, estimates = {}) {
  return { proposal: {
    message: "Proposed note edit",
    changes: [{ key, value }],
    estimates: {
      benefit: 60, cost: 5, reversibility: 100, blastRadius: 0,
      infoChance: 0, infoGain: 0, delayCost: 0, ...estimates,
    },
    question: estimates.infoChance ? "Which date?" : "",
  } };
}

function open(t, planner, path = ":memory:") {
  const dao = new Dao({ path, planner });
  t.after(() => dao.close());
  return dao;
}

function tempDatabase() {
  const dir = mkdtempSync(join(tmpdir(), "dao-test-"));
  return {
    path: join(dir, "state.sqlite"),
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

test("reopen, fork an ancestor, compare and restore without rewriting history", async (t) => {
  const { path, cleanup } = tempDatabase();
  const planner = ({ prompt }) => write(prompt, "yes");
  const first = new Dao({ path, planner });
  const root = first.head();
  const a = await first.run("a");
  const b = await first.run("b");
  first.close();
  const dao = open(t, planner, path);
  t.after(cleanup);
  assert.deepEqual(dao.head(), b);
  dao.fork("draft", { at: a.id });
  const c = await dao.run("c", { branch: "draft" });
  assert.deepEqual(dao.diff(b.id, c.id), [
    { key: "b", before: "yes", after: null },
    { key: "c", before: null, after: "yes" },
  ]);
  assert.deepEqual(dao.head(), b);
  assert.deepEqual(c.context.map((x) => x.prompt), ["a", "c"]);
  assert.throws(() => dao.restore(c.id), /outside/);
  assert.throws(() => dao.fork("other", { at: c.id }), /outside/);
  const restored = dao.restore(a.id, "draft");
  assert.deepEqual(restored.context, a.context);
  assert.deepEqual(restored.notes, a.notes);
  assert.deepEqual(dao.show(c.id), c);
  assert.deepEqual(dao.log("draft").map((row) => row.id), [restored.id, c.id, a.id, root.id]);
  assert.throws(() => dao.fork("main"), /exists/);
  assert.throws(() => dao.fork("../invalid"), /Invalid/);
  assert.throws(() => dao.head("missing"), /Unknown/);
});

test("merge fast-forwards matching history and refuses to discard diverged work", async (t) => {
  const dao = open(t, ({ prompt }) => write(prompt, "value"));
  dao.fork("trial");
  const experiment = await dao.run("one", { branch: "trial" });
  assert.equal(dao.merge("trial").head, experiment.id);
  assert.deepEqual(dao.head(), experiment);
  const main = await dao.run("two");
  const trial = await dao.run("three", { branch: "trial" });
  assert.throws(() => dao.merge("trial"), /outside/);
  assert.deepEqual(dao.head(), main);
  assert.deepEqual(dao.head("trial"), trial);
});

test("wait and decline keep notes unchanged and cannot be approved", async (t) => {
  let count = 0;
  const dao = open(t, ({ context }) => {
    if (!count++) return write("date", "Friday", { infoChance: 80, infoGain: 20 });
    assert.equal(context.at(-1).question, "Which date?");
    return write("date", "Sunday", { cost: 100 });
  });
  for (const expected of ["wait", "decline"]) {
    const rev = await dao.run("save");
    assert.equal(rev.event.decision.outcome, expected);
    assert.deepEqual(rev.notes, {});
    assert.throws(() => dao.approve(rev.id), /Approval/);
  }
});

test("preview binds approval to the exact diff, head and original branch", async (t) => {
  let calls = 0;
  const dao = open(t, () => write("when", ++calls === 1 ? "today" : "tomorrow"));
  const preview = await dao.run("today", { preview: true });
  assert.deepEqual(preview.notes, {});
  dao.fork("copy");
  assert.throws(() => dao.approve(preview.id, "copy"), /Approval/);
  const revision = dao.approve(preview.id);
  assert.deepEqual(revision.notes, { when: "today" });
  assert.equal(calls, 1);
  assert.throws(() => dao.approve(preview.id), /Approval/);
  const pending = await dao.run("tomorrow");
  assert.equal(pending.event.decision.outcome, "review");
  assert.deepEqual(pending.notes, revision.notes);
  dao.restore(revision.id);
  assert.throws(() => dao.approve(pending.id), /Approval/);
  assert.deepEqual(dao.head("copy").notes, {});
});

test("delete and add in one batch require a single approval", async (t) => {
  const dao = open(t, ({ notes }) => {
    if (!notes.old) return write("old", "v");
    const batch = write("old", null);
    batch.proposal.changes.push({ key: "new", value: "v" });
    return batch;
  });
  await dao.run("create");
  const pending = await dao.run("rename");
  assert.deepEqual(pending.notes, { old: "v" });
  assert.deepEqual(dao.approve(pending.id).notes, { new: "v" });
});

test("an overlapping writer wins without stale edits or partial history", async (t) => {
  const { path, cleanup } = tempDatabase();
  const { promise, resolve } = Promise.withResolvers();
  const slow = open(t, () => promise, path);
  const fast = open(t, () => write("new", "B"), path);
  t.after(cleanup);
  const staleTurn = slow.run("start");
  const latest = await fast.run("finish");
  resolve(write("old", "A"));
  await assert.rejects(staleTurn, /advanced/);
  assert.deepEqual(slow.head(), latest);
  assert.equal(fast.log().length, 2);
});

test("invalid proposals, planner errors and oversized state do not advance the branch", async (t) => {
  const dao = open(t, ({ prompt, notes }) => {
    notes.injected = "untrusted";
    if (prompt === "fail") throw new Error("planner failed");
    if (prompt === "bad") return write("bad key", "");
    return write(prompt, "a".repeat(2000));
  });
  for (const key of "abcdefghijk") await dao.run(key);
  const before = dao.head();
  assert.equal(before.context.length, 6);
  assert.equal(before.notes.injected, undefined);
  await assert.rejects(dao.run("bad"), /Invalid/);
  await assert.rejects(dao.run("fail"), /planner failed/);
  await assert.rejects(dao.run("l"), /limit/);
  assert.deepEqual(dao.head(), before);
});
