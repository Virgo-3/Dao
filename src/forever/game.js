import { History } from "../history.js";
import { checkText } from "../policy.js";
import { explain } from "../rpg/engine.js";
import { actions, apply, market, prepare } from "./actions.js";
import { hypothetical, interpret, narrate } from "./director.js";
import { board, clock, date, introduction, opening, residents, scene, status, town } from "./world.js";

const paces = { paused: 0, real: 365.25 * 86400000 / 4, living: 86400000, fast: 900000 };
const choices = Object.values(actions).map((s) => "  " + s).join("\n");
const help = `Live at your own pace. Deliveries have deadlines. One ordinary move takes a season.
People gather every spring. At 80, an apprentice or descendant carries on.
Try “What if I build a library?” before committing. /why shows Dao’s assessment.

${choices}

/look   /map   /people   /board   /market   /status   /actions   /why   /exit
/name NAME           Choose your current character’s name
/do ACTION           Use the local parser even with an API key
/archive [WORDS]     Search the public record on this timeline
/letters   /lives    Read letters or trace succession
/history             Show moments you can rewind to
/fork NAME           Save this moment and enter a new timeline
/rewind N NAME       Branch N revisions ago
/switch NAME         Resume a timeline
/branches            List all timelines
/compare NAME        Compare the present with another timeline
/echo NAME           Carry its latest letter across, once per life, for 3 copper
/pace [MODE]         paused, real, living or fast
/catchup             Preview elapsed time since the last clock checkpoint`;

function branchName(value) {
  const name = value.trim().toLowerCase().replace(/['’]/g, "").replace(/\s+/g, "-");
  if (!/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(name)) throw new Error("Use a short timeline name with letters or numbers.");
  return name;
}

function shortcut(text) {
  const s = text.toLowerCase().replace(/[.!?]+$/, "");
  if (/^(help|actions|map|board|people|market|status|history|letters|branches|why|look|lives|archive)$/.test(s)) return "/" + s;
  if (/^(look around|where am i)$/.test(s)) return "/look";
  if (/^(inventory|stats)$/.test(s)) return "/status";
  if (/^(?:read|show me)(?: my| the)? letters?$/.test(s)) return "/letters";
  const fork = /^(?:fork|branch|create a (?:branch|timeline)(?: here)?(?:[.,]? (?:call it|called|named))?) (.+)$/.exec(s);
  if (fork) return "/fork " + fork[1];
  const move = /^(switch to|compare with) (.+)$/.exec(s);
  if (move) return (move[1] === "switch to" ? "/switch " : "/compare ") + move[2];
  return text.startsWith("/") ? text : null;
}

function preview(plan) {
  const { seasons, risks, title, assessment } = plan;
  const cost = seasons > 0 ? `Time · ${seasons} season${seasons === 1 ? "" : "s"}.` : "No time passes.";
  const advice = { wait: "It may pay to learn more.", act: "There’s little advantage in waiting.",
    decline: "The costs may outweigh the gains." };
  return [`You would ${title}.`, cost, ...risks, advice[assessment.advice] + " /why for details."].join("\n");
}

function compare(a, b) {
  const lines = [`Here · ${clock(a)}`, `There · ${clock(b)}`];
  for (const key of new Set([...Object.keys(a.towns), ...Object.keys(b.towns)])) {
    const left = a.towns[key], right = b.towns[key];
    if (!left || !right) {
      lines.push(`${(left ?? right).name} [${key}] · visited only ${left ? "here" : "there"}`);
    } else if (JSON.stringify(left) !== JSON.stringify(right)) {
      const describe = (t) => [`${t.population} residents, ${t.stores} stores, ${t.law}`,
        ...t.sites.map((s) => `${s.title} by ${s.by}`),
        ...t.people.map((p) => `${p.name} (trust ${p.trust})`)].join(", ");
      lines.push(`${left.name} [${key}] · ${describe(left)} → ${describe(right)}`);
    }
  }
  if (JSON.stringify(a.hero) !== JSON.stringify(b.hero)) lines.push("Your lives differ. See /status on each path.");
  return lines.join("\n");
}

function elapsed(w, now) {
  if (!paces[w.pace]) return 0;
  return Math.max(0, Math.floor((now - w.anchor) / paces[w.pace]));
}

export class ForeverGame {
  #history;
  #branch;
  #director;
  #now;
  #pending;
  #considered;
  #busy = false;

  constructor({ path = ".dao/forever.sqlite", branch = "main", offline = false, director, now = Date.now } = {}) {
    this.#branch = branchName(branch);
    this.#director = offline ? null : director ?? (process.env.OPENAI_API_KEY?.trim() ? narrate : null);
    this.#now = now;
    this.#history = new History(path, { world: opening(now()), context: [], event: { type: "arrival" } });
    try {
      this.head();
    } catch (error) {
      this.close();
      throw error;
    }
  }

  get branch() { return this.#branch; }
  get mode() { return this.#director ? "OpenAI" : "offline"; }
  head() { return this.#history.head(this.#branch); }
  close() { this.#history.close(); }

  resume() {
    const { event, world } = this.head();
    const due = elapsed(world, this.#now());
    return [event.type === "arrival" && introduction, scene(world),
      due && `${due} seasons elapsed on the ${world.pace} clock. Type /catchup to advance or /pace paused to discard them.`]
      .filter(Boolean).join("\n\n");
  }

  async send(input, { signal } = {}) {
    if (this.#busy) throw new Error("Wait for the previous turn.");
    signal?.throwIfAborted();
    checkText(input, 2000, "move");
    this.#busy = true;
    try {
      return await this.#turn(input.trim(), signal);
    } finally {
      this.#busy = false;
    }
  }

  async #turn(text, signal) {
    const head = this.head();
    const { world, context } = head;
    const command = shortcut(text);
    if (command && !command.startsWith("/do ")) return this.#command(command, head);

    const pending = this.#pending;
    this.#pending = this.#considered = undefined;
    if (/^(yes|y|confirm|go ahead|do it|no|n|cancel)[.!]?$/i.test(text)) {
      if (!pending) return "There’s no decision waiting for confirmation.";
      if (pending.head.id !== head.id) return "That moment has passed. Consider the action again.";
      if (/^(no|n|cancel)[.!]?$/i.test(text)) return "You let the moment pass. Nothing changed.";
      return this.#save(pending);
    }
    const input = command ? text.slice(4).trim() : text;
    let id, argument, prose, model, tokens;
    let imagined = hypothetical.test(input);
    if (this.#director && !command) {
      const memories = this.#memories(head, text);
      const result = await this.#director(structuredClone({ world, context, memories, text }), { signal });
      signal?.throwIfAborted();
      ({ intent: id, argument, prose, model, tokens } = result);
      imagined ||= result.hypothetical;
      if (id === "speak") {
        checkText(prose, 1200, "narration");
        if (!imagined) this.#commit(head, world, { type: id, text, story: prose, model, tokens });
        return prose;
      }
    } else {
      [id, argument] = interpret(input);
    }
    // Administrative actions and cross-timeline reads are never model intents.
    if (!Object.hasOwn(actions, id)) return "Try a different action or /help.\n" + choices;
    return this.#offer(head, prepare(world, id, argument), { text, prose, model, tokens }, imagined);
  }

  #memories(head, text) {
    const query = text.match(/[\p{L}]{4,}/gu)?.filter((word) =>
      !/^(what|when|where|from|about|this|that|does|tell|remember|have|with|were|would)$/i.test(word)).at(-1);
    const hits = query ? this.#history.records(head, { search: query, limit: 3 }) : [];
    const near = this.#history.records(head, { search: town(head.world).name, limit: 3 });
    return [...new Map([...hits, ...near].map((r) => [r.year + r.text, r])).values()].slice(0, 4);
  }

  #offer(head, draft, extra, imagined = false) {
    if (draft.blocked) return draft.blocked;
    const plan = { ...draft, ...extra, head };
    if (imagined) {
      this.#considered = plan;
      return preview(plan);
    }
    if (!plan.risks.length) return this.#save(plan);
    this.#pending = plan;
    return preview(plan) + "\nGo ahead? (yes/no)";
  }

  #commit(head, world, event) {
    const context = [...head.context, { player: event.text, result: event.story.slice(0, 1600) }].slice(-5);
    this.#history.commit(this.#branch, head.id, { world, context, event });
  }

  #save(plan) {
    const { head, id, text, prose, model, tokens, assessment, source } = plan;
    const { world, story, records, npcs } = apply(head.world, plan);
    if (plan.catchup) world.anchor += plan.seasons * paces[world.pace];
    const result = [prose, story].filter(Boolean).join("\n");
    this.#commit(head, world, { type: id, text, story: result, assessment, npcs, records, model, tokens, source });
    return result.includes(clock(world)) ? result : result + "\n\n" + clock(world);
  }

  #command(command, head) {
    const { world: w } = head;
    const [, verb, rest = ""] = /^\/(\w+)(?:\s+(.+))?$/.exec(command) ?? [];
    const arg = rest.trim();
    if (verb === "help") return help;
    if (verb === "actions") return choices;
    if (verb === "look") return scene(w);
    if (verb === "status") return status(w);
    if (verb === "market") return market(w);
    if (verb === "board") return board(w);
    if (verb === "people") return residents(w);
    if (verb === "why") {
      const plan = this.#pending ?? this.#considered;
      const last = plan?.head.id === head.id ? { ...plan, npcs: [] } : head.event;
      return last.assessment ? explain(last) : "Try “What if I build a library?”";
    }
    if (verb === "map") return Object.entries(w.towns).map(([key, t]) =>
      `${w.here === key ? "*" : " "} [${key}] ${t.name} · ${t.good} · ${t.population} residents`).join("\n");
    if (["archive", "letters", "lives"].includes(verb)) {
      const kind = { letters: "letter", lives: "life" }[verb];
      const records = this.#history.records(head, { kind, search: arg });
      return records.map((r) => `Year ${r.year} · ${r.text}`).join("\n") || "The archive has no matching entries.";
    }
    if (verb === "history") {
      const lines = [];
      for (const rev of this.#history.lineage(head)) {
        lines.push(`${lines.length} back · ${date(rev.world)} · ${town(rev.world).name} · ${rev.event.type}`);
        if (lines.length === 20) break;
      }
      return lines.join("\n");
    }
    if (verb === "branches") return this.#history.branches().map(({ name, head: id }) =>
      `${name === this.#branch ? "*" : " "} ${name} · ${clock(this.#history.read(id).world)}`).join("\n");
    if (verb === "compare") return compare(w, this.#history.head(branchName(arg)).world);
    if (verb === "pace" && !arg) return `${w.pace} · ${elapsed(w, this.#now())} seasons available. Use /catchup to advance.`;

    this.#pending = this.#considered = undefined;
    if (verb === "name") return this.#offer(head, prepare(w, "name", arg), { text: command });
    if (verb === "pace") {
      if (!Object.hasOwn(paces, arg)) return "Choose paused, real, living or fast.";
      const story = `Clock set to ${arg}. Elapsed time starts here. Use /catchup to advance.`;
      this.#history.commit(this.#branch, head.id, {
        world: { ...w, pace: arg, anchor: this.#now() }, context: head.context, event: { type: "pace", story },
      });
      return story;
    }
    if (verb === "catchup") {
      const due = elapsed(w, this.#now());
      if (!due) return "No full seasons have elapsed. Use /pace to check the clock.";
      const plan = prepare(w, "wait", String(Math.min(due, 1000)));
      plan.risks.push("This uses elapsed time from the clock on this timeline.");
      return this.#offer(head, plan, { text: command, catchup: true });
    }
    if (verb === "echo") {
      const branch = branchName(arg);
      if (branch === this.#branch) return "Choose another timeline.";
      const from = this.#history.head(branch);
      const [letter] = this.#history.records(from, { kind: "letter", limit: 1 });
      if (!letter) return "No letter has been written there.";
      const plan = prepare(w, "echo", letter.text);
      return this.#offer(head, plan, { text: command, source: { branch, revision: from.id } });
    }
    if (["fork", "rewind", "switch"].includes(verb)) {
      let name = arg, at = head;
      if (verb === "rewind") {
        const match = /^(\d+)\s+(.+)$/.exec(arg);
        if (!match) return "Use /rewind N NAME. /history lists recent moments.";
        name = match[2];
        for (let n = Number(match[1]); n > 0; n--) {
          if (!at.parent) return "That predates your arrival.";
          at = this.#history.read(at.parent);
        }
      }
      name = branchName(name);
      if (verb === "switch") this.#history.head(name);
      else this.#history.fork(name, this.#branch, at.id);
      this.#branch = name;
      return `Timeline · ${name}\n${this.resume()}`;
    }
    return "Unknown shortcut. Type /help.";
  }
}
