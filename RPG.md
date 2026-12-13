# The Paths Not Taken

*Seven years ago your father vanished beneath the tide bell. This morning his silver coin began to sing.*

Larkwater has five locations, four people with memories of their own, two factions and six possible endings. Your first life begins on a foggy quay with three copper pieces. You have twelve strokes of the bell to reach your father. Your choices determine what happens to the people living below the flood line.

## Play

Use Node.js 24 or newer. Run these commands from the repository directory.

```sh
node cli.js rpg
node cli.js rpg --offline
node cli.js rpg --branch another-life
```

The first command starts or resumes the `main` timeline. The second forces local play. The third opens an **existing** timeline called `another-life`. You can also start with `npm run rpg`.

With an OpenAI key in your environment, speak to the characters freely. Without a key, the local English parser recognizes common actions and short phrases. All six endings are reachable offline. If an action is unclear or the API is unavailable, type `/actions` and use `/do` with the word in the first column. For example, `/do ferry` attempts the crossing locally.

## Try a fork

Enter these lines one at a time at the game prompt. The first question weighs a choice without playing it.

```text
What if I take the ferry?
/why
/fork honest
I tell him the truth.
I take the ferry.
/status
/switch main
I pay for the boat.
/compare honest
```

In one world you have shared a secret. In the other you paid the fare. Compare what Ivo remembers, what you know and what is left in your purse. You can keep playing either life.

## Read the river

- **Time.** Each attempted in-world action costs one stroke, even if a character refuses. Invalid moves, inspection, free conversation, previews and canceled choices cost none. Rain starts at four. At eight, dangerous water changes the ferryman's decision and Sela may act on her own. At twelve you must finish your last action.
- **Condition.** Hard work consumes energy. Pushing past exhaustion costs health. Bread restores energy and some health. Its price changes with the weather and your standing in the Ward. When health reaches zero, that life ends.
- **Reputation.** Ivo remembers what you told him. Nell watches how you treat the Guild's records. Sela looks for proof that you will help her neighbors. Keeping a promise can change who will vouch for you later.
- **Consequences.** Dao uses the same [decision math](src/policy.js) as the notebook. The engine supplies the estimates from the situation. NPCs can act, wait or refuse. You can disagree with Dao’s advice for your own choices. Moves that cost health, put the records at risk, spend the last stroke or close a path ask for confirmation. Answer `yes` or `no`. A different move supersedes the prompt.

## Manage your lives

| In-game command | Effect |
| --- | --- |
| `/look`, `/map`, `/actions` | Read the scene, see routes or list possible actions here. |
| `/status` | Inspect condition, inventory, relationships, promises and known clues. |
| `/why` | Inspect the proposed or last move, including cost, reversibility, blast radius, information value and NPC decisions. |
| `/fork NAME` | Create and enter a timeline at the present moment. |
| `/branches` | List timelines with their clocks, known clues and endings. |
| `/switch NAME` | Enter an existing timeline. |
| `/compare NAME` | Show differences from this world to the named world. |
| `/history` | List revisions with the number of steps back to each. |
| `/rewind N NAME` | Start a new timeline N revisions ago. The original remains intact. |
| `/new NAME` | Begin another life on the first morning in the same save file. |
| `/remember NAME KEY` | Bring a clue known on NAME into this life. Use a clue key from `/branches`. |
| `/settle` | After an ending, choose it as home. Confirm once per save file. Return with `/switch home`. Other timelines remain available. |
| `/exit` | Leave. Every completed turn is already saved. |

Names become lowercase with hyphens for spaces. `home` is reserved. The coin can carry **one** borrowed clue in each life. It costs one health and one stroke, and requires at least two health. For instance, if the path `honest` learned `song`, try `/remember honest song` on another path. The coin cannot carry money, friendships, promises or possessions. A fork inherits everything its parent already knew, including a spent memory slot.

## Saves and the model

The default save is `.dao/paths.sqlite` in the working directory. Use `--db FILE` for another campaign or `--db :memory:` for a temporary session. The game and notebook refuse to open each other's saves. SQLite stores plaintext snapshots, player input, narration and a history of decisions. The game checks the branch head before writing, so a late result cannot replace another player's newer move. Pending confirmations expire on exit or a timeline change.

In OpenAI mode, ordinary player messages may incur API charges. Dao sends the prompt, current scene, visible state, allowed actions and up to five recent exchanges from the active timeline to the Responses API with `store: false`. The model can supply prose and select one listed intent. [Local rules](src/rpg/engine.js) determine the actual results. The status screen is authoritative if improvised prose disagrees. Timeline operations, confirmations, slash commands and offline play use no API calls. Keep private information out of the story.

## Embed a game

```js
import { Rpg } from "./src/rpg/game.js";

const game = new Rpg({ path: ":memory:", offline: true });
try {
  console.log(game.resume());
  console.log(await game.send("/fork honest"));
  console.log(await game.send("I tell Ivo the truth."));
  console.log(game.head().world);
} finally {
  game.close();
}
```

Run `node --test` for both modes or `node --test test/rpg.test.js` for game tests. The tests contain spoilers.
