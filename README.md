# Dao

Dao is a conversational OpenAI agent with a versioned notebook. Talk to it in a terminal, follow up on a previous answer, or try an idea on a separate branch. You can compare branches and restore earlier memory without deleting intervening history.

The model proposes a batch of local note edits. A deterministic policy evaluates the batch before it can change any notes. The agent has no shell, arbitrary file editing or external action tools.

## Play The Forever World

Build a library. Leave a letter in it. Come back two hundred years later as someone who has never met its founder.

```sh
node cli.js forever --offline
```

Start in Bellwick with ten copper, three lengths of timber and no required quest. Follow the roads to new settlements, earn the trust of a council member or take a delivery from the noticeboard. Every spring, residents pursue projects of their own. Buildings, trade routes and letters can outlast your character. Fork a timeline to see how a different choice plays out.

Play in conversation. Ask “Who needs help?” or “What if I build a library?” Later, try “Take me back to before I made that promise.” Dao finds the moment in your timeline and asks before starting a new path. You can still visit the original.

On Windows, double-click [Play-Forever.cmd](Play-Forever.cmd) with Node.js 24 or later installed. The launcher and `node cli.js forever` use OpenAI if you have an API key configured. The offline option above keeps play local. The default save is `.dao/forever.sqlite`.

[The Forever World player guide](FOREVER.md) covers generational play, the archive, time controls and a first trip through the centuries.

## Play The Paths Not Taken

The RPG on this branch is a separate mode. You have twelve strokes of the tide bell to find your missing father and save the Lantern Ward. The ferryman recognizes the coin around your neck. What do you tell him?

```sh
node cli.js rpg
```

With Node.js 24 or later, the whole story runs without dependencies or an API key. Set `OPENAI_API_KEY` for improvised dialogue and free-form intent recognition, or use `node cli.js rpg --offline` to force local play. The game saves to `.dao/paths.sqlite`, separate from your notebook.

Try **“What would happen if I paid?”**, **“Create a branch here. Call it The Ferryman's Secret.”**, then **“I tell him the truth.”** Use `/actions` for the available moves, `/why` for Dao's reasoning about a choice, or `/help` for timeline controls.

[Read the spoiler-free player guide](RPG.md) for saving, comparing worlds and carrying a memory across timelines. Plain `node cli.js` still opens the notebook assistant.

## Start chatting

Use **Node.js 24 or later** and set `OPENAI_API_KEY` in your environment. There are no packages to install. From the repository directory, run either `node cli.js` or `npm start`.

```text
You [main]  Save Friday for the workshop.
Dao  Got it.
     I saved workshop as "Friday".

You [main]  Move it to Tuesday.
Dao  I’d change workshop from "Friday" to "Tuesday".
     Should I go ahead? Say yes or no, or tell me what to change.

You [main]  Actually, make it Wednesday.
Dao  I’d change workshop from "Friday" to "Wednesday".
     Should I go ahead? Say yes or no, or tell me what to change.

You [main]  Yes, please.
Dao  I changed workshop from "Friday" to "Wednesday".
```

This is an illustrative conversation. The model's words and risk estimates can vary. Dao shows the actual edits, checks the policy locally and confirms writes only after they commit.

- **Keep talking.** A clarification asks for information. An approval prompt shows the exact proposed edits. Answering a clarification with “yes” gives the model information without approving a write.
- **Approve or decline.** Say “yes”, “go ahead”, “no” or “cancel” in English after seeing a proposal. Dao checks the original branch and revision locally. A decline is recorded in history and leaves your notes unchanged. A reply like “yes, but make it Wednesday” requests a fresh review.
- **Resume later.** Restart in the same directory on the same branch. The notebook and recent context persist. Dao shows any pending review or outstanding question again.
- **Control automatic edits.** By default, low-risk additions can be saved automatically. Start with `node cli.js chat --preview` to review every edit. Choose a starting branch with `--branch NAME`.

| Chat shortcut | What it does |
| --- | --- |
| `/why` | Explain the most recent decision and show the cost, reversibility, blast radius and value of waiting. |
| `/review` | See the pending edit again. |
| `/notes` | Read the current notebook. |
| `/fork NAME` | Start a branch from the current conversation and switch to it. |
| `/switch NAME` | Resume another branch. |
| `/branches` | List branches and mark the active one. |
| `/help`, `/exit` | Show shortcuts or leave the conversation. |

## Try it offline

The demo uses scripted replies with the real decision policy and an in-memory database. It saves a date, forks an alternative, asks for information, reviews an overwrite, compares both branches and restores the original state.

```sh
node examples/demo.js
node --test
node cli.js --help
```

## JSON commands for scripts

The one-shot commands use the same state and policy as chat. They print JSON so programs can inspect the full decision.

```sh
node cli.js run "Remember that the workshop is on Friday under the key workshop."
node cli.js fork alternate
node cli.js plan "Move the workshop to Tuesday." --branch alternate
```

Inspect the JSON result, especially `outcome`, `reason`, `diff` and `scores`. The message describes the model's proposal. The outcome tells you what actually happened.

| Outcome | What happens next |
| --- | --- |
| `act` | Dao applied the entire batch to this branch. |
| `answer` | Read the reply. No notes changed. |
| `wait` | Answer the question in a new `run` or `plan` on the same branch. Dao will evaluate a fresh proposal. |
| `review` | Inspect the exact edits. To accept, use the full revision ID with `approve`. Another turn supersedes the pending review. |
| `decline` | The proposed action has no positive net value. Revise the request to try again. |

If the preview returned `review`, substitute its ID for `REVIEW_ID` below. Approval is valid once, only at that exact head on the originating branch. It rechecks the stored proposal locally without a second model call.

```sh
node cli.js approve REVIEW_ID --branch alternate
node cli.js branches
node cli.js diff MAIN_ID ALTERNATE_ID
node cli.js merge alternate
node cli.js log
node cli.js show REVISION_ID
node cli.js restore REVISION_ID
```

- `branches` gives the current head IDs. `diff` compares notes across any two revisions.
- `fork NAME [ID]` starts from the selected head or one of its ancestors. `--branch NAME` selects the working branch for each command. The default is `main`.
- `merge SOURCE` fast-forwards the selected branch only when its head is in the source history. If both sides advanced independently, inspect the diff and choose the changes to request on the destination.
- `restore ID` adds a new revision with an ancestor's notes and conversation context. Older revisions remain readable. Restoring a pending review does not revive approval rights.
- `show` displays the selected head. The revision's `branch` field identifies where it was created, even when several branches point to it.

## How the decision works

Estimates are integers from 0 to 100. Benefit, cost, information gain and delay cost share a utility scale. Reversibility runs from permanent (0) to fully undoable (100). Blast radius measures the scope of harm if the action is wrong. Information chance is a percentage, and information gain is the additional value if the user can supply useful details next turn.

```text
now         = benefit - cost - 0.4 × (100 - reversibility) - 0.4 × blastRadius
information = infoChance × infoGain / 100
wait        = now + information - delayCost
```

For example, benefit 60, cost 5, full reversibility and radius 10 give **51** for acting now. An 80% chance of gaining 25 points of information at a delay cost of 3 gives **68** for waiting. Dao asks the model's specific question and leaves the notes alone. Raising the delay cost to 20 removes the advantage of waiting.

1. Validate the proposal and discard edits that change nothing. A reply with no edits can answer or ask for clarification.
2. Set a radius floor of 10 per changed key. Cap reversibility at 90 for overwrites and 80 for deletions.
3. Wait if waiting beats both acting now and doing nothing (zero). Otherwise decline if acting scores zero or less.
4. Require review for any overwrite or deletion, cost above 25, reversibility below 75, radius above 25, or a `plan` request. Other positive actions apply automatically.

These weights and thresholds are design choices in [the policy](src/policy.js). Scores depend on model estimates and are not calibrated forecasts. Use `plan` when you want to review every edit. The cost score measures the proposed action in utility points. The API request itself can incur charges even when Dao waits or declines. Each completed turn records token counts when supplied by OpenAI.

## Storage and privacy

The default model is [gpt-5-mini](https://developers.openai.com/api/docs/models/gpt-5-mini). Set `OPENAI_MODEL` to override it with a model supporting [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) on the [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create). Dao reads environment variables directly.

The default database is `.dao/state.sqlite` under the working directory. Use `--db FILE` to select a different one. Each revision holds its parent ID, notes, recent conversation and an event. A transaction checks the branch head before committing. A stale model response cannot silently replace a concurrent edit. Failed API calls and invalid proposals create no revision.

- Ordinary chat messages, `run` and `plan` send the prompt, the selected snapshot's notes and up to six recent context entries to OpenAI with `store: false`. These entries may include earlier drafts. Shortcuts and direct approval or rejection of a displayed proposal run locally. Avoid putting secrets in prompts or notes.
- History is **plaintext**. Deleting a note or restoring a snapshot keeps earlier versions on disk. Keep the database in a private, trusted directory. Branches share one database and provide no access control between users. The default location is Git-ignored.
- A turn can propose at most five distinct keys. Each key starts with a lowercase letter and contains up to 64 lowercase letters, digits, dots, underscores or hyphens. A value holds up to 2,000 characters. A snapshot can hold up to 64 notes and 24,000 UTF-16 code units of serialized note data.

## Embed Dao

```js
import { Dao } from "./src/dao.js";

const agent = new Dao({ path: ".dao/state.sqlite" });
try {
  const chat = agent.chat({ branch: "main", preview: true });
  console.log(chat.resume());
  console.log(await chat.send("What are some good venues in Oslo?"));
  console.log(await chat.send("Which of those is best for a small group?"));
} finally {
  agent.close();
}
```

Create one chat per conversation. Display the result of `resume()` on entry and await each `send(text)` before the next. To handle structured revisions directly, use `agent.run(prompt, options)`, `agent.approve(id, branch)` and `agent.reject(id, branch)`.

The [offline demo](examples/demo.js) shows how to inject a trusted planner. It receives a copy of the prompt, notes and context and returns `{ proposal, model?, tokens? }`. Both planners pass through the same local validation and decision policy. The exported `assess(notes, proposal, preview)` function evaluates a proposal without writing state.
