---
name: ticket
description: Turn anything, from a rough idea to a bug, into the best way to build it and 1 to N executable tickets, after one approval gate. Use for a new idea, a brainstorm, a feature, a bug, a chore or a list of problems. It researches, writes no code, and the driver builds the tickets. /ticket --auto is the run of the driver that files one finding, and /ticket --auto --parked is the run that re-plans parked items. Both have no gate.
argument-hint: "<a bug, an idea, a chore, a feature, or a list of problems> | --auto <finding> | --auto --parked"
effort: high
---

# /ticket: anything in, 1 to N tickets out

Anything goes in, from a rough idea to an exact bug. One to N tickets come out. The tickets are the spec: no other spec file exists. There is one approval gate: show the best way, the split, the reason for each split, and each body. Create the tickets after the owner says yes.

## Before the split: find the best way

Do this for every ticket, of every type. A bug is included. Run `/g-best-implementation` in its default mode on the request. Run its sections 1 to 9, and stop after the presentation of section 9. Never run its section 10: this skill writes no code. The method, the research budget and the stop rule live in that skill, in one file. This skill holds no copy of them.

If the skill `g-best-implementation` is not available, end with one line that names it, and file nothing.

Map its output to the ticket:

- Each precedent becomes a `Precedent:` line.
- The acceptance number becomes the `Measure:` line.
- Each rejected candidate becomes a `Rejected:` line.
- The search and the hits of its section 7 become `## Every place`. Its guard is a line of Technical details.
- Its sources, links and versions go to Technical details of each ticket, so the worker builds on them and not on memory.

At the gate, show the presentation of its section 9 (the problem, what was read, the precedents with links, the recommendation, the acceptance number, the rejected candidates, the cost, every place and the guard, and what would make it wrong), then the split, the reason for each split and each body.

The proven-best rule has four points. Every skill, order and rule file states them in the same words:

- Ask the question "which real product already solved this, and with what?" and write the links.
- The candidate set holds the precedent's approach and the ready tool.
- The number on the real target decides. "Defer until a profile shows a cost" is not allowed.
- An objection counts only with a precedent link or a measured number. Without one, it falls, and the loop ends.

Ask the owner only what reading cannot answer: product, copy, pricing, brand or a real toss-up. Ask it with a recommendation, at the gate.

An owner order gets a ticket in the session in which it arrives.

This skill writes no code, no branch and no worktree.

## The ticket is the order

A headless worker receives the ticket as its order. The worker cannot read this session. Write the ticket so that it stands alone:

- Quote the owner's words with their dates, and write each override he gave into the body.
- Deliver his whole scope: list every item of his order and map each item to a ticket or a part. An item with no ticket is lost.
- Name the exact files, rules, numbers, commands and checks.
- Write plain English with short sentences. Use no dash as punctuation.

## Body sections

1. Problem and why
2. Scope
3. Out of scope
4. Expected behaviour
5. Technical details
6. Affected files
7. Acceptance criteria
8. Test scenarios
9. Rollout or Events, where risk or measurement exists
10. `## Best approach`, in every ticket
11. `## Every place`, in every ticket

`## Best approach` holds these lines:

- One or more `Precedent: <product>: <what it uses for this problem>: https://<primary source>` lines. When no product exists, write `Precedent: none: <the searches that found no product>`.
- One `Measure: <what is measured>, <target value>, <where, on the real target>` line, or `Measure: none: <reason>`.
- One `Cost: <unit of work>: <calls or renders per hour at today's size> and <at ten times that size>: <the limit it must stay under>` line, for a ticket that adds repeated or high-volume work: a loop, poll, tick, schedule, interval, subscription, render path, or a query or model call for each item. `checkTicket` refuses such a ticket with no `Cost:` line, and refuses `Measure: none` for it. The `Measure:` line names the real target and the measured number. Precedent: GitHub tells each GraphQL client its query cost and its budget: https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api
- One `Rejected: <candidate>: <the precedent, the source or the number that rejected it>` line for each losing candidate.

`## Every place` holds the search command that finds the same pattern in every repository, then one list item for each hit with its path. Each hit is in scope, or it has a written reason.

The last pull request of a ticket whose `Measure:` is not `none` carries a `Measured: <value> on <where>` line.

A `Bug` ticket carries a `Class: <name>` line and a `## Permanent fix` section. The section names the code that holds the class (a path under `eslint-rules/`, a primitive file or a test file), or reads `none: <reason>`. A repeat of a class names the code of the earlier ticket.

For a defect, run a red-capable command at least once before the ticket exists, and put it first in Test scenarios. For other work, write no red case that does not exist.

## Labels

- Exactly one of `repo:ui`, `repo:api` or `repo:landing`.
- Exactly one type: `Bug`, `Feature` or `Improvement`.
- A ui ticket carries `parity:yes` or `parity:no`, with its reason in the body.
- `owner-work` when the owner's own Claude session must run the ticket: Chrome, the Keychain or the release tools. It never means his hands.
- `deploy-first:<environment>/<task>` on a blocker whose deployment a later ticket needs.
- `needs:owner` when a store or production check must pass first.

## Owner steps

A ticket gives the owner only the steps in the `allowed` list of `~/Developer/brain/factory/owner-steps.json`. Write every other step as the step of a robot: the worker of the driver, or the owner session through the `owner-work` label. Name who does it and what it does.

A staging eval proof of an AI ticket, such as a set of eval cases or the bulk proof, is a step of the driver and never an `owner-work` step. The last Remaining line holds it as a `proof:` item with the run and its pass bar. The driver runs it after the merge, when staging serves that commit. A proof that needs a real phone stays outside `proof:`. The suggest-setup probe stays an `owner-work` step until the proof run can sign in as the staging smoke account.

Before you write a body, a part or a comment, run `node tools/check-owner-steps.mjs --file <file>`. It exits 1 and names each step outside the list. `create-ticket.mjs` and `update-ticket.mjs` run the same check and refuse the write.

## Split, name and link

1. Search the board first: `gh issue list --repo thomasluizon/orbit-tickets --state all --search "<key words>"`. When an open ticket owns the same area, add a part or a comment to it instead of a new ticket.
2. Split by repository and by root cause, never by symptom. One root cause with three symptoms is one ticket. Two root causes behind one symptom are two tickets.
3. Title each ticket with what a person can do or see when it is done, in plain words, under 100 characters, with no ticket number and no code name. Example: "Open Orbit on Android past the launch screen every time".
4. Set every real dependency with `--blocked-by`: the api ticket that a ui ticket needs, a ticket whose change this one builds on, and the open launch ticket for work that launch does not need. Before launch, only these run: a live defect in sign-in, habits, the AI or app start, a store or launch need, and what an owner order puts first.
5. A goal that spans several tickets gets one umbrella ticket, blocked by each step ticket. Each step title ends with "(step <n> of #<umbrella>)".
6. Paired tickets name each other in Technical details.

## Size

One ticket is one repository. It ships as one or more pull requests. Each pull request is independently mergeable and holds one behaviour. Each pull request `Tracks` the ticket. The last one says `Remaining: none`. Each pull request stays under the cap of `## Parts`. Write parts for work that does not fit in one pull request.

Cross-repository work is an api ticket that blocks a ui ticket.

## Parts

Write the work of a large ticket as numbered comments. The first line of each is exactly `## Part n of m: <title>`, with no ticket number before `Part`, or the driver reads no part. Each part is one behaviour. Each part is small enough for one Sonnet order under the 45 minute ceiling. That is about 200 changed lines, and never more than 400 lines or 30 files, counted by `tools/lib/diff-size.mjs` (a whole deleted file, a pure rename, a generated file and replay-proved output count 0).

Each part names its files, its cascade edits and its checks. Add a `Paths:` line when the part can run beside other parts. Add the line `Needs: Part <n>[, Part <m>]` when the part waits for another part. The driver then starts the part only after each needed part is done. The driver refuses a part that has a `Paths:` line and states its wait only in prose. Add `Kind: find` for a read-only find part.

Each build part ships one pull request. Never write a part for a step of the owner, of his own Claude session or of a `proof:` run. The last part puts that step on its Remaining line as an `owner:`, `owner-work:` or `proof:` item.

## Commands

- Create: `node tools/create-ticket.mjs --title "<t>" --body-file <file> --label "<label>" [--label ...] [--blocked-by "#<N>"]`
- `priority:first` is the one label that puts a ticket in the launch pack. Only the owner sets it. Add no priority label to a ticket that you file.
- Add a part: `gh issue comment <N> --repo thomasluizon/orbit-tickets --body-file <file>`
- Fix a body: `gh issue edit <N> --repo thomasluizon/orbit-tickets --body-file <file>`

Copy every issue number from this run's output. Read the milestones live with `gh api 'repos/thomasluizon/orbit-tickets/milestones?state=all&per_page=100' --paginate --jq '.[].title'`. Never create a milestone named `Backlog`.

## --auto

The driver starts this run for one finding: an outside defect that a review named, a flaky check, a class of defect, a Sentry issue or a security alert. The input has a `Finding:` line, a `Title:` line, a `Labels:` line and the text of the finding. This run has no owner and no approval gate. It writes no code and sends no notification.

1. Ask nothing. Decide each open choice with your recommendation.
2. Run `/g-best-implementation` as "Before the split: find the best way" says. For its research, use the `Task` tool with the `researcher` agent only: one question per call, at most 3 calls in the run, and no other agent type. This run has no gate: after the presentation of its section 9, go on to file the tickets, and ask nothing.
3. Search the board first. When an open ticket has the same `Finding:` line, create nothing and end. An open ticket can also cover the finding under another key or with no `Finding:` line. Then add only the line `Finding: <key>` to its body, below its other `Finding:` lines or at the top. Write the full new body to a file and run `node tools/update-ticket.mjs body --ticket <N> --body-file <file> --confirm-replace`. Create nothing and end. Write no comment in place of the body edit, because the driver reads the `Finding:` line only in a ticket body.
4. Create each ticket with `node tools/create-ticket.mjs`. Put the line `Filed by: driver` and the line `Finding: <key>` in the body, each on its own line. The key is the text after `Finding:` in the input.
5. Use the title and the labels of the input, unless your research shows that others are correct. Keep each link and each id of the finding in the body.
6. Never add `design-system`, `gate` or `flag:approved`. When a step needs the owner's yes (a feature flag, a feature removal or a locked path), add `needs:owner` to the ticket. Write one comment that starts with `<!-- orbit-drive:needs-owner -->` and names that step.
7. End with one line: the number of each ticket that you created, or the number of the ticket whose body took the `Finding:` line.

## --auto --parked

The driver starts this run by itself while an open item carries `parked`. It starts a run after each new park. With no new park, it waits 24 hours after a run with exit 0. This run asks nothing and has no approval gate. Decide each open choice with your recommendation. Write no code. Send no notification. This run has no subagent tool, so run `/g-best-implementation` with its own searches only (at most 3) and start no agent.

List each open item that carries `parked`:

- Tickets: `gh issue list --repo thomasluizon/orbit-tickets --label parked --state open --json number,title`.
- Pull requests: `gh pr list --repo <repository> --label parked --state open --json number,title,body,headRefName`. Run it for `orbit-habits/orbit-ui-mobile`, `orbit-habits/orbit-api` and `orbit-habits/orbit-landing-page`.

Do these steps for each item. A pull request belongs to the ticket that its `Tracks` line names.

1. Read the item: `gh issue view <number> --repo thomasluizon/orbit-tickets --json body,comments,labels`. Read the `parked` comment, each `replan` comment and each `launch` record. The `parked` comment lists each pull request that the park closed, with its branch. The remote branches stay, so reuse their work in the new plan.
2. Read the failure history. The `log` field of a launch record names its files: `<log>.facts.json` and `<log>.log`. They are in `orbit-drive/logs`, in the directory that `git rev-parse --path-format=absolute --git-common-dir` prints. The last `result` line of a log holds the answer of the worker.
3. Find the cause and the best way. Run `/g-best-implementation` as "Before the split: find the best way" says.
4. Re-plan the item in one of these ways:
   - Write a new body: `gh issue edit <number> --repo thomasluizon/orbit-tickets --body-file <file>`. Keep the `## Owner decisions` section.
   - Post a new part set as plain comments. Make the total higher than each earlier total on the ticket. Keep each merged part and each part with a good open pull request, with its number and title.
   - Create new tickets with `node tools/create-ticket.mjs` and `--blocked-by`. Then close the old ticket: `gh issue close <number> --repo thomasluizon/orbit-tickets --comment "<the numbers of the new tickets>"`.
5. Close each open pull request of a plan that you replace. The park already closed the pull requests that its `parked` comment lists: `gh pr close <number> --repo <repository> --comment "<reason>"`. The driver builds the new plan on a new branch from `main`.
6. For a parked pull request with no open ticket, close it, add its `Tracks` line, or create the ticket that it needs.
7. Add `needs:owner` only for a step in the `allowed` list of `~/Developer/brain/factory/owner-steps.json`. Write one comment that starts with `<!-- orbit-drive:needs-owner -->`. Name that step, where the owner does it, and what it unblocks. A pull request with no open ticket gets the comment and no label.
8. Remove `parked` last, because the driver can start the new plan at once. First run `gh pr edit <number> --repo <repository> --remove-label parked` for each pull request. Then run `gh issue edit <number> --repo thomasluizon/orbit-tickets --remove-label parked`.

End with one line for each item: what changed.
