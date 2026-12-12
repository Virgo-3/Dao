import test from "node:test";
import assert from "node:assert/strict";
import { Dao } from "../src/dao.js";

function setup(t) {
  // Keep all tests offline, even on a machine with real API credentials.
  const original = process.env;
  process.env = { ...original, OPENAI_API_KEY: "test-token", OPENAI_MODEL: "test-model" };
  const dao = new Dao({ path: ":memory:" });
  t.after(() => {
    dao.close();
    process.env = original;
  });
  return dao;
}

function message(part) {
  return { type: "message", role: "assistant", status: "completed", content: [part] };
}

test("Responses request is structured, carries only branch context and records usage", async (t) => {
  const dao = setup(t);
  const inputs = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(options.method, "POST");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers.Authorization, "Bearer test-token");
    assert.ok(options.signal instanceof AbortSignal);
    const body = JSON.parse(options.body);
    assert.equal(body.store, false);
    assert.equal(body.model, "test-model");
    assert.equal(body.text.format.type, "json_schema");
    assert.equal(body.text.format.strict, true);
    assert.equal(body.text.format.schema.additionalProperties, false);
    const input = JSON.parse(body.input);
    inputs.push(input);
    const proposal = {
      changes: input.prompt === "remember" ? [{ key: "city", value: "Oslo" }] : [],
      estimates: {
        benefit: 60, cost: 5, reversibility: 100, blastRadius: 0,
        infoChance: 0, infoGain: 0, delayCost: 0,
      },
      message: "Oslo", question: "",
    };
    return Response.json({
      status: "completed",
      output: [{ type: "reasoning" }, message({ type: "output_text", text: JSON.stringify(proposal) })],
      usage: { input_tokens: 123, output_tokens: 45 },
    });
  });
  dao.fork("empty");
  const rev = await dao.run("remember");
  assert.deepEqual(rev.event.tokens, { input: 123, output: 45 });
  assert.equal(rev.event.model, "test-model");
  assert.ok(!JSON.stringify(rev).includes("test-token"));
  const reply = await dao.run("which city?");
  assert.equal(reply.event.decision.outcome, "answer");
  assert.deepEqual(inputs[1].notes, { city: "Oslo" });
  assert.equal(inputs[1].context[0].prompt, "remember");
  await dao.run("which city?", { branch: "empty" });
  assert.deepEqual(inputs[2], { prompt: "which city?", notes: {}, context: [] });
});

test("transport exceptions cannot echo authentication headers", async (t) => {
  const dao = setup(t);
  t.mock.method(globalThis, "fetch", async (_, options) => {
    throw new Error(`Invalid header: ${options.headers.Authorization}`);
  });
  await assert.rejects(dao.run("save"), { message: "Could not send the OpenAI request" });
  assert.equal(dao.log().length, 1);
});

test("HTTP errors, refusal, invalid JSON and incomplete output fail closed", async (t) => {
  const dao = setup(t);
  const base = dao.head();
  const invalid = [
    [new Response("private error body", { status: 429 }), /^OpenAI request failed \(HTTP 429\)$/],
    [new Response("not JSON"), /incomplete/],
    [Response.json({ status: "incomplete", output: [] }), /incomplete/],
    [Response.json({ status: "completed", output: [
      { ...message({ type: "output_text", text: "{}" }), status: "incomplete" },
    ] }), /unexpected/],
    [Response.json({ status: "completed", output: [message({ type: "refusal" })] }), /declined/],
    [Response.json({ status: "completed", output: [
      message({ type: "output_text", text: "{" }),
    ] }), /invalid proposal JSON/],
    [Response.json({ status: "completed", output: [
      message({ type: "output_text", text: "{}" }),
    ] }), /Unexpected proposal/],
  ];
  let next;
  const mock = t.mock.method(globalThis, "fetch", async () => next);
  for (const [response, error] of invalid) {
    next = response;
    await assert.rejects(dao.run("save"), { message: error });
    assert.deepEqual(dao.head(), base);
  }
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(dao.run("save"), /OPENAI_API_KEY/);
  assert.equal(mock.mock.callCount(), invalid.length);
  assert.deepEqual(dao.head(), base);
});
