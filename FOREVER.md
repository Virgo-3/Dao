# The Forever World

*The first brass letter comes away from the sign. Mira turns it over in her hand. “It’s a B,” she says. “If I sell it, we'll live in Ellwick.”*

This is an open-ended text RPG. You start as Rowan, age 20, in the river town of Bellwick. You can choose your name, leave town immediately, stay and work, or spend your life changing what happens here. There is no final quest. A change of character keeps the world and its history.

## Start or resume

On Windows with Node.js 24 or later installed, double-click [Play-Forever.cmd](Play-Forever.cmd). You can play, ask questions, change timelines and leave entirely in conversation. Try “How do I play?” if you get stuck.

From any terminal with Node.js 24 or later, you can start a local game like this.

```sh
node cli.js forever --offline
```

Run the same command to resume the main timeline. To return to a fork called `heirs`, add `--branch heirs`. For a new independent world, pass another file such as `--db .dao/islands.sqlite`. Use `--db :memory:` for a session that disappears on exit. The aliases `npm run forever` and `node cli.js rpg forever` also start the game.

The launcher and `node cli.js forever` use OpenAI when `OPENAI_API_KEY` is set. Without a key, Dao recognizes common English phrases locally. All mechanics work offline, though unusual wording and free-form dialogue may need OpenAI. To keep one action local, say “Without the narrator, help Mira.” The old shortcuts still work.

## A first trip through time

Start a fresh offline world. Enter each line at the prompt. A question beginning with “What if” previews a move. An actual risky move asks for a separate confirmation.

```text
Call me Jun.
What if I build a library?
Why do you think I should wait?
I'll help Mira.
Let's build a library.
Yes, please.
Leave a letter: If the river still freezes, skate one lap for me.
Go ahead.
Preserve this moment as Heirs.
Let 200 years pass.
Yes.
Tell me about my past lives.
Read my letters.
Who built the library?
Compare this with main.
Return to the main timeline.
```

Helping Mira earns a building discount. In the future, look for Jun's name on the library and the original text of the letter. Back on `main`, the year is still 1 and Mira remembers helping you bind the books.

## Ways to live

| Try saying | What changes |
| --- | --- |
| `talk to Mira`, `help Teo` | Meet the locals. Support their ambitions to earn trust and help fund a project. |
| `work`, `gather timber` | Earn copper and craft experience or replenish building supplies. High water reduces the timber yield. |
| `build an orchard`, `build a harbor`, `build a levee` | Improve harvests, trade prices or flood protection. Libraries speed up learning. A custom place such as a tavern raises local wages. |
| `study astronomy` | Gain learning, which attracts more residents when you build. |
| `go east`, `north`, `walk south` | Discover a town on a procedurally generated grid. Return by reversing your route. Coordinates distinguish towns with similar names. |
| `buy ink`, `sell ink` | Buy a town's specialty for two copper. Nonlocal goods fetch higher prices. Ask “What’s for sale?” before selling. |
| `promise Mira`, `deliver` | Accept a time-limited delivery, buy the requested good at its source, travel back and deliver. The first successful trip links the towns and improves both harvests. |
| `teach an apprentice named Ari` | Give someone a chance to carry your craft and learning into the next life. |
| `retire as an apprentice`, `retire as a descendant`, `retire as a stranger` | Choose a new life immediately. Family and apprentices inherit cargo, timber and part of the purse. A stranger starts with fresh supplies and no inherited trust. |
| `write a letter: Keep the lamps lit.` | Leave up to 500 characters in the local world's public record. Only players with access to the save can read it locally. |

For a delivery on a fresh world, try `Who needs help?`, `promise Mira`, `yes`, `south`, `buy salt`, `north`, `deliver`. Try a fork just after accepting and spend two years elsewhere. Compare what Mira remembers on each path.

## What happens while you live

Four seasons make a year. Most moves take one season. Conversation, inspecting the world, naming a character and previewing moves cost no time. Each spring, every visited settlement updates its harvest, population and council projects. Every fifth year residents vote on whether to fund schools, granaries or trade. New people take over the three council seats as their predecessors retire. Unvisited settlements enter the simulation on discovery.

The engine uses [Dao’s decision math](src/policy.js) to weigh cost, reversibility, blast radius and the value of waiting. Ask “Why do you say that?” about a preview, a pending decision or the last move. When several springs pass, the report includes the last spring's decisions in the current town. Residents can act, seek advice or save up. Your own score is advice. You decide whether to proceed.

Reply “Go ahead” or “No, thanks” at a confirmation. A different move, switching timelines or leaving the game cancels the prompt. A stale confirmation cannot apply after another session changes the branch.

At 80 your apprentice takes over, or a descendant if you have no apprentice. The new character is 19. You can keep playing or jump multiple generations with `advance 100 years`. A single jump covers up to 250 years. Repeat as often as you like.

### Time between visits

By default the world advances only when you play. Say “Set the clock to living” to accrue one extra season per real day, “Set the clock to fast” for one per 15 minutes, or “Let time pass in real time” for one per quarter of a 365.25-day year. Ask “How long have I been away?” and “Catch up on the time I missed.” Confirm to simulate up to 1,000 seasons per batch. Changing the pace discards unused time. Say “Pause time while I’m away” to turn this off. The clock needs no background process.

## Finding a memory

You can describe a moment without knowing a date or timeline ID. For example, start in Bellwick, talk to Mira, promise her a delivery, confirm and work for a season. Then try these lines.

```text
When did I give the bookbinder my word?
Take me back to just before that.
Call it Another Chance.
Yes, please.
```

Dao searches the current timeline back to your arrival, including conversations and turns that never made the public archive. A pledge, a broken promise and a delivery are different events. A letter mentioning a pledge still counts as a letter. If a few moments fit, Dao shows up to four recent matches. Say “The second one”, “The one with Mira” or “Show me earlier ones”. You can also ask directly for “the first time I spoke to Mira” or “the last time I helped the grower”.

Revisiting a memory opens a new timeline after you confirm. “Before” goes to the start of the matched turn. Otherwise you arrive at its end. A long jump is one turn, even if the archive dates an event to a year inside it. Check the destination date in the preview. The original timeline remains available. Questions and previews cost no game time.

## Talking to Dao

| Try saying | What happens |
| --- | --- |
| “Where am I?” “How am I doing?” “Show me the map.” | See the scene, possessions, landmarks or visited towns. |
| “Who lives here?” “Who needs help?” “What’s for sale?” | Read ambitions, relationships, requests or prices. |
| “Open the archive.” “Read my letters.” “Tell me about my past lives.” | Read the latest ten public records, letters or successions. |
| “Tell me the history of this library.” “Find the letter about winter.” | Locate memories by subject. Follow up with “Take me back there.” |
| “What happened recently?” “Go back two turns.” | Review up to 20 recent turns or preview a new path from an earlier turn. |
| “Preserve this moment.” “Start a new timeline called Summer.” | Continue on a fresh timeline now. Dao picks an unused name if you leave it open. |
| “Show my timelines.” “Resume Summer.” “Compare this with main.” | List timelines, resume one or see how their worlds differ. |
| “Bring back a letter from Summer.” | Copy that timeline’s latest letter for three copper and a season, once per life. Only the words cross over. |
| “What can I do?” “How do I play?” “Save and quit.” | Explore actions, see examples or leave. Completed turns save automatically. Reopen on main and say “Resume Summer” to return to Summer. |

## Persistence and privacy

The default SQLite file is `.dao/forever.sqlite`. It is separate from the notebook and the twelve-bell adventure. Each revision holds a world snapshot, recent context and the current event. Historical searches follow parent revisions. A fork inherits the past, and subsequent turns belong to their own branches. Full snapshots take more disk space as you explore. Long jumps cost more computation with more visited towns.

Saves contain plaintext prompts, letters, narration and decisions. Keep them in a trusted location. In OpenAI mode, ordinary messages may incur API charges. Dao sends the current input, local scene and facts, up to five recent exchanges and up to four relevant memories from your current history to the Responses API with `store: false`. Letters, including an imported echo, can appear in those facts. Local memory search uses recorded actions, people, occupations, locations, years and synonyms. If a recognized search has no local match, OpenAI mode may send just the description to turn a paraphrase into search terms. The engine matches those terms against saved events. The model can propose a move or an interpretation, but cannot choose a save ID or approve a change. Check the proposed date and event before agreeing. Ask “How am I doing?” if improvised prose disagrees with the simulation.

## Embed the game

```js
import { ForeverGame } from "./src/forever/game.js";

const game = new ForeverGame({ path: ":memory:", offline: true });
try {
  console.log(game.resume());
  console.log(await game.send("What if I build a library?"));
  console.log(await game.send("Why do you think that?"));
} finally {
  game.close();
}
```

Run `node --test test/forever.test.js test/forever-conversation.test.js` for the open-ended game or `node --test` for the full suite.
