# Dao

Dao is an OpenAI agent with a versioned notebook. Ask a question, propose a change, or try an idea on a branch. Each turn records the proposal, score, decision and resulting state. You can compare branches and restore earlier memory without deleting intervening history.

The model proposes a batch of local note edits. A deterministic policy evaluates the batch before it can change any notes. The agent has no shell, arbitrary file editing or external action tools.

## Try it offline

Use **Node.js 24 or later**. Dao uses built-in SQLite, Fetch and the Node test runner. There are no packages to install.

```sh
node examples/demo.js
node --test
node cli.js --help
```

The demo uses scripted responses and an in-memory database. It saves a date on `main`, forks an alternative, asks for missing information, requires approval to overwrite the date, compares both branches and restores the original state.

## Use OpenAI

Set `OPENAI_API_KEY` in your environment. The default model is [gpt-5-mini](https://developers.openai.com/api/docs/models/gpt-5-mini). Set `OPENAI_MODEL` to override it with a model supporting [Structured Outputs](https://developers.openai.com/api/docs/guides/structured-outputs) on the [Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create). Dao reads environment variables directly.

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

The default database is `.dao/state.sqlite` under the working directory. Use `--db FILE` to select a different one. Each revision holds its parent ID, notes, recent conversation and an event. A transaction checks the branch head before committing. A stale model response cannot silently replace a concurrent edit. Failed API calls and invalid proposals create no revision.

- Only `run` and `plan` contact OpenAI. Each sends the prompt, the selected snapshot's notes and up to six recent context entries with `store: false`. Avoid putting secrets in prompts or notes.
- History is **plaintext**. Deleting a note or restoring a snapshot keeps earlier versions on disk. Keep the database in a private, trusted directory. Branches share one database and provide no access control between users. The default location is Git-ignored.
- A turn can propose at most five distinct keys. Each key starts with a lowercase letter and contains up to 64 lowercase letters, digits, dots, underscores or hyphens. A value holds up to 2,000 characters. A snapshot can hold up to 64 notes and 24,000 UTF-16 code units of serialized note data.

## Embed Dao

```js
import { Dao } from "./src/dao.js";

const agent = new Dao({ path: ".dao/state.sqlite" });
try {
  const revision = await agent.run("Save Oslo as the venue.", { preview: true });
  console.log(revision.id, revision.event.decision);
} finally {
  agent.close();
}
```

The [offline demo](examples/demo.js) shows how to inject a trusted planner. It receives a copy of the prompt, notes and context and returns `{ proposal, model?, tokens? }`. Both planners pass through the same local validation and decision policy. The exported `assess(notes, proposal, preview)` function evaluates a proposal without writing state.
