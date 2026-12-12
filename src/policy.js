// Scores use the same 0–100 scale. Keep the wire format and local checks in sync.
const scoreNames = [
  "benefit", "cost", "reversibility", "blastRadius",
  "infoChance", "infoGain", "delayCost",
];
const object = (properties) => ({
  type: "object", properties, required: Object.keys(properties), additionalProperties: false,
});
const score = { type: "integer", minimum: 0, maximum: 100 };
const maxChanges = 5;
export const proposalSchema = object({
  message: { type: "string" },
  changes: {
    type: "array", maxItems: maxChanges,
    items: object({ key: { type: "string" }, value: { type: ["string", "null"] } }),
  },
  estimates: object(Object.fromEntries(scoreNames.map((name) => [name, score]))),
  question: { type: "string" },
});

function checkShape(value, schema) {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).length !== schema.required.length ||
      !schema.required.every((key) => Object.hasOwn(value, key))) {
    throw new Error("Unexpected proposal fields");
  }
}

export function checkText(text, limit, field) {
  if (typeof text !== "string" || !text.trim() || text.length > limit) {
    throw new Error(`Expected nonblank ${field} of at most ${limit} characters`);
  }
}

function validate(proposal) {
  checkShape(proposal, proposalSchema);
  const { message, question, changes, estimates } = proposal;
  checkText(message, 4000, "message");
  if (question !== "") checkText(question, 500, "question");
  checkShape(estimates, proposalSchema.properties.estimates);
  for (const name of scoreNames) {
    const n = estimates[name];
    if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error(`Invalid estimate: ${name}`);
  }
  if (estimates.infoChance * estimates.infoGain > 0 && !question) {
    throw new Error("Expected a question identifying the missing information");
  }
  if (!Array.isArray(changes) || changes.length > maxChanges) throw new Error("Invalid change list");
  const seen = new Set();
  for (const change of changes) {
    checkShape(change, proposalSchema.properties.changes.items);
    const { key, value } = change;
    if (typeof key !== "string" || !/^[a-z][a-z0-9_.-]{0,63}$/.test(key) || seen.has(key)) {
      throw new Error("Invalid or duplicate note key");
    }
    seen.add(key);
    if (value !== null) checkText(value, 2000, "note");
  }
}

// Compare acting, waiting one turn for information, and doing nothing (zero).
// Hundredths avoid floating-point errors at the decision boundaries.
export function weigh({ benefit, cost, reversibility, blastRadius, infoChance, infoGain, delayCost }) {
  const now = 100 * (benefit - cost) - 40 * (100 - reversibility) - 40 * blastRadius;
  const information = infoChance * infoGain;
  const wait = now + information - 100 * delayCost;
  return { now: now / 100, wait: wait / 100, information: information / 100 };
}

export function assess(notes, proposal, preview = false) {
  validate(proposal);
  const { changes, estimates, question } = proposal;
  const diff = changes.map(({ key, value }) => ({
    key, before: Object.hasOwn(notes, key) ? notes[key] : null, after: value,
  })).filter(({ before, after }) => before !== after);

  // Independently bound model estimates using the actual write set.
  const destructive = diff.some(({ before }) => before !== null);
  const deleting = diff.some(({ after }) => after === null);
  const effective = {
    ...estimates,
    reversibility: Math.min(estimates.reversibility, deleting ? 80 : destructive ? 90 : 100),
    blastRadius: Math.max(estimates.blastRadius, 10 * diff.length),
  };
  const scores = weigh(effective);
  const result = (outcome, reason) => ({ outcome, reason, diff, effective, scores });

  if (!diff.length) {
    if (!changes.length && question) return result("wait", question);
    return result("answer", changes.length ? "No notes would change" : "Read-only reply");
  }
  if (scores.wait > Math.max(0, scores.now)) return result("wait", question);
  if (scores.now <= 0) return result("decline", "Acting has no positive net value");
  if (destructive) return result("review", "An existing note would be changed or deleted");
  if (effective.blastRadius > 25) return result("review", "Blast radius exceeds 25");
  if (effective.reversibility < 75) return result("review", "Reversibility is below 75");
  if (effective.cost > 25) return result("review", "Cost exceeds 25");
  if (preview) return result("review", "Preview requested");
  return result("act", "Positive value within automatic action limits");
}

// Only the execution paths call this function. A rejected batch never partly applies.
export function applyChanges(notes, diff) {
  const next = { ...notes };
  for (const { key, after } of diff) {
    if (after === null) delete next[key];
    else next[key] = after;
  }
  if (Object.keys(next).length > 64 || JSON.stringify(next).length > 24000) {
    throw new Error("Branch note limit exceeded");
  }
  return next;
}

export function diffNotes(from, to) {
  const keys = new Set([...Object.keys(from), ...Object.keys(to)]);
  return [...keys].sort().map((key) => ({
    key,
    before: Object.hasOwn(from, key) ? from[key] : null,
    after: Object.hasOwn(to, key) ? to[key] : null,
  })).filter(({ before, after }) => before !== after);
}
