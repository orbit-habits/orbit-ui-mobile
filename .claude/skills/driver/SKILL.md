---
name: driver
description: The Orbit delivery driver in one command. /driver starts it, or, when it already runs, reports the week used and the held decisions. Product progress is /progress. /driver stop stops it. Use on /driver, start the driver, is the driver running, why is nothing happening, or stop the driver.
argument-hint: "[stop | update <full sha>]"
effort: low
---

# /driver

The driver `tools/drive.mjs` works every open ticket of the board and merges at the bar. It runs as the launchd job `com.thomas.orbit-drive` from the worktree `$HOME/orca/workspaces/orbit-ui-mobile/orbit-drive`. It runs from login until `/driver stop`. `/driver stop` also stops it from starting at the next login. `/driver` starts it again and turns login start back on.

- Log: `$HOME/Library/Logs/brain-automations/orbit-drive.log`.
- Plist: `$HOME/Library/LaunchAgents/com.thomas.orbit-drive.plist`. The brain `install.sh` installs it there. launchd loads it at every login, unless `/driver stop` disabled the service.

## /driver

0. Keep the owner's skills current, so each merged skill change reaches the next session:
   1. When `$HOME/Developer/orbit-ui-mobile` is on `main` with no local change, run `git -C $HOME/Developer/orbit-ui-mobile pull --ff-only`.
   2. A skill link in `$HOME/.claude/skills` that points into `$HOME/Developer/orbit-worktrees/` serves a skill before its pull request merges. Read the branch of the link's worktree with `git -C <link target> branch --show-current`. When `gh pr list --repo orbit-habits/orbit-ui-mobile --head <branch> --state merged --json number` returns an entry, delete the link with Node (`fs.unlinkSync`), so the repository copy serves it. Otherwise keep the link.
1. Run `launchctl enable gui/$(id -u)/com.thomas.orbit-drive`. A disabled service cannot load, so this turns login start back on.
2. Run `launchctl print gui/$(id -u)/com.thomas.orbit-drive`.
3. When it prints "Could not find service", start the driver:
   1. When the worktree is missing, run `git -C $HOME/Developer/orbit-ui-mobile fetch origin main`, then `git -C $HOME/Developer/orbit-ui-mobile worktree add --detach $HOME/orca/workspaces/orbit-ui-mobile/orbit-drive origin/main`.
   2. Run `launchctl bootstrap gui/$(id -u) $HOME/Library/LaunchAgents/com.thomas.orbit-drive.plist`.
   3. Say "The driver started." Then report as below.
4. Report the driver's own state. Product progress is `/progress`, so repeat none of it here.
   1. Read the newest `pace` line of the log.
   2. Run `node tools/drive.mjs --release-status` and report the newest release train: what it released and where it stopped.
   3. Report: the week used on each row of the pace line, and whether a row stopped at its Pace (`/over-limit` lets it go on) or runs with its pace off. Then the count of held decisions, as `/questions` step 1 lists the held tickets and pull requests. `/questions` answers them.

## /driver stop

1. Run `launchctl bootout gui/$(id -u)/com.thomas.orbit-drive`. A running worker ends its order. The next `/driver` reads its pid file.
2. Run `launchctl disable gui/$(id -u)/com.thomas.orbit-drive`. The setting persists across boots, so the driver stays stopped at the next login.
3. Run `launchctl print gui/$(id -u)/com.thomas.orbit-drive`. "Could not find service" means it stopped. Say that in one line.

## /driver update <full sha>

The driver moves to a newer driver commit of `main` by itself, at a tick with no worker running. Use this only to move it at once.

1. Run `git -C $HOME/orca/workspaces/orbit-ui-mobile/orbit-drive fetch origin main`, then `git -C $HOME/orca/workspaces/orbit-ui-mobile/orbit-drive checkout --detach <full sha>`.
2. Run `launchctl kickstart -k gui/$(id -u)/com.thomas.orbit-drive`.

## health.json

State dir: `S="$(git -C $HOME/Developer/orbit-ui-mobile rev-parse --path-format=absolute --git-common-dir)/orbit-drive"`.

Every tick, good or failed, writes `health.json` in the state directory (`$S`). A check outside the driver reads this file to find a blind or stuck driver.

The driver opens no stall issue. It writes its state to `health.json`.

| Field | Meaning |
| --- | --- |
| `writtenAt` | The time of the last write. An old value shows that no tick ended since that time. |
| `lastGoodTickAt` | The time of the last good tick. |
| `lastMergeAt` | The time of the last merge of the driver. |
| `openPulls` | The count of open pull requests in the repositories of the driver, from the read of the last good tick. |
| `oldestGreenApprovedAt` | The approval time of the oldest approved pull request that meets the bar and is not merged. It is `null` when no pull request is in that state. |
| `lastErrorClass` | The class of the first error that this tick recorded: `rate-limit`, `auth`, `network`, `server`, `timeout` or `other`. It is `null` when the tick recorded no error. |
| `rateLimitedUntil` | The time when the empty GitHub limit refills. It has a value only when `lastErrorClass` is `rate-limit` and `gh api rate_limit` shows an empty limit. Otherwise it is `null`. |
| `problems` | A list of `{ key, since, detail }`. Each `key` is stable: `blind:tickets`, `blind:<repo>`, `unmerged:<repo>#<number>` or `error:tick`. |

- All times are ISO strings. A time with no value is `null`.
- A good tick reads the tickets and each repository, and it checks each open pull request against the bar.
- The tick records these errors: a failed read, a failed plan of a pull request, an error that stops the check of a pull request, and an error that ends the tick.
- The tick does not record an action that fails after the check. A refused merge stays in `problems` as `unmerged:`.
- A failed read of the tickets or of a repository is a `blind:` problem. This includes the read before the driver reaps a worker.
- `error:tick` shows a recorded error in a tick with no failed read.
- The `since` of an `unmerged:` problem is the approval time. The `since` of each other problem is the time of the first tick that had it.
- A tick that records an error before the check ends keeps `lastGoodTickAt`, `openPulls`, `oldestGreenApprovedAt` and each `unmerged:` problem.
- A tick that a rate limit or the backoff holds reads nothing from GitHub. It keeps the last record and changes only `writtenAt`.
- A dry run writes no `health.json`. A failed write adds a `health error` line to the log, and the tick continues.

## Accounts, workers and pace

Each tick reads the `## Driver accounts` table of the vault note `2 Areas/Current setup.md`, any number of rows. Each row sets the Account, the Runner, the Home, the Workers, the Pace, the Model and the active window (From, Until) of one account. Change a cell of the table to change the worker count, the pace or the runner of an account. The next tick reads it, with no restart. The pace line and each launch record name the row by its Name cell.

The line of a row is the share of its week at the end of the current day, in days of 24 hours from the week start, times its Pace. A row runs all its Workers while its utilization is under its line, and 1 worker at or over it.

- A `claude` row runs on the profile that holds the login of its Account cell: its own Home first, else the profile of another row that holds that login. The profile row then gives its slots to it while the row has Workers. The same holds when its own Home holds the login of the main profile while the main row names another Account. A row whose Until lies before the reset of the week paces its slots to spend its quota by Until.
- The row of `~/.claude` is the main account. It always runs Claude. So do Pullfrog and the re-plan run. A judge, a gate review, the questions run, the harness review and the finding run start on the first Claude row with room, the main account first. An order on the coordinator model takes a `claude` row only.
- A row outside its window, a row with 0 Workers and a row whose login is not its Account take no worker. A table that cannot be read keeps the last good table (`accounts.json` in the state directory).
- A `gemini` row runs `agy -p` on the login of `~/.gemini`. It takes no worker until `node tools/drive.mjs --runner-check gemini` passed on the installed `agy`. The driver runs the check by itself on the next tick after each update of `agy`, on the first gemini row whose quota group has room, and again each hour while it fails.
- A Gemini order starts cold. It never resumes a session.
- A Gemini launch runs the same size hooks and the same gate hook as a Claude launch. Each hook reads the worktree, the run and the head from the `ORBIT_WORKER_*` variables of the launch.

## What the owner session does

- Writes tickets with `/ticket`.
- Runs `/questions` for the held decisions.
- Runs `/over-limit`.
- Changes the Runner, the Workers or the Pace of an account in the `## Driver accounts` table when the owner says so (section `Accounts, workers and pace`). Pace `off` runs the Workers of the row with no line and no stop, until its usage limit.
- The driver reruns each failed job once before any launch, and files a Bug ticket for a check that passes on the rerun at the same head. A job that fails at its setup, at its checkout, at a gateway timeout or at a step that requires another job gets the rerun and no ticket. A red `pullfrog-approval` alone gets no `ci-fix` launch. A `ci-fix` order also carries the findings of a Pullfrog review that no launch carried and no approval closed. A `ci-fix` launch for a check that fails on a clean merge of the base, after a green commit, does not count toward the 1 fix launch. After 1 launch of a pull request or an order, the driver starts 1 launch on `claude-opus-5-5`. Its order holds the section `## Earlier launches`, which lists the facts of each earlier launch. That cap writes no label, no comment and no notice.
- When the Opus launch fails too, the driver starts one read-only re-plan run on `claude-opus-5-5`. The run answers `Plan: fresh` or `Plan: split`. The driver closes the stuck pull request and writes a `replan` record. A `fresh` plan builds on a new `-r<n>` branch. A `split` plan posts a new part set. The new plan gets its own launches. A ticket has at most 1 re-plan. When the ladder after the re-plan fails, the driver gives the ticket the label `parked`, and writes one `parked` comment that lists each open pull request and its branch. It closes each of those pull requests and keeps its branch. It sends no notice. The driver starts no launch for a parked item. While a Pullfrog run of an open pull request of the ticket works, an ended ladder starts no re-plan run and parks nothing. A park on the reviews of a head waits the same way. A run that started 1 hour ago or more holds nothing, because the Pullfrog action stops a run after 1 hour.
- The driver asks Pullfrog for the first pass of a new pull request, which is the whole-diff pass for more than 30 files or a dependency manifest. It asks for the incremental pass at each later head, as after a fix push. The incremental pass reads only the commits since the last review. The driver posts the first request of a head in the push step, beside the CI, unless the row that holds the Pullfrog secret is stopped or a lock or the Bug red test check holds the pull request, and a failed or pending check never holds it. When the hold ends, the plan posts the request. A pull request with a fix launch, more than 30 files or a dependency manifest gets one whole-diff pass at an approved head, before the merge. After a fix order that carried a blocking review pushes, the driver owes no whole-diff pass and waits for no second Pullfrog verdict. It asks for the incremental pass once. The merge needs green CI and a passing gate review of the new head. A later review blocks only with a BLOCKING finding that no earlier review named. A clean merge of the base keeps the approval and starts no Pullfrog run.
- Workers commit and exit. The driver pushes their commits and opens each new pull request from `orbit-pull.md`, and a worker runs no `git push` and no `gh pr create`. The driver pushes nothing for a branch over the size cap (400 lines, 30 files) or with `gate red`: an oversized branch goes to the `replan` run, and a red branch counts as a failed launch.
- A build part is done when its newest merged pull request has no line `Part remaining: <text>`. With that line, the driver builds that rest in the next pull request of the part. A `Merged in #<number>` line on the part comment also marks the part done.
- While an open item carries `parked`, the driver runs the harness review (`/ticket --auto --parked`) by itself. It starts a review on the next free tick after a park that the last review with exit 0 did not see. With no such park, it waits 24 hours after that review. After any other end, it starts a review again on the next free tick. No owner run starts it.
- The driver runs the staging proof of a ticket whose every part merged and whose `Remaining:` line waits on a `proof:` item. One proof runs at a time, on the first Claude row with room, after staging serves the merge commit, and no staging release starts while it runs. A `Measured:` answer writes the pass record. A `Failed:` answer parks the ticket. A run with no result runs again after 1 hour, and the third one parks the ticket.
- Starts a release at once with `/release`. The driver itself runs the release train every 4 hours.
- Runs each `owner-work` ticket. The driver merges and retargets no pull request of such a ticket, and it still sends its review requests and fix orders. After the step of the session passes, step 6 of the run writes the record `<!-- orbit-drive:owner-work-done -->` and the line `Owner work passed for #<number of the last merged pull request>` as a ticket comment, then removes `owner-work`. When the `Measure:` line of the ticket names a real measure, the record also holds the line `Measured: <value> on <where>`, and the driver copies it into its close comment. Without that line, the driver adds `owner-work` again. The driver reads that record and asks for the step no more: it closes the ticket when only `owner-work:` items were left, and otherwise it builds or waits on the other items. Without the record, the next tick adds the label again. The driver then merges at the bar.

## Rules

- The owner session writes no code for a ticket. A worker writes it.
- Only the driver merges, at the bar. Nobody uses an admin merge.
- Each close holds the Measure bar, and the driver gives a held close to the owner session with `owner-work`.
- Never edit the worktree `$HOME/orca/workspaces/orbit-ui-mobile/orbit-drive` by hand.
- Copy every ticket number, pull request number and sha from this run's output.
