import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Dao } from "../src/dao.js";

const cli = fileURLToPath(new URL("../cli.js", import.meta.url));

test("CLI persists branches between processes and reports errors without credentials", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "dao-cli-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  function run(args, status = 0) {
    const p = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", cli, ...args], {
      cwd, encoding: "utf8", env: { ...process.env, OPENAI_API_KEY: "" },
    });
    assert.equal(p.status, status, p.stderr);
    return JSON.parse(status ? p.stderr : p.stdout);
  }
  const root = run(["show"]);
  assert.equal(run(["fork", "alternative"]).head, root.id);
  assert.equal(run(["branches"]).length, 2);
  assert.equal(run(["log", "--branch", "alternative"])[0].id, root.id);
  assert.deepEqual(run(["diff", root.id, root.id]), []);
  const restored = run(["restore", root.id, "--branch", "alternative"]);
  assert.equal(restored.parent, root.id);
  assert.equal(run(["show"]).id, root.id);
  assert.equal(run(["merge", "alternative"]).head, restored.id);
  assert.match(run(["run", "hello"], 1).error, /OPENAI_API_KEY/);
  assert.match(run(["approve"], 1).error, /argument count/);
  assert.match(run(["missing"], 1).error, /Unknown command/);
});

// Preload the mock in the CLI process so the real stdin loop, Responses adapter,
// SQLite storage and stdout rendering run together without network access.
async function mockOpenAI(url, options) {
  if (url !== "https://api.openai.com/v1/responses") throw new Error("Wrong endpoint");
  const { prompt, notes, context } = JSON.parse(JSON.parse(options.body).input);
  const save = prompt === "Remember that.";
  const ask = prompt === "Where is it?";
  if (save && context.at(-1)?.message !== "How about Oslo?") throw new Error("Missing context");
  if (ask && notes.city !== "Oslo") throw new Error("Missing approval");
  if (!["Pick a city.", "Remember that.", "Where is it?"].includes(prompt)) throw new Error("Unexpected turn");
  const proposal = {
    message: save ? "Good choice." : ask ? "Oslo is in Norway.\u001b[2J" : "How about Oslo?",
    question: "", changes: save ? [{ key: "city", value: "Oslo" }] : [],
    estimates: {
      benefit: 75, cost: 3, reversibility: 100, blastRadius: 0,
      infoChance: 0, infoGain: 0, delayCost: 0,
    },
  };
  return Response.json({ status: "completed", output: [{
    type: "message", role: "assistant", status: "completed",
    content: [{ type: "output_text", text: JSON.stringify(proposal) }],
  }] });
}

test("default chat handles multiple turns, reopens a pending review and leaves JSON commands intact", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "dao-chat-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const preload = Buffer.from(`globalThis.fetch = ${mockOpenAI.toString()}`).toString("base64");
  function run(args, input, key = "test-key") {
    const p = spawnSync(process.execPath, [
      "--disable-warning=ExperimentalWarning", "--import", `data:text/javascript;base64,${preload}`, cli, ...args,
    ], { cwd, input, encoding: "utf8", env: { ...process.env, OPENAI_API_KEY: key }, timeout: 10000 });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout;
  }
  const first = run(["--preview"], "\nPick a city.\nRemember that.\n/exit\nyes\n");
  assert.match(first, /How about Oslo\?/);
  assert.match(first, /save city as "Oslo"/);
  assert.match(first, /go ahead/);
  assert.doesNotMatch(first, /"decision"|test-key|I saved/);
  const pending = JSON.parse(run(["show"], ""));
  assert.equal(pending.event.decision.outcome, "review");

  const second = run(["chat"], "/why\nYes, please!\n/notes\nWhere is it?\n");
  assert.match(second, /save city as "Oslo"/);
  assert.match(second, /blast radius/);
  assert.match(second, /I saved city as "Oslo"/);
  assert.match(second, /Oslo is in Norway/);
  assert.doesNotMatch(second, /\u001b|test-key|Could not send/);
  const db = new Dao({ path: join(cwd, ".dao", "state.sqlite") });
  try {
    assert.deepEqual(db.head().notes, { city: "Oslo" });
    assert.deepEqual(db.log().map((entry) => entry.type), ["turn", "approve", "turn", "turn", "init"]);
  } finally {
    db.close();
  }
  const offline = run([], "No key\n/notes\n/quit\n", "");
  assert.match(offline, /OPENAI_API_KEY/);
  assert.match(offline, /city.*Oslo/);
});
