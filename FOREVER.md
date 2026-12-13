# The Forever World

*The first brass letter comes away from the sign. Mira turns it over in her hand. “It’s a B,” she says. “If I sell it, we'll live in Ellwick.”*

This is an open-ended text RPG. You start as Rowan, age 20, in the river town of Bellwick. You can choose your name, leave town immediately, stay and work, or spend your life changing what happens here. There is no final quest. A change of character keeps the world and its history.

## Start or resume

Use Node.js 24 or later. No package installation is needed.

```sh
node cli.js forever --offline
```

Run the same command to resume the main timeline. To return to a fork called `heirs`, add `--branch heirs`. For a new independent world, pass another file such as `--db .dao/islands.sqlite`. Use `--db :memory:` for a session that disappears on exit. The aliases `npm run forever` and `node cli.js rpg forever` also start the game.

With `OPENAI_API_KEY` in your environment, omit `--offline` for free-form dialogue and intent recognition. With no key, Dao automatically uses the local English parser. All mechanics work offline. Use `/do` before any supported English action to bypass the narrator, for example `/do help Mira`.

## A first trip through time

Start a fresh offline world. Enter each line at the prompt. A question beginning with “What if” previews a move. An actual risky move asks for a separate confirmation.

```text
/name Jun
What if I build a library?
/why
help Mira
build a library
yes
write a letter: If the river still freezes, skate one lap for me.
yes
/fork heirs
advance 200 years
yes
/lives
/letters
/archive library
/compare main
/switch main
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
| `buy ink`, `sell ink` | Buy a town's specialty for two copper. Nonlocal goods fetch higher prices. Check `/market` before selling. |
| `promise Mira`, `deliver` | Accept a time-limited delivery, buy the requested good at its source, travel back and deliver. The first successful trip links the towns and improves both harvests. |
| `teach an apprentice named Ari` | Give someone a chance to carry your craft and learning into the next life. |
| `retire as an apprentice`, `retire as a descendant`, `retire as a stranger` | Choose a new life immediately. Family and apprentices inherit cargo, timber and part of the purse. A stranger starts with fresh supplies and no inherited trust. |
| `write a letter: Keep the lamps lit.` | Leave up to 500 characters in the local world's public record. Only players with access to the save can read it locally. |

For a delivery on a fresh world, try `/board`, `promise Mira`, `yes`, `south`, `buy salt`, `north`, `deliver`. Try a fork just after accepting and spend two years elsewhere. Compare what Mira remembers on each path.

## What happens while you live

Four seasons make a year. Most moves take one season. Conversation, inspecting the world, naming a character and previewing moves cost no time. Each spring, every visited settlement updates its harvest, population and council projects. Every fifth year residents vote on whether to fund schools, granaries or trade. New people take over the three council seats as their predecessors retire. Unvisited settlements enter the simulation on discovery.

The engine uses [Dao’s decision math](src/policy.js) to weigh cost, reversibility, blast radius and the value of waiting. Use `/why` for the proposed or most recently completed action. When several springs pass, the report includes the last spring's decisions in the current town. Residents can act, seek advice or save up. Your own score is advice. You decide whether to proceed.

Type `yes` or `no` at a confirmation. A different move, switching timelines or leaving the game cancels the prompt. A stale confirmation cannot apply after another session changes the branch.

At 80 your apprentice takes over, or a descendant if you have no apprentice. The new character is 19. You can keep playing or jump multiple generations with `advance 100 years`. A single jump covers up to 250 years. Repeat as often as you like.

### Time between visits

By default the world advances only when you play. Set `/pace living` to accrue one extra season per real day, `/pace fast` for one per 15 minutes, or `/pace real` for one per quarter of a 365.25-day year. Check `/pace` and type `/catchup` to preview the elapsed time. Confirm to simulate it locally, up to 1,000 seasons per batch. Resetting the pace discards unused time. Use `/pace paused` to turn this off. No background process or API calls are needed for the clock.

## The archive and timelines

| Command | Effect |
| --- | --- |
| `/look`, `/status`, `/map` | Inspect the scene, character, possessions, local landmarks and visited towns. |
| `/people`, `/board`, `/market` | Read ambitions, memories, relationships, delivery requests and prices. |
| `/archive WORDS`, `/letters`, `/lives` | Search events, read letters or trace past lives. Each lists the newest ten matches in this timeline's ancestry. Omit the search phrase to browse. |
| `/history` | List the last 20 revisions with their distance from now. Revisions include conversations and clock settings. |
| `/fork NAME`, `/rewind N NAME` | Create and enter a new branch from now or N revisions ago. The original remains intact. |
| `/branches`, `/switch NAME`, `/compare NAME` | List timelines, enter one or compare its state with yours. |
| `/echo NAME` | Carry a copy of the named timeline's latest letter into your life. It costs three copper and a season. Only the words cross. You can do this once per life. |
| `/actions`, `/help`, `/exit` | List actions, show shortcuts or leave. Completed turns save automatically. |

## Persistence and privacy

The default SQLite file is `.dao/forever.sqlite`. It is separate from the notebook and the twelve-bell adventure. Each revision holds a world snapshot, recent context and the current event. Historical searches follow parent revisions. A fork inherits the past, and subsequent turns belong to their own branches. Full snapshots take more disk space as you explore. Long jumps cost more computation with more visited towns.

Saves contain plaintext prompts, letters, narration and decisions. Keep them in a trusted location. In OpenAI mode, ordinary messages may incur API charges. Dao sends the current input, local scene and facts, up to five recent exchanges and up to four relevant archive entries to the Responses API with `store: false`. Letters, including an imported echo, can appear in those facts. The model can propose a listed action and narrate. The local engine owns the clock, resources, confirmations and timeline controls. Use `/status` if improvised prose disagrees with the simulation.

## Embed the game

```js
import { ForeverGame } from "./src/forever/game.js";

const game = new ForeverGame({ path: ":memory:", offline: true });
try {
  console.log(game.resume());
  console.log(await game.send("What if I build a library?"));
  console.log(await game.send("/why"));
} finally {
  game.close();
}
```

Run `node --test test/forever.test.js` for the open-ended game or `node --test` for the full suite.
