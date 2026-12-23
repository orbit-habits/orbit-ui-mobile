# Factory

The factory delivers the open tickets of `orbit-habits/orbit-tickets`. One agent owns one ticket from start to end, on Claude or on Codex.

1. `run.mjs` takes the most urgent ticket and makes a clean copy of the three repositories.
2. The agent gets its own app, API, database and phones (`app.mjs`). The local API has no AI key, so `fake-model.mjs` answers in its place and knows two chat requests, "Change <habit> to <weekdays> with the description <text>", or "Rename <habit> to <title>", which gives an update_habit preview, and a habit phrase read for "Musculacao", which proposes fixed weekdays and 07:30; a message that holds "Plan my week" fails the turn as a provider that is down, and any other message gets a short text answer. With `ORBIT_AI_KEY` set, the API talks to the real provider, and the API of `evaluate.mjs` always does. `fake-sentry.mjs` takes the Sentry envelopes of the local web app and phones, so a flow can read what an app sends. The agent sees the problem in the app, writes a flow that fails, builds the change and makes the flow pass (`worker.md`).
3. `proof.mjs` runs each flow on the old code, where it must fail, and on the new code, where it must pass.
4. A second agent reads a change to sign-in, money, the database or an old test (`review.md`).
5. The factory opens the pull request. CI runs `check.mjs` in parts on separate machines: the types, the lint and the tests that the change reaches. GitHub merges the pull request when `CI` is green, and a red CI goes back to the agent.

A red step goes back to the agent. When the proof or the review still refuses a finished change, a stronger model goes on in the same files. Any other failed attempt throws the work away, and the stronger model starts clean. The factory asks nobody. An agent takes the option that it recommends, and it writes the choice in the ticket. After two failed attempts, or when a ticket needs a password, a code or a payment, the ticket gets `needs:owner` with the reason. To start it again, answer in a comment and remove the label.

Staging gets one release a day (`versionHours` in `config.json`), after an agent used the whole app. That pass takes longer than one agent run of 240 minutes, so a run that its time stops goes on in the same session, up to three runs. Production gets one release each night, between 22:00 and 06:00 America/Sao_Paulo, and it takes what staging serves. The factory tries it once each night, and a stopped release is tried again the next night. A red smoke test on production becomes a ticket with `priority:first`. A critical bug goes out at any hour with `node factory/release.mjs production --critical "<reason>"`. The rules are in `.claude/skills/release/SKILL.md`.

Once each day `daily-cases.mjs` reads the failed AI turns of production with `evals/astra/failed-turns.mjs` on a clean `main`, and opens the new cases of `evals/astra/core/human-phrasings.yaml` as the pull request of the branch `chore/failed-turn-cases`, or updates the open one. A day with no new failed turn opens nothing. The cases are must-pass, so the owner merges the pull request after reading the turns. The admin session is a refresh token of an admin of production: the owner gives the first one in the AWS parameter `/orbit/production/factory/AdminRefreshToken`, and the factory keeps each next one in `state/admin-session.json`. A run with no access or with an API error writes one line to `factory.log` and stops nothing else.

Each hour `intake.mjs` reads what people sent to Orbit: the new mail of contact@useorbit.org (`tools/orbit-mail.mjs`, with the Gmail grant in the Keychain service `org.useorbit.auto-work.gmail`) and the new Google Play and App Store reviews of `org.useorbit.app`, which the workflow `orbit-play-reviews.yml` reads with the store keys of GitHub. A Claude model with no tools classifies each item with `intake.md`. A bug becomes one Bug ticket, or a report on the open ticket that already holds it. Every other item from a person gets a reply draft: a Gmail draft for a mail, and for each draft one ticket with the label `reply-draft`, which the factory never takes. The factory never sends a mail or posts a store reply: the owner reads each draft, sends it and closes its ticket. `state/intake.json` keeps only ids and times. A missing access writes one line to `factory.log` each hour and stops nothing else.

A lost network or a restart loses no work: the factory waits, and each agent goes on in its own session. After `main` gets a change to a module that the factory loads (`run.mjs` and its imports), the factory stops at the first moment with no proof and no staging release, or after one hour, and launchd starts it again on the new code. It takes each other change to `factory/` with no restart. The accounts and models stay the ones in `config.json`.

| Need | Command |
|---|---|
| Deliver all tickets | `node factory/run.mjs` |
| Deliver some tickets | `node factory/run.mjs --only 12,34` |
| See what runs now | `node factory/run.mjs --status` |
| Evaluate the Orbit AI with real model calls (`ai-eval` skill). One run at a time: a second run waits for the first. An agent runs only the situations of its ticket. | `node factory/evaluate.mjs change-plan` |

`config.json` holds the number of places, the accounts and the models. One place with its app and phones takes about 12 GB of memory, so the number of places leaves at least half of the memory of the Mac free. The running factory reads it again for each agent. `agent.mjs` is the only file that starts a model. The first account with room takes the work, so the order of the accounts is the order of their use. An account or an engine lists one model for each attempt, and the second model also reviews. An account with one model takes only first attempts.

The engine `agy` is the Antigravity CLI with the login of `~/.gemini`. That login has one quota for the Gemini models and one for the Claude models, so each quota is an account here. The factory uses no Codex account until the owner moves it there. To move to Codex, replace the accounts in `config.json` with `{ "name": "codex", "engine": "codex", "home": "~/.codex", "agents": 6 }`.

An account with `dayLine` spends at most one seventh of its week for each day that began, and then it rests until the next day. Its work goes on with another account. `chat` names the file where the chats of the owner write the use of the same account. Every account whose saved week in `state/weeks.json` is full rests until the reset of that week, also after a restart.

The files of each run are in `~/Developer/orbit-factory`: `runs/` (the copies), `logs/` (each agent), `apps/` (the phone builds) and `state/`.
