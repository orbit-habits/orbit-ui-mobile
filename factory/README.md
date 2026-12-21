# Factory

The factory delivers the open tickets of `thomasluizon/orbit-tickets`. One agent owns one ticket from start to end, on Claude or on Codex.

1. `run.mjs` takes the most urgent ticket and makes a clean copy of the three repositories.
2. The agent gets its own app, API, database and phones (`app.mjs`). It sees the problem in the app, writes a flow that fails, builds the change and makes the flow pass (`worker.md`).
3. `check.mjs` runs the types, the lint and the tests that the change reaches. Two checks run at a time on the computer, and the others wait. `proof.mjs` runs each flow on the old code, where it must fail, and on the new code, where it must pass.
4. A second agent reads a change to sign-in, money, the database or an old test (`review.md`).
5. The factory opens the pull request. GitHub merges it when `CI` is green.

A red step goes back to the agent. When the check, the proof or the review still refuses a finished change, a stronger model goes on in the same files. Any other failed attempt throws the work away, and the stronger model starts clean. After two failed attempts the ticket gets `needs:owner` with the reason, and the Mac shows a notice. To start it again, answer in a comment and remove the label.

A lost network or a restart loses no work: the factory waits, and each agent goes on in its own session. After `main` gets a change to `factory/`, the factory stops at the first moment with no local check or proof, or after one hour, and launchd starts it again on the new code. The accounts and models stay the ones in `config.json`.

| Need | Command |
|---|---|
| Deliver all tickets | `node factory/run.mjs` |
| Deliver some tickets | `node factory/run.mjs --only 12,34` |
| See what runs now | `node factory/run.mjs --status` |
| Evaluate the Orbit AI with real model calls (`ai-eval` skill) | `node factory/evaluate.mjs change-plan` |

`config.json` holds the number of places, the accounts and the models. The running factory reads it again for each agent. `agent.mjs` is the only file that starts a model. The factory runs only on the Claude accounts until the owner moves it to Codex. To move to Codex, replace the `claude` accounts in `config.json` with `{ "name": "codex", "engine": "codex", "home": "~/.codex", "agents": 6 }`.

An account with `dayLine` spends at most one seventh of its week for each day that began, and then it rests until the next day. Its work goes on with another account. `chat` names the file where the chats of the owner write the use of the same account.

The files of each run are in `~/Developer/orbit-factory`: `runs/` (the copies), `logs/` (each agent), `apps/` (the phone builds) and `state/`.
