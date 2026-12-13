import { assessment, bounded, has, person, remember, roll, town, vocations, year } from "./world.js";

export function record(w, kind, text) {
  return { year: year(w), kind, text };
}

function defaultOnPromise(w, records) {
  const { job, name } = w.hero;
  const t = w.towns[job.destination];
  const patron = t.people[job.seat];
  const text = `${name} never brought the ${job.item} promised to ${job.patron} in ${t.name}.`;
  patron.trust = Math.max(-5, patron.trust - 3);
  remember(patron, text);
  records.push(record(w, "promise", text));
  w.hero.job = null;
}

export function succeed(w, route, records) {
  const old = w.hero;
  if (old.job) defaultOnPromise(w, records);
  const stranger = route === "stranger";
  const generation = old.generation + 1;
  const name = route === "apprentice" ? old.apprentice :
    person(w.here + "-life-" + generation, generation % 3, year(w) - 19).name;
  const legacy = old.works ? ` left ${old.works} building${old.works === 1 ? "" : "s"} behind` : " retired";
  const line = `${old.name}${legacy}. ${name} picked up the story as ${stranger ? "a stranger" : "their " + route} in ${town(w).name}.`;
  records.push(record(w, "life", line));
  for (const t of Object.values(w.towns)) {
    for (const p of t.people) p.trust = stranger ? 0 : Math.floor(p.trust / 3);
  }
  w.hero = {
    name, generation, born: year(w) - 19, coins: stranger ? 10 : Math.max(5, Math.floor(old.coins * 0.7)),
    wood: stranger ? 3 : old.wood, cargo: stranger ? {} : old.cargo,
    craft: route === "apprentice" ? old.craft : 0, learning: route === "apprentice" ? old.learning : 0,
    apprentice: null, echo: null, works: 0, job: null,
  };
  return line;
}

// The three council seats pursue different goals. Savings, friendships and
// player support change the decision itself, not just its description.
function initiative(w, key, t, p, records, npcs) {
  const role = vocations[p.seat];
  const ally = t.people[(p.seat + 1) % 3];
  const goal = has(t, role.goal) ? ["classes", "harvest", "fair"][p.seat] : role.goal;
  const founding = goal === role.goal;
  const urgency = p.seat === 1 && t.stores <= 3;
  const support = p.trust * 4 + p.bond * 2 + Number(t.law === role.policy) * 8;
  const effort = Math.max(6, (founding ? 44 : 24) - 5 * p.savings);
  const result = assessment(48 + support + (urgency ? 25 : 0), effort, founding ? 35 : 75,
    founding ? 32 : 15, Math.max(0, role.caution + p.patience - p.savings * 6), urgency ? 20 : 5);
  if (key === w.here) npcs.push({ name: p.name, ...result, choice: result.advice + " · " + goal });
  if (result.advice !== "act") {
    p.savings = bounded(p.savings + 1, 10);
    p.lastChoice = (result.advice === "wait" ? "sought advice on " : "saved up for ") + goal;
    return;
  }
  p.savings = 0;
  p.bond = bounded(p.bond + 1, 5);
  p.lastChoice = "organized " + goal + " with " + ally.name;
  if (founding) {
    t.sites.push({ kind: goal, title: goal, year: year(w), by: p.name });
    const line = `${p.name} and ${ally.name} opened the ${goal} in ${t.name}.`;
    remember(p, line);
    remember(ally, line);
    records.push(record(w, "founding", line));
  } else if (goal === "harvest") {
    t.stores = bounded(t.stores + 2, 12);
  } else if (goal === "classes") {
    ally.savings = bounded(ally.savings + 2, 10);
  } else if (t.stores >= 3) {
    t.festivals++;
    t.stores--;
    t.population += 2;
  }
}

function spring(w, key, t, records, npcs) {
  const y = year(w);
  const flood = roll(key + "flood" + y, 7) === 0;
  const harvest = roll(key + "crop" + y, 4) + Number(has(t, "orchard")) + Number(t.law === "granaries") +
    Number(t.routes.length > 0);
  const loss = flood ? (has(t, "levee") ? 1 : 5) : 0;
  t.stores = bounded(t.stores + harvest - 3 - loss, 12);
  if (flood) {
    records.push(record(w, "river", `${t.name} lost ${loss} store${loss === 1 ? "" : "s"} to the river. ${has(t, "levee") ? "The levee held." : "Neighbors mended the banks."}`));
  }
  const growth = t.stores < 3 ? -6 : (t.stores > 7 ? 3 : 0) + Number(has(t, "harbor"));
  t.population = Math.max(20, t.population + growth);
  for (const p of t.people) {
    if (y - p.born < 72) continue;
    const next = person(key, p.seat, y - 22);
    const line = `${next.name} inherited ${p.name}’s work as ${t.name}’s ${vocations[p.seat].role}.`;
    remember(next, line);
    t.people[p.seat] = next;
    t.people[(p.seat + 2) % 3].bond = 0;
    records.push(record(w, "succession", line));
  }
  if (y % 5 === 0) {
    const votes = (p) => p.trust + p.bond + roll(key + y + p.name, 6) +
      (p.seat === 1 && t.stores < 4 ? 5 : 0);
    const winner = t.people.reduce((a, b) => votes(a) >= votes(b) ? a : b);
    const law = vocations[winner.seat].policy;
    if (t.law !== law) {
      t.law = law;
      records.push(record(w, "council", `${winner.name} won the council in ${t.name}. Public funds now support ${law}.`));
    }
  }
  for (const p of t.people) initiative(w, key, t, p, records, npcs);
}

export function advance(w, seasons, records) {
  const end = w.tick + seasons;
  const npcs = [];
  // Skip directly between springs, with one local simulation per visited town.
  while ((Math.floor(w.tick / 4) + 1) * 4 <= end) {
    w.tick = (Math.floor(w.tick / 4) + 1) * 4;
    if (w.hero.job && w.tick > w.hero.job.due) defaultOnPromise(w, records);
    npcs.length = 0;
    for (const [key, t] of Object.entries(w.towns)) spring(w, key, t, records, npcs);
    if (year(w) - w.hero.born >= 80) succeed(w, w.hero.apprentice ? "apprentice" : "descendant", records);
  }
  w.tick = end;
  if (w.hero.job && end > w.hero.job.due) defaultOnPromise(w, records);
  return npcs;
}
