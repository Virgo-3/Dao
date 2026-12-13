import { History } from "../history.js";
import { checkText } from "../policy.js";
import { interpret, narrate } from "./director.js";
import { explain, prepare } from "./engine.js";
import { actions, clock, compare, endings, map, opening, prologue, scene, status } from "./world.js";

const help = `Speak or act in your own words. An action costs one stroke. At twelve the river rises.
Ask “What if I …?” to weigh a choice for free. Say yes or no to a risky move.

/look   /map   /status   /actions   /why   /help   /exit
/do ACTION          Take a listed action without calling OpenAI
/fork NAME          Save this moment on a new path and step into it
/branches           List timelines, endings and learned clues
/switch NAME        Resume another path
/compare NAME       Compare this world to another
/history            List moments on this path, newest first
/rewind N NAME      Fork N revisions back, preserving the present
/new NAME           Start from the first morning
/remember NAME KEY  Carry one clue from another path. Costs 1 health and 1 stroke.
/settle             Choose one completed life as home for this save file

The silver coin holds one borrowed memory per life. Items and relationships stay behind.`;

function nameOf(input) {
  const name = input.trim().toLowerCase().replace(/['’]/g, "").replace(/\s+/g, "-");
  if (!/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(name)) throw new Error("Give the path a short name using letters or numbers.");
  return name;
}

function shortcut(text) {
  const s = text.toLowerCase().replace(/[.!?]+$/, "");
  if (s.startsWith("/")) return s;
  if (/^(look|look around|where am i|examine surroundings)$/.test(s)) return "/look";
  if (/^(inventory|journal|stats|status|check my inventory)$/.test(s)) return "/status";
  if (/^(help|map|history|branches|actions|why)$/.test(s)) return "/" + s;
  if (/^(what can i do|what are my options)$/.test(s)) return "/actions";
  const fork = /^(?:create (?:a )?(?:branch|timeline)(?: here)?(?:[.,]? (?:call it|called|named))?|fork|branch) (.+)$/.exec(s);
  if (fork) return "/fork " + fork[1];
  const move = /^(?:switch to|return to (?:branch|timeline)|compare(?: with)?) (.+)$/.exec(s);
  if (move) return (s.startsWith("compare") ? "/compare " : "/switch ") + move[1];
}

function choices(world) {
  return Object.entries(actions(world)).map(([id, line]) => `${id.padEnd(9)} ${line}`).join("\n") || scene(world);
}

function preview(plan) {
  const w = plan.head.world;
  const name = plan.id === "remember" ? `carry ${plan.memory.key} from ${plan.memory.branch}` : actions(w)[plan.id];
  const hints = {
    truth: "He cut the teeth on that coin himself. He might know why your father left. Once he knows who you are, you can’t take it back.",
    lie: "Ivo knows the maker’s mark. If he catches the lie, you’ll lose his trust.",
    ferry: w.trust.Ivo > 0 ? "Ivo promised you free passage." : "The fare is three coppers. Telling Ivo about the coin may change his price.",
    pledge: "Nell will share her chart on your word. Leave the ledger behind and you may break that promise.",
    bridge: w.clues.includes("chart") ? "The chart shows a dry route." : "The crossing takes two energy. The chart in the Archive shows a safer way.",
    rally: "Sela needs to trust you before she risks calling everyone to the roofs.",
    wait: "You might hear something useful. The tide won’t wait with you.",
    remember: "Only the clue comes with you. The coin won’t carry another.",
  };
  const advice = {
    wait: "You still have time to learn more.",
    decline: "The likely cost outweighs the gain.",
    act: "Waiting is unlikely to help.",
  };
  return [`If you ${name}…`, hints[plan.id], ...plan.risks,
    `One stroke will pass. ${advice[plan.assessment.advice]} (/why for the numbers)`].filter(Boolean).join("\n");
}

export class Rpg {
  #history;
  #branch;
  #director;
  #pending;
  #considered;
  #busy = false;

  constructor({ path = ".dao/paths.sqlite", branch = "main", offline = false, director } = {}) {
    this.#branch = nameOf(branch);
    this.#director = offline ? null : director ?? (process.env.OPENAI_API_KEY?.trim() ? narrate : null);
    this.#history = new History(path, { world: opening(), context: [], event: { type: "opening" } });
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

  resume(introduction = true) {
    const { event, world } = this.head();
    if (this.#branch === "home") return `HOME · ${endings[world.ending]}\n${event.story}\nYou hang the empty chain by the door. Tomorrow is allowed to come.`;
    if (world.ending) return event.story;
    return [introduction && event.type === "opening" && prologue, clock(world), scene(world)]
      .filter(Boolean).join("\n\n");
  }

  async send(input, { signal } = {}) {
    if (this.#busy) throw new Error("Wait for the previous turn.");
    signal?.throwIfAborted();
    checkText(input, 2000, "action");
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
    this.#considered = undefined;
    if (this.#pending && /^(yes|y|go ahead|do it|confirm|no|n|cancel)[.!]?$/i.test(text)) {
      const plan = this.#pending;
      this.#pending = undefined;
      if (plan.head.id !== head.id) return "That moment has passed. Look around and choose again.";
      if (/^(no|n|cancel)[.!]?$/i.test(text)) return "You stay your hand. No time passes.";
      if (plan.id === "settle") {
        this.#history.fork("home", this.#branch, head.id);
        this.#branch = "home";
        return this.resume();
      }
      return this.#save(plan);
    }
    this.#pending = undefined;
    if (world.ending) return scene(world);

    let id, prose, model, tokens;
    let hypothetical = /^(?:what (?:if|would happen if)|consider|suppose|should i|what happens if)\b/i.test(text);
    if (command) {
      id = command.slice(4).trim();
    } else if (this.#director) {
      const result = await this.#director(structuredClone({ world, context, text }), { signal });
      signal?.throwIfAborted();
      ({ intent: id, prose, model, tokens } = result);
      hypothetical ||= result.hypothetical;
      if (id === "speak") {
        if (!hypothetical) this.#save({ head, id, world, story: prose, text, model, tokens });
        return prose;
      }
    } else {
      id = interpret(text, world.place);
    }
    if (!Object.hasOwn(actions(world), id)) {
      return "That move isn’t available here. Try one of these or use /look.\n" + choices(world);
    }
    const result = prepare(world, id);
    if (result.blocked) return result.blocked;
    const plan = { ...result, head, id, text, model, tokens };
    if (hypothetical) {
      this.#considered = plan;
      return [prose, preview(plan)].filter(Boolean).join("\n");
    }
    if (prose) plan.story = prose + "\n" + plan.story;
    return this.#offer(plan);
  }

  #offer(plan) {
    if (!plan.risks.length) return this.#save(plan);
    this.#pending = plan;
    return preview(plan) + "\nGo ahead? (yes/no)";
  }

  #save(plan) {
    const { head, world, text, story, id, assessment, npcs, memory, model, tokens } = plan;
    const event = { type: id, text, story, assessment, npcs, memory, model, tokens };
    const context = [...head.context, { player: text, result: story }].slice(-5);
    this.#history.commit(this.#branch, head.id, { world, context, event });
    return `${story}\n\n${clock(world)}`;
  }

  #command(command, head) {
    const { world } = head;
    if (command === "/help") return help;
    if (command === "/status" || command === "/inventory") return status(world);
    if (command === "/map") return map;
    if (command === "/actions") return choices(world);
    if (command === "/look") return this.resume(false);
    if (command === "/why") {
      const planned = this.#pending ?? this.#considered;
      const last = planned?.head.id === head.id ? planned : head.event;
      return last.assessment ? explain(last) : "No action to weigh here yet. Try “What if I take the ferry?”";
    }
    if (command === "/branches") {
      return this.#history.branches().map(({ name, head: id }) => {
        const { world: w } = this.#history.read(id);
        return `${name === this.#branch ? "*" : " "} ${name} · Bell ${w.bell} · ${endings[w.ending] ?? w.place} · clues: ${w.clues.join(", ") || "none"}`;
      }).join("\n");
    }
    if (command === "/history") {
      return Array.from(this.#history.lineage(head), ({ event, world: w }, i) =>
        `${i} back · Bell ${w.bell} · ${w.place} · ${event.type}`).join("\n");
    }
    const [, verb, arg] = /^\/(\w+)\s+(.+)$/.exec(command) ?? [];
    if (verb === "compare") return compare(world, this.#history.head(nameOf(arg)).world);

    this.#pending = undefined;
    this.#considered = undefined;
    if (command === "/settle") {
      if (!world.ending) return "Reach an ending before choosing a home.";
      if (this.#history.branches().some(({ name }) => name === "home")) return "You’ve chosen a home. Use /switch home to return.";
      this.#pending = { id: "settle", head };
      return `Make “${endings[world.ending]}” your home? You can pick once per save file. All paths remain playable. (yes/no)`;
    }
    if (verb === "remember") {
      const match = /^(.+)\s+(chart|song|chime)$/.exec(arg);
      if (!match) return "Use /remember NAME KEY. Check /branches for clues.";
      const branch = nameOf(match[1]), key = match[2];
      const from = this.#history.head(branch);
      if (branch === this.#branch || !from.world.clues.includes(key)) return "That other path hasn’t learned this clue.";
      const result = prepare(world, "remember", key);
      if (result.blocked) return result.blocked;
      return this.#offer({ ...result, head, id: "remember", text: command, memory: { branch, key, revision: from.id } });
    }
    if (["fork", "switch", "rewind", "new"].includes(verb)) {
      let at = head, name = arg;
      if (verb === "rewind") {
        const match = /^(\d+)\s+(.+)$/.exec(arg);
        if (!match) return "Use /rewind N NAME. See /history for the number of revisions.";
        name = match[2];
        for (let n = Number(match[1]); n > 0; n--) {
          if (!at.parent) return "There aren’t that many revisions on this path.";
          at = this.#history.read(at.parent);
        }
      }
      if (verb === "new") while (at.parent) at = this.#history.read(at.parent);
      name = nameOf(name);
      if (name === "home" && verb !== "switch") return "The name home is reserved for /settle.";
      if (verb === "switch") this.#history.head(name);
      else this.#history.fork(name, this.#branch, at.id);
      this.#branch = name;
      return `Now on ${name}.\n\n${this.resume(verb === "new")}`;
    }
    return "Unknown shortcut. Type /help for the list.";
  }
}
