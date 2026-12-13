import { date, placeName, vocations, year } from "./world.js";

// Match the action that actually occurred, even if the same words appear
// incidentally in a letter, a character's dialogue or a later scene.
const concepts = {
  talk: "talk talked talking spoke speak spoken speaking chat chatted conversation conversations conversed discussed discussion asked dialogue listened meet met meeting",
  help: "help helped helping aid aided assist assisted supported volunteered",
  promise: "promise promised promising promises pledge pledged vow vowed oath commitment accepted agreed undertaking",
  deliver: "deliver delivered delivery deliveries completed fulfilled honored honoured kept",
  broken: "broken break broke failed missed defaulted breached",
  build: "build built building construction construct constructed erected opened established founded founding created",
  letter: "letter letters wrote write written writing correspondence mailed message note",
  life: "retire retired retirement succession inherited heir heirs descendant descendants succeeded reborn",
  travel: "travel traveled travelled journey trip visited visit reached arrived arriving went moved crossed",
  work: "work worked working wages paid paycheck job earned",
  teach: "teach taught train trained mentored recruited tutor",
  study: "study studied studying learned researched read",
  gather: "gather gathered collected chopped cut",
  buy: "buy bought purchased purchase",
  sell: "sell sold sale",
  river: "flood floods flooded flooding overflow overflowed",
  council: "council vote voted election elected",
  trade: "trade trading partnership",
  arrival: "arrival beginning start",
  library: "library libraries",
  harbor: "harbour harbor port docks dock",
  grower: "grower gardener farmer",
  bookbinder: "bookbinder binder librarian",
  boatwright: "boatwright shipwright boatbuilder",
  timber: "timber wood driftwood lumber",
  money: "copper money coins coin",
};
const aliases = new Map();
for (const [key, group] of Object.entries(concepts)) {
  for (const word of group.split(" ")) aliases.set(word, key);
}
const stop = new Set(("a an the to at by for from with of in on into as about out up over and or there here " +
  "i we my our me myself us was were did who what where when why how do you your it its " +
  "this that these those had have has is are been be ago back then time times moment moments " +
  "before after just right immediately last latest recent most first very again ever earlier " +
  "tell show find remember recall about please made make gave give day happened history story " +
  "new town person someone something once previously around old really s oldest newest").split(" "));

function words(text) {
  const normalized = text.toLowerCase()
    .replace(/\b(?:break|broke|breaking|failed to keep|didn['’]t keep|went back on) (?:my |a |the |that |our )?(?:word|promise|pledge)/g, "broken")
    .replace(/\b(?:keep|kept|honor|honored|honoured|fulfilled) (?:my |a |the |that |our )?(?:word|promise|pledge)/g, "deliver")
    .replace(/\b(?:give|gave|giving) (?:my |her |him |them )?word\b/g, "promise")
    .replace(/\b(?:gave|give) (?:the )?(\w+) (?:my|our) word\b/g, "promise $1")
    .replace(/\b(?:promised|promise|pledged|pledge)(?: to)? (?:help|deliver)\b/g, "promise")
    .replace(/\b(?:the )?(?:woman|man|person) who (?:binds|bound) books\b/g, "bookbinder")
    .replace(/\b(?:took over|took my place|next life)\b/g, "life")
    .replace(/\b(?:very beginning|first morning|my arrival)\b/g, "arrival")
    .replace(/\b(?:last|first) time\b/g, "");
  return [...new Set((normalized.match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((word) => !stop.has(word)).map((word) => aliases.get(word) ?? word))];
}

const byAction = { speak: "talk", write: "letter", retire: "life", arrival: "arrival" };
const byRecord = { founding: "build", discovery: "travel", life: "life", letter: "letter" };
const activities = new Set(["talk", "help", "promise", "deliver", "broken", "build", "letter",
  "life", "travel", "work", "teach", "study", "gather", "buy", "sell", "river", "council", "arrival"]);
const short = (text, length = 220) => text.length > length ? text.slice(0, length - 1) + "…" : text;

// Archive entries from a long time jump and the player's action share a
// revision. Preserve the event year separately from its playable save point.
function* describe(row) {
  const { event, hero, place, tick } = row;
  const type = event.type;
  const kind = byAction[type] ?? type;
  const location = placeName(place);
  const firstLine = event.story?.split("\n")[0] ?? "";
  const text = event.text?.replace(/^\/do /, "") ?? "";
  const summary = type === "arrival" ? hero + " arrived in " + location + "." :
    type === "talk" || type === "speak" ? [text, firstLine].filter(Boolean).join(" — ") :
    event.title ?? (type === "travel" ? text + " to " + location : firstLine || text);
  const record = event.records?.[0];
  const primary = record && (type === "retire" ? record.kind === "life" :
    ["help", "promise", "build", "write", "deliver", "study", "teach", "name", "echo"].includes(type));
  const detail = primary ? record.text : summary;
  const names = (event.subject ?? detail).split(/[^\p{L}]+/u);
  const roles = vocations.filter((_, i) => names.includes(row.locals?.[i])).map((v) => v.role);
  yield { kind, year: primary ? record.year : year({ tick }), detail,
    facts: [hero, location, event.subject, ...roles, detail, text,
      kind === "talk" && event.story, type === "travel" && event.title].filter(Boolean).join(" ") };
  for (const r of (event.records ?? []).slice(primary ? 1 : 0).reverse()) {
    const label = r.kind === "promise" && r.text.includes("never brought") ? "broken" : byRecord[r.kind] ?? r.kind;
    yield { kind: label, year: r.year, detail: r.text, facts: r.text, archived: true };
  }
}

export function findMoments(history, head, query, { limit = 4, strict = true, afterDepth = -1 } = {}) {
  const ordinal = /\b(first|earliest|oldest)\b/i.test(query) ? "first" :
    /\b(last|latest|most recent|newest)\b/i.test(query) ? "last" : null;
  const wantedYear = /\byear\s+(\d+)\b/i.exec(query)?.[1];
  const terms = words(query.replace(/\byear\s+\d+\b/i, ""));
  const activity = terms.find((term) => activities.has(term));
  const personal = /\b(?:i|we)\b/i.test(query);
  const matches = [];
  if (!terms.length && !wantedYear) return matches;
  for (const { id, parent, depth, tick, ...row } of history.events(head)) {
    if (depth <= afterDepth) continue;
    let best;
    for (const m of describe({ ...row, tick })) {
      if (strict && personal && m.kind === "build" && row.event.type !== "build") continue;
      if (wantedYear && Number(wantedYear) !== m.year) continue;
      if (strict && activity && m.kind !== activity &&
          !(m.kind === "arrival" && activity === "travel" && /\barrived\b/i.test(query))) continue;
      const facts = new Set([m.kind, ...words(m.facts)]);
      const hits = terms.filter((term) => facts.has(term)).length;
      if (strict ? hits !== terms.length : !hits) continue;
      const score = hits * 3 + Number(m.kind === activity);
      if (!best || score > best.score || (score === best.score && ordinal === "first" && m.year < best.year)) {
        best = { id, parent, depth, tick, year: m.year, kind: m.kind, score,
          detail: short(m.detail, m.kind === "letter" ? 650 : 220),
          place: m.archived ? "" : placeName(row.place) };
      }
    }
    if (!best) continue;
    matches.push(best);
    // events() walks newest to oldest. Exact results need no relevance sort.
    if (strict) {
      if (ordinal === "first") matches.splice(0, matches.length - 1);
      else if (ordinal === "last" || matches.length === limit) break;
      continue;
    }
    matches.sort((a, b) => b.score - a.score || a.depth - b.depth);
    matches.length = Math.min(matches.length, limit);
  }
  return matches;
}

export function label(moment) {
  const when = moment.year === year(moment) ? date(moment) : "Year " + moment.year;
  return when + (moment.place ? " · " + moment.place : "") + " — " + moment.detail;
}
