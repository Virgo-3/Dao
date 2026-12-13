import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import { Dao } from "./src/dao.js";

const help = `Dao — branchable notebook agent

  node cli.js [chat]             Start a conversation (default)
  node cli.js chat --preview     Ask before every edit

JSON commands for scripts
  node cli.js run "prompt"       Ask OpenAI and apply eligible edits
  node cli.js plan "prompt"      Require review even for low-risk edits
  node cli.js approve ID         Apply a pending proposal at this branch head
  node cli.js branches           List branches and heads
  node cli.js fork NAME [ID]     Branch from the selected head or ancestor
  node cli.js merge SOURCE       Fast-forward the selected branch to SOURCE
  node cli.js log                List revisions newest first
  node cli.js show [ID]          Inspect a revision or the current head
  node cli.js diff FROM TO       Compare notes at two revision IDs
  node cli.js restore ID         Restore a snapshot as a new revision

Options: --branch NAME (main), --db FILE (.dao/state.sqlite), --help
Chat messages, run and plan call OpenAI. Use full revision IDs for JSON commands.`;

// Render untrusted model or notebook text without executing terminal controls.
function display(text) {
  const safe = text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
  console.log("Dao  " + safe.replaceAll("\n", "\n     ") + "\n");
}

async function converse(dao, { branch, preview }) {
  const chat = dao.chat({ branch, preview });
  const greeting = chat.resume();
  console.log(`Dao  ·  ${branch}${preview ? "  ·  preview" : ""}  ·  /help for shortcuts  ·  /exit to leave\n`);
  if (!process.env.OPENAI_API_KEY?.trim()) {
    display("Set OPENAI_API_KEY to talk with me. You can still use local shortcuts and review pending edits.");
  }
  display(greeting);
  const terminal = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal, crlfDelay: Infinity });
  const session = new AbortController();
  lines.on("SIGINT", () => {
    session.abort();
    lines.close();
    console.log();
  });
  const prompt = () => {
    if (!terminal || lines.closed) return;
    lines.setPrompt(`You [${chat.branch}]  `);
    lines.prompt();
  };
  try {
    prompt();
    for await (const line of lines) {
      const text = line.trim();
      if (session.signal.aborted || text === "/exit" || text === "/quit") break;
      if (text) {
        try {
          display(await chat.send(text, { signal: session.signal }));
        } catch (error) {
          if (session.signal.aborted) break;
          display(error.message);
        }
      }
      prompt();
    }
  } finally {
    lines.close();
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      branch: { type: "string", default: "main" },
      db: { type: "string" },
      preview: { type: "boolean", default: false },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command = "chat", ...args] = positionals;
  if (values.help || command === "help") return console.log(help);
  if (values.preview && command !== "chat") throw new Error("--preview is for chat. Use plan for one edit.");

  const { branch } = values;
  const commands = {
    chat: [0, (dao) => converse(dao, values)],
    run: [1, (dao) => dao.run(args[0], { branch })],
    plan: [1, (dao) => dao.run(args[0], { branch, preview: true })],
    approve: [1, (dao) => dao.approve(args[0], branch)],
    branches: [0, (dao) => dao.branches()],
    fork: [[1, 2], (dao) => dao.fork(args[0], { branch, at: args[1] })],
    merge: [1, (dao) => dao.merge(args[0], branch)],
    log: [0, (dao) => dao.log(branch)],
    show: [[0, 1], (dao) => args.length ? dao.show(args[0]) : dao.head(branch)],
    diff: [2, (dao) => dao.diff(...args)],
    restore: [1, (dao) => dao.restore(args[0], branch)],
  };
  if (!Object.hasOwn(commands, command)) throw new Error("Unknown command. Run with --help.");
  const [arity, execute] = commands[command];
  if (![arity].flat().includes(args.length)) throw new Error("Wrong argument count. Run with --help.");
  const dao = new Dao({ path: values.db });
  try {
    const result = await execute(dao);
    if (command === "chat") return;
    if (command === "run" || command === "plan") {
      const { id, event: { decision, proposal, model, tokens } } = result;
      console.log(JSON.stringify({ branch, id, ...decision, message: proposal.message, model, tokens }, null, 2));
    } else {
      console.log(JSON.stringify(result, null, 2));
    }
  } finally {
    dao.close();
  }
}

main().catch((error) => {
  console.error(JSON.stringify({ error: error.message }));
  process.exitCode = 1;
});
