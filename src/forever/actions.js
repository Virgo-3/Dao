import {
  assessment, bounded, contract, directions, goods, has, neighbor, placeName, price, remember,
  request, scene, settlement, town, vocations, weather, year,
} from "./world.js";
import { advance, record, succeed } from "./years.js";

export const actions = {
  talk: "talk to Mira (use a local name or profession)",
  promise: "promise Mira a delivery", deliver: "deliver the goods",
  help: "help the grower", work: "work for wages", gather: "gather timber",
  study: "study astronomy", build: "build a library, orchard, harbor, levee, or a place you name",
  buy: "buy a local good", sell: "sell ink", travel: "go north, east, south or west",
  teach: "teach a new apprentice named Ari", write: "write a letter: Keep the light on.",
  wait: "wait a season or advance 20 years", retire: "retire as a descendant, apprentice or stranger",
};

export function market(w) {
  const t = town(w);
  return `${t.name} sells ${t.good} at 2 copper each. Sale prices here · ` +
    goods.map((k) => `${k} ${price(w, k)}`).join(" / ");
}

function building(title) {
  if (/\b(library|school|bookshop|university|archive)\b/i.test(title)) return "library";
  if (/\b(orchard|farm|garden|granary)\b/i.test(title)) return "orchard";
  if (/\b(harbo[u]?r|port|pier|dock)\b/i.test(title)) return "harbor";
  if (/\b(levee|dike|floodwall)\b/i.test(title)) return "levee";
  return "landmark";
}

function local(t, arg) {
  if (!arg) return t.people[0];
  const words = arg.toLowerCase().match(/[a-z]+/g) ?? [];
  return t.people.find((p) => words.includes(p.name.split(" ")[0].toLowerCase()) ||
    words.includes(vocations[p.seat].role));
}

function dialogue(w, p) {
  const t = town(w), role = vocations[p.seat];
  const site = t.sites.find((s) => s.kind === role.goal);
  const memory = p.memories.at(-1);
  const voice = [
    "“When the river takes a street, it’s the addresses I miss. A book can keep them.”",
    "“A pear tree is a promise you make to someone else’s grandchildren.”",
    "“The first boat out of here carried three goats and a piano. The goats got off early.”",
  ][p.seat];
  const desire = site ? `“${site.by} gave us the ${site.title} in year ${site.year}. Now I want ${role.wish}.”` :
    `“I’m hoping for a ${role.goal}. Would you help?”`;
  return [`${p.name} turns to you. ${voice}`, memory && `“I remember. ${memory}”`, desire].filter(Boolean).join("\n");
}

const blocked = (message) => ({ blocked: message });

// Resolve all costs and targets against this exact revision. Only apply() may
// mutate the draft. A preview never runs the simulation or commits a revision.
export function prepare(w, id, argument = "") {
  const h = w.hero, t = town(w);
  const arg = argument.trim();
  let seasons = 1, cost = 4, benefit = 65, scope = 6, undo = 90, uncertainty = 0;
  const risks = [];
  let title, target, kind, amount;
  switch (id) {
    case "name":
      if (!arg || arg.length > 40) return blocked("What should I call you? Choose a name up to 40 characters.");
      title = `take the name ${arg}`;
      seasons = 0;
      break;
    case "talk": case "help": {
      const p = local(t, arg);
      if (!p) return blocked("Who do you mean? Ask me who lives here.");
      target = p.seat;
      title = `${id === "talk" ? "talk to" : "help"} ${p.name}`;
      if (id === "talk") seasons = 0;
      else { scope = 24; benefit += t.stores < 3 ? 20 : 0; }
      break;
    }
    case "promise": {
      if (h.job) return blocked(contract(w));
      const p = arg && local(t, arg);
      if (!p) return blocked("Who on the noticeboard would you like to help?");
      target = request(w, p);
      title = `promise ${p.name} a delivery of ${target.item} for ${target.reward} copper`;
      scope = 30; undo = 20; uncertainty = h.coins < 2 ? 60 : 0;
      risks.push("You’ll have six seasons to return. Breaking your word costs three trust.");
      break;
    }
    case "deliver":
      if (!h.job) return blocked("Make a promise to someone on the noticeboard first.");
      if (w.here !== h.job.destination || !h.job.collected || !h.cargo[h.job.item]) return blocked(contract(w));
      title = `deliver ${h.job.item} to ${h.job.patron}’s office`;
      benefit = 90; scope = 30; undo = 40;
      break;
    case "work":
      amount = 3 + Math.floor(h.craft / 2) + Number(t.law === "trade") + Number(has(t, "landmark"));
      title = `earn ${amount} copper working in ${t.name}`;
      break;
    case "gather":
      amount = weather(w) === "high water" ? 1 : 3;
      title = `gather ${amount} timber`;
      break;
    case "study":
      if (arg.length > 60) return blocked("Choose a shorter subject.");
      amount = has(t, "library") || t.law === "schools" ? 2 : 1;
      title = `study ${arg || "local history"} (+${amount} learning, up to 10)`;
      break;
    case "build": {
      if (!arg || arg.length > 60) return blocked("Give the building a name of 1–60 characters.");
      if (t.sites.some((s) => s.title.toLowerCase() === arg.toLowerCase())) return blocked("It’s already standing here.");
      kind = building(arg);
      const supporter = t.people.find((p) => vocations[p.seat].goal === kind);
      const discount = supporter?.trust >= 2 ? 2 : 0;
      amount = Math.max(2, 6 - Math.floor(h.craft / 4) - discount);
      if (h.coins < amount || h.wood < 2) return blocked(`You need ${amount} copper and 2 timber. Try work or gather.`);
      title = `build the ${arg} in ${t.name} for ${amount} copper and 2 timber`;
      cost = amount * 4 + 6; scope = 50; undo = 10; benefit = 90;
      uncertainty = supporter && !discount ? 70 : 0;
      risks.push("The town will keep the building and your name. Materials cannot be recovered.");
      break;
    }
    case "buy":
      target = arg.toLowerCase() || t.good;
      if (target !== t.good) return blocked(`The market here sells ${t.good}. Ask me about prices.`);
      if (h.coins < 2) return blocked("You need 2 copper. Work pays a wage.");
      title = `buy ${target} for 2 copper`;
      cost = 12;
      break;
    case "sell":
      target = arg.toLowerCase() || Object.keys(h.cargo)[0];
      if (!goods.includes(target) || !h.cargo[target]) return blocked("You aren’t carrying that. Ask me what’s in your pack.");
      amount = price(w, target);
      title = `sell ${target} for ${amount} copper`;
      break;
    case "travel":
      if (!Object.hasOwn(directions, arg)) return blocked("Choose north, south, east or west. You can ask for a map.");
      target = neighbor(w.here, arg);
      title = `travel ${arg} to ${placeName(target)}`;
      uncertainty = w.towns[target] ? 0 : 30;
      break;
    case "teach":
      if (h.apprentice) return blocked(`${h.apprentice} is already learning your craft. They can succeed you.`);
      if (!arg || arg.length > 40) return blocked("Try “teach an apprentice named Ari”.");
      title = `take ${arg} as your apprentice`;
      scope = 22; undo = 40;
      break;
    case "write":
      if (!arg || arg.length > 500) return blocked("Write a letter of 1–500 characters.");
      title = "leave a letter in the public archive";
      scope = 35; undo = 0;
      risks.push(`Keep this exact text in the history of this timeline? “${arg}”`);
      break;
    case "wait":
      if (!/^\d{1,4}$/.test(arg) || Number(arg) < 1 || Number(arg) > 1000) return blocked("Wait 1 to 1,000 seasons (250 years) per turn.");
      seasons = Number(arg);
      title = seasons % 4 === 0 ? `let ${seasons / 4} year${seasons === 4 ? "" : "s"} pass` :
        `let ${seasons} season${seasons === 1 ? "" : "s"} pass`;
      cost = bounded(seasons * 2); undo = Math.max(0, 90 - seasons * 8); scope = bounded(seasons * 3);
      if (seasons >= 4) risks.push("People will age and the council may change hands.");
      break;
    case "retire":
      if (!["descendant", "apprentice", "stranger"].includes(arg)) return blocked("Choose a descendant, apprentice or stranger.");
      if (arg === "apprentice" && !h.apprentice) return blocked("Teach an apprentice first.");
      title = `retire and play as a${arg === "apprentice" ? "n" : ""} ${arg}`;
      scope = 60; undo = 0; seasons = 0;
      risks.push("This life ends here. Its legacy stays in the world.");
      break;
    case "echo":
      if (h.echo) return blocked("You’ve carried one letter this life already.");
      if (h.coins < 3) return blocked("It costs 3 copper to carry a letter across timelines.");
      title = "carry a copy of a letter across timelines for 3 copper";
      cost = 20; undo = 0;
      risks.push(`“${arg}”\nOnly the words cross over. This spends your one echo for this life.`);
      break;
    default: return blocked("I couldn’t place that action. Ask me what you can do here.");
  }
  const succession = Math.floor((w.tick + seasons) / 4) + 1 - h.born >= 80;
  if (succession) {
    risks.push("This reaches age 80. Your apprentice or a descendant will take over.");
  }
  if (h.job && id !== "deliver" && (succession || id === "retire" || w.tick + seasons > h.job.due)) {
    risks.push(`You will break your promise to ${h.job.patron}.`);
    cost += 20;
    undo = 0;
    scope = Math.max(scope, 30);
  }
  const urgency = t.stores < 3 ? 18 : 4;
  return { id, arg, title, seasons, target, amount, kind, risks,
    assessment: assessment(benefit, cost, undo, scope, uncertainty, urgency) };
}

export function apply(world, plan) {
  const w = structuredClone(world);
  const { id, arg, target, amount, kind, seasons } = plan;
  const h = w.hero, t = town(w), records = [], lines = [];
  const before = year(w);
  const log = (type, text) => {
    records.push(record(w, type, text));
    lines.push(text);
  };
  switch (id) {
    case "name":
      log("name", `${h.name} took the name ${arg} in ${t.name}.`);
      h.name = arg;
      break;
    case "talk": {
      const p = t.people[target];
      lines.push(dialogue(w, p));
      if (!p.memories.length) remember(p, `${h.name} stopped to listen in year ${before}.`);
      break;
    }
    case "promise":
      h.job = target;
      log("promise", `${h.name} promised ${target.patron} a delivery of ${target.item} in ${t.name}.`);
      remember(t.people[target.seat], lines[0]);
      lines.push(contract(w));
      break;
    case "deliver": {
      const j = h.job;
      const patron = t.people[j.seat];
      if (--h.cargo[j.item] === 0) delete h.cargo[j.item];
      h.coins += j.reward;
      patron.trust = Math.min(10, patron.trust + 3);
      log("promise", `${h.name} kept a promise to ${j.patron} in ${t.name}. The office paid ${j.reward} copper for ${j.item}.`);
      remember(patron, lines[0]);
      if (!t.routes.includes(j.source)) {
        t.routes.push(j.source);
        const partner = w.towns[j.source];
        if (!partner.routes.includes(w.here)) partner.routes.push(w.here);
        log("trade", `${t.name} and ${partner.name} opened a trade route. Both receive extra stores each spring.`);
      }
      h.job = null;
      break;
    }
    case "help": {
      const p = t.people[target];
      p.trust = Math.min(p.trust + 2, 10);
      p.savings += 2;
      t.stores = bounded(t.stores + (target === 1 ? 4 : 1), 12);
      const job = ["sewed the backs onto the winter books", "laid in four bins of pears", "caulked the mail boat"][target];
      log("bond", `${h.name} and ${p.name} ${job} in ${t.name}.`);
      remember(p, lines.at(-1));
      lines.push(`${p.trust >= 2 ? "“I’ll help pay for the " + vocations[target].goal + ".” " : ""}Trust ${p.trust}/10.`);
      break;
    }
    case "work":
      h.coins += amount;
      h.craft = bounded(h.craft + 1, 10);
      lines.push(`You fit new shutters on the market stalls. Your share is ${amount} copper. Craft ${h.craft}/10.`);
      break;
    case "gather":
      h.wood += amount;
      lines.push(`You stack ${amount} lengths of driftwood on the cart.`);
      break;
    case "study":
      h.learning = bounded(h.learning + amount, 10);
      log("study", `${h.name} studied ${arg || "local history"} in ${t.name}. Learning ${h.learning}/10.`);
      break;
    case "build":
      h.coins -= amount; h.wood -= 2; h.works++;
      t.sites.push({ kind, title: arg, by: h.name, year: before });
      t.population += 3 + h.learning;
      log("founding", `${h.name} founded the ${arg} in ${t.name}.`);
      for (const p of t.people) {
        remember(p, lines[0]);
        if (vocations[p.seat].goal === kind) p.trust = Math.min(p.trust + 3, 10);
      }
      lines.push("Someone presses a small hand into the wet mortar beside your initials.");
      break;
    case "buy":
      h.coins -= 2;
      h.cargo[target] = (h.cargo[target] ?? 0) + 1;
      if (h.job?.source === w.here && h.job.item === target) h.job.collected = true;
      lines.push(`You pack ${target} into the cart. Two copper change hands.`);
      break;
    case "sell":
      h.coins += amount;
      if (--h.cargo[target] === 0) {
        delete h.cargo[target];
        if (h.job?.item === target) h.job.collected = false;
      }
      lines.push(`The market pays ${amount} copper for your ${target}.`);
      break;
    case "travel":
      w.here = target;
      if (!w.towns[target]) {
        w.towns[target] = settlement(target, before);
        log("discovery", `${h.name} first reached ${town(w).name} at [${target}].`);
      }
      break;
    case "teach":
      h.apprentice = arg;
      log("bond", `${h.name} took ${arg} on as an apprentice in ${t.name}. They will inherit your craft and learning.`);
      break;
    case "write":
      log("letter", `${h.name}, ${t.name} — ${arg}`);
      break;
    case "retire":
      lines.push(succeed(w, arg, records));
      break;
    case "echo":
      h.coins -= 3;
      h.echo = arg;
      log("echo", `${h.name} carried a letter from ${plan.source.branch} — ${arg}`);
      break;
  }
  const npcs = advance(w, seasons, records);
  const changes = records.filter((r) => r.year > before);
  if (changes.length > 4) lines.push(`${changes.length} events entered the archive. Ask me to open the archive or tell you about your past lives.`);
  lines.push(...changes.slice(-4).map((r) => `Year ${r.year} · ${r.text}`));
  if (id === "wait" && !changes.length) lines.push("You mark the passing season with a notch in the doorframe.");
  if (id === "travel" || seasons >= 4 || w.hero !== h) lines.push(scene(w));
  return { world: w, story: lines.join("\n"), records, npcs };
}
