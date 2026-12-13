export const lastBell = 12;

export function opening() {
  return {
    place: "quay", bell: 0, health: 3, energy: 4, copper: 3, silver: true,
    trust: { Ivo: 0, Nell: 0, Sela: 0, Orrin: 0 },
    memories: { Ivo: [], Nell: [], Sela: [], Orrin: [] },
    ward: 0, guild: 0, vow: "unmade", ledger: false, lost: false, warned: false, coinStory: null,
    clues: [], echo: null, ending: null,
  };
}

export const clues = {
  song: "Ivo’s refrain · Three short notes, one long. Your father’s half of a duet.",
  chart: "Nell’s chart · The dry route across the causeway and the tuning slot under the bell.",
  chime: "The lost note · An F below the tide. It only sounds when a future closes.",
};

export const endings = {
  keeper: "The Last Keeper",
  exodus: "Two Seats on the Roof",
  drowned: "The Cost of One Life",
  reunion: "A Thirteenth Bell",
  late: "Water in the Streets",
  weary: "The Long Sleep",
};

const places = {
  quay: "The copper quay",
  archive: "The Low Archive",
  market: "Lantern market",
  tower: "The warning tower",
  vault: "The chamber below",
};

export const map = `Low Archive ─── Copper quay ─── Lantern market
                     │                 │
                ferry ↓           causeway
                     │                 │
                 Warning tower ────────┘
                     │
                 Bell chamber`;

export function weather(w) {
  return w.bell >= 8 ? "high water" : w.bell >= 4 ? "driving rain" : "silver fog";
}

export function price(w) {
  return (w.bell >= 4 ? 2 : 1) - (w.ward > 0 ? 1 : 0);
}

export function clock(w) {
  return `${places[w.place]}  ·  Bell ${w.bell}/${lastBell}  ·  ${weather(w)}  ·  Health ${w.health}/3  ·  Energy ${w.energy}/4`;
}

export function scene(w) {
  if (w.ending) return `Ending · ${endings[w.ending]}\nUse /history to find a turning point, /rewind 1 NAME to try again, or /new NAME for another life.`;
  switch (w.place) {
    case "quay":
      return `A brass ferry noses the steps. Ivo, the ferryman, keeps glancing at the silver coin around your neck.
${w.memories.Ivo.length ? "“Back to the bell, then?”" : "“Three coppers to the tower. For you, I’d rather hear where you got that coin.”"}
West, the Archive smells of wet paper. East, market lamps still burn.`;
    case "archive":
      return `Water ticks into a hundred saucers. Nell of the Chart Guild stands over a map signed by your father.
${w.lost ? "The ledger drips black water." : w.ledger ? "The shelf of names stands empty." : "“I need someone to carry the ledger. These names are the only proof that the Ward owns its homes.”"}
The quay lies east.`;
    case "market":
      return `Sela of the Lantern Ward knots a rope between rooftops. ${w.warned ? "The families are already above the flood line." : "Families wait for a signal to leave."}
Bread costs ${price(w)} copper. West lies the quay. The causeway leads to the tower.`;
    case "tower":
      return `A red cord rings the evacuation bell. Rain gutters point straight into the Archive below.
A smaller sound comes through a hatch in the floor. Someone down there is humming.
Descend to the chamber or take the causeway to market.`;
    case "vault":
      return `Your missing father Orrin stands waist-deep in black water. Both hands grip the cord of the tide bell.
“I’ve held the gate for seven years. Seal it and I stay here forever. Let me go and the river comes in.”
${w.warned ? "Lanterns on the roofs mean the Ward has evacuated." : "The Ward is still sleeping below the flood line."} You can climb back up.`;
  }
}

export const prologue = `THE PATHS NOT TAKEN   /   Larkwater

Seven years ago your father vanished beneath the tide bell. This morning his silver coin began to sing.
At the twelfth stroke the river will take the Lantern Ward. Find him before then.

Try “I tell him the truth”, “What would happen if I paid?” or “go to the archive”.
Type /actions for moves, /help for shortcuts. /fork NAME preserves this moment.`;

export function status(w) {
  return [
    clock(w),
    `Pockets · ${w.copper} copper${w.silver ? ", silver coin" : ""}${w.ledger ? ", ledger of names" : ""}`,
    `Standing · Ward ${w.ward}, Guild ${w.guild}  ·  Ledger oath: ${w.vow}  ·  Residents: ${w.warned ? "evacuated" : "unwarned"}`,
    ...Object.entries(w.trust).map(([name, trust]) =>
      `${name} (trust ${trust}) — ${w.memories[name].join(", ") || "no shared history"}`),
    ...w.clues.map((key) => clues[key] + (w.echo === key ? " [carried memory]" : "")),
    w.ending ? `Ending · ${endings[w.ending]}` : `${lastBell - w.bell} strokes remain. Find Orrin and protect the Ward.`,
  ].join("\n");
}

export function compare(a, b) {
  const lines = [];
  function visit(left, right, prefix) {
    for (const key of Object.keys(left)) {
      const x = left[key], y = right[key];
      const label = prefix + key;
      if (Array.isArray(x)) {
        if (x.join("|") !== y.join("|")) lines.push(`${label} · ${x.join(", ") || "—"} → ${y.join(", ") || "—"}`);
      } else if (x && typeof x === "object") visit(x, y, label + " ");
      else if (x !== y) lines.push(`${label} · ${x ?? "—"} → ${y ?? "—"}`);
    }
  }
  visit(a, b, "");
  return lines.join("\n") || "These worlds are still alike.";
}

// Both the parser and the optional model choose from this local vocabulary.
// Being able to attempt something does not waive the engine's preconditions.
export function actions(w) {
  if (w.ending) return {};
  const local = {
    quay: { truth: "tell Ivo the truth about the coin", lie: "lie about the coin", ferry: "take the ferry", archive: "go to the Archive", market: "walk to market" },
    archive: { pledge: "promise Nell to save the ledger", secure: "carry the ledger to safety", donate: "buy a chart for 2 copper", bargain: "ask Nell to trade on your reputation", quay: "return to the quay" },
    market: { help: "help Sela with the ropes", rally: "ask Sela to evacuate the Ward", eat: "buy bread and eat it", bridge: "cross the causeway to the tower", quay: "walk to the quay" },
    tower: { ring: "ring the warning bell", descend: "descend into the chamber", bridge: "return to market by the causeway" },
    vault: { seal: "seal the gate", free: "free your father", tune: "retune the bell", climb: "climb back to the tower" },
  };
  return { ...local[w.place], talk: "ask the person here for information", wait: "wait and listen" };
}
