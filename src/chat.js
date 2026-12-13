import { checkText } from "./policy.js";

const help = `Talk to me normally. When I show an edit, say "yes" to apply it or "no" to skip it.
You can also ask for a different edit.

/notes         Read this branch's notes
/why           Explain the last decision
/review        Show the pending edit again
/branches      List branches
/fork NAME     Start a new branch here and switch to it
/switch NAME   Continue another conversation
/help          Show these shortcuts
/exit          Leave chat`;

// Only whole, unqualified replies can resolve a review. Never ask the model
// to interpret consent. In particular, "yes, but ..." is a new request.
function consent(text) {
  const words = text.toLowerCase().replaceAll("’", "'").replace(/[.!]+$/, "").replace(/,?\s+/g, " ");
  if (["yes", "yes please", "yes go ahead", "yes do it", "go ahead", "do it",
    "approve", "i approve", "confirm", "yep", "sure", "ok", "okay", "please do",
    "sounds good", "y"].includes(words)) return "approve";
  if (["no", "no thanks", "no thank you", "nope", "cancel", "reject", "skip",
    "never mind", "nevermind", "don't", "don't do it", "keep it as is", "not now", "n"].includes(words)) return "reject";
}

function describe({ key, before, after }, applied) {
  if (after === null) return `${applied ? "deleted" : "delete"} ${key} (was ${JSON.stringify(before)})`;
  if (before === null) return `${applied ? "saved" : "save"} ${key} as ${JSON.stringify(after)}`;
  return `${applied ? "changed" : "change"} ${key} from ${JSON.stringify(before)} to ${JSON.stringify(after)}`;
}

function edits(diff, applied = false) {
  const lines = diff.map((change) => describe(change, applied));
  if (lines.length === 1) return `${applied ? "I" : "I’d"} ${lines[0]}.`;
  const lead = applied ? "I made these changes." : "Here’s what I’d change.";
  return [lead, ...lines.map((line) => `  • ${line}`)].join("\n");
}

function explain({ decision }) {
  if (!decision || decision.outcome === "answer") return "There’s no action to explain here.";
  if (!decision.diff.length) return `I need a little more information. ${decision.reason}`;
  const { effective, scores, outcome, reason } = decision;
  const lead = outcome === "wait" ? "Waiting for more information looks more useful." : `${reason}.`;
  return `${lead} I scored acting now at ${scores.now} and waiting at ${scores.wait}.
Cost ${effective.cost}/100, reversibility ${effective.reversibility}/100, blast radius ${effective.blastRadius}/100.
New information is worth an estimated ${scores.information} points, with a delay cost of ${effective.delayCost}.`;
}

function reply({ decision, proposal }) {
  const message = proposal.message.trim();
  switch (decision.outcome) {
    case "answer":
      return proposal.changes.length ? `${message}\nYour notes already match that.` : message;
    case "wait":
      return message.includes(proposal.question) ? message : `${message}\n${proposal.question}`;
    case "decline":
      return "I’d leave your notes as they are. The expected benefit doesn’t outweigh the costs and risks.";
    case "act":
      return `${message}\n${edits(decision.diff, true)}`;
    case "review":
      return `${message}\n${edits(decision.diff)}\nShould I go ahead? Say yes or no, or tell me what to change.`;
  }
}

// A chat remembers which revision this particular caller has actually seen.
// The database remains the source of truth for context, drafts and decisions.
export class Chat {
  #dao;
  #branch;
  #preview;
  #shown;
  #busy = false;

  constructor(dao, { branch = "main", preview = false } = {}) {
    this.#dao = dao;
    this.#branch = branch;
    this.#preview = preview;
  }

  get branch() { return this.#branch; }

  #present(head) {
    this.#shown = head.event.decision.outcome === "review" ? head.id : undefined;
    return reply(head.event);
  }

  resume() {
    const head = this.#dao.head(this.#branch);
    this.#shown = undefined;
    const outcome = head.event.decision?.outcome;
    if (outcome === "wait" || (outcome === "review" && head.branch === this.#branch)) {
      return this.#present(head);
    }
    return head.context.length ? "Where should we pick up?" : "What would you like to work on?";
  }

  async send(text, { signal } = {}) {
    signal?.throwIfAborted();
    if (this.#busy) throw new Error("Wait for my previous reply first.");
    checkText(text, 4000, "message");
    this.#busy = true;
    try {
      return await this.#respond(text.trim(), signal);
    } finally {
      this.#busy = false;
    }
  }

  async #respond(text, signal) {
    const branch = this.#branch;
    const head = this.#dao.head(branch);
    const { event } = head;
    const outcome = event.decision?.outcome;
    if (text.startsWith("/")) return this.#command(text, head);
    if (/^why\??$/i.test(text) && outcome && outcome !== "answer") return explain(event);

    const choice = consent(text);
    if (choice && this.#shown && head.id !== this.#shown) {
      return `That proposal is out of date. I didn’t apply it.\n${this.resume()}`;
    }
    if (choice && outcome === "review") {
      if (head.branch !== branch) return `That proposal belongs to ${head.branch}. Switch there to review it.`;
      if (this.#shown !== head.id) return this.#present(head);
      if (choice === "reject") {
        this.#dao.reject(head.id, branch);
        this.#shown = undefined;
        return "Okay, I’ll leave your notes unchanged.";
      }
      this.#dao.approve(head.id, branch);
      this.#shown = undefined;
      return edits(event.decision.diff, true);
    }
    if (choice && (event.type === "approve" || event.type === "reject" || outcome === "decline")) {
      return "There’s no pending change to confirm.";
    }

    // Even a failed correction disarms the old prompt. A replacement draft or
    // an edit inferred from a short answer needs a fresh review.
    this.#shown = undefined;
    const preview = this.#preview || outcome === "review" || Boolean(choice);
    const revision = await this.#dao.run(text, { branch, preview, signal });
    return this.#present(revision);
  }

  #command(text, head) {
    if (text === "/help") return help;
    if (text === "/notes") {
      const lines = Object.entries(head.notes).map(([key, value]) => `${key} — ${JSON.stringify(value)}`);
      return lines.join("\n") || "You haven’t saved any notes here yet.";
    }
    if (text === "/why") {
      const { event } = head;
      return explain(["approve", "reject"].includes(event.type) ? this.#dao.show(event.revision).event : event);
    }
    if (text === "/review") {
      if (head.branch === this.#branch && head.event.decision?.outcome === "review") return this.#present(head);
      return "There’s no pending change on this branch.";
    }
    if (text === "/branches") {
      return this.#dao.branches().map(({ name }) => name === this.#branch ? `* ${name}` : `  ${name}`).join("\n");
    }
    const move = /^\/(fork|switch)\s+(\S+)$/.exec(text);
    if (move) {
      const [, command, name] = move;
      if (command === "fork") this.#dao.fork(name, { branch: this.#branch, at: head.id });
      else this.#dao.head(name);
      this.#branch = name;
      return `You’re on ${name}.\n${this.resume()}`;
    }
    return "I don’t recognize that shortcut. Type /help to see the list.";
  }
}
