import { weigh } from "../policy.js";

export const introduction = `THE FOREVER WORLD    ⁎    The River of Names

A woman on a ladder is taking down the town sign, one brass letter at a time.
“Winter fuel,” she says, seeing your face. “Or I could sell the brass and
open a library. Do you think anybody here would read?”

You have a purse, a cart of timber and as many lives as you need.
Try “talk to Mira”, “build a library” or “go east”. Ask “What can I do?” for more ideas.`;

export const directions = { north: [0, 1], south: [0, -1], east: [1, 0], west: [-1, 0] };
export const seasons = ["Spring", "Summer", "Autumn", "Winter"];
export const goods = ["ink", "salt", "wool", "tea", "glass", "pears"];
const first = "Nim Cora Sol Tali Venn Ila Orlo Pip Esme Romy Ash Luz Fen Ines Cleo Oren Ansel Rin Bess Yara".split(" ");
const last = "Bell Flint Mere Pine Ember Sparrow Kite Tide Rook Snow Vale Ashby Clay Brook Moss".split(" ");
const prefix = "Heron Reed Otter Copper Rush Moth Hazel Cloud Rowan Alder Fern Lark Mist Silver Bright Salt".split(" ");
const suffix = "wick ford scar mouth haven end hill meadow lake marsh port well fall bay bank vale".split(" ");
const landscapes = [
  "Houses lean over a gorge full of swifts.", "A windmill turns in the tidal flats.",
  "Ochre dust rises from the potters’ quarter.", "Houseboats drift between floating gardens.",
  "A road of pale shells winds through the tea fields.", "Glass bells hang in the orchard.",
];
const traditions = [
  "Children name the boats.", "Doors are painted blue for absent friends.",
  "Each solstice, neighbors exchange handwritten maps.", "A new roof earns a song.",
  "People settle arguments over a game of stones.", "Every doorstep holds a bowl for travelers.",
];

export const vocations = [
  { role: "bookbinder", goal: "library", policy: "schools", wish: "a book in every kitchen", caution: 20 },
  { role: "grower", goal: "orchard", policy: "granaries", wish: "full cupboards before winter", caution: 35 },
  { role: "boatwright", goal: "harbor", policy: "trade", wish: "a boat to every bend of the river", caution: 10 },
];

// Spatial and calendar keys make a place independent of the order of discovery.
export function roll(key, count) {
  let n = 2166136261;
  for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
  n ^= n >>> 16;
  return (n >>> 0) % count;
}

function pick(list, key) { return list[roll(key, list.length)]; }
export const bounded = (n, max = 100) => Math.max(0, Math.min(n, max));
export const year = (w) => Math.floor(w.tick / 4) + 1;
export const town = (w) => w.towns[w.here];
export const date = (w) => `${seasons[w.tick % 4]}, year ${year(w)}`;
export const product = (key) => key === "0,0" ? "ink" : pick(goods, key + "crop");
export const has = (t, kind) => t.sites.some((s) => s.kind === kind);
export const weather = (w, key = w.here) => pick(["sun", "mist", "rain", "high water", "dry wind"], key + ":" + w.tick);
export const price = (w, item) => item === town(w).good ? 2 :
  4 + roll(w.here + item + year(w), 3) + Number(town(w).law === "trade") + Number(has(town(w), "harbor"));

export function neighbor(key, direction) {
  const [x, y] = key.split(",").map(Number);
  const [dx, dy] = directions[direction];
  return [x + dx, y + dy].join(",");
}

export function placeName(key) {
  return key === "0,0" ? "Bellwick" : pick(prefix, key + "a") + pick(suffix, key + "b");
}

export function request(w, p) {
  const direction = Object.keys(directions)[(year(w) + p.seat) % 4];
  const source = neighbor(w.here, direction);
  return {
    patron: p.name, seat: p.seat, destination: w.here, source, direction, item: product(source),
    due: w.tick + 7, reward: 8 + p.seat, collected: false,
  };
}

export function contract(w) {
  const job = w.hero.job;
  if (!job) return "";
  const where = (key) => `${placeName(key)} [${key}]`;
  return `Bring ${job.item} to ${job.patron}’s office in ${where(job.destination)} by ${date({ tick: job.due })}. ` +
    (job.collected ? "The goods are on your cart." : `Buy at ${where(job.source)}.`) +
    ` Reward · ${job.reward} copper. Deliver the goods when you return.`;
}

export function board(w) {
  if (w.hero.job) return contract(w);
  return [...town(w).people.map((p) => {
    const j = request(w, p);
    return `${p.name} needs ${j.item} from ${placeName(j.source)} (${j.direction}). Pays ${j.reward} copper.`;
  }), "Try “promise " + town(w).people[0].name.split(" ")[0] + "”, then travel, buy, return and deliver."].join("\n");
}

export function person(key, seat, born) {
  const seed = key + ":" + seat + ":" + born;
  // Give each seat its own set of first names to avoid ambiguous short names.
  const names = first.filter((_, i) => i % 3 === seat);
  return {
    name: pick(names, seed) + " " + pick(last, seed + "s"),
    born, seat, trust: 0, bond: 0, savings: 0, memories: [],
    patience: roll(seed + "p", 16), lastChoice: "new to the council",
  };
}

export function settlement(key, founded) {
  const home = key === "0,0";
  const people = vocations.map((_, i) => person(key, i, founded - 22 - roll(key + i, 31)));
  if (home) ["Mira Reed", "Teo Vale", "Edda Fen"].forEach((name, i) => { people[i].name = name; });
  return {
    name: placeName(key), landscape: pick(landscapes, key), custom: pick(traditions, key),
    good: product(key), population: 80 + roll(key, 151),
    stores: 5, law: "trade", people, sites: [], festivals: 0, routes: [],
  };
}

export function opening(now) {
  return {
    kind: "forever", tick: 0, here: "0,0", pace: "paused", anchor: now,
    towns: { "0,0": settlement("0,0", 1) },
    hero: {
      name: "Rowan", born: -19, generation: 1, coins: 10, wood: 3, cargo: {},
      craft: 0, learning: 0, apprentice: null, echo: null, works: 0, job: null,
    },
  };
}

export function assessment(benefit, cost, reversibility, blastRadius, infoChance = 0, delayCost = 4) {
  const estimates = { benefit: bounded(benefit), cost: bounded(cost), reversibility, blastRadius,
    infoChance, infoGain: 25, delayCost };
  const scores = weigh(estimates);
  const advice = scores.wait > Math.max(scores.now, 0) ? "wait" : scores.now <= 0 ? "decline" : "act";
  return { estimates, scores, advice };
}

export function remember(p, line) {
  p.memories = [...p.memories, line].slice(-3);
}

export function clock(w) {
  return `${town(w).name} · ${date(w)} · ${weather(w)} · ${w.hero.name}, age ${year(w) - w.hero.born} · ${w.hero.coins} copper · ${w.hero.wood} timber`;
}

export function scene(w) {
  const t = town(w);
  const needs = t.stores < 3 ? "The grain bins are nearly empty. Someone needs to help the growers." :
    t.people.find((p) => !has(t, vocations[p.seat].goal));
  const monument = t.sites.at(-1);
  return [clock(w), t.landscape + " " + t.custom,
    `The council funds ${t.law}. ${t.population} residents share ${t.stores} stores. The market sells ${t.good} for 2 copper.`,
    monument && `A plaque on the ${monument.title} reads “${monument.by}, year ${monument.year}.”`,
    t.people.map((p) => `${p.name} (${vocations[p.seat].role})`).join("  ·  "),
    typeof needs === "string" ? needs : needs ? `${needs.name} is gathering support for a new ${vocations[needs.seat].goal}.` :
      "The square rings with arguments over who will lead the next council.",
    "Roads · " + Object.keys(directions).map((d) => `${d} to ${placeName(neighbor(w.here, d))}`).join(" / "),
    contract(w) || "The noticeboard has work for travelers. Ask “Who needs help?”",
  ].filter(Boolean).join("\n");
}

export function residents(w, seat) {
  const people = town(w).people;
  return people.filter((p) => seat === undefined || p.seat === seat).map((p) => {
    const role = vocations[p.seat];
    const neighbor = people[(p.seat + 1) % people.length];
    return `${p.name}, ${year(w) - p.born}, ${role.role} · trust ${p.trust} · wants ${role.wish}
  ${p.bond >= 2 ? "Friends with" : "Works alongside"} ${neighbor.name}. Last decision — ${p.lastChoice}.
  ${p.memories.join(" / ") || "No memories to share yet."}`;
  }).join("\n");
}

export function status(w) {
  const { hero: h } = w;
  const t = town(w);
  return [clock(w), `Life ${h.generation} · Craft ${h.craft} · Learning ${h.learning} · Apprentice ${h.apprentice ?? "none"}`,
    "Cargo · " + (Object.entries(h.cargo).map(([k, v]) => `${v} ${k}`).join(", ") || "empty"),
    contract(w), h.echo && "Memory from another timeline · " + h.echo,
    t.routes.length && "Trade partners · " + t.routes.map(placeName).join(", "),
    `${t.name} · ${t.population} people · stores ${t.stores}/12 · ${t.law} · ${t.festivals} festivals`,
    ...t.sites.map((s) => `${s.title} · ${s.by}, year ${s.year}`),
  ].filter(Boolean).join("\n");
}
