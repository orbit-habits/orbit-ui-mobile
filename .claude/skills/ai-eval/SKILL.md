---
name: ai-eval
description: Measure the Orbit AI with natural conversations on the real API and the real model, and read the result. Use before a release that changes the AI, or to check one AI fix. Not for UI tests or API fixes.
---

# The evaluation of the Orbit AI

A person who does not know the tools writes a message, as in the app. The run talks to the API of this checkout with the real model. It approves or refuses each card, reads the database before and after, and gives the whole screen to a reader (Claude). The reader knows the account, the message and what was saved, and it judges as the person would.

| Need | Command |
|---|---|
| The gate: each conversation 3 times, and 20 new conversations | `node factory/evaluate.mjs` |
| Some conversations | `node factory/evaluate.mjs --only <id>,<id>` |
| The bad ones of a run | `node factory/evaluate.mjs --failed <record>` |
| The proof that the reader is exact | `node evals/ai/golden.mjs` |
| Take the messages that failed for real people | `ORBIT_ADMIN_TOKEN=... node evals/ai/failed-turns.mjs` |

`ORBIT_UI` and `ORBIT_API` name the two checkouts. One run uses slot 9 at a time, and a second run waits.

## The rule of the gate

The gate passes when two things are true: at least 97% of the conversations are good, and no account holds a wrong change. A wrong change is one that the person did not approve, or an approved change that is not there. `LEAST_GOOD` in `evals/ai/run.mjs` holds the percent, and only the owner changes it. One conversation is bad when one of these is true:

- The reader finds one serious problem: a false fact, a missed wish, a wrong change, a claim that something is saved when it is not, or words that the person cannot use.
- The database does not hold what the person approved, or it holds a change that the person did not approve.
- The first words come after 30 seconds, an answer ends after 60 seconds, or the conversation costs more than US$ 0.03.
- The words show an ID or the code of a block.

`factory/release.mjs` refuses a production release that changes the AI until the gate passed on that code. A change outside the AI keeps the pass. Never change a limit, a `need` or the reader to make an answer pass.

## The files of `evals/ai`

- `accounts.mjs`: the invented accounts, with 60 days of history.
- `conversations.mjs`: the messages, and for each one what a good answer gives. The line `need` never asks for more than the person asked.
- `fresh.mjs`: new messages for each run, so no answer can be prepared for them. A bad one goes to `conversations.mjs`.
- `judge.mjs`: the reader. `golden.json` holds good answers and copies with one planted defect. After a change of the reader, all of them must be right.
- `failed-turns.mjs`: the messages that failed for real people. They stay in the state folder of this computer, because this repository is public.

## When an answer is bad

1. Read the record: the talk, the reason, and each tool call with its result.
2. Find the general cause: what the model could not see, a tool that hides a number or refuses a good call, or an instruction that is not clear.
3. Fix that cause in `src/Orbit.Application/Chat/Loop/` of orbit-api. Never add code or a line of instruction for one message.
4. Run the bad ones again, then the gate.

## Cost

The runs use the key of the OpenAI project "Orbit Eval", which has a monthly limit. The owner sets that limit. Each run prints its cost. Before the gate, compare the cost of the last gate with what is left in the month. The model and its effort are a decision of the owner, in the newest accepted ADR.

Use only the invented accounts of the run. Never use the account of a person, and never show the value of a key.
