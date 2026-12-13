import { History } from "../history.js";
import { checkText } from "../policy.js";
import { explain } from "../rpg/engine.js";
import { actions, apply, market, prepare } from "./actions.js";
import { consent, followUp, guide, plain, proposedControl, resolveAction, understand } from "./conversation.js";
import { findMoments, label } from "./memory.js";
import { hypothetical, interpret, narrate, refineMemory } from "./director.js";
import { board, clock, date, introduction, opening, residents, scene, status, town, vocations, year } from "./world.js";

const paces = { paused: 0, real: 365.25 * 86400000 / 4, living: 86400000, fast: 900000 };
const choices = Object.values(actions).map((s) => "  " + s).join("\n");
const help = guide + "\n\nMost moves take a season. At 80 an apprentice or descendant carries on.";

function branchName(value) {
  const name = value.trim().toLowerCase().replace(/['’]/g, "").replace(/\s+/g, "-");
  if (!/^[a-z0-9][a-z0-9_.-]{0,63}$/.test(name)) throw new Error("Use a short timeline name with letters or numbers.");
  return name;
}

function preview(plan) {
  const { seasons, risks, title, assessment } = plan;
  const cost = seasons > 0 ? `Time · ${seasons} season${seasons === 1 ? "" : "s"}.` : "No time passes.";
  const advice = { wait: "It may pay to learn more.", act: "There’s little advantage in waiting.",
    decline: "The costs may outweigh the gains." };
  return [`You would ${title}.`, cost, ...risks, advice[assessment.advice] + " Ask me why if you’d like the details."].join("\n");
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
  if (JSON.stringify(a.hero) !== JSON.stringify(b.hero)) lines.push("Your lives differ. Ask how you’re doing on each path.");
  return lines.join("\n");
}

// A paraphrase must not silently drop a relationship or a date constraint.
function preservesDetails(original, query) {
  const anchors = original.match(/\b(?:father|mother|parent|daughter|son|brother|sister|wife|husband|year \d+)\b/gi) ?? [];
  const terms = new Set(query.toLowerCase().match(/year \d+|\w+/g));
  return anchors.every((word) => terms.has(word.toLowerCase()));
}

function savedMoment({ id, parent, event, world }) {
  return { id, parent, tick: world.tick, year: year(world), place: town(world).name,
    detail: event.title ?? event.story?.split("\n")[0] ?? "Your arrival." };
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
  #focus;
  #choosing;
  #finished = false;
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

  get finished() { return this.#finished; }
  get branch() { return this.#branch; }
  get mode() { return this.#director ? "OpenAI" : "offline"; }
  head() { return this.#history.head(this.#branch); }
  close() { this.#history.close(); }

  resume() {
    const { event, world } = this.head();
    const due = elapsed(world, this.#now());
    return [event.type === "arrival" && introduction, scene(world),
      due && `${due} seasons elapsed on the ${world.pace} clock. Ask me to catch up or pause time to discard them.`]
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
    const answer = consent(text);
    if (!this.#director && !this.#pending && !this.#considered && !this.#choosing) {
      if (answer && this.#focus?.recent && this.#focus.head === head.id &&
          head.event.type === "talk" && head.event.story.includes("Would you help?")) {
        this.#clear();
        if (answer === "yes" && head.event.subject) {
          return this.#offer(head, prepare(world, "help", head.event.subject), { text });
        }
        return "“Of course. You know where to find me.”";
      }
      if (answer && head.event.type === "arrival" && /^(?:yes|no)\b/i.test(text)) {
        return answer === "yes" ? "“Then help me save the sign,” Mira says. “I bind books. Can you sew?”" :
          "“Maybe they’d surprise us,” Mira says. “What would you put in the square?”";
      }
      if (/^(?:hi|hello|hey|good morning)(?:,? (?:there|dao))?[!.]?$/i.test(text)) {
        return "Hello, " + world.hero.name + ". What would you like to do in " + town(world).name + " today?";
      }
    }
    const deciding = this.#pending || (this.#focus && !this.#focus.recent) || this.#considered || this.#choosing;
    if (answer && (deciding || !this.#director)) {
      const pending = this.#pending;
      if (answer === "yes" && !pending && this.#focus?.matches.length > 1) {
        return "Which moment would you like? You can say “the second one”.";
      }
      this.#clear();
      if (answer === "no") return "You let the moment pass. Nothing changed.";
      if (!pending) return "There’s no decision waiting for confirmation.";
      if (pending.head.id !== head.id) return "That moment has passed. Consider the action again.";
      if (pending.path) return this.#enter(head, pending.path.name, pending.path.at);
      if (pending.control) return this.#control(pending.control, head, pending.text, signal);
      return this.#save(pending);
    }

    const phrase = plain(text).toLowerCase();
    if (this.#choosing) {
      const arg = this.#choosing.find((name) => name === phrase.replace(/\s+/g, "-"));
      this.#choosing = undefined;
      if (arg) return this.#control({ verb: "compare", arg }, head, text, signal);
    }
    const resolved = resolveAction(text, head);
    let request = resolved !== text && /^(north|east|south|west)$/.test(resolved) ? null : understand(text);
    if (request?.verb === "person") {
      const who = request.arg.toLowerCase().replace(/^the /, "");
      const local = town(world).people.find((p) =>
        [p.name, p.name.split(" ")[0], vocations[p.seat].role].some((name) => name.toLowerCase() === who));
      if (local) return residents(world, local.seat);
      request = undefined;
    }
    if (request?.verb === "more") {
      const focus = this.#focus;
      if (!focus || focus.head !== head.id || !focus.request.arg) return "What would you like me to look for?";
      return this.#search(head, { ...focus.request, afterDepth: focus.matches.at(-1).depth }, signal);
    }
    const follow = followUp(text, request, this.#focus);
    if (follow) {
      if (this.#focus.head !== head.id) {
        this.#clear();
        return "That timeline has changed. Ask me to find the moment again.";
      }
      if (!follow.matches.length) {
        this.#pending = undefined;
        return "Which of the moments I showed you did you mean?";
      }
      return this.#showMatches(head, follow.request, follow.matches);
    }
    if (request?.verb === "revisit" && !request.before && !request.name &&
        this.#history.branches().some((b) => b.name === request.arg.toLowerCase().replace(/\s+/g, "-")) &&
        /^(?:go back to|return to|take me back to) /i.test(phrase)) {
      return this.#control({ verb: "switch", arg: request.arg }, head, text, signal);
    }
    if (request && request.verb !== "do") return this.#control(request, head, text, signal);

    this.#clear();
    const input = request ? resolveAction(request.arg, head) : resolved;
    let id, argument, prose, model, tokens;
    let imagined = hypothetical.test(input);
    if (this.#director && !request) {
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
      const control = proposedControl(id, argument);
      if (control) {
        if (control.confirm) {
          if (!imagined) this.#pending = { head, control, text };
          return "I understand that as “" + control.confirm + "”." +
            (imagined ? " Nothing has changed." : " Is that what you want?");
        }
        if (imagined && control.verb === "revisit") control.verb = "recall";
        return this.#control(control, head, text, signal);
      }
    } else {
      [id, argument] = interpret(input);
    }
    if (!Object.hasOwn(actions, id)) {
      return "I’m not sure what you mean. You could ask “Who lives here?” or “What can I do?”";
    }
    return this.#offer(head, prepare(world, id, argument), { text, prose, model, tokens }, imagined);
  }

  #clear() {
    this.#pending = this.#considered = this.#focus = this.#choosing = undefined;
  }

  #memories(head, text) {
    const hits = findMoments(this.#history, head, text, { strict: false, limit: 3 })
      .map(({ kind, detail, year }) => ({ kind, year, text: detail }));
    const near = this.#history.records(head, { search: town(head.world).name, limit: 3 });
    return [...new Map([...hits, ...near].map((r) => [r.year + r.text, r])).values()].slice(0, 4);
  }

  #suggestName(base) {
    const taken = new Set(this.#history.branches().map((b) => b.name));
    let name = base;
    for (let i = 2; taken.has(name); i++) name = base + "-" + i;
    return name;
  }

  #enter(head, name, at) {
    const exists = this.#history.branches().some((b) => b.name === name);
    if (at && exists) return "That timeline already exists. Try another name or ask to resume it.";
    if (!at && !exists) return "I can’t find “" + name + "”. Ask me to show your timelines.";
    if (at) this.#history.fork(name, this.#branch, at, head.id);
    this.#clear();
    this.#branch = name;
    return "Timeline · " + name + "\n" + this.resume();
  }

  #showMatches(head, request, matches) {
    this.#clear();
    if (!matches.length) return "I couldn’t find that on this timeline. Try asking about a name, place or year.";
    this.#focus = { head: head.id, matches, request };
    if (matches.length > 1) {
      return matches.map((m, i) => (i + 1) + ". " + label(m)).join("\n") +
        "\nWhich one did you mean? You can say “the second one” or “the one with Mira”.";
    }
    const [moment] = matches;
    if (request.verb === "recall") return label(moment);
    const at = request.before ? moment.parent : moment.id;
    if (!at) return "There’s no earlier memory. This is where your story begins.";
    const target = this.#history.read(at).world;
    const name = request.name ? branchName(request.name) : this.#suggestName("year-" + year(target));
    if (this.#history.branches().some((b) => b.name === name)) {
      return "That timeline already exists. What else should I call it?";
    }
    this.#pending = { head, path: { at, name } };
    return [label(moment), "I can start “" + name + "” at the " + (request.before ? "start" : "end") +
      " of that turn, in " + town(target).name + " · " + date(target) + ".",
      "Your timeline “" + this.#branch + "” will stay intact. Shall we go?"].join("\n");
  }

  async #search(head, request, signal) {
    this.#clear();
    let matches = findMoments(this.#history, head, request.arg, { afterDepth: request.afterDepth });
    if (!matches.length && request.afterDepth !== undefined) return "I found no earlier matches on this timeline.";
    if (!matches.length && this.#director === narrate && !request.translated) {
      const query = await refineMemory(request.arg, signal);
      signal?.throwIfAborted();
      if (query && preservesDetails(request.arg, query)) {
        request = { ...request, arg: query, translated: true };
        matches = findMoments(this.#history, head, query);
      }
    }
    if (!matches.length && request.verb === "recall") {
      const local = town(head.world).people.find((p) =>
        [p.name, p.name.split(" ")[0]].some((name) => name.toLowerCase() === request.arg.toLowerCase()));
      if (local) return residents(head.world, local.seat);
    }
    return this.#showMatches(head, request, matches);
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
    return preview(plan) + "\nShall we go ahead?";
  }

  #commit(head, world, event) {
    const context = [...head.context, { player: event.text, result: event.story.slice(0, 1600) }].slice(-5);
    const saved = this.#history.commit(this.#branch, head.id, { world, context, event });
    this.#focus = { head: saved.id, recent: true, request: { verb: "recall" }, matches: [savedMoment(saved)] };
  }

  #save(plan) {
    const { head, id, text, prose, model, tokens, assessment, source } = plan;
    const { world, story, records, npcs } = apply(head.world, plan);
    if (plan.catchup) world.anchor += plan.seasons * paces[world.pace];
    const result = [prose, story].filter(Boolean).join("\n");
    const subject = id === "promise" ? plan.target.patron :
      ["talk", "help"].includes(id) ? town(head.world).people[plan.target].name : undefined;
    this.#commit(head, world, { type: id, text, story: result, title: plan.title, subject,
      assessment, npcs, records, model, tokens, source });
    return result.includes(clock(world)) ? result : result + "\n\n" + clock(world);
  }

  #control(request, head, text, signal) {
    const { world: w } = head;
    const { verb, arg = "" } = request;
    if (verb === "exit" || verb === "quit") {
      this.#clear();
      this.#finished = true;
      return "Until next time. Your story is saved on “" + this.#branch + "”.";
    }
    if (verb === "save") return "Every completed turn is saved on “" + this.#branch + "”.";
    if (verb === "recall" || verb === "revisit") return this.#search(head, request, signal);
    if (verb === "help") return help;
    if (verb === "actions") return choices;
    if (verb === "look") return scene(w);
    if (verb === "status") return status(w);
    if (verb === "market") return market(w);
    if (verb === "board") return board(w);
    if (verb === "people") return residents(w);
    if (verb === "why") {
      const plan = this.#pending ?? this.#considered;
      if (plan?.path) return "Revisiting a memory opens a separate timeline so you can still return to this one.";
      if (plan?.control) return "I want to check that I’ve understood you before changing anything.";
      const last = plan?.head.id === head.id ? { ...plan, npcs: [] } : head.event;
      if (!last.assessment) return "Try “What if I build a library?”";
      return (last.id === "build" && last.assessment.advice === "wait" ?
        "Helping someone who wants this building first could save you two copper.\n" : "") + explain(last);
    }
    if (verb === "map") return Object.entries(w.towns).map(([key, t]) =>
      `${w.here === key ? "*" : " "} [${key}] ${t.name} · ${t.good} · ${t.population} residents`).join("\n");
    if (["archive", "letters", "lives"].includes(verb)) {
      const kind = { letters: "letter", lives: "life" }[verb];
      const records = this.#history.records(head, { kind, search: arg, withMoments: true });
      this.#clear();
      if (records.length) this.#focus = { head: head.id, request: { verb: "recall" },
        matches: records.map((r) => ({ ...r, detail: r.text })) };
      return records.map((r) => `Year ${r.year} · ${r.text}`).join("\n") || "The archive has no matching entries.";
    }
    if (verb === "history") {
      this.#clear();
      const matches = [];
      for (const rev of this.#history.lineage(head)) {
        matches.push(savedMoment(rev));
        if (matches.length === 20) break;
      }
      this.#focus = { head: head.id, request: { verb: "recall" }, matches };
      return matches.map((m, i) => (i + 1) + ". " + label(m)).join("\n");
    }
    if (verb === "branches") return this.#history.branches().map(({ name, head: id }) =>
      `${name === this.#branch ? "*" : " "} ${name} · ${clock(this.#history.read(id).world)}`).join("\n");
    if (["compare", "echo"].includes(verb) && arg && !this.#history.branches().some((b) => b.name === branchName(arg))) {
      this.#clear();
      return "I can’t find that timeline. Ask me to show your timelines.";
    }
    if (verb === "compare") {
      const others = this.#history.branches().filter((b) => b.name !== this.#branch);
      if (!others.length) return "This is your only timeline. You can say “Preserve this moment” to explore another possibility.";
      if (!arg && others.length > 1) {
        this.#clear();
        this.#choosing = others.map((b) => b.name);
        return "Which timeline should I compare with? " + this.#choosing.join(", ");
      }
      const other = arg ? branchName(arg) : others[0].name;
      return "Comparing with “" + other + "”\n" + compare(w, this.#history.head(other).world);
    }
    if (verb === "pace" && !arg) return `${w.pace} · ${elapsed(w, this.#now())} seasons available. Ask me to catch up when you’re ready.`;

    this.#clear();
    if (verb === "name") return this.#offer(head, prepare(w, "name", arg), { text });
    if (verb === "pace") {
      if (!Object.hasOwn(paces, arg)) return "Choose paused, real, living or fast.";
      const story = `Clock set to ${arg}. Elapsed time starts here. Ask me to catch up when you’re ready.`;
      this.#history.commit(this.#branch, head.id, {
        world: { ...w, pace: arg, anchor: this.#now() }, context: head.context, event: { type: "pace", story },
      });
      return story;
    }
    if (verb === "catchup") {
      const due = elapsed(w, this.#now());
      if (!due) return "No full seasons have elapsed. You can ask how much time has passed.";
      const plan = prepare(w, "wait", String(Math.min(due, 1000)));
      plan.risks.push("This uses elapsed time from the clock on this timeline.");
      return this.#offer(head, plan, { text, catchup: true });
    }
    if (verb === "echo") {
      const branch = branchName(arg);
      if (branch === this.#branch) return "Choose another timeline.";
      const from = this.#history.head(branch);
      const [letter] = this.#history.records(from, { kind: "letter", limit: 1 });
      if (!letter) return "No letter has been written there.";
      const plan = prepare(w, "echo", letter.text);
      return this.#offer(head, plan, { text, source: { branch, revision: from.id } });
    }
    if (verb === "switch") return this.#enter(head, branchName(arg));
    if (verb === "fork") return this.#enter(head, arg ? branchName(arg) : this.#suggestName("path"), head.id);
    if (verb === "rewind" || verb === "steps") {
      const match = verb === "steps" ? [null, arg, request.name] : /^(\d+)\s+(.+)$/.exec(arg);
      if (!match) return "How many turns would you like to go back?";
      let at = head;
      for (let n = Number(match[1]); n > 0; n--) {
        if (!at.parent) return "That predates your arrival.";
        at = this.#history.read(at.parent);
      }
      if (verb === "rewind") return this.#enter(head, branchName(match[2]), at.id);
      return this.#showMatches(head, { ...request, verb: "revisit", arg: "" }, [savedMoment(at)]);
    }
    return "I’m not sure what you mean. Ask me how to play.";
  }
}
