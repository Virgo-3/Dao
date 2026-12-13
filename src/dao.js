import { Chat } from "./chat.js";
import { History } from "./history.js";
import { applyChanges, assess, checkText, diffNotes } from "./policy.js";
import { planWithOpenAI } from "./openai.js";

export { assess } from "./policy.js";

function remember(head, entry) {
  return [...head.context, entry].slice(-6);
}

export class Dao {
  #history;
  #planner;

  constructor({ path = ".dao/state.sqlite", planner = planWithOpenAI } = {}) {
    this.#history = new History(path);
    this.#planner = planner;
  }

  close() { this.#history.close(); }
  chat(options) { return new Chat(this, options); }
  branches() { return this.#history.branches(); }
  head(branch = "main") { return this.#history.head(branch); }
  show(id) { return this.#history.read(id); }

  fork(name, { branch = "main", at } = {}) {
    return this.#history.fork(name, branch, at);
  }

  merge(source, branch = "main") {
    return this.#history.fastForward(branch, source);
  }

  log(branch = "main") {
    const rows = [];
    for (const { id, parent, branch: origin, created, event } of this.#history.lineage(this.head(branch))) {
      rows.push({ id, parent, origin, created, type: event.type, outcome: event.decision?.outcome });
    }
    return rows;
  }

  diff(from, to) {
    return diffNotes(this.show(from).notes, this.show(to).notes);
  }

  async run(prompt, { branch = "main", preview = false, signal } = {}) {
    signal?.throwIfAborted();
    checkText(prompt, 4000, "prompt");
    const head = this.head(branch);
    const input = structuredClone({ prompt, notes: head.notes, context: head.context });
    const { proposal, model = "custom", tokens = null } = await this.#planner(input, { signal });
    // Also honor cancellation for injected planners that finish after an interrupt.
    signal?.throwIfAborted();
    const decision = assess(head.notes, proposal, preview);
    const { outcome, diff } = decision;
    const notes = outcome === "act" ? applyChanges(head.notes, diff) : head.notes;
    const context = remember(head, {
      prompt, outcome, message: proposal.message,
      question: outcome === "wait" ? proposal.question : "",
      ...(outcome === "act" ? { keys: diff.map((d) => d.key) } : {}),
      // Preserve the exact draft for follow-ups like "make that Wednesday instead".
      ...(outcome === "review" || outcome === "wait" ? { draft: proposal.changes } : {}),
    });
    return this.#history.commit(branch, head.id, {
      notes, context, event: { type: "turn", prompt, model, tokens, proposal, decision, preview },
    });
  }

  #review(id, branch) {
    const head = this.head(branch);
    if (id !== head.id || branch !== head.branch || head.event.type !== "turn" ||
        head.event.decision.outcome !== "review") {
      throw new Error("Approval requires the current review revision on its original branch");
    }
    return head;
  }

  reject(id, branch = "main") {
    const head = this.#review(id, branch);
    return this.#history.commit(branch, head.id, {
      notes: head.notes,
      context: remember(head, { outcome: "rejected", keys: head.event.decision.diff.map((d) => d.key) }),
      event: { type: "reject", revision: id },
    });
  }

  approve(id, branch = "main") {
    const head = this.#review(id, branch);
    const { event } = head;
    // Replay only this snapshot's reviewed edits. Never re-query the model on approval.
    const decision = assess(head.notes, event.proposal, event.preview);
    if (decision.outcome !== "review" ||
        JSON.stringify(decision.diff) !== JSON.stringify(event.decision.diff)) {
      throw new Error("Review changed. Request a new proposal.");
    }
    const notes = applyChanges(head.notes, decision.diff);
    return this.#history.commit(branch, head.id, {
      notes, context: remember(head, { outcome: "approved", keys: decision.diff.map((d) => d.key) }),
      event: { type: "approve", revision: id },
    });
  }

  restore(id, branch = "main") {
    const head = this.head(branch);
    const target = this.#history.ancestor(head, id);
    return this.#history.commit(branch, head.id, {
      notes: target.notes, context: target.context, event: { type: "restore", revision: id },
    });
  }
}
