import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

test("CLI persists branches between processes and reports errors without credentials", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "dao-cli-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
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
