import { directions, neighbor, placeName, town } from "./world.js";

export const guide = `Tell me what you’d like to do. You can start small.

“Who lives here?”   “What’s on the noticeboard?”   “How am I doing?”
“Help Mira.”   “What if I build a library?”   “Why do you say that?”
“Call me Jun.”   “Teach an apprentice named Ari.”   “Let ten years pass.”
“Leave a letter: Come home soon.”   “Read my letters.”   “Tell me about my past lives.”

You can also shape the telling.
“Preserve this moment as Winter.”   “Show my timelines.”   “Compare this with main.”
“Remind me of the promise I made.”   “Take me back to before that.”
“Return to the main timeline.”   “Bring back a letter from Winter.”
“Pause time while I’m away.”   “Catch up on the time I missed.”

Ask what you can do for more ideas. Say “save and quit” when you’re done.`;

export function plain(text) {
  return text.trim().replaceAll("’", "'").replace(/[.!?]+$/, "").replace(/\s+/g, " ")
    .replace(/^(?:(?:can|could|would|will) you (?:please )?|please |hey dao,? |dao,? )+/i, "")
    .replace(/,? please$/i, "");
}

const unquote = (text) => text.trim().replace(/^["“']|["”']$/g, "");

export function consent(text) {
  const s = text.trim().toLowerCase().replaceAll("’", "'").replace(/[.!]+$/, "").replace(/,?\s+/g, " ");
  if (/^(?:yes|y|confirm|go ahead|do it|yes please|yes go ahead|yes do it|please do|let's do it|sounds good|absolutely|sure|ok|okay)$/.test(s)) return "yes";
  if (/^(?:no|n|cancel|no thanks|no thank you|never ?mind|not now|don't|don't do it|leave it|stop)$/.test(s)) return "no";
}

// Only match complete phrases. In particular, a letter quoting a request is
// never treated as a request to control the game.
const views = {
  look: /^(look( around)?|where am i( now)?|what('s| is) around me|what (can|do) i see|describe (this place|my surroundings)|what does it look like here)$/,
  status: /^(inventory|stats|status|how am i( doing)?|who am i|what (am i carrying|do i (own|have)|is in my pack)|what's in my (pack|inventory)|how (old am i|much (money|copper|timber) do i have)|(check|show me) my (inventory|status|stats))$/,
  people: /^(people|who('s| is) (here|around|in town)|who lives here|who (can i (talk|speak) to|do i know)|tell me about (the )?(people|locals|residents)( here)?)$/,
  actions: /^(actions|what (can|should|could) i do( here| next)?|what are my options|show me (some |my )?(options|actions))$/,
  board: /^((read |check |show me )?(the )?(notice ?board|board)|what('s| is) on the notice ?board|(are there any |any |what )(jobs|deliveries|work)( are)?( available| going| here)?|who needs help|is there any work)$/,
  market: /^((show me |check )?(the )?(market|prices|market prices)|what('s| is) for sale|what (can i buy|do they sell)( here)?|how much (is|does) .+ (worth|cost))$/,
  map: /^(map|show me (the |a |my )?map|where (can i go|have i been|have we been)|which towns have i visited)$/,
  why: /^(why|why (is that|do you (say|think|recommend|suggest) (that|this)('s| is)?( a (bad|good) idea)?|should i wait|would i wait|do you think i should wait|not)|explain (that|your (decision|reasoning|advice))|what are the risks)$/,
  branches: /^(branches|timelines|(show|list)( me)? (all )?((the|my|our|other) )?(branches|paths|timelines|realities)|what (other )?(timelines|paths|branches) (exist|are there|do i have)|which timeline am i (in|on))$/,
  history: /^(history|what do you remember|show me (my |our )?memories|(show me |tell me )?(my |our |the )?(recent )?(history|past moves|recent events)|what (just )?happened( recently| so far)?)$/,
  lives: /^(lives|who was i( before| in a past life)?|(tell me about |show me |list |trace )?(my |our |the )?(previous lives|past lives|ancestors|family tree|lineage))$/,
  letters: /^(letters|(read|find|show|list)( me)? (all )?(my |the |our )?(letters?|correspondence)|what letters (have i|did i) (write|leave|written))$/,
  archive: /^(archive|(show me|open|read|search) (the )?(archive|chronicle|public record))$/,
  pace: /^(pace|how (fast (is|does) time (pass|passing)|much time has (passed|elapsed))|what('s| is) (the |my )?(clock|pace)( set to)?|how long (was i|have i been) away)$/,
  help: /^(help|help me|how (do i play|does this work)|what can you do|how do i (change|manage|explore) timelines)$/,
  exit: /^(exit|quit|bye|goodbye|(save( my game)? and |let's )(quit|exit|stop( playing)?|leave|stop here)|i'm done( for (now|today))?|see you (later|tomorrow)|end (the |this )?(session|game))$/,
};

export function splitName(phrase) {
  const match = /^(.*?)[.,]?\s+(?:and )?(?:call (?:it|that|this(?: timeline)?)|under the name|as(?! (?:a|an|my|the)\b))\s+(.+)$/i.exec(phrase);
  return match ? { query: match[1], name: unquote(match[2]) } : { query: phrase };
}

export function navigation(phrase) {
  const { query, name } = splitName(phrase);
  const before = /\bbefore\b/i.test(query);
  const subject = query.replace(/^(?:(?:to|the|just|right|immediately|moment|point|time|when|where|before|after|back|at)\s+)+/i, "");
  return { verb: "revisit", arg: subject, before, name };
}

function pathName(s) {
  const name = unquote(s.replace(/^(?:(?:the|my) )?(?:branch |path |timeline )?(?:called |named )?/i, "")
    .replace(/ (?:timeline|branch|path)$/i, ""));
  return /^(?:original|original world|original reality|original life)$/i.test(name) ? "main" : name;
}

function timeline(raw) {
  const s = raw.toLowerCase();
  let match = /^(?:switch to|resume|go back to|return to|take me (?:back )?to|visit|enter) (.+)$/i.exec(raw);
  if (match && (/^(?:(?:the )?main|(?:the |my )?original(?: timeline| path| world)?|(?:the |my )?(?:timeline|branch|path) .+|.+ (?:timeline|branch|path))$/i.test(match[1]) ||
    /^(?:switch to|resume) /.test(s))) return { verb: "switch", arg: pathName(match[1]) };
  match = /^(?:compare (?:this |here |this (?:world|timeline) )?(?:(?:with|to|against) )?|how (?:does this compare (?:with|to)|are things different (?:in|on)) )(.+)$/i.exec(raw);
  if (match) return { verb: "compare", arg: pathName(match[1]) };
  if (/^(?:how|what) (?:would|might|could) (?:things|life|it) have (?:gone|turned out|been) (?:differently|different)$/.test(s)) return { verb: "compare", arg: "" };
  match = /^(?:bring|carry|borrow|import|retrieve|copy)(?: back| over)? (?:a |the |my )?(?:last |latest )?letter(?: back| over)? from (.+)$/i.exec(raw);
  if (match) return { verb: "echo", arg: pathName(match[1]) };
  match = /^(?:fork|branch|(?:start|create|make) (?:a |a new )?(?:branch|timeline|path)(?: here)?|(?:save|remember|preserve|keep|bookmark) (?:this|the current) (?:moment|point|place|timeline|world)|(?:let's |i want to )?(?:try|explore) (?:a different|another|a new) (?:possibility|path|timeline|future))\b(.*)$/i.exec(raw);
  if (match) {
    const suffix = match[1].replace(/^[.,]?\s*(?:(?:and )?(?:call (?:it|this)|called|named|as|under the name)\s+)?/i, "");
    const automatic = /^(?:in case\b|i want\b|let's\b|so (?:i|we)\b|before\b|$)/i.test(suffix);
    return { verb: "fork", arg: automatic ? "" : unquote(suffix) };
  }
  match = /^(?:take me back|go back|roll back|rewind|bring me back|return to|revisit|relive|let me relive|let's revisit|i want to (?:go back|revisit|relive))\b\s*(.*)$/i.exec(raw);
  if (match) {
    const { query, name } = splitName(match[1] || "one move");
    const steps = /^(\d+|one|two|three|four|five) (?:moves?|turns?|steps?|revisions?)(?: back)?$/i.exec(query);
    if (steps) {
      const count = ["", "one", "two", "three", "four", "five"].indexOf(steps[1].toLowerCase());
      return { verb: "steps", arg: count < 0 ? Number(steps[1]) : count, name };
    }
    return navigation(match[1]);
  }
}

export function understand(text) {
  if (text.startsWith("/")) {
    const [, verb, arg = ""] = /^\/(\w+)(?:\s+(.+))?$/.exec(text) ?? [];
    return { verb: verb ?? "unknown", arg };
  }
  const raw = plain(text);
  const s = raw.toLowerCase();
  for (const [verb, pattern] of Object.entries(views)) {
    if (pattern.test(s)) return { verb, arg: "" };
  }
  if (/^(?:show me |find |any )?(?:more|older|earlier)(?: ones| memories| moments| results)?$/.test(s)) return { verb: "more" };
  if (/^(?:save|save (?:my |the )?(?:game|progress))$/.test(s)) return { verb: "save" };
  if (/^(?:catch up(?: on (?:the )?(?:elapsed time|time i missed|what i missed))?|advance by the elapsed time|let the world catch up)$/.test(s)) return { verb: "catchup" };
  const pace = /^(?:set|change|switch) (?:the |my )?(?:clock|pace|time) (?:to )?(paused|real(?: time)?|living|fast)(?: mode)?$/.exec(s);
  if (pace) return { verb: "pace", arg: pace[1].split(" ")[0] };
  if (/^(?:pause|freeze|stop) (?:time|the clock|the world)(?: while i'm away)?$/.test(s)) return { verb: "pace", arg: "paused" };
  if (/^(?:let |make )?(?:the world |time )?(?:move|run|pass|advance|continue) (?:in real time|while i'm away|(?:by )?(?:one|a) season (?:per|a|every) (?:day|15 minutes))$/.test(s)) {
    return { verb: "pace", arg: s.includes("real") ? "real" : s.includes("15") ? "fast" : "living" };
  }
  if (/^(?:when|where) (?:did (?:it|that) all (?:begin|start)|was the beginning)$/.test(s)) return { verb: "recall", arg: "arrival" };
  let match = /^(?:call me|my name is|rename me(?: to)?|(?:change|set) my name to) (.+)$/i.exec(raw);
  if (match) return { verb: "name", arg: unquote(match[1]) };
  match = /^(?:who is|who's|what does) (.+?)(?: (?:want|do|remember|remember about me))?$/i.exec(raw);
  if (match) return { verb: "person", arg: match[1] };
  const path = timeline(raw);
  if (path) return path;
  match = /^(?:(?:search|look (?:in|through)) (?:(?:the|our|my) )?(?:archive|history|records|memories)(?: for)?|tell me (?:the (?:story|history) of|about)|(?:what do you remember|show me (?:my )?memories) (?:of|about)|do you remember|remind me (?:of|about|when)|remember when|(?:find|show me) (?:the )?(?:moment|time|memory)(?: when)?|what happened (?:to|with|when)|when (?:was|did)|who (?:built|founded))\s+(.+)$/i.exec(raw);
  if (match) return { verb: "recall", arg: /^(who (?:built|founded))/.test(s) ? "built " + match[1] : match[1] };
  match = /^(?:find|show me|tell me about) (?:the )?((?:first|last|earliest|most recent) time .+)$/i.exec(raw);
  if (match) return { verb: "recall", arg: match[1] };
  match = /^(?:read|find|show)(?: me)? (?:the |my )?(?:last |first )?letter(?:s)? (?:about|from|by|that|where) (.+)$/i.exec(raw);
  if (match) return { verb: "recall", arg: (s.includes("first ") ? "first " : s.includes("last ") ? "last " : "") + "letter " + match[1] };
  match = /^(?:read|find|show)(?: me)? (?:the |my )?(last|latest|first|earliest) letter$/.exec(s);
  if (match) return { verb: "recall", arg: match[1] + " letter" };
  if (/^(?:without (?:the )?(?:model|narrator|openai)|locally)[,: ]+/.test(s)) return { verb: "do", arg: text.replace(/^(?:without (?:the )?(?:model|narrator|openai)|locally)[,: ]+/i, "") };
}

// Contextual references are limited to facts visible on the current path.
export function resolveAction(input, head) {
  const { world, event } = head;
  const t = town(world);
  const travel = /^(?:i |let's )?(?:go|travel|walk|head|ride|return|take me)(?: back)? to (.+)$/i.exec(plain(input));
  if (travel) {
    const direction = Object.keys(directions).find((d) => placeName(neighbor(world.here, d)).toLowerCase() === travel[1].toLowerCase());
    if (direction) return direction;
  }
  const person = t.people.find((p) => event.subject === p.name);
  if (person) return input.replace(/^((?:(?:what if|i|please|i['’]ll|i['’]d like to|i want to|let['’]s) )*(?:help|talk to|speak to|promise|ask)) (?:her|him|them)\b/i, "$1 " + person.name);
  return input;
}

// References resolve against the displayed list, never against a guessed ID.
export function followUp(text, request, focus) {
  if (!focus) return;
  const s = plain(text).toLowerCase();
  const replay = request?.verb === "revisit";
  const phrase = replay ? request.arg.toLowerCase() : s;
  const rename = /^(?:call (?:it|this)|name it) (.+)$/.exec(s);
  const relative = /^(?:that|this|it|there|then|that (?:one|moment|time|point|memory)|back then|just before that|before that|after that)$/.test(phrase);
  const choice = /^(?:the |number )?(first|second|third|fourth|last|latest|most recent|oldest|earlier|newer|[1-9]|1[0-9]|20)(?: one| moment)?$/.exec(phrase)?.[1];
  const withName = /^(?:the )?one (?:with|about|in|where) (.+)$/.exec(phrase)?.[1];
  if (!relative && !choice && !withName && !(rename && focus.request.verb === "revisit")) return;
  const intent = replay ? request : { ...focus.request };
  if (rename) intent.name = unquote(rename[1]);
  if (/^(?:just )?(before|after) that$/.test(s)) {
    intent.verb = "revisit";
    intent.before = s.includes("before");
  }
  let matches = focus.matches;
  if (choice) {
    const index = { first: 0, second: 1, third: 2, fourth: 3, last: matches.length - 1,
      oldest: matches.length - 1, earlier: matches.length - 1, newer: 0, latest: 0, "most recent": 0 }[choice] ?? Number(choice) - 1;
    matches = matches.slice(index, index + 1);
  }
  if (withName) matches = matches.filter((m) => ("year " + m.year + " " + m.place + " " + m.detail).toLowerCase().includes(withName));
  return { request: intent, matches };
}

// The narrator may describe an intention, never supply a revision, command
// line or confirmation. Even a cross-path read needs the player's consent.
const suggestions = {
  newPath: ["fork", "start a new timeline"],
  resumePath: ["switch", "resume the timeline"],
  comparePath: ["compare", "compare with the timeline"],
  carryLetter: ["echo", "look for the latest letter on"],
  setPace: ["pace", "reset the clock to"],
  catchUp: ["catchup", "check elapsed time"],
  playerName: ["name", "change my name to"],
};
export const controlIntents = ["inspect", "recall", "revisit", "revisitBefore", ...Object.keys(suggestions)];

export function proposedControl(id, arg) {
  if (!controlIntents.includes(id)) return;
  if (id === "inspect") {
    if (!Object.hasOwn(views, arg) || arg === "exit") throw new Error("Unexpected view");
    return { verb: arg };
  }
  if (Object.hasOwn(suggestions, id)) {
    const [verb, phrase] = suggestions[id];
    if (verb === "catchup") arg = "";
    if (/[/\r\n]/.test(arg)) throw new Error("Unexpected timeline request");
    return { verb, arg, confirm: [phrase, arg].filter(Boolean).join(" ") };
  }
  return { verb: id === "recall" ? id : "revisit", arg, before: id === "revisitBefore", translated: true };
}
