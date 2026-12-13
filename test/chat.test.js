import test from "node:test";
import assert from "node:assert/strict";
import { Dao } from "../src/dao.js";

function proposal(value, options = {}) {
  const { message = "The workshop date is the only detail that would change.", question = "", cost = 5 } = options;
  return { proposal: {
    message, question,
    changes: value === undefined ? [] : [{ key: "workshop", value }],
    estimates: {
      benefit: 60, cost, reversibility: 100, blastRadius: 0,
      infoChance: question ? 80 : 0, infoGain: question ? 25 : 0, delayCost: 3,
    },
  } };
}

function setup(t, ...responses) {
  const inputs = [];
  const dao = new Dao({ path: ":memory:", planner: async (input) => {
    inputs.push(input);
    assert.ok(responses.length, "unexpected planner call");
    return responses.shift();
  } });
  t.after(() => dao.close());
  return { dao, inputs, chat: dao.chat() };
}

test("conversation answers naturally, remembers context, and keeps scores behind /why", async (t) => {
  const { chat, inputs, dao } = setup(t,
    proposal(undefined, { message: "A short workshop sounds good. How about Friday?" }),
    proposal("Friday"),
    proposal(undefined, { message: "It’s on Friday." }),
  );
  assert.match(chat.resume(), /work on/);
  assert.equal(await chat.send("Any ideas?"), "A short workshop sounds good. How about Friday?");
  const saved = await chat.send("Let's save that date.");
  assert.match(saved, /Friday/);
  assert.doesNotMatch(saved, /"outcome"|score|reversibility/);
  assert.match(await chat.send("/why"), /reversibility.*blast radius/i);
  assert.equal(await chat.send("When is it?"), "It’s on Friday.");
  assert.equal(inputs.length, 3);
  assert.match(inputs[1].context[0].message, /Friday/);
  assert.deepEqual(inputs[2].notes, { workshop: "Friday" });
  assert.deepEqual(inputs[2].context.at(-1).keys, ["workshop"]);
  assert.equal(dao.log().length, 4);
});

test("yes to a clarification is information, yes to a displayed review is local approval", async (t) => {
  const { chat, dao, inputs } = setup(t,
    proposal("Friday"), proposal("Tuesday", { question: "Has the venue confirmed Tuesday?" }), proposal("Tuesday"),
  );
  await chat.send("Save Friday.");
  assert.match(await chat.send("Could we move it to Tuesday?"), /confirmed Tuesday\?/);
  assert.equal(dao.head().notes.workshop, "Friday");
  assert.match(dao.chat().resume(), /confirmed Tuesday\?/);
  const review = await chat.send("Yes");
  assert.match(review, /Friday.*Tuesday/);
  assert.match(review, /yes or no/i);
  assert.equal(inputs[2].context.at(-1).question, "Has the venue confirmed Tuesday?");
  assert.equal(inputs[2].prompt, "Yes");
  const pending = dao.head();
  assert.match(await chat.send("Why?"), /blast radius/);
  assert.equal(await chat.send("/review"), review);
  assert.equal(dao.head().id, pending.id);
  assert.match(await chat.send("Yes, please!"), /Tuesday/);
  assert.deepEqual(dao.head().event, { type: "approve", revision: pending.id });
  assert.equal(dao.head().notes.workshop, "Tuesday");
  assert.match(await chat.send("yes"), /no pending/);
  assert.equal(inputs.length, 3);
});

test("a qualified yes requests a new preview and a no persists across sessions", async (t) => {
  const { dao, inputs } = setup(t, proposal("Tuesday"), proposal("Wednesday"));
  const chat = dao.chat({ preview: true });
  await chat.send("Save Tuesday.");
  const old = dao.head();
  const resumed = dao.chat();
  assert.match(resumed.resume(), /Tuesday/);
  assert.match(await resumed.send("Yes, but make it Wednesday."), /Wednesday/);
  assert.deepEqual(inputs[1].context.at(-1).draft, [{ key: "workshop", value: "Tuesday" }]);
  assert.deepEqual(dao.head().notes, {});
  assert.throws(() => dao.approve(old.id), /Approval/);
  const replacement = dao.head();
  assert.match(await resumed.send("No, thanks."), /unchanged/);
  assert.deepEqual(dao.head().event, { type: "reject", revision: replacement.id });
  assert.equal(dao.head().context.at(-1).outcome, "rejected");
  assert.throws(() => dao.approve(replacement.id), /Approval/);
  assert.throws(() => dao.reject(replacement.id), /Approval/);
  assert.doesNotMatch(dao.chat().resume(), /Wednesday/);
  assert.deepEqual(dao.head().notes, {});
  assert.equal(inputs.length, 2);
});

test("a stale yes cannot apply a newer draft from another chat", async (t) => {
  const { dao, inputs } = setup(t, proposal("Tuesday"), proposal("Wednesday"));
  const first = dao.chat({ preview: true });
  const other = dao.chat({ preview: true });
  await first.send("Save Tuesday.");
  await other.send("Save Wednesday instead.");
  const pending = dao.head();
  const stale = await first.send("go ahead");
  assert.match(stale, /out of date/);
  assert.match(stale, /Wednesday/);
  assert.equal(dao.head().id, pending.id);
  assert.deepEqual(dao.head().notes, {});
  assert.match(await dao.chat().send("yes"), /Wednesday/);
  assert.equal(dao.head().id, pending.id);
  await first.send("I approve.");
  assert.equal(dao.head().notes.workshop, "Wednesday");
  assert.equal(inputs.length, 2);
});

test("switching branches never transfers consent and a fork retains its own conversation", async (t) => {
  const { dao, inputs } = setup(t, proposal("Friday"), proposal(null), proposal("Tuesday"));
  const chat = dao.chat();
  await chat.send("Remember Friday.");
  assert.match(await chat.send("Remove the date."), /Delete.*Friday/i);
  const review = dao.head();
  await chat.send("/fork trial");
  assert.equal(chat.branch, "trial");
  assert.match(await chat.send("yes"), /belongs to main/);
  assert.match(await chat.send("/notes"), /Friday/);
  assert.match(await chat.send("/branches"), /\* trial/);
  await assert.rejects(chat.send("/switch missing"), /Unknown branch/);
  assert.equal(chat.branch, "trial");
  await chat.send("Change the date to Tuesday.");
  await chat.send("do it");
  assert.equal(dao.head("trial").notes.workshop, "Tuesday");
  assert.equal(dao.head().id, review.id);
  assert.match(await chat.send("/switch main"), /Friday/);
  await chat.send("yes");
  assert.deepEqual(dao.head().notes, {});
  assert.equal(inputs.length, 3);
});

test("declines and local commands do not modify notes or authorize a proposal", async (t) => {
  const { chat, dao, inputs } = setup(t, proposal("Friday", { cost: 99 }));
  assert.match(await chat.send("Save an expensive note."), /costs and risks/);
  const rev = dao.head();
  assert.match(await chat.send("/why"), /99\/100/);
  assert.match(await chat.send("/review"), /no pending/);
  assert.match(await chat.send("/help"), /\/switch/);
  assert.match(await chat.send("/unknown"), /shortcut/);
  assert.deepEqual(dao.head(), rev);
  assert.deepEqual(dao.head().notes, {});
  assert.equal(inputs.length, 1);
});

test("overlapping messages cannot change branches mid-turn, and failures are recoverable", async (t) => {
  const { resolve, promise } = Promise.withResolvers();
  const { chat, dao } = setup(t, promise, proposal("Saturday"));
  const first = chat.send("Save the date.");
  await assert.rejects(chat.send("/fork concurrent"), /previous reply/);
  resolve({ proposal: null });
  await assert.rejects(first, /Unexpected/);
  assert.equal(dao.log().length, 1);
  await chat.send("Make it Saturday.");
  assert.equal(dao.head().notes.workshop, "Saturday");
});

test("interrupting a message discards late results even if the planner ignores cancellation", async (t) => {
  const { resolve, promise } = Promise.withResolvers();
  const { chat, dao } = setup(t, promise);
  const controller = new AbortController();
  const turn = chat.send("Save Friday.", { signal: controller.signal });
  controller.abort();
  resolve(proposal("Friday"));
  await assert.rejects(turn, { name: "AbortError" });
  assert.equal(dao.log().length, 1);
  assert.deepEqual(dao.head().notes, {});
});

test("a failed correction requires showing the full batch again before applying it", async (t) => {
  const batch = proposal("Friday");
  batch.proposal.changes.push({ key: "venue", value: "Oslo" });
  const { dao } = setup(t, batch, { proposal: null });
  const chat = dao.chat({ preview: true });
  const preview = await chat.send("Save the workshop date and venue.");
  assert.match(preview, /workshop.*Friday/);
  assert.match(preview, /venue.*Oslo/);
  await assert.rejects(chat.send("Actually, change the date."), /Unexpected/);
  assert.equal(await chat.send("yes"), preview);
  assert.deepEqual(dao.head().notes, {});
  await chat.send("go ahead");
  assert.deepEqual(dao.head().notes, { workshop: "Friday", venue: "Oslo" });
});
