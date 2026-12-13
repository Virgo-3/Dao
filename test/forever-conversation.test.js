import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { ForeverGame } from "../src/forever/game.js";
import { History } from "../src/history.js";
import { opening } from "../src/forever/world.js";

function play(t, options) {
  const game = new ForeverGame({ path: ":memory:", offline: true, now: () => 0, ...options });
  t.after(() => game.close());
  return game;
}

async function say(game, ...lines) {
  for (const line of lines) await game.send(line);
  return game.head();
}

test("every view, help, renaming, preview and quitting speak plain English", async (t) => {
  const g = play(t);
  const initial = g.head();
  for (const [question, answer] of [
    ["Hello, Dao!", /Rowan/], ["How do I play?", /Preserve this moment/],
    ["What can I do here?", /apprentice/], ["Where am I?", /Bellwick/],
    ["How much copper do I have?", /10 copper/], ["Who lives here?", /bookbinder/],
    ["What's on the noticeboard?", /Mira Reed needs salt/], ["What's for sale?", /sells ink/],
    ["Could you please show me a map?", /Bellwick/], ["What happened recently?", /arrival/],
    ["What timelines exist?", /main/], ["Open the archive.", /no matching/],
    ["What if I build a library?", /6 copper/], ["Why do you think I should wait?", /two copper/], ["Why do you think that's a bad idea?", /two copper.*\nAdvice: wait/],
  ]) {
    const output = await g.send(question);
    assert.match(output, answer, question);
    assert.doesNotMatch(output, /\/[a-z]+/);
  }
  await g.send("Go ahead.");
  assert.deepEqual(g.head(), initial);
  await say(g, "My name is Jun.", "I'd like to speak with Mira.", "I'll help her.");
  assert.equal(g.head().world.hero.name, "Jun");
  assert.match(await g.send("Let's build a library."), /4 copper/);
  await say(g, "How am I doing?", "Yes, please!", "Teach an apprentice named Ari.", "Retire as my apprentice.", "Sounds good.");
  assert.match(await g.send("Tell me about my past lives."), /Jun.*Ari/);
  assert.match(await g.send("Tell me the history of this library."), /Jun founded the library/);
  assert.match(await g.send("Save and quit."), /saved/);
  assert.equal(g.finished, true);
});

test("a pledge, a broken promise and a successful delivery are different memories", async (t) => {
  const g = play(t);
  const before = await say(g, "Help Mira.");
  const committed = await say(g, "Promise Mira a delivery.", "Yes, go ahead.");
  await say(g, "Preserve this moment as Winter.", "Let ten years pass.", "Absolutely.");
  assert.match(await g.send("When did I break my promise?"), /never brought/);
  assert.match(await g.send("When did I give the bookbinder my word?"), /promised Mira/);
  assert.match(await g.send("Take me back to before I made that promise."), /start of that turn/);
  assert.match(await g.send("Call it Second Chance."), /second-chance/);
  assert.equal(g.branch, "winter");
  await g.send("Please do.");
  assert.equal(g.branch, "second-chance");
  assert.deepEqual(g.head(), before);
  await g.send("Return to the main timeline.");
  assert.deepEqual(g.head(), committed);
  const kept = await say(g, "I head south.", "Buy salt.", "Return to Bellwick.", "Deliver the goods.");
  assert.match(await g.send("When did I keep my word?"), /kept a promise/);
  assert.match(await g.send("When did I break my promise?"), /couldn’t find/);
  assert.match(await g.send("How would things have turned out differently?"), /Which timeline/);
  assert.match(await g.send("Winter"), /trust -/);
  assert.deepEqual(g.head(), kept);
});

test("ambiguous memories, follow-ups, ordinal references and cancellations never guess a branch", async (t) => {
  const g = play(t);
  const first = await say(g, "Talk to Mira.");
  const before = await say(g, ...Array(7).fill("Work for wages."));
  const mostRecent = await say(g, "Speak to Mira.");
  const original = await say(g, "Leave a letter: I spoke to Mira. Take me back.", "Sure.");
  const list = await g.send("Take me back to when I chatted with the bookbinder.");
  assert.match(list, /1\..*Mira.*\n2\..*Mira.*\nWhich one/);
  assert.doesNotMatch(list, /Take me back/);
  await g.send("Yes.");
  assert.deepEqual(g.head(), original);
  assert.equal(g.branch, "main");
  await say(g, "When did I speak to Mira?", "The second one.", "Take me back there.", "Yes!");
  assert.deepEqual(g.head(), first);
  await say(g, "Switch to main.", "Revisit the last time I talked to Mira.", "Yes.");
  assert.deepEqual(g.head(), mostRecent);
  await say(g, "Resume main.", "When did I last talk to the woman who binds books?", "Take me back to just before that.", "Yes.");
  assert.deepEqual(g.head(), before);
  await say(g, "Resume main.", "Take me back to the first time I spoke to Mira.", "No, thanks.", "Yes.");
  assert.deepEqual(g.head(), original);
  assert.match(await g.send("Take me back to the last time I spoke to my father."), /couldn’t find/);
  await g.send("Yes.");
  assert.equal(g.branch, "main");
});

test("read letters and browse earlier results beyond the first page without leaking sibling events", async (t) => {
  const g = play(t);
  const first = await say(g, "Speak to Teo.");
  await say(g, ...Array(4).fill("Speak to Mira."), "Preserve this moment. I want to explore another possibility.");
  const fork = g.branch;
  const letter = await say(g, "Leave a letter: Lavender moons.", "Okay.");
  await say(g, "Work.", "Read my letters.", "Go back to that moment.", "Yes.");
  assert.deepEqual(g.head(), letter);
  await g.send("Resume main.");
  assert.match(await g.send("What do you remember about lavender?"), /couldn’t find/);
  assert.match(await g.send("When did I talk to someone?"), /Mira/);
  assert.match(await g.send("Show me earlier ones."), /Teo/);
  await say(g, "Go back there.", "Yes.");
  assert.deepEqual(g.head(), first);
  assert.match(await g.send("Bring back a letter from " + fork + "."), /3 copper.*\n.*\n.*Lavender/);
  await g.send("Go ahead!");
  assert.match(g.head().world.hero.echo, /Lavender/);
  assert.doesNotMatch(await g.send("Read my letters."), /Lavender/);
});

test("clock settings, named branches and relative turns work through conversation", async (t) => {
  let now = 0;
  const g = play(t, { now: () => now });
  await g.send("Let time pass while I'm away.");
  now += 2 * 86400000;
  assert.match(await g.send("How long have I been away?"), /2 seasons/);
  await say(g, "Catch up on the time I missed.", "Let's do it!");
  const elapsed = g.head();
  assert.equal(elapsed.world.tick, 2);
  await say(g, "Set the clock to fast.", "Pause time while I’m away.");
  assert.equal(g.head().world.pace, "paused");
  await say(g, "Go back two moves and call it Slow River.", "Yes.");
  assert.equal(g.branch, "slow-river");
  assert.deepEqual(g.head(), elapsed);
  assert.match(await g.send("Compare this with main."), /Comparing with/);
});

test("legacy saves work across sessions and another player's move expires a navigation preview", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "dao-navigation-"));
  const path = join(dir, "old.sqlite");
  const initial = { world: opening(0), context: [], event: { type: "arrival" } };
  const legacy = new History(path, initial);
  const saved = legacy.commit("main", legacy.head("main").id, { ...initial,
    event: { type: "talk", text: "talk to Mira", story: "Mira Reed turns to you." } });
  legacy.close();
  const a = new ForeverGame({ path, offline: true });
  const b = new ForeverGame({ path, offline: true });
  t.after(() => { a.close(); b.close(); rmSync(dir, { recursive: true, force: true }); });
  await b.send("Work.");
  assert.match(await a.send("Take me back to my conversation with the librarian."), /Mira/);
  await b.send("Study astronomy.");
  assert.match(await a.send("Yes."), /moment has passed/);
  assert.equal(a.branch, "main");
  await say(a, "Take me back to my conversation with the librarian.", "Yes.");
  assert.deepEqual(a.head(), saved);
});

test("the OpenAI interpreter proposes meanings only, with local lookup and human consent", async (t) => {
  const original = process.env;
  process.env = { ...original, OPENAI_API_KEY: "mock-only" };
  t.after(() => { process.env = original; });
  const calls = [];
  let result;
  t.mock.method(globalThis, "fetch", async (_, request) => {
    calls.push(JSON.parse(request.body));
    return Response.json({ status: "completed", output: [{
      type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify(result) }],
    }] });
  });
  const g = play(t, { offline: false });
  const first = await say(g, "Without the narrator, talk to Mira.");
  const later = await say(g, "Locally, work.");
  result = { query: "first conversation with the bookbinder" };
  assert.match(await g.send("Take me back to our first exchange with the maker of tomes."), /Mira/);
  assert.deepEqual(g.head(), later);
  assert.deepEqual(Object.keys(JSON.parse(calls[0].input)), ["description"]);
  assert.equal(calls[0].store, false);
  await g.send("Yes!");
  assert.deepEqual(g.head(), first);
  result = { query: "talk" };
  assert.match(await g.send("Take me back to when I last spoke to my father."), /couldn’t find/);
  assert.deepEqual(g.head(), first);
  result = { intent: "resumePath", argument: "main", hypothetical: false, prose: "yes" };
  assert.match(await g.send("I'd prefer the original life."), /Is that what you want/);
  assert.notEqual(g.branch, "main");
  await g.send("Yes.");
  assert.equal(g.branch, "main");
  result = { ...result, intent: "revisitBefore", argument: "talk to Mira" };
  assert.match(await g.send("If only I could relive the instant before the binder and I met."), /start of that turn/);
  await g.send("No.");
  result = { ...result, intent: "inspect", argument: "exit" };
  await assert.rejects(g.send("Look at the door."), /Unexpected view/);
  assert.equal(g.finished, false);
  assert.deepEqual(g.head(), later);
});

test("the terminal can start, play, seek help and exit without learning a command", () => {
  const cli = fileURLToPath(new URL("../cli.js", import.meta.url));
  const result = spawnSync(process.execPath, [cli, "forever", "--offline", "--db", ":memory:"], {
    encoding: "utf8", input: "How do I play?\nCall me River.\nHelp Mira.\nSave and quit.\nCall me Unreachable.\n",
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /River and Mira Reed/);
  assert.match(result.stdout, /Until next time/);
  assert.doesNotMatch(result.stdout, /Unreachable|\/[a-z]+/);
});

test("letters preserve quoted requests, and a mention never becomes a promise", async (t) => {
  const g = play(t);
  await g.send("Talk to Mira.");
  assert.match(await g.send("Yes, please!"), /Rowan and Mira/);
  const before = g.head();
  await say(g, "Write a letter: I promised to help her. Switch to Winter!", "Yes.");
  assert.match(await g.send("Show me my first letter."), /promised to help her\. Switch to Winter!/);
  assert.equal(g.branch, "main");
  assert.match(await g.send("When did I make a promise?"), /couldn’t find/);
  await say(g, "Find the letter about Winter.", "Take me back to before that.", "Yes.");
  assert.deepEqual(g.head(), before);
});

test("an event inside a long jump discloses the actual turn boundary", async (t) => {
  const g = play(t);
  const first = g.head();
  const later = await say(g, "Let 200 years pass.", "Yes.");
  const prompt = await g.send("Take me back to the first council election.");
  assert.match(prompt, /Year 5.*council/);
  assert.match(prompt, /end of that turn.*year 201/);
  assert.deepEqual(g.head(), later);
  await say(g, "Just before that.", "Yes.");
  assert.deepEqual(g.head(), first);
});
