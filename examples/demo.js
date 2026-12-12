import { Dao } from "../src/dao.js";

// Script only the model's replies. The database, policy and approvals are real.
const estimates = {
  benefit: 60, cost: 5, reversibility: 100, blastRadius: 0,
  infoChance: 0, infoGain: 0, delayCost: 0,
};
const replies = [
  { value: "Friday" },
  { value: "Tuesday", question: "Has the venue confirmed Tuesday?" },
  { value: "Tuesday" },
];
const dao = new Dao({
  path: ":memory:",
  planner: async () => {
    const { value, question = "" } = replies.shift();
    return { proposal: {
      message: `Propose ${value} for the workshop.`,
      changes: [{ key: "workshop", value }],
      estimates: question ? { ...estimates, infoChance: 80, infoGain: 25, delayCost: 3 } : estimates,
      question,
    } };
  },
});

async function turn(branch, prompt) {
  const revision = await dao.run(prompt, { branch });
  const { outcome, reason, scores } = revision.event.decision;
  console.log(`[${branch}] ${prompt}\n  ${outcome} (now ${scores.now}, wait ${scores.wait}) — ${reason}`);
  return revision.id;
}

try {
  const start = await turn("main", "Save Friday for the workshop.");
  dao.fork("alternate");
  await turn("alternate", "Could we change to Tuesday if the venue is free?");
  const pending = await turn("alternate", "Tuesday is confirmed. Update the note.");
  const approved = dao.approve(pending, "alternate");
  console.log("Approved on alternate. Difference from main:", dao.diff(start, approved.id));
  const restored = dao.restore(start, "alternate");
  console.log("After restore:", restored.notes);
  console.log("Original branch:", dao.head().notes);
} finally {
  dao.close();
}
