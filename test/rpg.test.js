import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Dao } from "../src/dao.js";
import { Rpg } from "../src/rpg/game.js";

function play(t, options = {}) {
  const game = new Rpg({ path: ":memory:", offline: true, ...options });
  t.after(() => game.close());
  return game;
}

async function turns(game, ...inputs) {
  for (const input of inputs) await game.send(input);
  return game.head().world;
}

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "dao-rpg-"));
  // Close any database handles before removing the temporary directory on Windows.
  const handles = [];
  t.after(() => {
    for (const handle of handles) handle.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, path: join(dir, "save.sqlite"), handles };
}

test("a counterfactual, invalid action and inspection do not spend time or schedule approval", async (t) => {
  const g = play(t);
  const start = g.head();
  assert.match(g.resume(), /silver coin/);
  assert.match(await g.send("What would happen if I paid?"), /three copper/i);
  assert.match(await g.send("/why"), /Advice: wait/);
  assert.match(await g.send("What if I told him the truth?"), /trust|who you are/);
  await turns(g, "yes", "I don’t lie about the coin.", "/look", "/status", "/actions", "/map", "/help", "/do tune", "/do remember");
  assert.deepEqual(g.head(), start);
  await g.send("I tell him the truth.");
  const honest = g.head();
  assert.deepEqual(honest.world.clues, ["song"]);
  assert.equal(honest.world.trust.Ivo, 2);
  await turns(g, "tell the truth", "I lie");
  assert.deepEqual(g.head(), honest);
});

test("branches preserve divergent facts, NPC memories, inventory and irreversible endings", async (t) => {
  const g = play(t);
  await g.send("I ask how much it costs to cross.");
  const before = g.head();
  await g.send("Create a branch here. Call it The Ferryman's Secret.");
  assert.equal(g.branch, "the-ferrymans-secret");
  assert.deepEqual(g.head(), before);
  await turns(g, "tell him the truth", "take the ferry", "descend");
  const vault = g.head();
  assert.equal(vault.world.copper, 3);
  assert.match(await g.send("seal the gate"), /forever/);
  assert.match(await g.send("/why"), /blast radius/);
  await g.send("no");
  assert.deepEqual(g.head(), vault);
  const life = await turns(g, "seal", "yes");
  assert.equal(life.ending, "keeper");
  assert.ok(life.clues.includes("chime"));
  await turns(g, "free", "yes");
  assert.deepEqual(g.head().world, life);
  await g.send("switch to main");
  assert.deepEqual(g.head(), before);
  await turns(g, "lie", "pay for the boat");
  assert.equal(g.head().world.copper, 0);
  assert.equal(g.head().world.trust.Ivo, -1);
  const diff = await g.send("/compare The Ferryman's Secret");
  assert.match(diff, /trust Ivo/);
  assert.match(diff, /copper/);
  assert.match(diff, /keeper/);
  assert.match(await g.send("/history"), /2 back.*talk/);
  await g.send("/rewind 2 again");
  assert.deepEqual(g.head(), before);
  await g.send("/new fresh");
  assert.equal(g.head().world.bell, 0);
  assert.match(await g.send("/rewind 9 impossible"), /aren’t/);
  assert.equal(g.branch, "fresh");
});

test("one costly memory unlocks a different ending and can never import trust or inventory", async (t) => {
  const g = play(t);
  await turns(g, "truth", "cross", "descend", "free", "yes");
  const lost = g.head();
  assert.equal(lost.world.ending, "drowned");
  await g.send("/new second");
  const start = g.head();
  await turns(g, "/remember main chart", "/remember second song", "/remember main chime", "no");
  assert.deepEqual(g.head(), start);
  await turns(g, "/remember main chime", "yes");
  const echo = g.head();
  assert.equal(echo.event.memory.revision, lost.id);
  assert.deepEqual(echo.world.clues, ["chime"]);
  assert.equal(echo.world.health, 2);
  assert.equal(echo.world.bell, 1);
  assert.equal(echo.world.trust.Ivo, 0);
  assert.deepEqual(echo.world.memories.Ivo, []);
  assert.equal(echo.world.copper, 3);
  assert.match(await g.send("/remember main song"), /only one/);
  await turns(g, "truth", "archive", "pledge", "secure", "quay", "ferry", "descend");
  const best = await turns(g, "retune the bell", "yes");
  assert.equal(best.ending, "reunion");
  assert.equal(best.silver, false);
  assert.equal(best.vow, "kept");
  await turns(g, "/settle", "yes");
  assert.equal(g.branch, "home");
  assert.match(g.resume(), /Thirteenth Bell/);
  await g.send("/switch main");
  assert.deepEqual(g.head(), lost);
  assert.match(await g.send("/settle"), /chosen/);
  assert.match(await g.send("/fork home"), /reserved/);
});

test("protecting the ledger or breaking an oath changes who survives with their deeds", async (t) => {
  const g = play(t);
  await turns(g, "archive", "promise", "/fork oath");
  const broken = await turns(g, "quay", "ferry", "ring", "yes", "descend", "free", "yes");
  assert.equal(broken.ending, "exodus");
  assert.equal(broken.vow, "broken");
  assert.equal(broken.lost, true);
  assert.ok(broken.trust.Nell < 0);
  const kept = await turns(g, "/switch main", "carry the ledger", "quay", "ferry", "ring");
  assert.equal(kept.vow, "kept");
  assert.equal(kept.lost, false);
  assert.equal(kept.warned, true);
  assert.ok(kept.trust.Nell > 0);
});

test("NPCs weigh trust, waiting, and the approaching tide", async (t) => {
  const g = play(t);
  await turns(g, "market", "rally");
  assert.equal(g.head().event.npcs[0].choice, "wait");
  await turns(g, "help Sela", "quay", "archive", "bargain");
  assert.equal(g.head().event.npcs[0].name, "Nell");
  assert.equal(g.head().event.npcs[0].choice, "act");
  assert.ok(g.head().world.clues.includes("chart"));
  await turns(g, "quay", "ferry");
  const { world, event } = g.head();
  assert.deepEqual(event.npcs.map((n) => [n.name, n.choice]), [["Ivo", "decline"], ["Sela", "act"]]);
  assert.equal(world.place, "quay");
  assert.equal(world.copper, 3);
  assert.equal(world.warned, true);
  assert.equal(world.lost, false);
  await turns(g, "truth", "ferry");
  assert.equal(g.head().world.place, "tower");
});

test("rain changes prices, health and energy matter, and time can run out", async (t) => {
  const g = play(t);
  await turns(g, "market", "bridge", "bridge", "wait");
  assert.match(await g.send("look"), /2 copper/);
  const fed = await turns(g, "eat");
  assert.equal(fed.copper, 1);
  assert.equal(fed.energy, 4);
  const exhausted = await turns(g, "bridge", "yes", "bridge", "yes", "bridge", "yes");
  assert.equal(exhausted.ending, "weary");
  await g.send("/new late");
  await turns(g, ...Array(11).fill("wait"));
  assert.match(await g.send("wait"), /last stroke/);
  assert.equal(g.head().world.bell, 11);
  assert.equal((await turns(g, "yes")).ending, "late");
});

test("a reopened campaign preserves its path, rejects stale consent and cannot use notebook data", async (t) => {
  const { path, handles } = temp(t);
  const first = new Rpg({ path, offline: true });
  await turns(first, "/fork test", "ferry", "descend");
  const before = first.head();
  first.close();
  const a = new Rpg({ path, branch: "test", offline: true });
  const b = new Rpg({ path, branch: "test", offline: true });
  handles.push(a, b);
  assert.deepEqual(a.head(), before);
  await a.send("seal");
  await b.send("talk");
  assert.match(await a.send("yes"), /moment has passed/);
  assert.equal(a.head().world.ending, null);
  assert.throws(() => new Dao({ path }), /separate databases/);
  const notebook = path + ".notes";
  new Dao({ path: notebook }).close();
  assert.throws(() => new Rpg({ path: notebook }), /separate databases/);
});

test("OpenAI receives only current story context, and cannot write world fields or operate branches", async (t) => {
  const old = process.env;
  process.env = { ...old, OPENAI_API_KEY: "test-only" };
  t.after(() => { process.env = old; });
  const requests = [];
  let reply = { intent: "speak", prose: "Ivo studies the coin.", hypothetical: false };
  t.mock.method(globalThis, "fetch", async (_, { body }) => {
    requests.push(JSON.parse(body));
    return Response.json({
      status: "completed", output: [{
        type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify(reply) }],
      }],
      usage: { input_tokens: 20, output_tokens: 9 },
    });
  });
  const g = play(t, { offline: false });
  assert.equal(g.mode, "OpenAI");
  await g.send("/fork other");
  await g.send("Do you know me?");
  assert.equal(g.head().world.bell, 0);
  reply = { intent: "truth", prose: "His face softens.", hypothetical: false };
  await g.send("I explain how it came to me.");
  assert.equal(g.head().world.trust.Ivo, 2);
  assert.equal(g.head().event.tokens.output, 9);
  assert.equal(requests[0].store, false);
  assert.equal(requests[0].text.format.strict, true);
  assert.ok(!requests[0].text.format.schema.properties.intent.enum.includes("free"));
  assert.match(requests[1].input, /Ivo studies/);
  await g.send("/switch main");
  const before = g.head();
  await g.send("What if I tell him?");
  assert.equal(JSON.parse(requests.at(-1).input).context.length, 0);
  reply = { ...reply, world: { copper: 500 } };
  await assert.rejects(g.send("act"), /Unexpected/);
  reply = { intent: "remember", prose: "I know.", hypothetical: false };
  await assert.rejects(g.send("steal memories"), /Unexpected/);
  assert.deepEqual(g.head(), before);
  await g.send("/do truth");
  assert.equal(requests.length, 5);
});

test("an interrupted director cannot advance time or overwrite concurrent work", async (t) => {
  const { promise, resolve } = Promise.withResolvers();
  const g = play(t, { offline: false, director: async ({ world }) => {
    world.copper = 100;
    return promise;
  } });
  const start = g.head();
  const controller = new AbortController();
  const pending = g.send("tell him", { signal: controller.signal });
  await assert.rejects(g.send("/fork other"), /previous turn/);
  controller.abort();
  resolve({ intent: "truth", prose: "He listens." });
  await assert.rejects(pending, { name: "AbortError" });
  assert.deepEqual(g.head(), start);
});

test("the RPG CLI is fully playable offline and saves independently from chat", (t) => {
  const { dir } = temp(t);
  const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
  const run = (input, ...args) => {
    const r = spawnSync(process.execPath, [cli, "rpg", "--offline", ...args], {
      cwd: dir, input, encoding: "utf8", timeout: 10000, env: { ...process.env, OPENAI_API_KEY: "disabled" },
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const text = run("/fork keeper\ntruth\nferry\ndescend\nseal\nyes\n/exit\n");
  assert.match(text, /THE PATHS NOT TAKEN/);
  assert.match(text, /THE LAST KEEPER/);
  assert.match(run("/branches\n", "--branch", "keeper"), /keeper · Bell 4/);
  assert.match(run("/status\n"), /Bell 0\/12/);
});
