import { Dao } from "../src/dao.js";

// Script only the model's replies. The database, policy and approvals are real.
const estimates = {
  benefit: 60, cost: 5, reversibility: 100, blastRadius: 0,
  infoChance: 0, infoGain: 0, delayCost: 0,
};
const replies = [
  { message: "Got it.", value: "Friday" },
  { message: "Let’s check the venue first.", value: "Tuesday", question: "Has the venue confirmed Tuesday?" },
  { message: "Great, Tuesday works for the venue.", value: "Tuesday" },
  { message: "It’s still Friday on the original plan." },
];
const dao = new Dao({
  path: ":memory:",
  planner: async () => {
    const { message, value, question = "" } = replies.shift();
    return { proposal: {
      message, question,
      changes: value ? [{ key: "workshop", value }] : [],
      estimates: question ? { ...estimates, infoChance: 80, infoGain: 25, delayCost: 3 } : estimates,
    } };
  },
});

const chat = dao.chat();
async function turn(prompt) {
  console.log(`You [${chat.branch}]  ${prompt}`);
  console.log(`Dao  ${await chat.send(prompt)}\n`);
}

try {
  await turn("Save Friday for the workshop.");
  const start = dao.head().id;
  await turn("/fork alternate");
  await turn("Could we change it to Tuesday if the venue is free?");
  await turn("Yes, they just confirmed.");
  await turn("Why?");
  await turn("Go ahead!");
  await turn("/switch main");
  await turn("When is it on the original plan?");
  console.log("Difference from main:", dao.diff(start, dao.head("alternate").id));
  const restored = dao.restore(start, "alternate");
  console.log("After restore:", restored.notes);
  console.log("Original branch:", dao.head().notes);
} finally {
  dao.close();
}
