import { weigh } from "../policy.js";
import { actions, clues, endings, lastBell, price, scene } from "./world.js";

function evaluate(benefit, cost, reversibility, blastRadius, uncertainty, urgency) {
  const estimates = {
    benefit, cost, reversibility, blastRadius,
    infoChance: uncertainty, infoGain: 25, delayCost: urgency,
  };
  const scores = weigh(estimates);
  const advice = scores.wait > Math.max(0, scores.now) ? "wait" : scores.now <= 0 ? "decline" : "act";
  return { estimates, scores, advice };
}

export function explain({ assessment, npcs }) {
  const { estimates: e, scores: s, advice } = assessment;
  return [
    `Advice: ${advice}. Acting scores ${s.now}, waiting ${s.wait}.`,
    `Benefit ${e.benefit}, cost ${e.cost}, reversibility ${e.reversibility}, blast radius ${e.blastRadius} (out of 100).`,
    `Information could add ${s.information} points. Delay costs ${e.delayCost}.`,
    ...npcs.map(({ name, choice, scores }) => `${name}: ${choice} (act ${scores.now}, wait ${scores.wait}).`),
  ].join("\n");
}

const energyCost = { help: 1, secure: 1, ring: 1, free: 1, seal: 1, tune: 1 };
const finales = ["seal", "free", "tune"];

function stakes(w, id) {
  const bridge = id === "bridge" && !w.clues.includes("chart");
  const energy = bridge ? 2 : energyCost[id] ?? 0;
  const injury = bridge ? (w.bell >= 8 ? 2 : w.bell >= 4 ? 1 : 0) : 0;
  const health = injury + Math.max(0, energy - w.energy) + (id === "remember" ? 1 : 0);
  const fare = id === "ferry" && w.trust.Ivo < 1 ? 3 : 0;
  const copper = id === "eat" ? price(w) : id === "donate" ? 2 : fare;
  const ending = finales.includes(id);
  const wide = ["ring", "rally"].includes(id);
  const scope = id === "free" && !w.warned ? 100 : ending ? 55 : wide ? 45 : 8;
  const reversible = ending ? 0 : wide || id === "remember" ? 20 : health ? 40 : 85;
  const cost = Math.min(100, 5 + copper * 8 + health * 20 + energy * 5);
  const uncertain = (ending && id !== "tune") || (id === "ferry" && !w.memories.Ivo.length);
  const assessment = evaluate(ending || wide ? 95 : 65, cost, reversible, scope,
    uncertain ? 80 : 0, w.bell >= 9 ? 30 : 5);
  return { energy, health, copper, assessment };
}

function unavailable(w, id) {
  switch (id) {
    case "truth": case "lie":
      if (w.coinStory) return "Ivo remembers your answer. You can ask him about the crossing.";
      break;
    case "pledge":
      if (w.lost) return "The ink has run. The chart can still be bought.";
      if (w.vow !== "unmade" || w.ledger) return "There’s no new oath to swear.";
      break;
    case "secure":
      if (w.ledger) return "The names are already safe.";
      if (w.lost) return "The ink has run. No names remain.";
      break;
    case "donate": case "bargain":
      if (w.clues.includes("chart")) return "You already know the chart.";
      break;
    case "help":
      if (w.trust.Sela > 0 || w.warned) return "The ropes are already strung.";
      break;
    case "ring": case "rally":
      if (w.warned) return "The Ward is already safe on the roofs.";
      break;
    case "eat":
      if (w.health === 3 && w.energy === 4) return "You’re already rested and fed.";
      break;
    case "tune": {
      const missing = Object.keys(clues).filter((key) => !w.clues.includes(key));
      if (missing.length) return `The coin needs more than one lifetime of music. Missing: ${missing.join(", ")}.
Ask Ivo, visit Nell, and listen at the end of another path. Use /remember NAME chime to bring back the lost note.`;
      break;
    }
  }
}

function dialogue(w) {
  switch (w.place) {
    case "quay":
      return w.trust.Ivo > 0 ? "“A song gets you across. A chart gets you home. Nell keeps the second.”" :
        "“Three coppers. After the eighth bell I won’t risk a crossing for a stranger. That coin, though… I cut those teeth myself.”";
    case "archive":
      if (w.lost) return "“Nothing left to pledge. I can still sell you the chart.”";
      return w.ledger ? "“If we keep our names, we can rebuild.”" :
        "“Swear to save the ledger and I’ll teach you the dry route. Or pay two coppers, if you’d rather owe me nothing.”";
    case "market":
      return w.warned ? "“I counted twice. Everybody’s here.”" :
        "“If the tower rings, the runoff will wash the names out of the Archive. Help me with these ropes and we can get everyone up ourselves.”";
    case "tower":
      return "A voice comes up the speaking tube. “Come down. The small bell warns the Ward. The big one holds the river.”";
    case "vault":
      return "“Your coin is a tuning key. I know two parts of the tune. The last only sounds in a world where we failed. Have you heard it?”";
  }
}

// Simulate on a copy. An imagined move, invalid move or abandoned confirmation
// cannot spend resources, teach a clue or move the clock in the saved world.
export function prepare(world, id, memory) {
  if (world.ending) return { blocked: "This path is complete. Try /rewind 1 NAME or /new NAME." };
  if (id === "remember") {
    if (!Object.hasOwn(clues, memory) || world.clues.includes(memory)) return { blocked: "Choose a new clue." };
    if (world.echo || !world.silver) return { blocked: "The coin can hold only one borrowed memory." };
    if (world.health <= 1) return { blocked: "You need more than one health to carry a memory." };
  } else if (!Object.hasOwn(actions(world), id)) return { blocked: "You can’t do that here. Try /actions." };
  const blocked = unavailable(world, id);
  if (blocked) return { blocked };

  const w = structuredClone(world);
  const { assessment, energy, health, copper } = stakes(w, id);
  const npcs = [], lines = [], risks = [];
  const say = (line) => lines.push(line);
  function recall(name, fact, trust = 0) {
    if (!w.memories[name].includes(fact)) {
      w.memories[name].push(fact);
      w.trust[name] += trust;
    }
  }
  function learn(key) {
    if (w.clues.includes(key)) return;
    w.clues.push(key);
    say(`Learned · ${clues[key]}`);
  }
  function decide(name, benefit, cost, uncertainty) {
    const decision = evaluate(benefit, cost, 60, 35, uncertainty, w.bell >= 8 ? 25 : 5);
    npcs.push({ name, ...decision, choice: decision.advice });
    return decision.advice;
  }
  function move(place) {
    w.place = place;
    say(scene(w));
  }
  function evacuate(bell) {
    w.warned = true;
    w.ward += 2;
    say("One by one the roof lamps turn green. The Lantern Ward is clear.");
    if (bell && !w.ledger) {
      w.lost = true;
      w.guild -= 2;
      if (w.vow === "sworn") w.vow = "broken";
      recall("Nell", "you let the ink wash away", -2);
      say("The bell tips the gutters into the Archive. A hundred families lose their deeds.");
    }
  }
  function rally(automatic = false) {
    if (w.warned) return;
    const choice = decide("Sela", 42 + 15 * w.trust.Sela + 8 * w.ward, 15, w.trust.Sela ? 10 : 65);
    if (choice === "act") {
      say("Sela takes the lead. “Leave the furniture. Take the children.”");
      evacuate(false);
    } else {
      if (!automatic) recall("Sela", "you asked her to call the Ward");
      say(automatic ? "Across the water, Sela leaves the rooftop lamps dark. She is waiting for the tower." :
        choice === "wait" ? "Sela hesitates. “Help me string the ropes first.”" : "Sela won’t risk a panic. “Use the tower bell.”");
    }
  }
  function finish(key, line) {
    w.ending = key;
    say(`${endings[key].toUpperCase()}\n${line}`);
    if (key !== "reunion") learn("chime");
    if (w.vow === "sworn") w.vow = "broken";
    if (w.vow === "broken") say("Nell keeps a blank sheet where she once wrote your name.");
    if (w.ledger) say("In a dry book, every family still owns its door.");
    say("This ending is saved. /new NAME starts another path. /history lets you revisit a choice.");
  }

  if (copper > w.copper && id !== "ferry") return { blocked: `You need ${copper} copper. You have ${w.copper}.` };
  if (w.bell === lastBell - 1 && !finales.includes(id)) risks.push("This uses your last stroke. The river will rise.");
  if (health) risks.push(`This costs ${health} health${health >= w.health ? " and ends this life" : ""}.`);
  if (id === "ring" && !w.ledger) risks.push("The Ward will escape, but the Archive will lose every deed.");
  if (id === "seal") risks.push("The city will be safe. Your father will be sealed inside forever.");
  if (id === "free") risks.push(w.warned ? "Your father will escape. The empty Ward will flood." : "Your father will escape. The unwarned Ward will flood.");
  if (id === "tune") risks.push("The silver coin will melt. This will close this path.");

  w.health = Math.max(0, w.health - health);
  w.energy = Math.max(0, w.energy - energy);
  w.bell++;
  if (!w.health) {
    finish("weary", "You wake on a rescue barge. A bell buoy knocks against the hull. The city is gone.");
  } else switch (id) {
    case "quay": case "archive": case "market": move(id); break;
    case "bridge":
      say(w.clues.includes("chart") ? "Nell’s path keeps your boots dry." : "You pull yourself along the causeway rail.");
      move(w.place === "market" ? "tower" : "market");
      break;
    case "descend": move("vault"); break;
    case "climb": move("tower"); break;
    case "talk":
      say(dialogue(w));
      recall(({ quay: "Ivo", market: "Sela", archive: "Nell" })[w.place] ?? "Orrin", "you listened");
      break;
    case "truth":
      w.coinStory = id;
      recall("Ivo", "you told him whose coin it was", 2);
      say("“Orrin’s child.” Ivo hums the tune your father used to tap against your sleeve. “You ride free.”");
      learn("song");
      break;
    case "lie":
      w.coinStory = id;
      recall("Ivo", "you lied about the coin", -1);
      say("“Found it on the road, did you?” Ivo turns away. “Full fare, then.”");
      break;
    case "ferry": {
      const paid = w.copper >= copper;
      const choice = decide("Ivo", (paid ? 70 : 22) + w.trust.Ivo * 10, w.bell >= 8 ? 45 : 15, paid ? 0 : 90);
      if (choice !== "act" || !paid) {
        say(choice === "wait" ? "Ivo waits. “Tell me about the coin first.”" : "Ivo ties the boat up. “Take the market causeway.”");
        recall("Ivo", "he turned you away");
      } else {
        w.copper -= copper;
        recall("Ivo", "you crossed together");
        say(copper ? "Three coppers fall into Ivo’s palm." : "Ivo waves away your purse.");
        move("tower");
      }
      break;
    }
    case "pledge":
      w.vow = "sworn";
      recall("Nell", "you promised to save the names", 1);
      say("Nell traces the causeway on your palm. “Bring the book upstairs before anyone rings.”");
      learn("chart");
      break;
    case "donate":
      w.copper -= copper;
      w.guild++;
      recall("Nell", "you paid for a chart", 1);
      say("Nell passes you a square of waxed paper.");
      learn("chart");
      break;
    case "bargain": {
      const goodwill = w.ward + w.guild;
      const choice = decide("Nell", 35 + 12 * goodwill, 14, goodwill > 0 ? 0 : 80);
      if (choice === "act") {
        recall("Nell", "she vouched for you", 1);
        say("“People remember a kindness.” Nell turns the map around.");
        learn("chart");
      } else {
        recall("Nell", "you asked for credit");
        say(choice === "wait" ? "“First show me what a stranger’s word is worth. The ledger needs carrying.”" :
          "“We’re out of time for favors. Two coppers.”");
      }
      break;
    }
    case "secure":
      w.ledger = true;
      w.guild += 2;
      if (w.vow === "sworn") w.vow = "kept";
      recall("Nell", "you saved the names", 2);
      say("The ledger fits under your coat. Nell presses a dry seal into the binding.");
      break;
    case "help":
      w.ward++;
      recall("Sela", "you helped with the ropes", 2);
      say("You lace the roofs together. Sela says, “Ask me to call them up, or I’ll decide at the eighth bell.”");
      break;
    case "rally": rally(); break;
    case "eat":
      w.copper -= copper;
      w.health = Math.min(3, w.health + 1);
      w.energy = 4;
      say(`Hot bread and plum salt. You regain your strength for ${copper} copper.`);
      break;
    case "ring":
      say("The red cord jerks twice. Every window opens.");
      evacuate(true);
      break;
    case "wait":
      say(w.place === "quay" ? "You hear Ivo humming the lullaby your father wrote. He knows the coin." :
        "In the pause between strokes, you hear a second bell trying to answer.");
      break;
    case "remember":
      w.echo = memory;
      say("The coin burns cold. For a moment you have two pasts.");
      learn(memory);
      break;
    case "seal":
      recall("Orrin", "you kept his vigil", 1);
      finish("keeper", "The gate shuts. The streets stay dry. Every winter you take a chair to the tower and tell your father the news through the floor.");
      break;
    case "free":
      recall("Orrin", "you took his hand", 2);
      if (w.warned) finish("exodus", "You haul Orrin up beside you. At dawn a thousand neighbors share breakfast on the roofs. Below, the streets have become canals.");
      else finish("drowned", "Your father sees the unlit rooftops. He holds you until the sound of running water is all there is.");
      break;
    case "tune":
      w.silver = false;
      recall("Orrin", "you finished the duet", 3);
      finish("reunion", "You slide the coin into the slot on Nell’s chart and sing Ivo’s refrain. Your other life supplies the missing note. The bell strikes thirteen. The river turns. Your father lets go.");
      break;
  }
  if (!w.ending) {
    if (w.bell === 4) say("Rain begins. Bread costs another copper. The causeway is slick.");
    if (w.bell === 8) {
      say("High water takes the lower steps. Ivo will cross only for friends.");
      if (id !== "rally") rally(true);
    }
    if (w.bell === lastBell) finish("late", w.warned ? "Everyone watches from the roofs as the tower sinks, taking your father with it." : "The river reaches the roofs before the warning does. The tower falls silent.");
  }
  return { world: w, story: lines.join("\n"), risks, assessment, npcs };
}
