import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Dao } from "../src/dao.js";
import { Rpg } from "../src/rpg/game.js";
import { ForeverGame } from "../src/forever/game.js";
import { town, year } from "../src/forever/world.js";

function play(t, options = {}) {
  const game = new ForeverGame({ path: ":memory:", offline: true, now: () => 0, ...options });
  t.after(() => game.close());
  return game;
}

async function run(game, ...turns) {
  for (const text of turns) await game.send(text);
  return game.head().world;
}

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "dao-forever-"));
  const handles = [];
  t.after(() => {
    for (const handle of handles) handle.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, handles, path: join(dir, "world.sqlite") };
}

test("decisions weigh information, friendship reduces cost and only explicit consent builds", async (t) => {
  const g = play(t);
  assert.match(g.resume(), /THE FOREVER WORLD/);
  const initial = g.head();
  assert.match(await g.send("What if I build a library?"), /6 copper/);
  assert.match(await g.send("/why"), /Advice: wait.*\n.*blast radius/);
  await run(g, "yes", "build a library", "no", "go ahead", "go nowhere", "/map", "/actions");
  assert.deepEqual(g.head(), initial);
  await g.send("I help Mira.");
  assert.match(await g.send("build a library"), /4 copper/);
  assert.match(await g.send("why"), /Advice: act/);
  const built = await run(g, "yes");
  assert.equal(built.tick, 2);
  assert.equal(built.hero.coins, 6);
  assert.equal(built.hero.wood, 1);
  assert.equal(town(built).people[0].trust, 5);
  assert.match(await g.send("talk to Mira"), /Rowan founded/);
  assert.equal(g.head().world.tick, 2);
  const studied = await run(g, "study astronomy");
  assert.equal(studied.hero.learning, 2);
  const snapshot = g.head();
  await run(g, "build a library", "build a house", "sell wool", "yes");
  assert.deepEqual(g.head(), snapshot);
});

test("the same delivery opens a lasting trade route or damages trust on different timelines", async (t) => {
  const g = play(t);
  assert.match(await g.send("/board"), /Mira Reed needs salt.*south/);
  await run(g, "promise Mira", "yes", "/fork broken");
  assert.match(await g.send("wait two years"), /break your promise/);
  const broken = await run(g, "yes");
  assert.equal(broken.hero.job, null);
  assert.equal(town(broken).people[0].trust, -3);
  assert.match(await g.send("/archive Mira"), /never brought/);
  await run(g, "/switch main", "south", "buy salt", "north");
  const done = await run(g, "deliver");
  assert.equal(done.hero.coins, 16);
  assert.equal(done.hero.job, null);
  assert.deepEqual(done.hero.cargo, {});
  assert.deepEqual(town(done).routes, ["0,-1"]);
  assert.deepEqual(done.towns["0,-1"].routes, ["0,0"]);
  assert.equal(town(done).people[0].trust, 3);
  assert.match(await g.send("/compare broken"), /trust -3/);
  assert.doesNotMatch(await g.send("/archive Mira"), /never brought/);
  assert.match(await g.send("/status"), /Trade partners/);
});

test("a local purchase cannot establish a route to an unvisited town", async (t) => {
  const g = play(t);
  await run(g, "promise Edda", "yes", "buy ink");
  const before = g.head();
  assert.match(await g.send("deliver"), /Saltscar/);
  assert.deepEqual(g.head(), before);
});

test("the world runs without player projects and continues after the first century", async (t) => {
  const g = play(t);
  const start = g.head();
  await run(g, "advance 5 years", "yes");
  const { event, world } = g.head();
  assert.equal(event.npcs.length, 3);
  assert.ok(event.npcs.some((n) => n.advice === "wait"));
  assert.ok(town(world).sites.some((s) => s.by === "Teo Vale"));
  assert.equal(town(world).law, "granaries");
  assert.match(await g.send("/why"), /Mira Reed.*library/);
  await run(g, "advance two hundred years", "yes");
  const later = g.head().world;
  assert.equal(year(later), 206);
  assert.ok(later.hero.generation >= 4);
  assert.notDeepEqual(town(later).people, town(start.world).people);
  assert.match(await g.send("/lives"), /Rowan/);
  await g.send("work");
  assert.equal(g.head().world.tick, later.tick + 1);
  const before = g.head();
  await run(g, "advance 251 years", "yes", "wait 0 years", "wait -1 years");
  assert.deepEqual(g.head(), before);
});

test("archived letters, lineages and landmarks survive 1,000 years, forks and rewinds", async (t) => {
  const g = play(t);
  await run(g, "/name Jay", "build a library", "yes", "write a letter: Meet ME on Pier 9!", "yes");
  const first = g.head();
  await g.send("Create a branch here. Call it Far Future.");
  assert.equal(g.branch, "far-future");
  for (let i = 0; i < 4; i++) await run(g, "advance 250 years", "yes");
  assert.equal(year(g.head().world), 1001);
  assert.match(await g.send("/archive library"), /Year 1 · Jay founded/);
  assert.match(await g.send("/letters"), /Meet ME on Pier 9!/);
  assert.match(await g.send("/status"), /library · Jay, year 1/);
  await g.send("/rewind 4 reunion");
  assert.deepEqual(g.head(), first);
  await g.send("/rewind 1 earlier");
  assert.doesNotMatch(await g.send("/archive"), /Pier 9/);
  assert.match(await g.send("/branches"), /far-future.*1001/);
  await run(g, "/switch main");
  assert.deepEqual(g.head(), first);
});

test("apprentices inherit skill, strangers start over and public history remains", async (t) => {
  const g = play(t);
  await run(g, "work", "study history", "teach an apprentice named Alba", "/fork heir");
  const heir = await run(g, "advance 60 years", "yes");
  assert.equal(heir.hero.name, "Alba");
  assert.equal(heir.hero.craft, 1);
  assert.equal(heir.hero.learning, 1);
  assert.match(await g.send("/lives"), /their apprentice/);
  const stranger = await run(g, "/switch main", "retire as a stranger", "yes");
  assert.equal(stranger.hero.generation, 2);
  assert.equal(stranger.hero.craft, 0);
  assert.equal(stranger.hero.learning, 0);
  assert.equal(stranger.hero.coins, 10);
  assert.match(await g.send("/archive Alba"), /apprentice/);
});

test("an echo brings one letter across at a cost and nothing else", async (t) => {
  const g = play(t);
  await run(g, "/fork coast", "help Mira", "work", "leave a letter: Winter!", "yes", "/switch main");
  const original = g.head();
  await run(g, "/echo coast", "cancel");
  assert.deepEqual(g.head(), original);
  const altered = await run(g, "/echo coast", "yes");
  assert.match(altered.hero.echo, /Winter!/);
  assert.equal(altered.hero.coins, 7);
  assert.equal(altered.tick, 1);
  assert.equal(town(altered).people[0].trust, 0);
  assert.equal(altered.hero.craft, 0);
  assert.match(await g.send("/echo coast"), /already/);
  assert.equal(g.head().event.source.branch, "coast");
  assert.doesNotMatch(await g.send("/letters"), /Winter!/);
});

test("elapsed time is opt-in, confirmed once, and bounded even after a long absence", async (t) => {
  let now = 0;
  const g = play(t, { now: () => now });
  now += 86400000 * 10;
  assert.match(await g.send("/catchup"), /No full/);
  await g.send("/pace living");
  now += 86400000 * 5;
  assert.match(g.resume(), /5 seasons elapsed/);
  const first = g.head();
  await run(g, "/catchup", "cancel");
  assert.deepEqual(g.head(), first);
  const after = await run(g, "/catchup", "yes");
  assert.equal(after.tick, 5);
  assert.equal(after.anchor, now);
  assert.match(await g.send("/pace"), /0 seasons/);
  await g.send("/pace fast");
  now += 900000 * 1010;
  await run(g, "/catchup", "yes");
  assert.match(await g.send("/pace"), /10 seasons/);
  await g.send("/pace paused");
  assert.match(await g.send("/pace"), /0 seasons/);
});

test("saves reopen, approvals expire and all three database formats are isolated", async (t) => {
  const { path, handles } = temp(t);
  const first = new ForeverGame({ path, offline: true });
  await run(first, "work", "gather", "/fork tomorrow", "go east", "buy");
  const before = first.head();
  await first.send("build a bookshop");
  first.close();
  const a = new ForeverGame({ path, branch: "tomorrow", offline: true });
  const b = new ForeverGame({ path, branch: "tomorrow", offline: true });
  handles.push(a, b);
  await a.send("yes");
  assert.deepEqual(a.head(), before);
  await a.send("build a bookshop");
  await b.send("go west");
  assert.match(await a.send("yes"), /moment has passed/);
  assert.match(await a.send("sell pears"), /pays/);
  assert.throws(() => new Rpg({ path }), /separate databases/);
  assert.throws(() => new Dao({ path }), /separate databases/);
  new Rpg({ path: path + "-paths" }).close();
  assert.throws(() => new ForeverGame({ path: path + "-paths" }), /separate databases/);
});

test("the narrator gets relevant memories from this branch and can only propose listed actions", async (t) => {
  const original = process.env;
  process.env = { ...original, OPENAI_API_KEY: "mock-only" };
  t.after(() => { process.env = original; });
  const calls = [];
  let result = { intent: "speak", argument: "", hypothetical: false, prose: "Mira peers over her spectacles." };
  t.mock.method(globalThis, "fetch", async (_, request) => {
    calls.push(JSON.parse(request.body));
    return Response.json({ status: "completed", output: [{
      type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify(result) }],
    }] });
  });
  const game = play(t, { offline: false });
  assert.equal(game.mode, "OpenAI");
  await run(game, "/fork secret", "/do write a letter: Hidden passage", "yes", "/switch main",
    "/do write a letter: White herons", "yes", ...Array(7).fill("/do work"));
  assert.equal(calls.length, 0);
  const before = game.head();
  assert.match(await game.send("Who wrote about herons?"), /spectacles/);
  const request = calls[0];
  const input = JSON.parse(request.input);
  assert.equal(request.store, false);
  assert.equal(request.text.format.strict, true);
  assert.equal(input.context.length, 5);
  assert.ok(input.memories.length <= 4);
  assert.match(JSON.stringify(input.memories), /White herons/);
  assert.doesNotMatch(request.input, /Hidden passage|mock-only/);
  assert.deepEqual(game.head().world, before.world);
  const spoken = game.head();
  result = { ...result, intent: "build", argument: "school" };
  await run(game, "What if I open a school?", "yes");
  assert.deepEqual(game.head(), spoken);
  result = { ...result, intent: "echo" };
  await assert.rejects(game.send("steal a letter"), /Unexpected/);
  result = { ...result, intent: "work", coins: 10000 };
  await assert.rejects(game.send("pay me"), /Unexpected/);
  assert.deepEqual(game.head(), spoken);
  result = { intent: "travel", argument: "east", hypothetical: false, prose: "You follow the canal." };
  await game.send("I take the road to Reedhaven.");
  assert.equal(game.head().world.here, "1,0");
});

test("aborted or overlapping model turns cannot change the active world", async (t) => {
  const controller = new AbortController();
  const { promise, resolve } = Promise.withResolvers();
  const g = play(t, { offline: false, director: ({ world }) => {
    world.hero.coins = 999;
    return promise;
  } });
  const initial = g.head();
  const turn = g.send("work", { signal: controller.signal });
  await assert.rejects(g.send("/fork unseen"), /previous turn/);
  controller.abort();
  resolve({ intent: "work", argument: "", prose: "Morning." });
  await assert.rejects(turn, { name: "AbortError" });
  assert.deepEqual(g.head(), initial);
});

test("CLI resumes the offline world independently of the adventure and notebook", (t) => {
  const { dir } = temp(t);
  const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
  function launch(args, input) {
    const p = spawnSync(process.execPath, [cli, ...args, "--offline"], {
      cwd: dir, encoding: "utf8", input, timeout: 10000, env: { ...process.env, OPENAI_API_KEY: "" },
    });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout;
  }
  const opening = launch(["forever"], "/name Juno\nwrite a letter: Fare well\nyes\n/fork shore\neast\n/exit\n");
  assert.match(opening, /THE FOREVER WORLD/);
  assert.match(launch(["rpg", "forever", "--branch", "shore"], "/letters\n"), /Juno, Bellwick — Fare well/);
  assert.match(launch(["forever"], "/status\n"), /Bellwick · Summer, year 1/);
  assert.match(launch(["rpg"], "/status\n"), /THE PATHS NOT TAKEN/);
});
