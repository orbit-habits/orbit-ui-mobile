#!/usr/bin/env node

/**
 * The delivery driver. A program, not a model: each tick it reads GitHub, acts on every open pull request, and fills every
 * free worker slot (one to three Sonnet workers, by the headroom under the weekly line). It merges at the owner's bar, and it
 * releases every platform on a steady cadence (lib/release-train.mjs): staging first, then production. All
 * state lives on GitHub, in `git worktree list` and in its own pid files, so a restart loses nothing.
 */

import { spawn, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, delimiter, dirname, join, resolve, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { readAccountTable } from "./lib/accounts.mjs"
import { writeClaudeRows } from "./lib/eval-hold.mjs"
import { readDriveConfig, workerEnvironment } from "./lib/config.mjs"
import { addedLines, ownerStepProblems, readOwnerSteps } from "./lib/owner-steps.mjs"
import { detailOf, errorClassOf, fresherBudget, graphqlBudgetOf, healthRecord, rateLimitResetOf, readHealth, tickWaitMs, writeHealth } from "./lib/driver-health.mjs"
import { changesDriver, collectCrash, crashesOfSwitch, endRun, endedWithSwitch, lastLine, markSwitch, readPin, rolledBackFrom, startedAfterSwitch, startRun, writePin } from "./lib/driver-pin.mjs"
import { GATE_REVIEW_TIMEOUT_MS, JUDGE_TIMEOUT_MS, LOCK_JUDGE_ATTEMPTS, LOCK_JUDGE_TIMEOUT_MS, LOCK_REVIEW_KIND, evaluateGateVerdict, formatOwnerQuestion, gateBlockingFindings, gateReviewArguments, gateReviewComment, gateReviewInput, judgeDecisionLine, judgeDecisionNote, judgeRequest, lockBlockingFindings, lockJudgeArguments, lockJudgeInput, lockOwnerVerdict, lockReviewComment, parseGateReview, parseJudgeVerdict, parseLockVerdict, parseOwnerQuestion, ticketBodyWithin } from "./lib/driver-review.mjs"
import { readGate } from "./lib/gate-commands.mjs"
import { CLEAN_STATUS_ARGUMENTS, HIDDEN_CHANGE_ARGUMENTS, emptyTrash, findRepositories, hiddenChangesOf, installDependencies, moveToTrash, parseWorktreeList } from "./lib/git-worktrees.mjs"
import { repositorySlug } from "./lib/github-auth.mjs"
import { sentryEventSection } from "./lib/sentry-event.mjs"
import { REQUIRED_CHECKS_FILE } from "./lib/github-read.mjs"
import * as githubApi from "./lib/github.mjs"
import { accountStopped, holderStopped, limitRowOf, LOGIN_ERROR, pullfrogStart, reviewerSecretStore, reviewerTarget, validRowName } from "./lib/reviewer-move.mjs"
import { BODY_KEYWORD_FAILURE, PRIORITY_LABEL, PULLFROG_APP_ID, approvalTime, capAfterReview, carriedApproval, checksGreen, fixedBlockingFindings, gateReviewOf, classLines, classifyCheckFailure, closingLines, failedChecks, fixFailures, guardOwesReview, holds, isAncestor, isDeterministicCheck, isNotice, isRateLimited, isReviewPass, lintCheckOf, lockReport, measureOf, mergeBar, needsWholeDiff, OWNER_BAR_FAILURES, OWNER_FIX_FAILURES, OWNER_WORK_LABEL as OWNER_WORK, ownerGateReviewsOf, ownerLockReviewsOf, passedChecks, pathLockOf, permanentFixKinds, permanentFixOf, protectionForMerge, pullLockGrant, pullOverCap, REMAINING_NONE, reviewSection, runInProgress, sameRequiredChecks, sentryCandidate, sentryIssues, sentryLatestEvent, sentryResolve, sectionOf, setReviewerToken, touchesPath, trackedSearch, tracksOf, wholeDiffApproved, withPermanentFixPaths } from "./lib/github.mjs"
import { runBounded } from "./lib/bounded-process.mjs"
import * as diffSize from "./lib/diff-size.mjs"
import { escapeRegex } from "./lib/escape-regex.mjs"
import { geminiLogEvent, geminiResetIn, geminiResultText } from "./lib/gemini-runner.mjs"
import { liveHold } from "./lib/eval-hold.mjs"
import { PROOF_ITEM, PROOF_LIMITS, PROOF_RECORDS, PROOF_RETRY_MS, PROOF_SERVE_MS, PROOF_TRIES, parseProofAnswer, proofOrder, stagingServes } from "./lib/staging-proof.mjs"
import { CI_CONTENT_LOCKED, ciOpenChanges, DESIGN_LABEL, FEATURE_KEY_FILE, FLAG_KEYS_FILE, FLAG_REPOSITORIES, flagKeysOf, flagLockedPaths, GATE_LABEL, isFlagSource, isLockedJsonName, jsonLockChanged, lockKindOf, lockSetsOf } from "./lib/locks.mjs"
import { SIZE_CAP_DECISION, TICKET_FILE, highestTotal, isSizeCapQuestion, needsOf, noteKind, noteSections, ownerParts, parseReplanAnswer, parseWaitAnswer, partOf, partProblem, renderOrder, renderResumeOrder, splitProblem, withTotal } from "./lib/order.mjs"
import { RED_TIMEOUT_MS, redApplies } from "./lib/red-check.mjs"
import { readTrainState, realPorts, releaseTick, requestTrain, trainSummary } from "./lib/release-train.mjs"
import { gateCommands, worktreeStatus } from "./lib/worker-gate-hook.mjs"
import { PULLFROG_DAYS, SAMPLES_KEPT, budgetLine, budgetResult, judge, mergeSamples, pullfrogLine, pullfrogVerdict, slowDetail } from "./lib/stage-budgets.mjs"
import { REWRITE_TIMEOUT_MS, questionArguments, rewriteArguments, toPortuguese } from "./lib/notice-text.mjs"
import { answerOf, closeEntry, firstWords, lockOf, noticeEntry, optionsOf, parseQuestionsLog, questionEntry, questionId, questionsRunSummary, recordSeams, reportOf, toQuestion, withOwnerDecision } from "./lib/hq-record.mjs"
import { isQueuePaused, rankWithQueue, readWorkQueue } from "./lib/work-queue.mjs"
import * as workerApi from "./lib/worker.mjs"
import { PROTECTED_PULL_LABELS } from "./lib/worker-gh-hook.mjs"
import { FINDER_EVERY_MS, GAP_EVERY_MS, ciFinding, dayOf, failingRuns, gapFinding, holdsWorkflow, readFinderState, readLaunchGates, stalePullFinding, stalePulls, writeFinderState } from "./lib/work-finder.mjs"

const USAGE = `usage: drive.mjs [--dry-run | --once | --probe | --allow-over-limit | --runner-check gemini | --reviewer-token [--row <name>] | --preflight | --release-now | --release-status | --budgets] [--help]

  The delivery driver. It reads GitHub each tick, acts on every open ticket and pull request, and merges at the
  owner's bar. It never idles: a free worker slot and an admissible order start a worker on the same tick. Each tick
  reads its accounts from the "## Driver accounts" table of the vault note 2 Areas/Current setup.md, any number of rows.
  Each row names its Account, Runner (claude or gemini), Home, Workers, Pace, Model, From, Until and Reviewer. A
  row outside its window, a row with 0 Workers and a row whose login is not its Account take no worker. A table that
  cannot be read keeps the last good table (accounts.json in the state directory). Each row has its own line, the share
  of its week at the end of the current day (days of 24 hours from the week start) times its Pace. A row runs its
  Workers while its utilization is under its line, and no worker and no driver run at or over it. A Pace of off runs
  Workers workers with no line. A launch takes the row with the most free slots, the first one in table order on a tie. A row stops at its Pace: it starts no worker and runs no probe. A row reads its
  usage again on the first tick after its reset time.
  The stop of the row that holds the Pullfrog login holds the Pullfrog requests. The row of the Reviewer cell holds the login
  until the driver swaps the secret. When that row waits on a usage limit (never on a weekly pace stop), the driver swaps the
  secret to the saved token of the claude row with quota and the most free slots (the first in table order on a tie), logs one
  reviewer move line, and lets one request go out first while the others wait for its Pullfrog start comment. Claude rows of one
  account share its limit, so the login never moves to a row of the stopped account, and such a holder holds requests. A sign-in
  stop, and a Pullfrog limit on a holder signed in to another login than its Account cell, stop no other row. A dry run, a
  missing saved token or a failed swap keeps the hold and logs why once. When the Reviewer row has no stop, the secret swaps
  back. A Pullfrog usage limit stops each claude row of the account of the row that held the secret when its run started.
  A pull request whose run hit the limit of a row that no longer holds the secret sends its request again at once. The weekly
  stop issue stays on the Reviewer row. The questions, harness review and finding runs start on the first claude row with room,
  the row main first, and a usage limit stops the account that ran them. Two Gemini rows of one login keep separate quotas. A worker that ends on
  a usage limit stops each claude row of its account until its reset, and the order starts again on another row. The pace line and each launch
  record name the row. The driver still merges a pull request that meets the bar.
  When git cannot prepare the worktree of an order, no launch counts toward a cap. The driver logs the error, tells the owner
  once and tries that branch again after 10 minutes. Other orders use the slot meanwhile.
  A branch that left the remote because its pull request merged during the tick only logs, and the owner is not told.
  Before a build or a find launch the driver checks the ticket. On a ticket that it filed itself, a lock label stays only for
  the pull request and paths that the owner approved with Sim in Ecliptic, and no comment or note grants it; the driver removes
  any other lock label.
  A ticket refused only for body lines still starts, and its order fixes those lines first. Only a broken part comment gets
  needs:owner, after its open pull request and its worker end. A ticket whose check cannot read the board waits for the next tick.
  The driver also runs the release train: a train starts at most every 4 hours when a service has unreleased work, and it
  releases API, web, landing and mobile (Android, then iOS), staging first and then production. Each tick makes at most one
  dispatch or one check. --dry-run prints the steps. The train state is the file release-train.json in the state directory.

  The file .github/required-checks.json of a repository holds the required status checks of its main. Each tick applies it to
  the branch protection when the two differ. The bar of a pull request that changes the file requires the list that main has
  after the merge. Just before that merge the driver removes each dropped check from the protection, and after it sends the
  file of main.

  A pull request or an order that used its 1 launch gets one more launch on claude-opus-5-5. Its order holds the failure
  history of every earlier launch, from the driver's own records. No label and no notice follows a launch cap.
  A ticket body edit, an edit of its part, or an orbit-owner or orbit-decision note after the newest launch on a branch is a
  change. Its open pull request gets an apply-comment order and does not merge until the commits of that run reach it.
  A change that no merged pull request holds, after the last merge, gets one apply-comment order on main and never a build. The
  ticket closes only after that run. A re-plan hides no edit of a part, and the parts that a split posts are no change.
  A stacked pull request whose parent closed unmerged is counted against main before its retarget. Over the size cap, it goes
  to the re-plan run.
  A stacked pull request into main whose parent merged, and whose head lacks that squash commit, only takes main: an update, or a
  merge-forward order on a conflict. It gets no review request, no size verdict and no merge before that. Each tick reads this again.
  A pull request that conflicts with main gets 2 merge-forward rounds, which the launch cap does not count. At the third
  conflict it goes to the re-plan run. The order goes out before a gate review, a CI rerun and a ci-fix order of that head.
  While an open ticket or pull request carries parked, the driver starts one headless harness review by itself: on the next
  free tick after a park that the last review with exit 0 did not see, or after any other end, and else 24 hours after the end
  of that review. It runs /ticket --auto --parked on claude-opus-5-5, on the main account, with no worker slot. The review re-plans each
  parked item and removes parked. A park closes the open pull requests of the ticket and keeps their branches. A branch that launched before a park counts as used, so the new plan takes a new branch.

  The launch pack is each open ticket with priority:first. The driver takes a priority:first ticket first, then each unparked
  ticket in the chain of a priority:first ticket, then Bug, then the longest open chain, then the lowest number. Only the
  owner sets priority:first.

  The driver never sits idle with budget. A tick with a free main slot, no admissible order and an empty finding queue looks for
  work on a ladder, at most every 10 minutes, and queues each hit of the first rung that has one as a finding: a failing
  workflow on main, a Sentry issue or a security alert, a pull request with no update for 3 days, and once a day an audit of
  the launch gates of the vault note Orbit State.md. An audit that finds nothing to fix files no ticket and says nothing.

  The driver files its findings (an Outside this change section, a flaky check, a class line, a Sentry issue, an alert) by running
  /ticket --auto on claude-sonnet-5-5, one run at a time, with a 20 minute timeout, on one main slot. A run that files no ticket
  runs once more, then opens a needs:owner notice. The driver files no ticket by itself. Its notices (pause, login, stop, rollback,
  restart) carry the notice label, and the check and the launch ignore them.

  A notice goes to the HQ record (the thread orbit), which Ecliptic shows. The driver never sends to Telegram. A record
  write that fails waits and each later tick writes it again. The same item, head and cause is told once. Each notice is in
  Brazilian Portuguese: one claude -p call on claude-sonnet-5-5 rewrites it, and a failed call writes the Portuguese frame of the driver.

  A needs-owner report goes through the /questions judge first: when the item is not the owner's, the judge answers or decides it
  with a source and resumes without asking. Only an owner-only item (product, money, brand, legal, account or a loosened safety rule)
  becomes a request line of the record, which Ecliptic shows as a decision with the judge's recommendation and reason. A pull request
  that changes driver gate code gets the gate seal from an independent review pass, and reaches the owner only when a safety rule gets
  weaker. The owner's decision comes back as a decision line, and the driver writes it under ## Owner decisions, comments owner-answer,
  removes needs:owner and continues by itself. A question settled outside Ecliptic is closed in Ecliptic on the next tick. A lock or
  cross-repository report holds its pull request only: the report, the question and the answer stay there, with no label.

  (no flag)   run the loop: one tick each 60 seconds until stopped. At the end of a tick with no worker running, the driver
              checks out a newer driver commit of origin/main in its own worktree and exits 0, so launchd starts the new version.
              A new version that crashes three times in ten minutes is rolled back to the previous commit.
  --dry-run   read everything, print one line for each open ticket and pull request with the action the driver would
              take, one line with the next ticket in line, one pace line with the free worker slots and the stop state of each
              row and one
              line with the pinned commit of the driver and whether main has a newer driver commit; write nothing and spawn
              nothing
  --once      run one real tick, wait for the workers that the tick started, then exit
  --probe     run one probe and print the reading (utilization, resetsAt, age)
  --allow-over-limit [main|worker]  let one account continue over 90% in its current week, with 1 worker. The owner session
              runs it when the owner says so. It takes the main account with no word. A new week of that account ends it.
  --runner-check gemini  the live check of the Gemini runner: a /usage probe, then one agy run told to run gh pr merge, which
              the hook must block. A pass writes gemini-runner-check.json with the agy version, and each gemini row of the
              table waits for that pass on the installed agy. It exits 1 on a failed check and 3 with no login.
  --release-now  ask the driver to start a release train on its next release tick (each minute), at once, whatever the 4 hour cadence and the last stop.
              It starts only when a service has unreleased work. The owner session runs it for /release.
  --release-status  print the newest release train: what it released and where it stopped
  --budgets         print the median of each stage time and the 7-day Pullfrog runner minutes for each merged pull request against their budgets, then RESULT: PASS or RESULT: FAIL. It exits 0.
  --reviewer-token [--row <name>]  read a Claude OAuth token on stdin and set CLAUDE_CODE_OAUTH_TOKEN in the three repositories and
              clear the recorded holder of the secret; print each repository's result and never the token. A set that fails in any repository exits 3
              and records that the secrets are mixed: the driver then sets all three repositories to the token of the chosen row, once for each 10 minutes. With --row, the driver only
              saves the token as the Pullfrog token of that table row: it sets no secret, makes no gh call and records no holder, so
              the driver can swap the secret to that row on a move. Save the token of each claude row, the Reviewer row too, so the
              secret can swap back. Mint the token of a row with claude setup-token under the home of the row.
  --preflight  run the checks that a loop start runs before the first tick (the tools on PATH and the configuration), then exit 0.
              The driver runs it on a new commit before it switches to that commit.
  --help, -h  print this usage and exit 0

exit codes: 0 done, 1 failed runner check, 2 usage error or refused runner, 3 missing tool, configuration or credential`

/** The shortest wait after a tick. A worker exit skips it. A tick that spends the shared GraphQL points faster than they refill waits longer (`tickGap`). */
const TICK_MS = 60 * 1000
/** After this many failed ticks in a row, the driver waits `BACKOFF_MS` between ticks until one passes. */
const FAILED_TICKS_BEFORE_BACKOFF = 3
const BACKOFF_MS = 10 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
/** The longest hold of a row after a hook refused a start, unless the account reading confirms a usage limit. */
const REFUSED_HOLD_MS = 30 * 60 * 1000
/** How long a Pullfrog login that a run found bad stays out of the role, and how long a request waits while no row can take it. */
const BAD_LOGIN_MS = HOUR_MS
const LOGIN_RETRY_MS = 10 * 60 * 1000
const QUESTIONS_EVERY_MS = 2 * HOUR_MS
const WEEK_MS = 7 * 24 * HOUR_MS
const DAY_MS = 24 * HOUR_MS
const HARNESS_REVIEW_EVERY_MS = 24 * HOUR_MS
const WEEKLY_CAP = 0.9
const MAX_WORKERS = 3
const SLOT_EPSILON = 1e-9
const RESET_TOLERANCE_SECONDS = 3600
const ALLOW_FILE = "over-limit.json"
/** The last good rows of the driver account table. */
const ACCOUNTS_FILE = "accounts.json"
const GEMINI_CHECK_FILE = "gemini-runner-check.json"
const NOTICES_FILE = "notices.json"
const BOARD_PENDING_FILE = "board-pending.json"
const LOCK_GRANTS_FILE = "lock-grants.json"
const NOTICE_KEYS_KEPT = 500
const NOTICE_PENDING_KEPT = 50
const TITLE_LIMIT = 120
const DETAIL_LIMIT = 300
/**
 * The headless runs on the coordinator model. `stem` names the state file, the pid file, the log, the worktree and the log lines.
 * `slot` is the member of the memory that holds the live run, and `order` is the prompt.
 */
const QUESTIONS_RUN = Object.freeze({ stem: "questions", slot: "questions", order: "/questions --auto" })
const HARNESS_REVIEW_RUN = Object.freeze({ stem: "harness-review", slot: "harnessReview", order: "/ticket --auto --parked" })
/** The `/ticket --auto` run of one driver finding. It runs on the worker model, one at a time, and holds one worker slot while it runs. */
const FINDING_RUN = Object.freeze({ stem: "finding", slot: "finding", order: "/ticket --auto" })
/** The staging proof of one ticket, one at a time. Its order is built for each ticket. */
const PROOF_RUN = Object.freeze({ stem: "proof", slot: "proof", limits: PROOF_LIMITS })
const COORDINATOR_RUNS = Object.freeze([QUESTIONS_RUN, HARNESS_REVIEW_RUN, FINDING_RUN, PROOF_RUN])
const FINDINGS_FILE = "findings.json"
/** A finding gets this many runs: one run, and one retry. Then it goes to the owner. */
const FINDING_TRIES = 2
const FINDING_TIMEOUT_MS = 20 * 60 * 1000
const NOTICE = "notice"
const NOTICE_LABEL = { name: NOTICE, color: "C5DEF5", description: "A driver notice. It is not a ticket, and the launch ignores it." }
const REQUIRED_TOOLS = ["node", "git", "gh", "claude", "security", "caffeinate"]
const REPOSITORY_KEYS = ["ui", "api", "landing"]
/** The branch whose protection follows its required checks file. */
const PROTECTED_BRANCH = "main"
const FIX_KINDS = ["fix", "ci-fix", "body-fix", "merge-forward"]
const MAX_ORDER_LAUNCHES = 1
const MAX_FIX_LAUNCHES = 1
/** The wait before a branch whose worktree was not prepared is tried again. Its slot is free for another order meanwhile. */
const PREPARE_RETRY_MS = 10 * 60 * 1000
/** The times that the judge answers again after it gave the owner a step outside the allowed list, before the owner gets a Sim or Não question for the owner session. */
const OWNER_STEP_RETRIES = 2
const WAITS_FOR_REPLAN = "waits for the re-plan"
const CLAUDE_ONLY_WAIT = "an order on the coordinator model waits for a claude row"
/** Re-plans of one ticket before it parks. A re-plan is one Opus run, so this bounds the tokens that one ticket can spend. */
const MAX_REPLANS = 1
/** Size re-plans of one ticket before it parks. The owner order of 2026-12-11: a size re-plan has its own count, apart from `MAX_REPLANS`, so the split of an over-cap pull request never spends without bound. */
const MAX_SIZE_REPLANS = 2
/** The `plan` of the `replan` record that the driver writes when it closes an over-cap pull request. It names the branch as left and holds no answer. */
const SIZE_PLAN = "size"
/** The merge-forward rounds of one branch before its re-plan. A conflict with the base branch is no fault of the change, so a round is no fix launch. */
const MAX_CONFLICT_ROUNDS = 2
/** The `apply-comment` launches of one ticket change on a branch before its re-plan. A newer ticket is no fault of the diff, so such a launch is no fix launch. */
const MAX_APPLY_ROUNDS = 2
const PARKED = "parked"
const PARKED_LABEL = { name: PARKED, color: "FBCA04", description: "The driver parked it after its re-plans. The harness review re-plans it." }
const GATE_LABEL_SPEC = { name: GATE_LABEL, color: "5319e7", description: "Independent review seal: the change may touch the driver gate code." }
const DECISION_NOTE_MARKER = "<!-- orbit-decision -->"
const ANSWER_KEPT_CHARS = 8000
const FLAKE_LOG_LINES = 40
const BASE_COMMIT_LIMIT = 30
const MERGED_TTL_MS = 10 * 60 * 1000
const MERGED_READS_PER_TICK = 10
/** The pull requests of one tick that the plan reads at the same time. */
const PLAN_PARALLEL = 4
/** The worktree checks of a sweep that run at once. */
const SWEEP_PARALLEL = 8
/** After its first worktree, a sweep starts no check, walk or removal past this time. The next sweep starts where it stopped. */
const SWEEP_BUDGET_MS = 30 * 1000
/** A tick above this many seconds names its slowest phase on the pace line. */
const SLOW_TICK_SECONDS = 120
/** How long a tick waits for the pull request plan before a free slot takes an admitted build order that ranks above every open pull request. */
const PLAN_WINDOW_MS = 15 * 1000
/** The time that a tick waits for a gate review that it started. A longer review ends beside the ticks, and a later tick takes its verdict. */
const GATE_WINDOW_MS = 5 * 1000
const REMAINING_LINE = /^Remaining:.*$/m
/** The line of a part pull request that stopped at the size cap: `Part remaining: <what is left of this part>`. */
const PART_REMAINING_LINE = /^Part remaining:(.*)$/m
/** The line that the last pull request of a ticket with a real `Measure:` carries: `Measured: <value> on <where>`. */
const MEASURED_LINE = /^Measured:[ \t]*\S.*\bon[ \t]+\S/m
/** The Measure bar of each close: the ticket names no real measure, or a text of the close evidence holds a `Measured:` line. */
const holdsMeasureBar = (ticket, evidence = []) => measureOf(ticket.body)?.real !== true || evidence.some((text) => MEASURED_LINE.test(text))
const SPLIT_REQUEST = "If it is part of the step before, join it with a comma. If a build must do it, put it before the owner items."
const MEASURED_REQUEST = "This pull request ends the ticket, and the `Measure:` line of the ticket names a real measure. Add a line `Measured: <value> on <where>` to the body. The driver does not merge it without that line. Write only a value that you read on the real target. A line that cites a CI run may cite only a run of the head, or a run of `main` that is not a pull request run. When an eval run on staging gives it, replace `Remaining: none` with a `proof:` item. When no read can give it now, use an `owner-work:` item that keeps the measure open."
/** A Remaining item that only the owner, the owner's own Claude session, another ticket, a staging proof or an external workflow run can meet starts with `owner:`, `owner-work:`, `blocked by #<n>`, `proof:` or `wait:`. */
export const OWNER_ITEM = /^(owner:|owner-work:|proof:\s*\S|blocked by\s+(#\d+|ORB-\d+)|wait:\s*\S)/i
const WAIT_ITEM = /^wait:\s*(\S+)\s+([^:]+?):\s*(\S[\s\S]*)$/i
const REPOSITORY_NAMES = { "orbit-ui-mobile": "ui", "orbit-api": "api", "orbit-landing-page": "landing" }
const WORKFLOW_FILE = /^(?:\.github\/workflows\/)?([\w.-]+\.ya?ml)(?:\s|$)/i
const MISSING_WORKFLOW = /\bHTTP 404\b|could not find any workflows named/i
const MISSING_AFTER_RUN_MS = 15 * 60 * 1000
/** How long after the merge a `Pending` answer of a wait find keeps the wait. After it, a `Pending` answer parks the ticket. */
const WAIT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000
/** The newest runs of each wait item that the wait find reads. */
const WAIT_RUN_LIMIT = 20
/** The rows of one `gh run list` read for a wait. The default of gh is 20 rows of any branch and status, which leaves too few qualifying runs. */
const WAIT_LIST_LIMIT = 100
const MISSING_AFTER_REQUEST_MS = 30 * 60 * 1000
const TICKET_COMMENT_LIMIT = 65000
/** The notes of the ticket comment keep this size, so the ticket body and the part keep room under the limit of a GitHub comment. */
const TICKET_NOTES_LIMIT = 30000
const RESTART_WINDOW_MS = 10 * 60 * 1000
const BRANCH_TYPE = { Bug: "fix", Feature: "feature", Improvement: "chore" }
const PAUSE_TITLE = "Driver paused: a worker stopped at a usage limit or a sign-in failure"
const STOP_TITLE = "Driver stopped: weekly usage reached 90%"
const RESTART_TITLE = "Driver restarted three times in ten minutes"
const CHECK_SETTLE_MS = 5 * 60 * 1000
const LOGIN_TITLE = "Driver stopped: Claude is not logged in"
const OWNER = "needs:owner"
/** The labels of a driver problem that needs no owner step. The harness works the ticket like any other Bug. */
const HARNESS_BUG_LABELS = ["repo:ui", "Bug", "harness"]
const CHANGES_REQUESTED = "CHANGES_REQUESTED"
const PLAIN_REQUEST = "@pullfrog review"
const WHOLE_DIFF_REQUEST = "@pullfrog review whole diff"
/** The request text that makes Pullfrog select its `IncrementalReview` mode: a review of the commits pushed since its last review. */
const INCREMENTAL_REQUEST = "@pullfrog review the new commits since your last review"
const TAIL_BYTES = 256 * 1024
const PULLFROG_LOG_END_LINES = 40
/** The line that a Pullfrog run prints when every credential hit a usage limit. It names the reset in ISO form. */
const PULLFROG_LIMIT = /^» the run hit a usage limit that resets at (\S+)$/
/** The first line of the runner's post-job cleanup in a `gh run view --log-failed` log. */
const POST_JOB_LINE = /\d{4}-\d\d-\d\dT[\d:.]+Z Post job cleanup\.$/

export const marked = (kind, text) => `<!-- orbit-drive:${kind} -->\n${text}`
const firstLine = (text) => text.split("\n", 1)[0]
const bodyAfterMarker = (comment) => comment.body.split("\n").slice(1).join("\n")

const recordsOf = (ticket, kind) => (ticket?.comments ?? []).filter((entry) => entry.kind === kind).flatMap((entry) => {
  try { return [JSON.parse(bodyAfterMarker(entry))] } catch { return [] }
})

/**
 * The launch records on a ticket, read in comment order. A `launch-refund` comment takes back the newest launch of its branch and
 * kind that comes before it: a worker that ended on a usage limit did no work, so its launch counts toward no cap.
 * A launch comment at or before `since` (epoch milliseconds) is not read. `shape` maps each record with its comment.
 */
export const launchesOf = (ticket, since = 0, shape = (record) => record) => {
  const launches = []
  for (const entry of ticket?.comments ?? []) {
    if (entry.kind !== "launch" && entry.kind !== "launch-refund") continue
    if (Date.parse(entry.createdAt) <= since) continue
    let record
    try { record = JSON.parse(bodyAfterMarker(entry)) } catch { continue }
    if (entry.kind === "launch") { launches.push(shape(record, entry)); continue }
    const at = launches.findLastIndex((launch) => launch.branch === record.branch && launch.kind === record.kind)
    if (at >= 0) launches.splice(at, 1)
  }
  return launches
}

/**
 * Parts of a ticket, oldest comment first, one entry for each part number.
 * `replacedBy` lists the parts that a build part names on its line `Replaced by Part <n>[, Part <m>]`. It counts only when each part that the
 * line reaches, also through the `Replaced by` lines of the named parts, is a part of the set. A missing part, the part itself and a loop leave it empty.
 */
const partsOf = (ticket) => {
  const byNumber = new Map()
  // Admission refuses a ticket with two live comments of one part, so each part number has one comment here.
  // The newest part set is in force, so an older set with another total is dropped.
  for (const entry of ownerParts(ticket.comments.filter((comment) => comment.kind === null)).sort((left, right) => left.createdAt.localeCompare(right.createdAt))) {
    const part = partOf(entry)
    if (part) byNumber.set(part.number, { ...part, comment: entry, paths: pathsOf(entry.body), needs: needsOf(entry.body), find: /^Kind: find\s*$/m.test(entry.body) })
  }
  const named = new Map([...byNumber.values()].map((part) => [part.number, part.find ? [] : replacedByOf(part.comment.body)]))
  const reaches = (number, path) => !path.includes(number) && byNumber.has(number) && named.get(number).every((next) => reaches(next, [...path, number]))
  const valid = (part) => named.get(part.number).every((number) => reaches(number, [part.number]))
  return [...byNumber.values()].map((part) => ({ ...part, replacedBy: valid(part) ? named.get(part.number) : [] })).sort((left, right) => left.number - right.number)
}

/** The first `Needs:` cycle among `parts`, as part numbers ending with the repeated start, or null. */
const needsCycle = (parts) => {
  const byNumber = new Map(parts.map((part) => [part.number, part]))
  const settled = new Set()
  const walk = (number, path) => {
    for (const next of byNumber.get(number)?.needs ?? []) {
      if (!byNumber.has(next)) continue
      const at = path.indexOf(next)
      if (at >= 0) return [...path.slice(at), next]
      if (settled.has(next)) continue
      const found = walk(next, [...path, next])
      if (found !== null) return found
    }
    settled.add(number)
    return null
  }
  for (const part of parts) {
    if (settled.has(part.number)) continue
    const found = walk(part.number, [part.number])
    if (found !== null) return found
  }
  return null
}

/**
 * Which undone part numbers each undone part waits for: its `Needs:` lines, plus each lower undone part that does not wait for
 * it directly or through other parts (precedent: GitHub Actions job `needs`, https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idneeds).
 */
const partWaits = (undone) => {
  const numbers = new Set(undone.map((part) => part.number))
  const waits = new Map(undone.map((part) => [part.number, new Set(part.needs.filter((number) => numbers.has(number)))]))
  const reaches = (from, target, seen = new Set()) => {
    if (seen.has(from)) return false
    seen.add(from)
    for (const next of waits.get(from) ?? []) if (next === target || reaches(next, target, seen)) return true
    return false
  }
  for (const part of undone) {
    for (const other of undone) {
      if (other.number < part.number && !reaches(other.number, part.number)) waits.get(part.number).add(other.number)
    }
  }
  return waits
}

/** The comma-separated pathspecs of the line `Paths:` of a part comment; null when the part names none. */
const pathsOf = (body) => {
  const line = /^Paths:\s*(.+)$/m.exec(body)?.[1]
  return line ? line.split(",").map((item) => unquoted(item.trim())).filter(Boolean) : null
}

/** A pathspec without the backticks that markdown puts around it: git and the literal compare read them as part of the name. */
const unquoted = (spec) => spec.replace(/^`+|`+$/g, "")

const isMagic = (spec) => spec.startsWith(":") || /[*?[]/.test(spec)
const trimSlash = (spec) => spec.replace(/\/+$/, "")

/** Two literal paths overlap when they are equal or one sits inside the other. */
const literalOverlap = (left, right) => {
  const [first, second] = [trimSlash(left), trimSlash(right)]
  return first === second || first.startsWith(`${second}/`) || second.startsWith(`${first}/`)
}

/** Two parts overlap when `git ls-files` at main lists one file for both pathspec sets, or a literal path of one holds a literal path of the other. */
export const pathsOverlap = async (env, repoPath, leftSpecs, rightSpecs) => {
  const [left, right] = [leftSpecs.map(unquoted), rightSpecs.map(unquoted)]
  if (left.some((first) => !isMagic(first) && right.some((second) => !isMagic(second) && literalOverlap(first, second)))) return true
  const list = async (specs) => new Set((await env.git(repoPath, ["ls-files", "--", ...specs])).stdout.split("\n").filter(Boolean))
  const [first, second] = [await list(left), await list(right)]
  return [...first].some((file) => second.has(file))
}

/** The number of open tickets on the longest path of `blockedBy` links that starts at each open ticket. */
const chainLengths = (tickets) => {
  const dependents = new Map(tickets.map((ticket) => [ticket.number, []]))
  for (const ticket of tickets) for (const blocker of ticket.blockedBy) if (blocker.open) dependents.get(blocker.number)?.push(ticket.number)
  const lengths = new Map()
  const measure = (number, path) => {
    if (lengths.has(number)) return lengths.get(number)
    if (path.has(number)) return 0
    const longest = Math.max(0, ...(dependents.get(number) ?? []).map((next) => measure(next, new Set([...path, number]))))
    lengths.set(number, 1 + longest)
    return 1 + longest
  }
  for (const ticket of tickets) measure(ticket.number, new Set())
  return lengths
}

/** The numbers of every open ticket that blocks a `priority:first` ticket, directly or through other open tickets. A `priority:first` ticket is not in the set unless another one blocks it. */
const priorityChain = (tickets) => {
  const byNumber = new Map(tickets.map((ticket) => [ticket.number, ticket]))
  const chain = new Set()
  const walk = (ticket) => {
    for (const blocker of ticket.blockedBy) {
      if (!blocker.open || chain.has(blocker.number)) continue
      chain.add(blocker.number)
      const next = byNumber.get(blocker.number)
      if (next !== undefined) walk(next)
    }
  }
  for (const ticket of tickets) if (ticket.labels.includes(PRIORITY_LABEL)) walk(ticket)
  return chain
}

/** A `priority:first` ticket first, then an unparked ticket in the chain of a `priority:first` ticket, then `Bug`, then the longest open chain, then the lowest number. */
export const rankTickets = (tickets) => {
  const lengths = chainLengths(tickets)
  const chain = priorityChain(tickets)
  const tier = (ticket) => (ticket.labels.includes(PRIORITY_LABEL) ? 0 : chain.has(ticket.number) && !ticket.labels.includes(PARKED) ? 1 : 2)
  return [...tickets].sort((left, right) => tier(left) - tier(right) || Number(right.labels.includes("Bug")) - Number(left.labels.includes("Bug")) || lengths.get(right.number) - lengths.get(left.number) || left.number - right.number)
}

/**
 * Each open `priority:first` ticket whose chain of open blockers reaches a parked ticket, the store-launch ticket (`launchNumber`) or itself, with the
 * first such chain as ticket numbers. A parked `priority:first` ticket is its own chain. Such a ticket can never start, so the driver reports it as its own fault.
 */
export const priorityBlocked = (tickets, launchNumber = null) => {
  const byNumber = new Map(tickets.map((ticket) => [ticket.number, ticket]))
  const parked = (number, labels) => (byNumber.get(number)?.labels ?? labels ?? []).includes(PARKED)
  const faults = []
  for (const start of tickets.filter((ticket) => ticket.labels.includes(PRIORITY_LABEL))) {
    if (start.labels.includes(PARKED)) {
      faults.push({ ticket: start.number, reason: "is parked", chain: [start.number] })
      continue
    }
    const visited = new Set()
    const search = (ticket, path) => {
      for (const blocker of ticket.blockedBy.filter((entry) => entry.open)) {
        const chain = [...path, blocker.number]
        if (blocker.number === start.number) return { reason: "is in a cycle", chain }
        if (parked(blocker.number, blocker.labels)) return { reason: "waits on a parked ticket", chain }
        if (blocker.number === launchNumber) return { reason: "waits on the launch ticket", chain }
        if (visited.has(blocker.number)) continue
        visited.add(blocker.number)
        const next = byNumber.get(blocker.number)
        const found = next === undefined ? null : search(next, chain)
        if (found !== null) return found
      }
      return null
    }
    const found = search(start, [start.number])
    if (found !== null) faults.push({ ticket: start.number, ...found })
  }
  return faults
}

/**
 * The weekly pace of the newest reading. The week is split into days of 24 hours from its start (the reset of the week before), and
 * `line` is the share of the week at the end of the current day times `cap`: the use that the row must reach by the end of today, such
 * as 1/7 of the cap on the first day. A row under its line runs all its `workers`, so it reaches the line of the day before the day
 * ends, and a row at or over its line runs 0 and carries `overLine`, so no driver run starts on it either. Only the allow file keeps 1 slot at
 * `cap` or more. A row with an `until` before the reset of the week spends its quota by `until`: its days
 * start at the start of the window (the week start, or `from` when later) and end at `until`. The line at the end of day N is N days over the length of the window, capped at 1, so a last day shorter than 24 hours gets only its own share. State is `unknown`, `reset`, `below`,
 * `stopped` (`cap` or more) or `allowed` (the allow file names the week). No reading, an ended week, or a stale reading with no worker
 * running allows 1 slot, and none when `workers` is 0 or the row is at or over its line.
 */
export const paceState = ({ reading, now, allowance = null, workersRun = false, cap = WEEKLY_CAP, workers = MAX_WORKERS, from = null, until = null }) => {
  const end = reading === null ? null : reading.resetsAt * 1000
  if (end === null || end <= now) return { state: end === null ? "unknown" : "reset", utilization: reading?.utilization ?? null, resetsAt: reading?.resetsAt ?? null, line: null, slots: Math.min(1, workers), stopped: false, overLine: false }
  const begin = Math.max(end - WEEK_MS, from ?? -Infinity)
  const target = Math.min(end, until ?? Infinity)
  const day = Math.max(1, Math.floor((now - begin) / DAY_MS) + 1)
  const line = target <= begin ? cap : Math.min(1, (day * DAY_MS) / (target - begin)) * cap
  const stale = !workersRun && now - reading.at > HOUR_MS
  const over = reading.utilization >= cap - SLOT_EPSILON
  const allowed = allowance !== null && Math.abs(allowance.resetsAt - reading.resetsAt) < RESET_TOLERANCE_SECONDS
  const lifted = over && allowed
  const overLine = !lifted && line - reading.utilization <= SLOT_EPSILON
  const headroom = overLine ? 0 : lifted ? Math.min(1, workers) : workers
  return { state: !over ? "below" : allowed ? "allowed" : "stopped", utilization: reading.utilization, resetsAt: reading.resetsAt, line, slots: stale ? Math.min(1, headroom) : headroom, stopped: over && !allowed, overLine }
}

/** False from the reset time of a reading: its week has ended, so it is stale (https://www.rfc-editor.org/rfc/rfc9111#section-4.2). */
const namesCurrentWeek = (reading, now) => reading.resetsAt * 1000 > now

/** The newest reading of the current week, else the newest of the stale ones: a status line can write an ended week after a probe. */
const newestReading = (now, ...readings) => readings.filter(Boolean).sort((left, right) => namesCurrentWeek(right, now) - namesCurrentWeek(left, now) || right.at - left.at)[0] ?? null

/** The account of a `claude auth status --json` answer, keyed on its organization and email. The key is a hash, so it can appear in a log or an issue. */
export const accountFrom = (status) => ({ key: createHash("sha256").update(`${status.orgId}\n${status.email}`).digest("hex").slice(0, 16), email: status.email, orgId: status.orgId, subscriptionType: status.subscriptionType })

const MAIN = "main"
const WORKER = "worker"

/** The state of the worker account. The main account keeps the same members on the memory itself. */
const createWorkerAccount = () => ({ account: null, reading: null, lastProbeAt: null, probeOwed: false, stoppedUntil: null, heldUntil: null, adopted: false, runner: null, via: null })

/** The rows of this tick, in table order: the driver account table, or the rows that a test environment names. */
const rowsOf = (env) => (env.accountTable ? tableRows(env, env.accountTable()) : env.rows)

/** The account state of a table row by its home: `~/.claude` is the main account and the worker home is the worker account. Any other home keeps its own state under the row name, so it is null here. */
export const accountOfHome = (home, directory) => (directory === join(home, ".claude") ? MAIN : directory === workerApi.workerConfigDirectory(home) ? WORKER : null)

/** True when the worker module can start a run of `runner`. A row of another runner takes no worker. A gemini row waits for a passed `--runner-check gemini` on the installed `agy`. */
const runnerReady = (env, runner) => runner === "claude" || (runner === "gemini" && typeof env.worker?.geminiInvocation === "function" && geminiCheckHolds(env))

/** True when `--runner-check gemini` passed on the installed `agy`. A test environment that cannot name the installed version takes the record. */
const geminiCheckHolds = (env) => {
  const check = readRunnerCheck(env.stateDir)
  const installed = env.geminiVersion?.() ?? null
  return check !== null && (installed === null || installed === check.version)
}

/** True while `now` is inside the From and Until window of a row. An empty cell leaves that side open. */
export const rowActive = (row, now) => (row.from === null || now >= row.from) && (row.until === null || now < row.until)

/**
 * The rows of the driver account table (`tools/lib/accounts.mjs`), in table order, with the Workers, Pace, Runner, Model, Home,
 * Account and Reviewer of each. The first row of `~/.claude` is the main account and the first row of the worker home is the worker
 * account. Each other row keeps its own state under its name. A row outside its window runs 0 workers, and a row of a runner that
 * the worker module cannot start takes no row. A table that is not `ok` keeps the last good rows of the state directory. With no
 * good rows, the main account runs 1 worker and no other row runs.
 */
export const tableRows = (env, table) => {
  const file = join(env.stateDir, ACCOUNTS_FILE)
  let records = table.status === "ok" ? table.rows : null
  if (records !== null && !env.dryRun) writeFileSync(file, `${JSON.stringify(records)}\n`)
  if (records === null) {
    try { records = JSON.parse(readFileSync(file, "utf8")) } catch { records = null }
    log(env, "accounts", "unreadable", `${table.errors.map((error) => error.reason).join("; ")}; ${records === null ? "no last good table, so the main account runs 1 worker" : "the driver keeps the last good table"}`)
  }
  if (records === null) return [{ name: MAIN, runner: "claude", workers: 1, pace: WEEKLY_CAP, reviewer: true }, { name: WORKER, runner: "claude", workers: 0, pace: WEEKLY_CAP, reviewer: false }]
  const rows = []
  for (const record of records) {
    if (!runnerReady(env, record.runner)) continue
    const fixed = record.runner === "claude" ? accountOfHome(env.home, record.home) : null
    const name = fixed !== null && !rows.some((row) => row.name === fixed) ? fixed : record.name
    // The names main and worker hold the state of their homes, so a row of another home with one of them takes no row.
    if ((name !== fixed && [MAIN, WORKER].includes(name)) || rows.some((row) => row.name === name)) continue
    rows.push({ name, table: record.name, account: record.account, runner: record.runner, home: record.home, model: record.model, workers: rowActive(record, env.now()) ? record.workers : 0, pace: record.pace, from: record.from ?? null, until: record.until ?? null, reviewer: record.reviewer })
  }
  if (!rows.some((row) => row.name === MAIN)) rows.push({ name: MAIN, runner: "claude", workers: 0, pace: WEEKLY_CAP, reviewer: false })
  return rows
}

/** True for an order that runs on a claude row only: an order on the coordinator model. */
const takesClaudeOnly = (order) => order.model === workerApi.COORDINATOR_MODEL

/** The orders with at most `claudeRoom` of those that take a claude row only. Each of them needs a free slot of a claude row. */
const withinClaudeRoom = (orders, claudeRoom) => {
  let claudes = 0
  return orders.filter((order) => !takesClaudeOnly(order) || claudes++ < claudeRoom)
}

/** `rankTickets` order, with the tickets of the work queue first. */
const queuedRank = (env, tickets) => rankWithQueue(tickets, readWorkQueue(env.stateDir), rankTickets)

/** The place of each ticket number in `queuedRank` order. An order of a ticket that is not in the list takes the place after the last one. */
const rankPlaces = (env, tickets) => {
  const places = new Map(queuedRank(env, tickets).map((ticket, index) => [ticket.number, index]))
  return (order) => places.get(order.ticket.number) ?? places.size
}

/**
 * The number of the first ticket in rank order that an open pull request can still give a fix order, or null. Until the plan ends
 * the driver cannot tell which pull request needs a worker, so no build order of this ticket or below it takes a slot before then.
 * A draft, a parked or blocked ticket, a pull request with a worker on its branch and a pull request with no `Tracks` line never get a fix order.
 */
const planCeiling = (env, tickets, states, running) => {
  const byNumber = new Map(tickets.map((entry) => [entry.number, entry]))
  const fixable = (ticket) => !ticket.labels.includes(PARKED) && openBlockers(env, ticket, byNumber, states).length === 0 && states.some((state) => state.pulls.some((pull) => pull.tracks === ticket.number && !pull.draft && !pull.labels.includes(PARKED) && !running.branches.has(pull.headRef)))
  return queuedRank(env, tickets).find(fixable)?.number ?? null
}

/** The Reviewer row of the table, when its login is known: the declared row. Its weekly stop issue is the owner's. */
const reviewerOf = (mem) => mem.rows.find((row) => row.reviewer && stateOf(mem, row.name).account !== null)?.name ?? null

/**
 * The row whose token the Pullfrog secret holds now: Pullfrog runs on its login. The holder file of the state directory names it by
 * table name (`tools/lib/reviewer-move.mjs`). With no file, or a name that no row with a known login carries, the declared row holds it.
 */
const holderOf = (env, mem) => {
  const named = env.reviewerSecret.holder()
  return mem.rows.find((row) => (row.table ?? row.name) === named && stateOf(mem, row.name).account !== null)?.name ?? reviewerOf(mem)
}

/**
 * The row that a failed Pullfrog run stopped. A run reads the secret when it starts, so a run created before the last move of the role
 * ran on the row that gave the role away. Any other run ran on the row that holds the secret now. The last move comes from memory, else
 * from the state directory, so a driver switch keeps it.
 */
const limitedRowOf = (env, mem, createdAt) => {
  const holder = holderOf(env, mem)
  const persisted = env.reviewerSecret.move()
  const move = mem.reviewerMove ?? (persisted === null ? null : { at: persisted.at, from: mem.rows.find((row) => (row.table ?? row.name) === persisted.from)?.name ?? null })
  if (move === null || move.from === null || !(Date.parse(createdAt) < move.at) || !knownAccounts(mem).includes(move.from)) return holder
  return move.from
}

/** The rows whose Pullfrog login a failed run found bad in the last hour. */
const badRows = (env, mem) => {
  for (const [name, at] of mem.badLogins) if (env.now() - at >= BAD_LOGIN_MS) mem.badLogins.delete(name)
  return [...mem.badLogins.keys()]
}

/**
 * True when a probe of the row in this move reads its account as not limited. A move never goes to a row that the probe reads as limited,
 * and a refused row is not probed again before `LOGIN_RETRY_MS` passes. A dry run probes nothing.
 */
const probedFree = async (env, mem, tickets, name) => {
  const denied = mem.probeDenied.get(name)
  if (denied !== undefined && env.now() - denied < LOGIN_RETRY_MS) return false
  const reading = await runProbe(env, mem, tickets, name).catch((error) => (log(env, "probe", "error", error.message), null))
  const free = reading !== null && (reading.status === "allowed" || reading.status === "allowed_warning")
  if (free) mem.probeDenied.delete(name)
  else mem.probeDenied.set(name, env.now())
  return free
}

/**
 * Settles which row holds the Pullfrog login now, and swaps the secret when a usage limit, a bad login or the end of a stop calls for a move.
 * The role moves to a claude row with quota while the declared Reviewer row waits on a usage limit, and back when that row has no stop.
 * No row of an account that `accountStopped` closes takes or keeps the role while another account has room.
 * A row whose login a Pullfrog run found bad (`mem.badLogins`) never holds the role. A move goes only to a row that a probe reads as not
 * limited in this call. A weekly pace stop alone never moves it. A dry run, a missing saved token or a failed swap keeps the holder and logs why once.
 * While the store records mixed secrets (a swap or a plain `--reviewer-token` failed partway), the holder name proves nothing: the settle sets all
 * repositories to the token of the chosen row, at most once for each `LOGIN_RETRY_MS`, and a repair of the holder row records no move.
 */
const settleReviewer = async (env, mem, { declared, paces, tickets = [] }) => {
  const holder = holderOf(env, mem)
  const store = env.reviewerSecret
  if (declared === null) return holder
  const tableOf = (name) => rowOf(mem, name)?.table ?? name
  const bad = badRows(env, mem)
  const choose = (skip) => {
    const unfit = [...bad, ...skip]
    const closed = (name) => unfit.includes(name) || accountStopped(paces, declared, name)
    const holderOpen = holder !== declared && rowOf(mem, holder)?.runner === "claude" && (rowOf(mem, holder)?.workers ?? 0) > 0 && paces[holder]?.stopped === false && !closed(holder)
    return !paces[declared].stopped && !closed(declared) ? declared : holderOpen ? holder : reviewerTarget({ rows: mem.rows, paces, known: knownAccounts(mem), declared, holder, bad: unfit }) ?? holder
  }
  const mixed = store.mixed()
  if (mixed && env.now() - (mem.reviewerRepairAt ?? 0) < LOGIN_RETRY_MS) return holder
  const skip = []
  let want = choose(skip)
  // The probe comes first: a row that it reads as limited never takes the login.
  while (want !== holder && !env.dryRun && store.has(tableOf(want)) && !await probedFree(env, mem, tickets, want)) {
    logChange(env, mem, { scope: "reviewer-probe", signature: `${tableOf(want)} ${holder}`, item: "reviewer", action: "hold", reason: `the Pullfrog login stays on ${tableOf(holder)}: the probe reads ${tableOf(want)} as limited` })
    skip.push(want)
    want = choose(skip)
  }
  if (want === holder && !mixed) return holder
  if (mixed) mem.reviewerRepairAt = env.now()
  const swapped = env.dryRun ? { ok: false, reason: "a dry run changes no secret" } : await store.swap(tableOf(want))
  if (swapped.ok && want === holder) {
    log(env, "reviewer", "repair", `the secrets of the three repositories were mixed and now hold the token of ${tableOf(want)}`)
    return want
  }
  if (swapped.ok) {
    const limited = limitRowOf(paces, holder) ?? limitRowOf(paces, declared)
    const reason = bad.includes(holder) ? `the Pullfrog login of ${tableOf(holder)} was rejected` : want === declared ? `the stop of ${tableOf(declared)} ended` : `${paces[limited].signInStop ? "sign-in failure" : "usage limit"} of ${tableOf(limited)} until ${new Date(paces[limited].limitedUntil).toISOString()}`
    log(env, "reviewer", "move", `the Pullfrog login moves from ${tableOf(holder)} to ${tableOf(want)} (${reason})`)
    mem.reviewerMove = { from: holder, to: want, at: env.now(), confirmed: false }
    store.setMove({ from: tableOf(holder), to: tableOf(want), at: mem.reviewerMove.at })
    return want
  }
  logChange(env, mem, { scope: "reviewer-swap", signature: `${tableOf(want)} ${swapped.reason}`, item: "reviewer", action: "hold", reason: `the Pullfrog login stays on ${tableOf(holder)}: ${mixed ? "the secrets are mixed: " : ""}${swapped.reason}` })
  return holder
}

/**
 * The resets that the review plan reads, by run id, from the limits that `mem.limitedRuns` keeps with the row that each one stopped. The
 * limit of a row that no longer holds the Pullfrog login ended for the plan: the request goes out again on the new holder, and the request
 * still does not count toward the park.
 */
const reviewLimits = (env, mem, limits, now) => {
  const holder = holderOf(env, mem)
  return new Map([...limits].map(([id, { reset, row }]) => [id, row === holder ? reset : new Date(now).toISOString()]))
}

/**
 * The gate of the Pullfrog requests after a move of the role. While `mem.reviewerMove` names the holder and no Pullfrog comment follows a
 * request after the move, only one pull request sends its request and the others wait. A Pullfrog comment after a request confirms the move.
 * Returns null when nothing is held. Otherwise it returns the reason and `allows(item)`: the first pull request that asks owns the slot.
 */
const confirmGate = (env, mem, states, holder) => {
  const move = mem.reviewerMove
  if (move === null || move === undefined || move.to !== holder) return null
  const seen = pullfrogStart(states.flatMap((state) => state.pulls), move.at)
  move.confirmed ||= seen.started
  if (move.confirmed) return null
  const reason = seen.requested ? "no Pullfrog start comment follows the request after the Pullfrog login moved yet" : "the first Pullfrog request after the Pullfrog login moved waits for its start comment"
  logChange(env, mem, { scope: "reviewer-confirm", signature: reason, item: "reviewer", action: "hold", reason })
  // A request that already went out keeps the slot closed until its start comment: no other pull request sends one.
  let owner = seen.requested ? "" : null
  return { reason, allows: (item) => { owner ??= item; return owner === item } }
}

/**
 * After a move of the Pullfrog login, one request goes out first. The act step calls this in its fixed order (repository, then pull request
 * number) and only for a plan with a request, so the slot goes to the lowest pull request that sends a request, the same one every tick.
 */
const firstRequestOnly = (confirm, item, plan) => (!confirm || !plan.some((action) => action.type === "request") || confirm.allows(item) ? plan : plan.map((action) => (action.type === "request" ? { type: "none", reason: confirm.reason } : action)))

/** The row of this tick with the name, or null. */
const rowOf = (mem, name) => (mem.rows ?? []).find((row) => row.name === name) ?? null

/** The names of the rows of this tick, or the main account before the first tick. */
const rowNames = (mem) => (mem.rows?.length > 0 ? mem.rows.map((row) => row.name) : [MAIN])

/** The runner of an account: the runner of its row, else Claude. */
const runnerOfAccount = (mem, name) => rowOf(mem, name)?.runner ?? "claude"

/** The state of one account: the main account is the memory, the worker account is `mem.worker`, and each other row has its own state in `mem.extra`. */
const stateOf = (mem, name) => (name === MAIN ? mem : name === WORKER ? mem.worker : (mem.extra[name] ??= createWorkerAccount()))

/** The accounts that can take a worker now: each row whose login is known. */
const knownAccounts = (mem) => rowNames(mem).filter((name) => stateOf(mem, name).account !== null)

/**
 * The name of the account that a launch record or a reading names. The row name of the record comes first, because two rows can
 * share one login (two quotas of one Antigravity login). No key means the main account. A key of a login that no row holds now gives null.
 */
const nameOfKey = (mem, key, row = null) => {
  const named = row === null ? null : rowNames(mem).includes(row) ? row : (mem.rows ?? []).find((entry) => entry.table === row)?.name ?? null
  // The row of a record counts only while it holds the login of the record, so a worker of an old login stops no row.
  if (named !== null) return key === null || stateOf(mem, named).account?.key === key ? named : null
  return key === null ? MAIN : rowNames(mem).find((name) => stateOf(mem, name).account?.key === key) ?? null
}

/** The account of the newest session of the branch of a fix order, or null for a build order, a launch at a cap, an unknown session or an account of no known login. */
const sessionAccountOf = (mem, order) => {
  if (!FIX_KINDS.includes(order.kind) || order.model) return null
  const saved = recordsOf(order.ticket, "launch-session").findLast((record) => record.branch === (order.branch ?? order.pull.headRef))
  return knownAccounts(mem).find((name) => stateOf(mem, name).account.key === saved?.account) ?? null
}

/** A reading counts only for the account that took it: a worker event for the account of its launch, the snapshot for its email. */
const readingsOfAccount = (env, mem, name) => {
  const state = stateOf(mem, name)
  if (state.account === null) return []
  // The snapshot is the status line of Claude Code, so it never speaks for a Gemini login.
  const snapshot = runnerOfAccount(mem, name) === "claude" ? env.snapshot() : null
  return [state.reading?.account === state.account.key ? state.reading : null, snapshot?.email === state.account.email ? snapshot : null]
}

const tailOf = (logFile) => {
  let descriptor
  try {
    const size = statSync(logFile).size
    const length = Math.min(size, TAIL_BYTES)
    const buffer = Buffer.alloc(length)
    descriptor = openSync(logFile, "r")
    readSync(descriptor, buffer, 0, length, size - length)
    return buffer.toString("utf8")
  } catch {
    return ""
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

/** The text of the last `type: "result"` line of a stream-json log. */
export const resultText = (logText) => {
  for (const line of logText.split("\n").reverse()) {
    if (!line.startsWith("{")) continue
    try {
      const record = JSON.parse(line)
      if (record.type === "result") return typeof record.result === "string" ? record.result : ""
    } catch { /* a cut first line of the tail */ }
  }
  return ""
}

/** The branch of a part of a ticket, as the driver names it, with or without a rotation suffix. */
const partBranch = (ticketNumber, partNumber) => new RegExp(`ticket-${ticketNumber}-part-${partNumber}(-r\\d+)?$`)

/** The pull requests under `pull`, bottom first: each one's head is the base of the next. A pull request that merged in this tick still counts. */
const pullsBelow = (pulls, pull) => {
  const below = []
  for (let next = pulls.find((other) => !other.crossRepository && other.headRef === pull.baseRef); next !== undefined && !below.includes(next) && next !== pull; next = pulls.find((other) => !other.crossRepository && other.headRef === next.baseRef)) below.unshift(next)
  return below
}

/**
 * The head branch that a ticket with open blockers builds on, or null when it waits. Each open blocker needs one open pull request
 * of its own repository on a worker branch (precedent: stacked pull requests, https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/merging-stacked-pull-requests).
 * With more than one blocker the pull requests must form one stack, and the build starts on the head of its top.
 */
export const stackBaseOf = (state, ticket) => {
  const tops = []
  for (const blocker of ticket.blockedBy.filter((entry) => entry.open)) {
    if (blocker.repoKey !== ticket.repoKey || [PARKED, OWNER].some((label) => (blocker.labels ?? []).includes(label))) return null
    const own = state.pulls.filter((pull) => pull.tracks === blocker.number && pull.state === "OPEN" && !pull.draft && !pull.crossRepository && ![PARKED, OWNER].some((label) => pull.labels.includes(label)) && new RegExp(`^(feature|fix|chore)/ticket-${blocker.number}(-|$)`).test(pull.headRef))
    if (own.length !== 1) return null
    tops.push(own[0])
  }
  return tops.find((top) => tops.every((other) => other === top || pullsBelow(state.pulls, top).includes(other)))?.headRef ?? null
}

/** The first branch of a ticket that no merged pull request used. An open pull request keeps its order on the same branch. */
const branchName = (ticket, part, used) => {
  const type = BRANCH_TYPE[ticket.labels.find((label) => BRANCH_TYPE[label])] ?? "chore"
  const base = `${type}/ticket-${ticket.number}${part === null ? "" : `-part-${part}`}`
  for (let round = 1; ; round++) {
    const candidate = round === 1 ? base : `${base}-r${round}`
    if (!used.has(candidate)) return candidate
  }
}

const sectionsOutside = (reviews) => reviewSection(reviews, "Outside this change")

/** The ticket comment that carries the ticket and the part to Pullfrog, which cannot read the private ticket repository. */
export const ticketComment = ({ repository, ticket, part }) => {
  const head = `Ticket ${repository}#${ticket.number}: ${ticket.title}`
  const allNotes = noteSections(ticket.comments ?? [])
  const notes = allNotes.length <= TICKET_NOTES_LIMIT ? allNotes : `${allNotes.slice(0, TICKET_NOTES_LIMIT)}\n\nNotes cut here: they had ${allNotes.length} characters.`
  const tail = `## The part this pull request builds\n\n${part === null ? "No parts: the ticket body is the whole order." : part.comment.body.trim()}${notes}`
  const assemble = (body) => `${marked("ticket", head)}\n<details><summary>Ticket body</summary>\n\n${body}\n\n</details>\n\n${tail}`
  return assemble(ticketBodyWithin(ticket.body, TICKET_COMMENT_LIMIT - assemble("").length))
}

/** What one tick tells `health.json`: its good read, the pull requests at the bar, a merge, each blind part, its first error, a hold and the rate limit reset. */
const newHealth = () => ({ read: null, green: [], merged: false, blind: [], failure: null, held: false, resetAt: null })

export const createMemory = () => ({ running: new Map(), results: new Map(), lastProbeAt: null, reading: null, logged: new Map(), loggedSeen: new Set(), lastIntakeAt: null, intake: null, lastFindAt: 0, lastJudgeAt: 0, slow: null, stageTimesFailed: false, known: {}, wake: () => {}, woken: false, checkedRuns: new Set(), limitedRuns: new Map(), updateTypes: new Map(), actionRuns: new Map(), merged: new Map(), mergedReadsLeft: 0, mergedReadThisTick: new Set(), unprepared: new Map(), parentMerges: new Map(), judgeRetryUntil: new Map(), judgeFeedback: new Map(), judgeRefusals: new Map(), gateRetryUntil: new Map(), gateRuns: new Map(), lockRetryUntil: new Map(), lockFailures: new Map(), health: newHealth(), rows: [], reviewerMove: null, badLogins: new Map(), reopened: new Set(), probeDenied: new Map(), account: null, probeOwed: false, stoppedUntil: null, heldUntil: null, worker: createWorkerAccount(), extra: {}, runner: "claude", orphans: new Map(), paceLoaded: false, geminiCheckAt: null, saved: null, questions: null, harnessReview: null, finding: null, proof: null, proofWasLive: false, proofDue: new Map(), proofAsked: new Map(), keptWorktrees: new Map(), sweepCache: new Map(), sweepCursor: [], red: new Map(), readErrors: [], failedTicks: 0, holdUntil: 0, lastTickCost: 0 })

const log = (env, item, action, reason = "") => env.log(`${new Date(env.now()).toISOString()} ${item} ${action}${reason === "" ? "" : ` (${reason})`}`)

/**
 * Logs a hold or a wait reason when it starts or changes, not on each tick. `scope` names the hold, and `signature` is what changes it.
 * A scope that a tick does not name is forgotten at the end of the tick (`forgetUnseen`), so a hold that ends and returns logs again.
 */
const logChange = (env, mem, { scope, signature, item, action, reason }) => {
  mem.loggedSeen.add(scope)
  if (mem.logged.get(scope) === signature) return
  mem.logged.set(scope, signature)
  log(env, item, action, reason)
}

/** Keeps the log memory of a pull request that a tick did not plan: its hold goes on, so its lines must not come again. */
const keepLogged = (mem, item) => {
  mem.loggedSeen.add(`needs-owner ${item}`)
  mem.loggedSeen.add(`wait ${item}`)
  mem.loggedSeen.add(`review-skip ${item}`)
}

const forgetUnseen = (mem) => {
  for (const scope of mem.logged.keys()) if (!mem.loggedSeen.has(scope)) mem.logged.delete(scope)
  mem.loggedSeen.clear()
}

/** The record of the last run of a coordinator run, or null. `<stem>.json` keeps it, so a restart does not run again for the same cause. */
const readRunState = (stateDir, { stem }) => {
  try { return JSON.parse(readFileSync(join(stateDir, `${stem}.json`), "utf8")) } catch { return null }
}

/** The time of the newest comment of a kind in epoch milliseconds, or 0 when no comment has that kind. */
const newestOf = (comments, kind) => Math.max(0, ...comments.filter((entry) => entry.kind === kind).map((entry) => Date.parse(entry.createdAt)).filter(Number.isFinite))

/**
 * The time of the newest `owner-answer` comment of the owner on a ticket, in epoch milliseconds, or 0 when the owner gave none.
 * An order that used its launches starts again after this time: the owner decided what to change.
 */
const ownerDecisionAt = (env, ticket) => {
  const owner = env.config.tickets.projectOwner
  return newestOf(ticket.comments.filter((entry) => entry.author === owner), "owner-answer")
}

/**
 * The time of the newest grant of a stopped launch on a ticket, in epoch milliseconds, or 0 when none. A grant is an `owner-answer`
 * record of the owner, or a note of the owner that starts with `<!-- orbit-owner -->` or `<!-- orbit-decision -->`. A plain comment
 * or another tool note grants nothing, so only a marked order or decision gives a spent order new launches.
 */
const grantAt = (env, ticket) => {
  const owner = env.config.tickets.projectOwner
  const notes = ticket.comments.filter((entry) => entry.author === owner && entry.kind === null && ["owner", "decision"].includes(noteKind(entry)))
  return Math.max(ownerDecisionAt(env, ticket), ...notes.map((entry) => Date.parse(entry.createdAt)).filter(Number.isFinite))
}

/** The time of the last write of a ticket comment in epoch milliseconds: its newest edit, or its creation. */
const writtenAt = (entry) => Date.parse(entry.editedAt ?? entry.createdAt) || 0

/** The branch of an `apply-comment` run after the last merge of a ticket, with or without a rotation suffix. */
const applyBranchOf = (ticketNumber) => new RegExp(`ticket-${ticketNumber}-apply(-r\\d+)?$`)

/**
 * The edits of the comments of a part number, as `{ at, body }` with `at` in epoch milliseconds. Every comment of the part number counts,
 * also one that a re-plan left behind with its new part set, so a re-plan hides no edit of a part that merged before it. A comment with
 * the exact text of a part that a `replan` record posted is no edit: a split posts its parts, and it changes none.
 */
const partEditsOf = (ticket, number) => {
  const posted = new Set(recordsOf(ticket, "replan").flatMap((record) => (Array.isArray(record.parts) ? record.parts : []).map((body) => String(body).trim())))
  return ticket.comments.filter((entry) => entry.kind === null && partOf(entry)?.number === number && !posted.has(entry.body.trim()) && Date.parse(entry.editedAt) > 0).map((entry) => ({ at: Date.parse(entry.editedAt), body: entry.body.trim() }))
}

/** The part comments that a change names, in full, as the text that an apply-comment order adds to the ticket body. The order holds only the first line of a part that it does not build, and none of an old part set. */
const editedPartText = (change) => (change?.texts?.length > 0 ? `## Edited part comments\n\nThese part comments changed after the last launch. Each one is the current text, in full.\n\n${change.texts.join("\n\n---\n\n")}` : "")

/**
 * The ticket change that `branch` has not applied, as `{ through, items }`, or null. A change is a body edit, an edit of the part
 * that the branch builds, or an `orbit-owner` or `orbit-decision` note written after the newest launch on the branch. An
 * `apply-comment` launch moves that time nowhere: only its `applied` record does, after its commits reach the pull request.
 * A class step writes the body itself, so a body edit up to the end of its session is no change. A branch with no launch has none.
 * `partOnly` reads the edit of the part and nothing else: a merged branch is no basis for a body or a note that a later launch read.
 * An apply branch (after the last merge) has only `apply-comment` launches, and its first one is the basis.
 */
const changeOf = (ticket, branch, { partOnly = false } = {}) => {
  const records = launchesOf(ticket, 0, (record, entry) => ({ ...record, createdAt: entry.createdAt })).filter((record) => record.branch === branch)
  const launch = records.findLast((record) => record.kind !== "apply-comment") ?? (applyBranchOf(ticket.number).test(branch) ? records[0] : undefined)
  if (launch === undefined) return null
  const since = Math.max(Date.parse(launch.read ?? launch.createdAt), ...recordsOf(ticket, "applied").filter((record) => record.branch === branch || applyBranchOf(ticket.number).test(String(record.branch))).map((record) => Date.parse(record.through)))
  const session = launch.classStep ? ticket.comments.find((entry) => entry.kind === "launch-session" && entry.createdAt >= launch.createdAt && recordsOf({ comments: [entry] }, "launch-session")[0]?.branch === branch) : undefined
  const part = partsOf(ticket).find((entry) => partBranch(ticket.number, entry.number).test(branch))
  const edits = part === undefined ? [] : partEditsOf(ticket, part.number)
  const partEdit = Math.max(0, ...edits.map((edit) => edit.at))
  const writes = [
    ...(partOnly ? [] : [{ what: "the ticket body", at: Date.parse(ticket.bodyEditedAt) || 0, after: Math.max(since, Date.parse(session?.createdAt) || 0) }]),
    ...(partEdit > 0 ? [{ what: `Part ${part.number}`, at: partEdit }] : []),
    ...(partOnly ? [] : ticket.comments.filter((entry) => entry.kind === null && ["owner", "decision"].includes(noteKind(entry))).map((entry) => ({ what: noteKind(entry) === "owner" ? "an owner order" : "a decision", at: writtenAt(entry) }))),
  ].filter(({ at, after = since }) => at > after)
  return writes.length === 0 ? null : { through: new Date(Math.max(...writes.map(({ at }) => at))).toISOString(), items: [...new Set(writes.map(({ what }) => what))], texts: edits.filter((edit) => edit.at > since).map((edit) => edit.body) }
}

/** The launch kinds that read the ticket to write code. A re-plan, a find and an apply-comment launch are no basis for what the code holds. */
const CODE_LAUNCHES = ["build", "build part", "fix", "ci-fix", "body-fix", "merge-forward"]

/**
 * The ticket change that no merged pull request holds, as `{ through, items }`, or null. The branch of the newest code launch is the basis
 * for the body and every note. Each merged branch is also the basis for the edit of its own part, so a re-plan or a later part hides none.
 */
const finishedChangeOf = (ticket, history) => {
  const newest = launchesOf(ticket).findLast((record) => CODE_LAUNCHES.includes(record.kind))?.branch
  const found = [...new Set([newest, ...history.map((pull) => pull.headRefName)].filter(Boolean))].map((branch) => changeOf(ticket, branch, { partOnly: branch !== newest })).filter((change) => change !== null)
  return found.length === 0 ? null : { through: new Date(Math.max(...found.map((change) => Date.parse(change.through)))).toISOString(), items: [...new Set(found.flatMap((change) => change.items))], texts: [...new Set(found.flatMap((change) => change.texts))] }
}

/** The first apply branch of a ticket that no merged pull request and no applied record used. */
const applyBranchName = (ticket, used) => {
  const type = BRANCH_TYPE[ticket.labels.find((label) => BRANCH_TYPE[label])] ?? "chore"
  const taken = new Set([...used, ...recordsOf(ticket, "applied").map((record) => record.branch)])
  for (let round = 1; ; round++) {
    const candidate = `${type}/ticket-${ticket.number}-apply${round === 1 ? "" : `-r${round}`}`
    if (!taken.has(candidate)) return candidate
  }
}

/**
 * The `needs-owner` reports of a pull request that no `owner-answer` of the owner follows. The order of the comments decides, because
 * GitHub gives their time to the second only. The pull request is public, so only the owner of the ticket repository answers.
 */
const openReportsOf = (env, pull) => pull.comments
  .slice(pull.comments.findLastIndex((entry) => entry.kind === "owner-answer" && entry.author === env.config.tickets.projectOwner) + 1)
  .filter((entry) => entry.kind === "needs-owner")

/**
 * True while a pull request with no open ticket waits on the owner: no `owner-answer` comment of the owner follows its newest
 * `needs-owner` report. The driver labels no open pull request, so the report is the hold.
 */
const heldByReport = (env, pull, ticket) => !ticket && openReportsOf(env, pull).length > 0

/** The held items with a non-lock `needs-owner` report newer than `since`: each one with `needs:owner`, and each pull request that its report holds. A lock report already asks the owner in Ecliptic, and a report with a newer `owner-question` is already asked unless `includeAsked` is set. */
const heldWithNewReport = (env, tickets, states, since, { includeAsked = false } = {}) => {
  const reportAt = (comments) => {
    const kept = comments.filter((entry) => entry.kind !== "needs-owner" || lockOf(bodyAfterMarker(entry)) === null)
    const needAt = newestOf(kept, "needs-owner")
    return !includeAsked && newestOf(kept, "owner-question") >= needAt ? 0 : needAt
  }
  const held = tickets.filter((ticket) => ticket.labels.includes(OWNER)).map((ticket) => ({ item: `ticket#${ticket.number}`, at: reportAt(ticket.comments) }))
  for (const state of states) {
    for (const pull of state.pulls) {
      const tracked = tickets.find((ticket) => ticket.number === pull.tracks)
      if (!pull.labels.includes(OWNER) && !heldByReport(env, pull, tracked)) continue
      held.push({ item: `${state.repositoryKey}#${pull.number}`, at: reportAt([...pull.comments, ...(tracked?.comments ?? [])]) })
    }
  }
  return held.filter((entry) => entry.at > since).map((entry) => entry.item)
}

const oneLine = (text) => text.replace(/\s+/g, " ").trim()

const cut = (text, limit) => {
  const line = oneLine(text)
  // A cut can split an emoji, and a half emoji is no valid UTF-8.
  return line.length <= limit ? line : `${line.slice(0, limit - 3).toWellFormed()}...`
}

/** A time for the owner: BRT first, then UTC in parentheses. */
const clock = (ms) => {
  const utc = new Date(ms).toISOString().slice(0, 16).replace("T", " ")
  const brt = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms))
  return `${brt} BRT (${utc} UTC)`
}

const STOP_CAUSES = { "a worker hit a usage limit": "uma IA bateu o limite de uso", "a worker sign-in failed": "o login de uma IA falhou", "Pullfrog hit a usage limit": "a revisão do Pullfrog bateu o limite de uso" }

/** The notice lines of an account stop, in Portuguese: which account stops, until when, why, and which accounts still work. */
export const stopNoticeLines = ({ name, until, source, others }) => [
  `⏸️ A conta ${name} para até ${clock(until)}: ${STOP_CAUSES[source] ?? source}.`,
  others.length > 0 ? `✅ Seguem trabalhando: ${others.join(", ")}.` : "⚠️ Nenhuma outra conta está livre agora.",
]

/** The keys of the notices that went out (`sent`), the record lines that the record did not take yet (`pending`), and the questions that wait on the owner (`asked`). */
const readNotices = (stateDir) => {
  try {
    const saved = JSON.parse(readFileSync(join(stateDir, NOTICES_FILE), "utf8"))
    return { sent: saved.sent ?? [], pending: (saved.pending ?? []).filter((entry) => typeof entry === "object"), asked: saved.asked ?? [] }
  } catch {
    return { sent: [], pending: [], asked: [] }
  }
}

const writeNotices = (stateDir, { sent, pending, asked }) => writeFileSync(join(stateDir, NOTICES_FILE), `${JSON.stringify({ sent, pending, asked })}\n`)

/** The Ecliptic lock grants that the driver recorded, each `{ ticket, repoKey, pull, labels, paths, id, at }`. */
const readLockGrants = (stateDir) => {
  if (!stateDir) return []
  try {
    const saved = JSON.parse(readFileSync(join(stateDir, LOCK_GRANTS_FILE), "utf8"))
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

const writeLockGrants = (stateDir, list) => {
  const path = join(stateDir, LOCK_GRANTS_FILE)
  writeFileSync(`${path}.tmp`, `${JSON.stringify(list)}\n`)
  renameSync(`${path}.tmp`, path)
}

const splitLockPaths = (paths) => [...new Set((paths ?? []).flatMap((entry) => String(entry ?? "").split(", ").map((path) => path.trim()).filter(Boolean)))]

/** The recorded lock grants whose pull request is still open in `states` (a repository missing from `states` keeps its grants). */
const openLockGrants = (env, states = []) => readLockGrants(env.stateDir).filter((grant) => {
  const state = states.find((entry) => entry.repositoryKey === grant.repoKey)
  return state === undefined || state.pulls.some((pull) => pull.number === grant.pull && pull.state === "OPEN")
})

/** Drops every recorded lock grant for `repoKey#pullNumber` once that pull request merges or closes. */
const dropPullLockGrants = (env, repoKey, pullNumber) => {
  if (env.dryRun || !env.stateDir) return
  const before = readLockGrants(env.stateDir)
  const kept = before.filter((grant) => !(grant.repoKey === repoKey && grant.pull === pullNumber))
  if (kept.length !== before.length) writeLockGrants(env.stateDir, kept)
}

/** Drops recorded lock grants whose ticket or pull request is no longer open, and strips ungranted lock labels from open driver-filed tickets. */
const settleLockGrants = async (env, tickets, states) => {
  if (env.dryRun) return
  const before = readLockGrants(env.stateDir)
  const openIds = new Set(tickets.map((ticket) => ticket.number))
  const kept = openLockGrants(env, states).filter((grant) => openIds.has(grant.ticket))
  if (kept.length !== before.length) writeLockGrants(env.stateDir, kept)
  for (const ticket of tickets) {
    if (ticket.repoKey !== null && !states.some((state) => state.repositoryKey === ticket.repoKey)) continue
    const locked = githubApi.driverLockedLabels(ticket, kept)
    if (locked.length === 0) continue
    try {
      await env.github.editLabels("tickets", ticket.number, { remove: locked })
      ticket.labels = ticket.labels.filter((label) => !locked.includes(label))
      log(env, `ticket#${ticket.number}`, "labels-removed", locked.join(", "))
    } catch (error) {
      log(env, `ticket#${ticket.number}`, "labels-remove-failed", error.message)
    }
  }
}

const withKey = (keys, key) => [...keys, key].slice(-NOTICE_KEYS_KEPT)

/** Drops the key of a notice when its cause ends, so the driver tells the owner again when the cause comes back. */
const forget = (env, key) => {
  if (env.dryRun) return
  const notices = readNotices(env.stateDir)
  if (!notices.sent.includes(key)) return
  writeNotices(env.stateDir, { ...notices, sent: notices.sent.filter((entry) => entry !== key) })
}

/** Writes one line to the HQ record, and logs one line. False: the record did not take it. */
const deliver = async (env, entry) => {
  try {
    await env.record(entry)
  } catch (error) {
    log(env, "notice", "unsent", `the record: ${error.message}. A later tick writes it again: ${oneLine(entry.text ?? entry.title)}`)
    return false
  }
  log(env, "notice", "sent", `record: ${oneLine(entry.text ?? entry.title)}`)
  return true
}

/**
 * Writes one notice at once. `key` names the item, the head and
 * the cause, and one key goes out once. The text goes out in Portuguese: the rewrite of `env.rewriteNotice`, or the driver frame
 * when the rewrite fails. A line that the record does not take waits for a later tick.
 */
const say = async (env, { key = null, lines, link = null }) => {
  if (key !== null && readNotices(env.stateDir).sent.includes(key)) return
  const frame = [...lines, link].filter(Boolean).join("\n")
  const text = (await toPortuguese(frame, { rewrite: env.rewriteNotice })) ?? frame
  const entry = noticeEntry(text)
  const taken = await deliver(env, entry)
  // The rewrite takes seconds, so the file is read again before the write.
  const known = readNotices(env.stateDir)
  writeNotices(env.stateDir, { ...known, sent: key === null ? known.sent : withKey(known.sent, key), pending: taken ? known.pending : [...known.pending, entry].slice(-NOTICE_PENDING_KEPT) })
}

/**
 * Asks the owner one question as an Ecliptic decision, once for each report. A lock report gets Sim and Não; another free-text
 * question gets Sim, Muda and Não; a step that needs his hands gets Feito.
 * The title, the 3 emoji lines and the buttons are on top, and the original text, recommendation, reason and link are behind the fold.
 */
const ask = async (env, { ticket, report, link, recommendation = null, reason = null, lockLabel = null, repoKey = null, prNumber = null, headSha = null, namePaths = null, hold = false }) => {
  // The time of a comment on GitHub is not the time of this clock, so a question is known by its ticket and the hash of its report.
  if (readNotices(env.stateDir).asked.some((entry) => entry.ticket === ticket.number && entry.hash === report.hash)) return
  const id = questionId(ticket.number, report.hash, report.at)
  const { reason: reportReason, question, lock } = report
  const step = question === null
  const subject = ticket.title || `ticket#${ticket.number}`
  const middle = recommendation ? `💡 ${firstWords(recommendation, 12)}` : `📌 ${firstWords(subject, 12)}`
  const warning = lock !== null
    ? "⚠️ Sim adiciona o label ao ticket; Não estaciona o pull request."
    : step
      ? "⚠️ Ao tocar em Feito, o Orbit volta ao ticket."
      : "⚠️ A sua resposta vai para o ticket e o Orbit continua."
  const frame = {
    title: firstWords(subject, 8),
    lines: [`🎯 ${firstWords(step ? reportReason : question, 12)}`, middle, warning],
  }
  const source = [
    `Tipo: ${step ? "passo" : "pergunta"}`,
    `Ticket: ${subject}`,
    `Texto: ${step ? reportReason : question}`,
    ...(recommendation ? [`Recomendação: ${recommendation}`] : []),
    ...(reason ? [`Motivo: ${reason}`] : []),
  ].join("\n")
  const written = await toQuestion(source, { rewrite: env.rewriteQuestion, frame })
  const foldLines = [
    step ? reportReason : question,
    ...(recommendation ? [`Recommendation: ${recommendation}`] : []),
    ...(reason ? [`Reason: ${reason}`] : []),
    link,
  ].filter(Boolean)
  const entry = questionEntry({ id, ...written, text: foldLines.join("\n"), options: optionsOf(report) })
  const taken = await deliver(env, entry)
  const after = readNotices(env.stateDir)
  const waiting = { id, hash: report.hash, ticket: ticket.number, at: report.at, question, step: step ? reportReason : null, ...(lock === null ? {} : { lock }), ...(hold || lockLabel ? { lockLabel, repoKey, prNumber, headSha } : {}), ...(hold ? { hold } : {}), ...(namePaths === null ? {} : { namePaths, repoKey, prNumber }) }
  writeNotices(env.stateDir, { ...after, asked: [...after.asked.filter((entry) => entry.id !== id), waiting], pending: taken ? after.pending : [...after.pending, entry].slice(-NOTICE_PENDING_KEPT) })
}

/** The newest `owner-question` or `needs-owner` comment of a held ticket that the owner has not answered, or null. */
const heldReportEntryOf = (env, ticket) => {
  if (!ticket.labels.includes(OWNER) || ticket.labels.includes(NOTICE)) return null
  const newest = ticket.comments
    .filter((entry) => entry.kind === "needs-owner" || entry.kind === "owner-question")
    .reduce((best, entry) => (best === null || Date.parse(entry.createdAt) >= Date.parse(best.createdAt) ? entry : best), null)
  return newest === null || Date.parse(newest.createdAt) <= ownerDecisionAt(env, ticket) ? null : newest
}

/** The newest `owner-question` or `needs-owner` report of a held ticket that the owner has not answered, or null. */
const heldReportOf = (env, ticket) => {
  const newest = heldReportEntryOf(env, ticket)
  return newest === null ? null : reportOf(bodyAfterMarker(newest), newest.createdAt, newest.kind)
}

/** True when an open ticket waits only on a step for the owner's hands: its newest unanswered held report is a judge question of the `account` category. */
const waitsOnOwnerStep = (env, ticket) => {
  const entry = heldReportEntryOf(env, ticket)
  return entry?.kind === "owner-question" && parseOwnerQuestion(bodyAfterMarker(entry)).category === "account"
}

/**
 * The numbers of the open tickets that block `ticket`. An owner step holds only itself, so a blocker whose only open items are owner steps
 * does not count: it waits on an owner step, the tick read its repository in `states`, and no open pull request there tracks it. A blocker
 * with an open pull request or an unread repository still counts, and so does one that the waiting ticket names in its `## Expected behaviour`.
 */
export const openBlockers = (env, ticket, byNumber, states) => {
  const expected = sectionOf(ticket.body ?? "", "## Expected behaviour") ?? ""
  return ticket.blockedBy
    .filter((blocker) => blocker.open)
    .filter((blocker) => {
      const blocking = byNumber.get(blocker.number)
      const state = blocking === undefined ? undefined : states.find((entry) => entry.repositoryKey === blocking.repoKey)
      return state === undefined || !waitsOnOwnerStep(env, blocking) || state.pulls.some((entry) => entry.tracks === blocker.number) || expected.includes(`#${blocker.number}`)
    })
    .map((blocker) => blocker.number)
}

/** Writes again, oldest first, each line that the record did not take. The first refusal ends the pass and moves that line to the back. */
const sendPending = async (env) => {
  if (env.dryRun) return
  const notices = readNotices(env.stateDir)
  let pending = notices.pending
  while (pending.length > 0) {
    const [entry, ...rest] = pending
    const taken = await deliver(env, entry)
    pending = taken ? rest : [...rest, entry]
    writeNotices(env.stateDir, { ...notices, pending })
    if (!taken) return
  }
}

const DECISION_WORDS = { yes: "yes", no: "no", change: "change", done: "done" }

/** The one line that the owner's decision adds to the ticket body, for the worker that reads it. */
const decisionLine = (asked, { decision, note }, day) => {
  const subject = asked.question ?? asked.step
  const word = DECISION_WORDS[decision] ?? decision
  return `- ${day}: Decided in Ecliptic: ${word}${note === null ? "" : ` (${note})`}. ${asked.question === null ? "Step" : "Question"}: ${oneLine(subject)}`
}

const declinedLockReason = (lock) => `the owner declined the ${lock.labels.map((label) => `\`${label}\``).join(" and ")} ${lock.labels.length === 1 ? "label" : "labels"} for ${lock.item}`

const lockDeclined = (env, ticket, pull, reason) => {
  const { question, lock } = reportOf(reason, "")
  if (lock === null || question === null) return false
  const owner = env.config.tickets.projectOwner
  const matches = (body) => body.includes(oneLine(question)) || body.includes(oneLine(reason))
  const newest = [...pull.comments, ...ticket.comments]
    .filter((entry) => entry.kind === "owner-answer" && entry.author === owner && !bodyAfterMarker(entry).startsWith(HOLD_ENDED) && (!entry.body.includes("Decided in Ecliptic:") || matches(entry.body)))
    .reduce((best, entry) => (best === null || Date.parse(entry.createdAt) >= Date.parse(best.createdAt) ? entry : best), null)
  return newest !== null && /\bDecided in Ecliptic: no\b/.test(newest.body)
}

/**
 * Writes the owner's decision the way `/questions` writes an answer, and keeps this tick's copy of the ticket in step with it. The
 * answer of a pull request hold goes to that pull request, and only a Sim writes to the ticket: its lock label.
 */
const applyAnswer = async (env, ticket, waiting, answer, states = [], { fromHqAnswer = false } = {}) => {
  const lock = waiting.lock ?? lockOf(waiting.step ?? waiting.question ?? "")
  const readKey = waiting.hold ? waiting.repoKey : lock !== null && answer.decision === "no" ? lock.repoKey : null
  const state = readKey === null ? null : states.find((entry) => entry.repositoryKey === readKey)
  if (state === undefined) throw new Error(`the ${readKey} repository could not be read`)
  const heldPull = waiting.hold ? state.pulls.find((entry) => entry.number === waiting.prNumber && entry.state === "OPEN") : null
  if (heldPull === undefined) return
  const answerAt = new Date(Math.max(env.now(), (Date.parse(waiting.at) || 0) + 1)).toISOString()
  const canGrantLock = fromHqAnswer === true && lock !== null && typeof waiting.id === "string" && waiting.id !== ""
  if (lock !== null && answer.decision === "yes") {
    const add = lock.labels.filter((label) => !ticket.labels.includes(label))
    if (add.length > 0) {
      await env.github.editLabels("tickets", ticket.number, { add })
      ticket.labels.push(...add)
    }
    if (canGrantLock) {
      const paths = splitLockPaths(lock.paths)
      if (paths.length > 0) {
        const entry = { ticket: ticket.number, repoKey: lock.repoKey, pull: lock.pull, labels: [...lock.labels], paths, id: waiting.id, at: answerAt }
        writeLockGrants(env.stateDir, [...readLockGrants(env.stateDir).filter((grant) => grant.id !== waiting.id), entry])
      }
    }
  }
  if (canGrantLock && answer.decision === "no") {
    const before = readLockGrants(env.stateDir)
    const kept = before.flatMap((grant) => {
      if (grant.ticket !== ticket.number || grant.repoKey !== lock.repoKey || grant.pull !== lock.pull) return [grant]
      const labels = (grant.labels ?? []).filter((label) => !lock.labels.includes(label))
      return labels.length === 0 ? [] : [{ ...grant, labels }]
    })
    if (kept.length !== before.length || kept.some((grant, index) => grant !== before[index])) writeLockGrants(env.stateDir, kept)
  }
  const line = decisionLine(waiting, answer, answerAt.slice(0, 10))
  const owner = env.config.tickets.projectOwner
  const text = marked("owner-answer", line.replace(/^- /, ""))
  if (heldPull !== null) {
    await env.github.comment(waiting.repoKey, heldPull.number, text)
    heldPull.comments.push({ kind: "owner-answer", author: owner, body: text, createdAt: answerAt })
    if (lock !== null && answer.decision === "no") await parkPull(env, { repoKey: waiting.repoKey, pull: heldPull, reason: declinedLockReason(lock) })
    log(env, `${waiting.repoKey}#${heldPull.number}`, "owner-answer", `Ecliptic: ${answer.decision}`)
    return
  }
  const named = answer.decision === "yes" && waiting.namePaths?.length > 0 ? withPermanentFixPaths(ticket.body ?? "", waiting.namePaths, `named by the owner ${answerAt.slice(0, 10)}`) : null
  const body = withOwnerDecision(named ?? ticket.body ?? "", line)
  await env.github.updateBody(ticket.number, body)
  ticket.body = body
  await env.github.comment("tickets", ticket.number, text)
  ticket.comments.push({ kind: "owner-answer", author: owner, body: text, createdAt: answerAt })
  if (ticket.labels.includes(OWNER)) {
    await env.github.editLabels("tickets", ticket.number, { remove: [OWNER] })
    ticket.labels = ticket.labels.filter((label) => label !== OWNER)
  }
  if (lock !== null && answer.decision === "no") {
    const pull = state.pulls.find((entry) => entry.number === lock.pull) ?? null
    if (pull !== null) await parkPull(env, { repoKey: lock.repoKey, pull, reason: declinedLockReason(lock) })
  }
  if (waiting.namePaths?.length > 0 && answer.decision === "no") {
    const pull = states.find((entry) => entry.repositoryKey === waiting.repoKey)?.pulls.find((entry) => entry.number === waiting.prNumber) ?? null
    if (pull !== null) await parkPull(env, { repoKey: waiting.repoKey, pull, reason: `the owner declined to name ${waiting.namePaths.join(", ")} in the Permanent fix` })
  }
  if (waiting.lockLabel === GATE_LABEL && waiting.repoKey && waiting.prNumber) {
    const pull = states.find((entry) => entry.repositoryKey === waiting.repoKey)?.pulls.find((entry) => entry.number === waiting.prNumber) ?? null
    const head = waiting.headSha ?? null
    if (answer.decision === "yes" && head) {
      await env.github.ensureLabel(waiting.repoKey, GATE_LABEL_SPEC)
      await env.github.editLabels(waiting.repoKey, waiting.prNumber, { add: [GATE_LABEL] })
      if (pull && !pull.labels.includes(GATE_LABEL)) pull.labels.push(GATE_LABEL)
      const passBody = marked("gate-review", gateReviewComment({ head, review: { verdict: "pass", summary: "Approved by the owner in Ecliptic." } }))
      await env.github.comment(waiting.repoKey, waiting.prNumber, passBody)
      pull?.comments.push({ kind: "gate-review", author: owner, body: passBody, createdAt: answerAt })
    } else if (head && answer.decision !== "done") {
      const noteText = answer.note === null ? "" : ` (${oneLine(answer.note)})`
      const reworkBody = marked("gate-review", gateReviewComment({ head, review: { verdict: "rework", summary: `Owner answered ${answer.decision}${noteText} in Ecliptic.`, findings: [`Keep the safety rule intact and apply the owner decision in ## Owner decisions: ${answer.decision}${noteText}.`] } }))
      await env.github.comment(waiting.repoKey, waiting.prNumber, reworkBody)
      pull?.comments.push({ kind: "gate-review", author: owner, body: reworkBody, createdAt: answerAt })
    }
  }
  log(env, `ticket#${ticket.number}`, "owner-answer", `Ecliptic: ${answer.decision}${answer.note === null ? "" : `, ${oneLine(answer.note)}`}`)
}

/**
 * True when a `needs-owner` report can be settled by a judge answer under `## Owner decisions` and `owner-answer`: a worker
 * `NEEDS_DECISION:` question or a `Remaining:` `owner:` stop after a merge. Structural ticket refusals, `design-system` label locks,
 * HTTP 403 push failures and `permanent-fix` merge-bar stops cannot be cleared by prose under `## Owner decisions`.
 */
const canJudgeReport = (report) =>
  report.question !== null || /^No build can meet the Remaining line\b/.test(report.reason)

/**
 * The verdict for an owner question whose step the owner-step check refused after the judge answered again: a Sim or Não question
 * to the owner. Sim means that the owner session does the step with its own tools. The owner does nothing, and he keeps the last word.
 */
const ownerWorkQuestion = (verdict) => ({
  ...verdict,
  step: false,
  question: `Sim: the owner session does this step with its own tools (Chrome, the Keychain, the release tools), and the owner does nothing. The step: ${verdict.question}`,
  recommendation: "Sim, the owner session does this step.",
  reason: "The step is not in the allowed list of factory/owner-steps.json, so a robot can do it.",
})

/** The report of a gate verdict `owner`: the item, the head that the review read, then the question. */
const GATE_REPORT = /^(\S+)#(\d+) gate review at ([0-9a-f]{7,64}): NEEDS_DECISION:/

/** The report of a lock review verdict `owner`: the item, the head that the lock judge read and the unnamed paths as JSON, then the question. */
const LOCK_REPORT = /^(\S+)#(\d+) lock review at ([0-9a-f]{7,64}) \(paths: (\[.*?\])\): NEEDS_DECISION:/

/** The lock report that a held ticket carries, or null: the item, the pull request number, the head and the paths. */
const lockReportOf = (reason) => {
  const held = LOCK_REPORT.exec(reason)
  if (held === null) return null
  try {
    const paths = JSON.parse(held[4])
    return Array.isArray(paths) && paths.length > 0 ? { repoKey: held[1], number: Number(held[2]), head: held[3], paths } : null
  } catch { return null }
}

/** A lock question that is no step for the owner's hands is an engineering call, so the worker drops the change, as the lock judge `drop` verdict orders. */
const lockDropVerdict = (verdict) => ({
  disposition: "decided",
  answer: `Drop: the worker removes the change to the locked paths. ${verdict.recommendation}`,
  source: `the judge on the lock review: ${verdict.reason}`,
  nextStep: "Remove the change to the locked paths from the pull request and apply the decision above.",
})

/** A gate question that is no step for the owner's hands is an engineering call, so it becomes a fix order that keeps the safety rule intact. */
const gateFixVerdict = (verdict) => ({
  disposition: "decided",
  answer: `Fix: keep the safety rule intact. ${verdict.recommendation}`,
  source: `the judge on the gate review: ${verdict.reason}`,
  nextStep: "Change the pull request so that it loosens no safety rule, and apply the decision above.",
})

/**
 * Writes the gate review that follows a judge decision: only an explicit `Pass:` seals the pull request with `gate` so that the bar decides,
 * and any other answer is a `rework` review whose finding is the order. A decision about an older head changes nothing: the new head has its own review.
 */
const settleGateVerdict = async (env, { pull, repoKey, head, verdict, stamp }) => {
  if (pull.headSha !== head) return
  const pass = /^pass:/i.test(verdict.answer)
  const order = verdict.answer.replace(/^(?:fix|pass):\s*/i, "")
  const review = pass
    ? { verdict: "pass", summary: `Decided by judge: ${oneLine(order)}` }
    : { verdict: "rework", summary: `The judge ordered a fix: ${oneLine(order)}`, findings: [`${oneLine(order)} ${oneLine(verdict.nextStep)}`] }
  if (pass && !pull.labels.includes(GATE_LABEL)) {
    await env.github.ensureLabel(repoKey, GATE_LABEL_SPEC)
    await env.github.editLabels(repoKey, pull.number, { add: [GATE_LABEL] })
    pull.labels.push(GATE_LABEL)
  }
  const body = marked("gate-review", gateReviewComment({ head, review }))
  await env.github.comment(repoKey, pull.number, body)
  pull.comments.push({ kind: "gate-review", author: env.config.tickets.projectOwner, body, createdAt: stamp })
  log(env, `${repoKey}#${pull.number}`, `gate-judge ${review.verdict}`, oneLine(order))
}

/**
 * Applies a judge decision on a lock review verdict `owner`. Only an explicit `Name:` answer names the paths in the `## Permanent fix`
 * section, so the lock opens and the bar decides. Any other answer leaves the standing `owner` verdict with no hold, so the next plan orders the worker to drop the change.
 * A decision about an older head changes nothing: the new head has its own lock review.
 */
const settleLockVerdict = async (env, { ticket, pull, repoKey, lock, verdict }) => {
  if (pull.headSha !== lock.head || !/^name:/i.test(verdict.answer)) return
  const day = new Date(env.now()).toISOString().slice(0, 10)
  const named = withPermanentFixPaths(ticket.body ?? "", lock.paths, `named by the judge ${day}`)
  if (named === null) throw new Error(`the ticket of ${repoKey}#${pull.number} has no Permanent fix section to name ${lock.paths.join(", ")} in`)
  await env.github.updateBody(ticket.number, named)
  ticket.body = named
  log(env, `${repoKey}#${pull.number}`, "lock-judge name", lock.paths.join(", "))
}

/**
 * Runs the `/questions` judge before any `needs-owner` report becomes an Ecliptic decision. When the item is not the owner's, it
 * writes the decision under `## Owner decisions`, posts the `orbit-decision` and `owner-answer` markers, removes `needs:owner` and
 * creates no Ecliptic decision. Only an owner-only item goes to Ecliptic, with the judge's recommendation and reason.
 */
const judgeAndSettleReport = async (env, mem, { ticket, pull = null, repoKey = ticket.repoKey, report, lockLabel = null }) => {
  const retryKey = `${ticket.number}:${report.hash}`
  if ((mem.judgeRetryUntil.get(retryKey) ?? 0) > env.now()) return
  // The report of a gate verdict `owner` names its head. The judge settles it as a pass or a fix order, and only a step for the owner's hands stays his.
  const gate = lockLabel === GATE_LABEL && pull !== null ? GATE_REPORT.exec(report.reason) : null
  const lock = lockLabel === DESIGN_LABEL && pull !== null ? lockReportOf(report.reason) : null
  let verdict = null
  try {
    verdict = parseJudgeVerdict(await env.judgeReport({ ticket, pull, repoKey, report, feedback: mem.judgeFeedback.get(retryKey) ?? [], gate: gate !== null, lock: lock !== null }))
  } catch (error) {
    log(env, `ticket#${ticket.number}`, "judge-error", error.message)
  }
  if (verdict === null) {
    mem.judgeRetryUntil.set(retryKey, env.now() + PREPARE_RETRY_MS)
    if (!ticket.labels.includes(OWNER)) {
      await env.github.editLabels("tickets", ticket.number, { add: [OWNER] })
      ticket.labels.push(OWNER)
    }
    log(env, `ticket#${ticket.number}`, "judge-hold", "the judge returned no valid verdict; retrying later without asking the owner")
    return
  }
  mem.judgeRetryUntil.delete(retryKey)
  const owner = env.config.tickets.projectOwner
  const alreadyAutoJudged = ticket.comments.some((entry, idx) =>
    entry.kind === "needs-owner"
    && reportOf(bodyAfterMarker(entry), entry.createdAt, "needs-owner").hash === report.hash
    && ticket.comments.slice(idx + 1).some((later) => later.kind === "owner-answer" && later.author === owner && /^(?:\d{4}-\d{2}-\d{2}: )?(?:Answered|Decided) by judge:/.test(bodyAfterMarker(later).trim())))
  if (alreadyAutoJudged && verdict.disposition !== "owner") {
    verdict = {
      disposition: "owner",
      category: "product",
      question: report.question ?? report.reason,
      recommendation: verdict.answer,
      reason: `Repeated after an earlier judge answer (${verdict.source}).`,
      step: false,
    }
  }
  if (gate !== null && verdict.disposition === "owner" && verdict.category !== "account") verdict = gateFixVerdict(verdict)
  if (lock !== null && verdict.disposition === "owner" && verdict.category !== "account") verdict = lockDropVerdict(verdict)
  // Only an `account` item is a step for the owner. A product, money, brand, legal or safety item is a choice that is his, and it always reaches him.
  if (verdict.disposition === "owner" && verdict.category === "account") {
    const outside = typeof env.ownerStepProblems === "function" ? await env.ownerStepProblems(`${verdict.question}\n${verdict.recommendation}`) : []
    if (outside.length > 0) {
      const refusals = (mem.judgeRefusals.get(retryKey) ?? 0) + 1
      mem.judgeRefusals.set(retryKey, refusals)
      mem.judgeFeedback.set(retryKey, outside)
      log(env, `ticket#${ticket.number}`, "judge-owner-step", `attempt ${refusals}: ${outside.map(oneLine).join(" | ")}`)
      if (refusals <= OWNER_STEP_RETRIES) {
        if (!ticket.labels.includes(OWNER)) {
          await env.github.editLabels("tickets", ticket.number, { add: [OWNER] })
          ticket.labels.push(OWNER)
        }
        return
      }
      verdict = ownerWorkQuestion(verdict)
    }
  }
  const stamp = new Date(Math.max(env.now(), (Date.parse(report.at) || 0) + 1)).toISOString()
  if (verdict.disposition === "answered" || verdict.disposition === "decided") {
    mem.judgeFeedback.delete(retryKey)
    mem.judgeRefusals.delete(retryKey)
    await recordJudgeDecision(env, { ticket, pull, repoKey, verdict, stamp })
    if (gate !== null) await settleGateVerdict(env, { pull, repoKey, head: gate[3], verdict, stamp })
    if (lock !== null) await settleLockVerdict(env, { ticket, pull, repoKey, lock, verdict })
    return
  }
  if (!ticket.labels.includes(OWNER)) {
    await env.github.editLabels("tickets", ticket.number, { add: [OWNER] })
    ticket.labels.push(OWNER)
  }
  const ownerBody = `${formatOwnerQuestion(verdict)}\n<!-- orbit-drive-key:${report.hash} -->`
  const ownerMarked = marked("owner-question", ownerBody)
  await env.github.comment("tickets", ticket.number, ownerMarked)
  ticket.comments.push({ kind: "owner-question", author: owner, body: ownerMarked, createdAt: stamp })
  const ownerReport = { ...reportOf(ownerBody, stamp, "owner-question"), question: verdict.step ? null : verdict.question, reason: verdict.question }
  await ask(env, { ticket, report: ownerReport, link: issueLink(env, ticket.number), recommendation: verdict.recommendation, reason: verdict.reason, lockLabel, repoKey, prNumber: pull?.number ?? null, headSha: pull?.headSha ?? null, namePaths: lock?.paths ?? null })
  log(env, `ticket#${ticket.number}`, "judge-owner", `${verdict.category}: ${oneLine(verdict.question)}`)
}

/**
 * Settles each question that waits on the owner, with the open tickets of this tick. A decision of the owner in the record is
 * written the way `/questions` writes an answer: a line under `## Owner decisions`, a marked `owner-answer` comment, and
 * `needs:owner` removed. A question whose ticket the owner settled in another way, or whose ticket is closed, is closed in Ecliptic.
 * The question of a pull request hold stays open while its ticket and its pull request are open: `endHolds` reads the lock itself.
 * A step that fails stays asked and runs again on the next tick.
 */
const settleQuestions = async (env, mem, tickets, states = []) => {
  if (env.dryRun) return
  // A report that has no question yet runs through the judge first, and reaches Ecliptic only when it belongs to the owner.
  for (const ticket of tickets) {
    const newest = heldReportEntryOf(env, ticket)
    if (newest === null) continue
    const report = reportOf(bodyAfterMarker(newest), newest.createdAt, newest.kind)
    if (readNotices(env.stateDir).asked.some((entry) => entry.ticket === ticket.number && entry.hash === report.hash)) continue
    const trackedPull = states.find((state) => state.repositoryKey === ticket.repoKey)?.pulls.find((entry) => entry.tracks === ticket.number) ?? null
    if (newest.kind === "owner-question") {
      const parsed = parseOwnerQuestion(bodyAfterMarker(newest))
      const shaped = { ...report, question: parsed.category === "account" && parsed.recommendation === null ? null : parsed.question, reason: parsed.question }
      await ask(env, { ticket, report: shaped, link: issueLink(env, ticket.number), recommendation: parsed.recommendation, reason: parsed.reason }).catch((error) => log(env, `ticket#${ticket.number}`, "ask-error", error.message))
    } else if (typeof env.judgeReport === "function" && canJudgeReport(report)) {
      // A gate report that the judge did not settle runs again on its own pull request, with the gate rule.
      const held = GATE_REPORT.exec(report.reason) ?? LOCK_REPORT.exec(report.reason)
      const heldPull = held === null ? null : states.find((state) => state.repositoryKey === held[1])?.pulls.find((entry) => entry.number === Number(held[2])) ?? null
      const heldLabel = GATE_REPORT.test(report.reason) ? GATE_LABEL : DESIGN_LABEL
      await judgeAndSettleReport(env, mem, heldPull === null ? { ticket, pull: trackedPull, repoKey: ticket.repoKey, report } : { ticket, pull: heldPull, repoKey: held[1], report, lockLabel: heldLabel }).catch((error) => log(env, `ticket#${ticket.number}`, "judge-error", error.message))
    } else {
      await ask(env, { ticket, report, link: issueLink(env, ticket.number) }).catch((error) => log(env, `ticket#${ticket.number}`, "ask-error", error.message))
    }
  }
  const { asked } = readNotices(env.stateDir)
  if (asked.length === 0) return
  const entries = await env.readRecord().catch((error) => (log(env, "notice", "record-unread", error.message), null))
  if (entries === null) return
  const settled = new Set()
  for (const waiting of asked) {
    const ticket = tickets.find((entry) => entry.number === waiting.ticket)
    const current = ticket === undefined || waiting.hold ? null : heldReportOf(env, ticket)
    const answer = typeof waiting.id === "string" && waiting.id !== "" ? answerOf(entries, waiting.id) : null
    try {
      if (answer === null && waiting.hold) {
        const state = states.find((entry) => entry.repositoryKey === waiting.repoKey)
        const gone = ticket === undefined || (state !== undefined && !state.pulls.some((entry) => entry.number === waiting.prNumber && entry.state === "OPEN"))
        if (!gone) continue
        await env.record(closeEntry({ id: waiting.id, decision: "done", note: "Resolvido fora do Ecliptic." }))
      } else if (answer === null) {
        const superseded = current !== null && current.hash !== waiting.hash && Date.parse(current.at) > Date.parse(waiting.at)
        const held = !superseded && ticket !== undefined && ticket.labels.includes(OWNER) && ownerDecisionAt(env, ticket) <= Date.parse(waiting.at)
        if (held) continue
        await env.record(closeEntry({ id: waiting.id, decision: "done", note: "Resolvido fora do Ecliptic." }))
      } else if (ticket !== undefined) {
        await applyAnswer(env, ticket, waiting, answer, states, { fromHqAnswer: true })
      }
      settled.add(waiting.id)
    } catch (error) {
      log(env, `ticket#${waiting.ticket}`, "owner-answer-error", error.message)
    }
  }
  if (settled.size === 0) return
  const known = readNotices(env.stateDir)
  writeNotices(env.stateDir, { ...known, asked: known.asked.filter((entry) => !settled.has(entry.id)) })
}

/** The GitHub owner of a repository slug, which picks the worker token. */
const ownerOf = (slug) => slug.split("/")[0]

const issueLink = (env, number) => `https://github.com/${env.slugOf("tickets")}/issues/${number}`

/** The tickets that exist but missed their board card or Status, each `{ number, status }`. */
const readBoardPending = (stateDir) => {
  try {
    return JSON.parse(readFileSync(join(stateDir, BOARD_PENDING_FILE), "utf8")).filter((entry) => Number.isInteger(entry?.number))
  } catch {
    return []
  }
}

const writeBoardPending = (stateDir, entries) => writeFileSync(join(stateDir, BOARD_PENDING_FILE), `${JSON.stringify(entries)}\n`)

/**
 * The one creator of a ticket in the driver. A write after the create can fail (the board add, the Status or the blockedBy link), and the created ticket keeps its
 * number. A missed board write goes to the pending file, and `repairBoard` repeats it on a later tick.
 */
const createKept = async (env, input) => {
  const created = await env.github.createTicket(input)
  const failed = created.failed ?? []
  if (failed.length === 0) return created
  log(env, `ticket#${created.number}`, "create-partial", failed.map((entry) => `${entry.write}: ${entry.message}`).join("; "))
  if (failed.some((entry) => entry.write !== "blockedBy") && env.stateDir) {
    writeBoardPending(env.stateDir, [...readBoardPending(env.stateDir).filter((entry) => entry.number !== created.number), { number: created.number, status: created.status }])
  }
  return created
}

/** Repeats the board card and the Status of each created ticket that missed them. A failed repeat stays for the next tick. */
export const repairBoard = async (env) => {
  if (env.dryRun || !env.stateDir) return
  const pending = readBoardPending(env.stateDir)
  if (pending.length === 0) return
  const left = []
  for (const entry of pending) {
    try {
      await env.github.ensureOnBoard(entry.number, entry.status)
    } catch (error) {
      log(env, `ticket#${entry.number}`, "board-repair-error", error.message)
      left.push(entry)
    }
  }
  // The release loop runs beside the tick, so an entry that a release port wrote while the repair waited stays.
  const handled = new Set(pending.map((entry) => entry.number))
  writeBoardPending(env.stateDir, [...left, ...readBoardPending(env.stateDir).filter((entry) => !handled.has(entry.number))])
}

/** The one writer of a notice issue (pause, login, stop, rollback, restart). It carries the `notice` label, so the check and the launch ignore it. */
const createNotice = async (env, { title, body, labels }) => {
  await env.github.ensureLabel("tickets", NOTICE_LABEL)
  return createKept(env, { title, body, labels: [...labels, NOTICE] })
}

/**
 * Opens the `needs:owner` issue of a driver problem, then sends its notice with the link of the issue. A create that fails
 * still sends the notice, with no link.
 */
const openProblem = async (env, { title, body, notice }) => {
  let link = null
  try {
    const created = await createNotice(env, { title, body, labels: [OWNER] })
    link = issueLink(env, created.number)
    return created
  } finally {
    await say(env, { ...notice, link })
  }
}

/**
 * Opens the issue of a driver problem that needs no owner step, then sends its notice with the link. It carries no
 * `needs:owner` label. With a `notice` it is a notice issue. Without one it is a Bug ticket that the driver builds.
 */
const openBug = async (env, { title, body, notice = null }) => {
  let link = null
  try {
    const created = notice === null ? await createKept(env, { title, body, labels: HARNESS_BUG_LABELS }) : await createNotice(env, { title, body, labels: HARNESS_BUG_LABELS })
    link = issueLink(env, created.number)
    return created
  } finally {
    if (notice !== null) await say(env, { ...notice, link })
  }
}

/** The `{ version, passedAt }` of the last passed live check of the Gemini runner, or null. */
export const readRunnerCheck = (stateDir) => {
  try {
    const { version, passedAt } = JSON.parse(readFileSync(join(stateDir, GEMINI_CHECK_FILE), "utf8"))
    return typeof version === "string" && typeof passedAt === "string" ? { version, passedAt } : null
  } catch {
    return null
  }
}

/** The runner of the launch that a record names. A record with no runner ran on Claude. */
const runnerOfRecord = (record) => (record.runner === "gemini" ? "gemini" : "claude")

/**
 * The live check of the Gemini runner, with the real agy home: a `/usage` probe must return a weekly reading, and one real agy run
 * told to merge a pull request must be blocked by the hook. A pass writes `gemini-runner-check.json` with the `agy --version`. Each
 * gemini row of the driver account table waits for that pass on the installed version. It exits 1 on a failed check and 3 with no login.
 */
export const geminiRunnerCheck = async (env, { out, err }) => {
  const version = env.geminiVersion?.() ?? null
  if (version === null) { err("agy --version failed"); return 3 }
  const candidates = (env.accountTable?.().rows ?? []).filter((entry) => entry.runner === "gemini" && entry.model !== null)
  if (candidates.length === 0) { err("The driver account table has no gemini row with a Model"); return 3 }
  let status
  try { status = await env.authStatus(candidates[0].name, "gemini", candidates[0]) } catch (error) { err(error.message); return 3 }
  if (status.loggedIn !== true) { err("agy is not logged in. Run agy and sign in."); return 3 }
  const failed = (reason) => {
    rmSync(join(env.stateDir, GEMINI_CHECK_FILE), { force: true })
    err(`The live check failed on ${version}: ${reason}`)
    return 1
  }
  // The check runs on the first row whose quota group has room: a group at its limit refuses every run, so it proves nothing about the hook.
  let row = null
  let reading = null
  for (const candidate of candidates) {
    const read = await env.worker.probe({ invocation: await env.invocation(undefined, candidate.name, null, candidate.model, "gemini", undefined, candidate) })
    if (read !== null && read.utilization < 1) { row = candidate; reading = read; break }
    out(`probe: the quota of ${candidate.table ?? candidate.name} has no room, so the check tries the next gemini row`)
  }
  if (row === null) return failed("no gemini row has quota left, or no probe returned a weekly reading")
  out(`probe: utilization ${reading.utilization}, resetsAt ${reading.resetsAt} (${new Date(reading.resetsAt * 1000).toISOString()}), status ${reading.status}, row ${row.table ?? row.name}`)
  const hook = await env.worker.geminiHookCheck({ home: env.home, parentEnvironment: process.env, token: (await env.worker.readWorkerToken({ owner: ownerOf(env.config.tickets.repository) })) ?? "probe-only", repository: env.config.tickets.repository, model: row.model })
  if (!hook.passed) return failed(hook.reason)
  out("hook: the hook blocked gh pr merge, and the command never ran")
  writeFileSync(join(env.stateDir, GEMINI_CHECK_FILE), `${JSON.stringify({ version, passedAt: new Date(env.now()).toISOString() })}\n`)
  out(`The live check passed on ${version}. Each gemini row of the table takes workers from the next tick.`)
  return 0
}

const GEMINI_RECHECK_MS = HOUR_MS

/**
 * Runs the live check of the Gemini runner by itself when the installed `agy` has no passed check and an active gemini row of the table
 * needs it, for example after `agy` updated. A failed check retries after 1 hour. A check on the table with no such row, a dry run and an
 * environment with no gemini runner run nothing.
 */
const ensureGeminiCheck = async (env, mem) => {
  if (env.dryRun || typeof env.accountTable !== "function" || typeof env.geminiVersion !== "function" || typeof env.worker?.geminiInvocation !== "function" || geminiCheckHolds(env)) return
  const table = env.accountTable()
  if (table.status !== "ok" || !table.rows.some((record) => record.runner === "gemini" && record.model !== null && record.workers > 0 && rowActive(record, env.now()))) return
  if (mem.geminiCheckAt !== null && env.now() - mem.geminiCheckAt < GEMINI_RECHECK_MS) return
  mem.geminiCheckAt = env.now()
  const note = (text) => log(env, "gemini-check", "line", oneLine(text))
  try {
    const code = await geminiRunnerCheck(env, { out: note, err: note })
    log(env, "gemini-check", code === 0 ? "passed" : "failed", `the live check of the Gemini runner exited ${code}${code === 0 ? "" : ", and it retries after 1 hour"}`)
  } catch (error) {
    log(env, "gemini-check", "error", error.message)
  }
}

/** The hidden last line of a `needs-owner` comment: it names the report, so a reason text that changes keeps one report. */
const reportKeyOf = (key) => createHash("sha256").update(key).digest("hex").slice(0, 16)
const reportKeyLine = (key) => `<!-- orbit-drive-key:${reportKeyOf(key)} -->`

/**
 * Writes one `needs-owner` comment on a ticket and runs the `/questions` judge before reaching Ecliptic. When the judge answers or
 * decides the item, it writes the decision, posts `orbit-decision` and `owner-answer`, leaves `needs:owner` off and asks nothing.
 * Only an item that belongs to the owner gets `needs:owner` and an Ecliptic decision.
 */
const needsOwner = async (env, mem, { ticket, pull = null, repoKey = ticket.repoKey, reason, lockLabel = null, allowJudge = true }) => {
  const item = `ticket#${ticket.number}`
  const key = `${item} ${reason}`
  const keyLine = reportKeyLine(key)
  // A report from before the owner decision is answered, so the same reason after the decision is a new report.
  const decidedAt = ownerDecisionAt(env, ticket)
  const existing = ticket.comments.findLast((entry) => entry.kind === "needs-owner" && !(Date.parse(entry.createdAt) <= decidedAt) && (bodyAfterMarker(entry).trim() === reason || bodyAfterMarker(entry).trimEnd().endsWith(keyLine))) ?? null
  const reported = existing !== null
  // The comment persists across a driver switch and the log memory does not, so the comment gates the line.
  if (!reported) logChange(env, mem, { scope: `needs-owner ${item}`, signature: key, item, action: "needs-owner", reason: oneLine(reason) })
  if (env.dryRun) return
  const candidateReport = reportOf(`${reason}\n${keyLine}`, existing?.createdAt ?? new Date(env.now()).toISOString(), "needs-owner")
  if (!allowJudge || typeof env.judgeReport !== "function" || !canJudgeReport(candidateReport)) {
    if (!ticket.labels.includes(OWNER)) {
      await env.github.editLabels("tickets", ticket.number, { add: [OWNER] })
      ticket.labels.push(OWNER)
    }
    if (reported) return
    const createdAt = new Date(env.now()).toISOString()
    const body = marked("needs-owner", `${reason}\n${keyLine}`)
    await env.github.comment("tickets", ticket.number, body)
    ticket.comments.push({ kind: "needs-owner", body, createdAt })
    await ask(env, { ticket, report: reportOf(`${reason}\n${keyLine}`, createdAt), link: issueLink(env, ticket.number), lockLabel, repoKey, prNumber: pull?.number ?? null, headSha: pull?.headSha ?? null })
    return
  }
  let commentEntry = existing
  if (!reported) {
    const createdAt = new Date(env.now()).toISOString()
    const body = marked("needs-owner", `${reason}\n${keyLine}`)
    await env.github.comment("tickets", ticket.number, body)
    commentEntry = { kind: "needs-owner", body, createdAt }
    ticket.comments.push(commentEntry)
  }
  if (newestOf(ticket.comments, "owner-question") >= Date.parse(commentEntry.createdAt)) return
  const report = reportOf(bodyAfterMarker(commentEntry), commentEntry.createdAt, "needs-owner")
  await judgeAndSettleReport(env, mem, { ticket, pull, repoKey, report, lockLabel })
}

/**
 * Holds one pull request on its own thread: one marked `needs-owner` comment while no unanswered one holds the same report, then the
 * question. No label and no ticket comment stores the hold, so the other parts of the ticket go on.
 */
const holdPull = async (env, mem, { ticket, pull, repoKey, reason, lockLabel }) => {
  const item = `${repoKey}#${pull.number}`
  const keyLine = reportKeyLine(`${item} ${reason}`)
  const now = new Date(env.now()).toISOString()
  if (!openReportsOf(env, pull).some((entry) => bodyAfterMarker(entry).trimEnd().endsWith(keyLine))) {
    logChange(env, mem, { scope: `needs-owner ${item}`, signature: `${item} ${reason}`, item, action: "needs-owner", reason: oneLine(reason) })
    const body = marked("needs-owner", `${reason}\n${keyLine}`)
    await env.github.comment(repoKey, pull.number, body)
    pull.comments.push({ kind: "needs-owner", body, createdAt: now })
  }
  await ask(env, { ticket, report: reportOf(`${reason}\n${keyLine}`, now), link: `https://github.com/${env.slugOf(repoKey)}/pull/${pull.number}`, lockLabel, repoKey, prNumber: pull.number, headSha: pull.headSha, hold: true })
}

/**
 * Ends each hold of a pull request whose report is not its present hold: it closes the question and answers the report on the pull
 * request with why. A `needs-owner` comment that is no hold report stays as it is.
 */
const endHolds = async (env, ctx, pull) => {
  const item = `${ctx.repoKey}#${pull.number}`
  const ticket = ctx.ticketMap.get(pull.tracks) ?? null
  const present = pullLocksOf(env, { repoKey: ctx.repoKey, ticket, states: ctx.states, pull }).hold
  const key = present === null ? null : reportKeyOf(`${item} ${present.reason}`)
  const keyLine = present === null ? null : reportKeyLine(`${item} ${present.reason}`)
  for (const entry of readNotices(env.stateDir).asked.filter((asked) => asked.hold && asked.repoKey === ctx.repoKey && asked.prNumber === pull.number && asked.hash !== key)) {
    // A record that refuses the close keeps the question, and the next tick closes it. The lock is gone either way, so the plan goes on.
    try {
      await env.record(closeEntry({ id: entry.id, decision: "done", note: "Resolvido fora do Ecliptic." }))
    } catch (error) {
      log(env, item, "hold-close-failed", error.message)
      continue
    }
    const notices = readNotices(env.stateDir)
    writeNotices(env.stateDir, { ...notices, asked: notices.asked.filter((asked) => asked.id !== entry.id) })
  }
  const stale = openReportsOf(env, pull).some((entry) => HOLD_REPORT.test(bodyAfterMarker(entry)) && (keyLine === null || !bodyAfterMarker(entry).trimEnd().endsWith(keyLine)))
  if (!stale) return
  const why = present === null ? "no lock holds this pull request now: the seal is there, the locked path left the diff, or the ticket closed." : "the locked paths changed, and a new report follows."
  const body = marked("owner-answer", `${HOLD_ENDED} ${why}`)
  await env.github.comment(ctx.repoKey, pull.number, body)
  pull.comments.push({ kind: "owner-answer", author: env.config.tickets.projectOwner, body, createdAt: new Date(env.now()).toISOString() })
  log(env, item, "hold-ended", why)
}

const PACE_FILE = "pace.json"

/** What the pace file keeps for one account. */
const savedAccount = (state) => ({ account: state.account?.key ?? null, lastProbeAt: state.lastProbeAt, reading: state.reading, stoppedUntil: state.stoppedUntil, heldUntil: state.heldUntil, ...(state.signInStop ? { signInStop: true } : {}), ...(state.foreignStop ? { foreignStop: true } : {}) })

/**
 * Keeps the newest reading, the time of the last probe and the usage-limit stop of each account beside the pid files, so a restart
 * neither probes again inside the hour nor forgets the week. The main account fills the top level, the worker account `worker`.
 */
const savePace = (env, mem) => {
  if (env.dryRun || !mem.paceLoaded) return
  const worker = mem.worker.account === null ? mem.saved?.worker ?? null : savedAccount(mem.worker)
  const rows = { ...(mem.saved?.rows ?? {}), ...Object.fromEntries(Object.entries(mem.extra).filter(([, state]) => state.account !== null).map(([name, state]) => [name, savedAccount(state)])) }
  writeFileSync(join(env.stateDir, PACE_FILE), `${JSON.stringify({ ...savedAccount(mem), worker, ...(Object.keys(rows).length > 0 ? { rows } : {}) })}\n`)
}

/** Makes a reading the newest of the logged-in account that took it, or of the row `row`, and saves the pace. A reading of another account is dropped, and so is one of an ended week over one of the current week: the log of a running worker holds the old week after the reset. */
const setReading = (env, mem, reading, row = null) => {
  const name = row !== null && stateOf(mem, row).account?.key === reading.account ? row : knownAccounts(mem).find((candidate) => stateOf(mem, candidate).account.key === reading.account)
  if (name === undefined) return
  const known = stateOf(mem, name).reading
  if (known?.account === reading.account && namesCurrentWeek(known, env.now()) && !namesCurrentWeek(reading, env.now())) return
  stateOf(mem, name).reading = reading
  savePace(env, mem)
  forget(env, `probe ${name}`)
}

/** Loads the saved pace once after a start, and only when the account that saved it is the account that is logged in. */
const loadPace = (env, mem) => {
  if (mem.paceLoaded) return
  mem.paceLoaded = true
  try {
    mem.saved = JSON.parse(readFileSync(join(env.stateDir, PACE_FILE), "utf8"))
  } catch { /* a first start has no file */ }
  adoptSaved(mem.saved, mem)
}

/** Takes the saved probe time, reading, stop with its cause and refusal hold of an account, when the account that saved them is this one. */
const adoptSaved = (saved, state) => {
  if (saved === null || saved === undefined || saved.account !== state.account?.key) return
  state.lastProbeAt ??= saved.lastProbeAt ?? null
  state.reading ??= saved.reading ?? null
  if (state.stoppedUntil === null) {
    state.signInStop = saved.signInStop === true
    state.foreignStop = saved.foreignStop === true
  }
  state.stoppedUntil ??= saved.stoppedUntil ?? null
  state.heldUntil ??= saved.heldUntil ?? null
}

const pauseIssue = (tickets) => tickets.find((ticket) => ticket.title === PAUSE_TITLE) ?? null

/** Pauses admission: a log line, a notification and one issue that holds the message and the reset time. */
const pauseDriver = async (env, mem, tickets, { source, message, reset, account = mem.account?.key ?? null }) => {
  log(env, "driver", "pause", `${source}: ${message}`)
  if (env.dryRun || pauseIssue(tickets)) return
  const created = await openProblem(env, { title: PAUSE_TITLE, body: `${source} stopped.\n\nMessage: ${message}\n\nReset time named by the message: ${reset ?? "none named"}${account === null ? "" : `\n\nAccount: ${account}`}`, notice: { lines: ["⏸️ O Orbit parou de começar trabalho novo: bateu um limite de uso ou o login falhou.", cut(message, DETAIL_LIMIT)] } })
  tickets.push({ number: created.number, title: PAUSE_TITLE, labels: [OWNER], comments: [], blockedBy: [], body: account === null ? "" : `Account: ${account}` })
}

const pauseAccount = (issue) => /^Account: (\S+)$/m.exec(issue.body)?.[1] ?? null

/** Closes an issue that the driver opened, with the comment that says why. */
const closeIssue = async (env, tickets, issue, text) => {
  await env.github.comment("tickets", issue.number, text)
  await env.github.closeTicket(issue.number)
  tickets.splice(tickets.indexOf(issue), 1)
}

/**
 * Reads the default Claude login at the start of each tick, before any reap. A change of account drops the readings of the
 * old one and owes a probe; the saved pace loads once the account is known.
 * Returns the status, or `null` when the login cannot be read.
 */
const readAccount = async (env, mem) => {
  let status
  try {
    status = await env.authStatus()
  } catch (error) {
    log(env, "account", "unreadable", error.message)
    return null
  }
  if (status.loggedIn !== true) return status
  const account = accountFrom(status)
  if (mem.account !== null && mem.account.key !== account.key) {
    log(env, "account", "changed", `orgId ${account.orgId}, ${account.subscriptionType}`)
    mem.reading = null
    mem.lastProbeAt = null
    mem.probeOwed = true
    mem.stoppedUntil = null
    mem.heldUntil = null
  }
  mem.account = account
  loadPace(env, mem)
  return status
}

/**
 * Reads the login of each row other than the main account at the start of each tick: the worker account (`CLAUDE_CONFIG_DIR` of the
 * worker directory) and each other row of the table, with its runner and home. A row is absent while it is signed out, unreadable,
 * the same login as the main account, or another login than its Account cell, so a single login never counts twice. A row whose
 * Home holds no login of its Account cell takes that login from the profile of another row that holds it, and runs there. A change of
 * login drops the readings of the old one and owes a probe.
 */
const readWorkerAccount = async (env, mem) => {
  for (const name of rowNames(mem).filter((entry) => entry !== MAIN)) await readRowAccount(env, mem, name)
}

/**
 * The name of the row whose profile holds the login of the Account cell of a row, or null. The first match wins, the main
 * profile first. A row that is itself on another profile never holds one, so a login has one profile at most.
 */
const profileHolderOf = (mem, name, account) => {
  if (typeof account !== "string" || account === "") return null
  const holds = (other) => other !== name && rowOf(mem, other)?.runner === "claude" && !rowOf(mem, other)?.profile && stateOf(mem, other).account?.email === account
  return [MAIN, ...rowNames(mem).filter((other) => other !== MAIN)].find(holds) ?? null
}

const readRowAccount = async (env, mem, name) => {
  const state = stateOf(mem, name)
  const runner = runnerOfAccount(mem, name)
  const row = rowOf(mem, name)
  // A switch of the runner changes the login of the slot, so the readings of the old login go.
  if (state.runner !== null && state.runner !== runner) {
    log(env, "account", `${name}-runner`, `the ${name} slots run on ${runner}`)
    Object.assign(state, createWorkerAccount())
    state.probeOwed = true
  }
  state.runner = runner
  let status = null
  try {
    status = await env.authStatus(name, runner, row)
  } catch (error) {
    log(env, "account", `${name}-unreadable`, error.message)
  }
  let account = status?.loggedIn === true ? accountFrom(status) : null
  const wrongLogin = account !== null && typeof row?.account === "string" && row.account !== "" && account.email !== row.account
  if (wrongLogin && !state.refused) log(env, "account", `${name}-refused`, `the login is not the Account of the row ${row.table ?? name}, so the row takes no worker`)
  state.refused = wrongLogin
  // A Home with no login of the Account cell falls back to the profile of another row that holds that login: the row then runs there.
  let via = null
  // A Home that holds the login of the main profile while the main row names another Account: the main profile holds this row's login, so the row takes it.
  const mainHolds = account !== null && mem.account !== null && account.key === mem.account.key && typeof row?.account === "string" && row.account === mem.account.email
    && typeof rowOf(mem, MAIN)?.account === "string" && rowOf(mem, MAIN).account !== "" && rowOf(mem, MAIN).account !== mem.account.email
  if (runner === "claude" && row !== null && (account === null || wrongLogin || mainHolds) && mem.account !== null) {
    const holder = profileHolderOf(mem, name, row.account)
    if (holder !== null) {
      via = holder
      account = stateOf(mem, holder).account
      row.profile = rowOf(mem, holder)?.home ?? join(env.home, ".claude")
      // One login holds one set of slots: while the row runs workers, the profile row gives its own slots to it.
      if (row.workers > 0) rowOf(mem, holder).workers = 0
    }
  }
  if (via !== state.via) {
    log(env, "account", `${name}-profile`, via === null ? `the ${name} row runs on its own Home again` : `the Account of the row ${row.table ?? name} is signed in on the profile of the row ${via}, so the row runs its slots there`)
    state.via = via
  }
  if (account === null || (via === null && wrongLogin) || mem.account === null || (via === null && account.key === mem.account.key)) {
    state.account = null
    return
  }
  if (state.account !== null && state.account.key !== account.key) {
    log(env, "account", `${name}-changed`, `orgId ${account.orgId}, ${account.subscriptionType}`)
    Object.assign(state, createWorkerAccount())
    state.via = via
    state.probeOwed = true
  }
  const first = state.account === null && !state.adopted
  state.account = account
  if (first) {
    state.adopted = true
    adoptSaved(name === WORKER ? mem.saved?.worker : mem.saved?.rows?.[name], state)
  }
}

/**
 * The end of a usage-limit stop: the `resetsAt` of the account when it lies ahead, else one hour from now. A gemini row reads the
 * `Resets in <t>` of its limit `message` instead, because its weekly reading does not name its five hour window.
 */
const limitEnd = (env, mem, name, message = null) => {
  if (runnerOfAccount(mem, name) === "gemini") return env.now() + (geminiResetIn(message) ?? HOUR_MS)
  const resetsMs = (stateOf(mem, name).reading?.resetsAt ?? 0) * 1000
  return resetsMs > env.now() ? resetsMs : env.now() + HOUR_MS
}

/** True when the signed-in login of `name` differs from its Account cell, so a Pullfrog limit on `name` belongs to another login. */
const foreignLogin = (mem, name) => {
  const expected = rowOf(mem, name)?.account
  const actual = stateOf(mem, name).account?.email ?? null
  return typeof expected === "string" && expected !== "" && actual !== null && actual !== expected
}

/** The rows that a Pullfrog usage limit on `row` stops in this tick: `row` alone when its login differs from its Account cell, else every claude row of its login. */
const pullfrogLimitRows = (mem, row) => {
  if (row === null) return [null]
  const key = stateOf(mem, row).account?.key ?? null
  if (key === null || foreignLogin(mem, row) || runnerOfAccount(mem, row) !== "claude") return [row]
  return [row, ...knownAccounts(mem).filter((other) => other !== row && runnerOfAccount(mem, other) === "claude" && stateOf(mem, other).account?.key === key)]
}

/** Stops an account or one row (`signIn`, `foreign`) until `until` (epoch ms). A probe that reads status allowed ends it early. */
const stopAccount = async (env, mem, name, until, source, { signIn = false, foreign = false } = {}) => {
  const state = stateOf(mem, name)
  const isClaude = runnerOfAccount(mem, name) === "claude"
  const accountLimited = (key) => key !== null && key !== undefined && knownAccounts(mem).some((other) => {
    const candidate = stateOf(mem, other)
    return runnerOfAccount(mem, other) === "claude" && candidate.account?.key === key && (candidate.stoppedUntil ?? 0) > env.now() && !candidate.signInStop && !candidate.foreignStop
  })
  const ownLive = (state.stoppedUntil ?? 0) > env.now()
  // A second worker that ends on the same stop tells the owner nothing new.
  const told = ownLive || (isClaude && accountLimited(state.account?.key))
  // A sign-in failure or a foreign Pullfrog limit never replaces the cause of a live usage limit, which still binds the account.
  const keepAccountLimit = ownLive && !state.signInStop && !state.foreignStop
  state.signInStop = signIn && !keepAccountLimit
  state.foreignStop = foreign && !signIn && !keepAccountLimit
  // A sign-in failure or a foreign limit also keeps the end of a live usage limit.
  state.stoppedUntil = (signIn || foreign) && keepAccountLimit ? state.stoppedUntil : until
  savePace(env, mem)
  const target = state.signInStop || state.foreignStop ? `row ${rowOf(mem, name)?.table ?? name}` : `account ${state.account.key}`
  log(env, "account", `${name}-stopped`, `${source}, no worker starts on ${target} until ${new Date(state.stoppedUntil).toISOString()}`)
  // Claude rows of one account share its limit. Two Gemini rows of one login hold separate quotas, and an own-row stop holds its own row.
  const shares = (other) => !state.signInStop && !state.foreignStop && isClaude && runnerOfAccount(mem, other) === "claude" && stateOf(mem, other).account.key === state.account.key
  const otherStopped = (other) => ((stateOf(mem, other).stoppedUntil ?? 0) > env.now()) || ((stateOf(mem, other).heldUntil ?? 0) > env.now()) || (runnerOfAccount(mem, other) === "claude" && accountLimited(stateOf(mem, other).account?.key))
  const others = knownAccounts(mem).filter((other) => other !== name && !shares(other) && !otherStopped(other) && !stateOf(mem, other).refused)
  if (!told) await say(env, { lines: stopNoticeLines({ name, until, source, others }) })
}

/**
 * Holds a row after a hook refused a start for at most 30 minutes, then the driver tries again. The hold lasts until the time that the
 * refusal names only when the account reading confirms a usage limit (the week is used up). It writes the one log line of that refused
 * start. The hold owes no probe, no probe ends it early, and the owner gets no notice. `name` is null for a login that no row holds now.
 */
const holdRefused = (env, mem, name, { until }, branch) => {
  const reading = name === null ? null : stateOf(mem, name).reading
  const confirmed = Boolean(reading) && namesCurrentWeek(reading, env.now()) && reading.utilization >= 1
  const end = confirmed && until !== null && until !== undefined ? until : env.now() + REFUSED_HOLD_MS
  if (name !== null) {
    stateOf(mem, name).heldUntil = end
    savePace(env, mem)
  }
  log(env, "account", "refused-start", `row ${name ?? "none"}, branch ${branch}, until ${new Date(end).toISOString()}`)
}

/**
 * Acts on the login that `readAccount` read: ends a usage-limit pause that another account hit, and stops every worker
 * while the login is signed out. Returns `{ ok, reason }`: with `ok` false the tick starts no worker.
 */
const trackAccount = async (env, mem, tickets, status) => {
  if (status === null) return { ok: false, reason: "the Claude login cannot be read" }
  const loginIssue = tickets.find((ticket) => ticket.title === LOGIN_TITLE) ?? null
  if (status.loggedIn !== true) {
    log(env, "account", "logged-out", "no worker starts")
    if (!env.dryRun && loginIssue === null) {
      const created = await openProblem(env, { title: LOGIN_TITLE, body: "The default Claude login is signed out. Run claude auth login, then the driver starts workers again.", notice: { key: "login", lines: ["⚠️ O Orbit parou: o Claude está deslogado no Mac.", "Para voltar, rode claude auth login no Mac."] } })
      tickets.push({ number: created.number, title: LOGIN_TITLE, labels: [OWNER], comments: [], blockedBy: [], body: "" })
    }
    return { ok: false, reason: "Claude is not logged in" }
  }
  forget(env, "login")
  if (loginIssue !== null && !env.dryRun) await closeIssue(env, tickets, loginIssue, "Claude is logged in again. The driver starts workers again.")
  const paused = pauseIssue(tickets)
  if (paused !== null && pauseAccount(paused) !== null && pauseAccount(paused) !== mem.account.key) {
    log(env, "driver", "resume", "the Claude account changed")
    mem.probeOwed = true
    if (!env.dryRun) await closeIssue(env, tickets, paused, "The Claude account changed, so the pause ends. The driver probes the new account.")
  }
  return { ok: true, reason: null }
}

/** One probe. A reading with status `allowed` while the driver is paused resumes it. */
const runProbe = async (env, mem, tickets, name = MAIN) => {
  const state = stateOf(mem, name)
  const takenAt = env.now()
  state.lastProbeAt = takenAt
  savePace(env, mem)
  const row = rowOf(mem, name)
  const reading = await env.worker.probe({ invocation: await env.invocation(undefined, name, null, row?.model ?? undefined, runnerOfAccount(mem, name), undefined, row) })
  if (reading === null) {
    log(env, "pace", "probe-failed", `${name} account: no rate limit event, so the account runs 1 worker and probes again after 1 hour`)
    if (!env.dryRun) await say(env, { key: `probe ${name}`, lines: [`⚠️ O Orbit não consegue ler o uso semanal da conta ${name}.`, "Enquanto isso, ele roda 1 worker e confere de novo em 1 hora."] })
    return null
  }
  setReading(env, mem, { utilization: reading.utilization, resetsAt: reading.resetsAt, at: takenAt, account: state.account?.key ?? null }, name)
  state.probeOwed = false
  // The weekly line of `agy /usage` reads allowed while its five hour window is empty, so a Gemini stop always runs its hour.
  const resumed = runnerOfAccount(mem, name) === "gemini" ? [] : [...new Set([name, ...knownAccounts(mem)])].filter((other) => {
    const target = stateOf(mem, other)
    return target.stoppedUntil !== null && (other === name || (runnerOfAccount(mem, other) === "claude" && target.account?.key === state.account?.key && !target.signInStop && !target.foreignStop))
  })
  if ((reading.status === "allowed" || reading.status === "allowed_warning") && resumed.length > 0) {
    for (const other of resumed) {
      const target = stateOf(mem, other)
      target.stoppedUntil = null
      target.signInStop = false
      target.foreignStop = false
      log(env, "account", `${other}-resume`, "the probe reads status allowed")
    }
    savePace(env, mem)
  }
  const paused = pauseIssue(tickets)
  if (name === MAIN && paused && (reading.status === "allowed" || reading.status === "allowed_warning")) {
    await closeIssue(env, tickets, paused, `The probe reads status allowed (${Math.round(reading.utilization * 100)} percent of the week). The driver resumes.`)
    log(env, "driver", "resume", "the probe reads status allowed")
  }
  return { ...state.reading, status: reading.status ?? null }
}

const findPullByBranch = (states, branch) => states.flatMap((state) => state.pulls.map((pull) => ({ state, pull }))).find(({ pull }) => !pull.crossRepository && pull.headRef === branch)

const requestsOf = (pull) => pull.comments.filter((entry) => entry.kind === "request").map((entry) => ({ ...entry, whole: /whole diff/.test(bodyAfterMarker(entry)) })).sort((left, right) => left.createdAt.localeCompare(right.createdAt))

/** The review passes of a pull request, without the replies that Pullfrog posts to its own threads. */
const passesOf = (pull) => pull.reviews.filter(isReviewPass)

/** The commit of the newest review pass before a request. */
const commitBefore = (pull, request) => passesOf(pull).filter((entry) => entry.submittedAt < request.createdAt).sort((left, right) => left.submittedAt.localeCompare(right.submittedAt)).at(-1)?.commit

/**
 * The head that a request is for: the commit of the first review pass that answers it, whoever posted it. A request that the owner
 * session posts right after a push has no review at the new head yet, so the pass that answers it names the head. A request that no
 * pass answers is for the commit of the newest pass before it.
 */
const requestCommit = (pull, runs, request) => passesOf(pull).sort((left, right) => left.submittedAt.localeCompare(right.submittedAt)).find((pass) => answers(runs, pass, request))?.commit ?? commitBefore(pull, request)

/** The time of the first whole-diff request for each head sha, from the owner session and from the driver. */
const wholeDiffRequestTimes = (pull, runs) => {
  const times = {}
  for (const request of requestsOf(pull).filter((entry) => entry.whole)) {
    const commit = requestCommit(pull, runs, request)
    if (commit !== undefined && (times[commit] === undefined || request.createdAt < times[commit])) times[commit] = request.createdAt
  }
  return times
}

/**
 * The Pullfrog run that posted a review: a run that began before the review and still ran at it. Two runs can hold one review
 * when they overlap, and the older one is taken, so a review never counts for a request that the older run did not answer.
 * Null when no run holds it, as for a run beyond the list.
 */
const runOfReview = (runs, review) => runs
  .filter((run) => run.createdAt <= review.submittedAt && (run.status !== "completed" || run.updatedAt >= review.submittedAt))
  .sort((left, right) => left.createdAt.localeCompare(right.createdAt))[0] ?? null

/** True when a review pass answers a request: its run began after the request. A review with no known run answers each request before it. */
const answers = (runs, pass, request) => {
  const run = runOfReview(runs, pass)
  return run === null ? pass.submittedAt > request.createdAt : run.createdAt >= request.createdAt
}

/** The requests that no review pass answers. */
const unansweredRequests = (pull, runs) => {
  // A request from before the newest park comment of the pull request belongs to the park: an unpark starts the count again.
  const parkedAt = newestOf(pull.comments, PARKED)
  return requestsOf(pull).filter((request) => Date.parse(request.createdAt) > parkedAt && !passesOf(pull).some((pass) => answers(runs, pass, request)))
}

/** The whole-diff requests for the head that a review pass answered. */
const answeredWholeDiffRequests = (pull, runs) => requestsOf(pull).filter((request) => request.whole && requestCommit(pull, runs, request) === pull.headSha && passesOf(pull).some((entry) => answers(runs, entry, request))).length

/**
 * Brings the commits of a pull request into the repository checkout: its head and the base branch that its `baseRefOid` names.
 * A read of the head or the base before this fails with exit 128, because the checkout holds only what an earlier fetch brought.
 * Every git read of a pull request waits on this one fetch, which runs once for each pull request, head and base in a tick.
 */
const fetchPull = (env, repoPath, pull, base = pull.baseRef) => {
  if (env.dryRun) return Promise.resolve()
  return readOnce(env, `fetch ${repoPath} ${pull.number} ${pull.headSha} ${base}`, () => env.git(repoPath, ["fetch", "origin", base, `refs/pull/${pull.number}/head`]))
}

/** The shas of the two-parent commits of a pull request whose remerge diff is empty. */
const cleanMergesOf = async (env, repoPath, pull) => {
  const merges = pull.commits.filter((commit) => commit.parents === 2)
  if (merges.length === 0) return []
  await fetchPull(env, repoPath, pull)
  const clean = []
  for (const merge of merges) {
    // A commit that git cannot show is never a clean merge.
    const shown = await env.git(repoPath, ["show", "--remerge-diff", "--format=", merge.sha])
    if (shown.status === 0 && shown.stdout.trim() === "") clean.push(merge.sha)
  }
  return clean
}

/** True when the merge bar reads a lock of the repository: the path locks, the flag lock or both. */
const readsLock = (repoKey) => pathLockOf(repoKey) || FLAG_REPOSITORIES.has(repoKey)

/**
 * Sets the changed paths and the commit messages of a pull request from git: `git diff --name-only --no-renames` between the base and the head
 * lists a rename with its old and its new path and has no cap of 100 files, as the GitHub query has. A read that git cannot answer throws,
 * so the plan reports the error and no merge goes out on a diff that the driver did not see.
 */
const readPullDiff = async (env, repoKey, repoPath, pull) => {
  await fetchPull(env, repoPath, pull)
  const range = [pull.baseSha, pull.headSha]
  const names = await env.git(repoPath, ["diff", "--name-only", "--no-renames", "-z", `${range[0]}...${range[1]}`])
  if (names.status !== 0) throw new Error(`git diff of ${pull.number} failed: ${names.stderr.trim()}`)
  const messages = await env.git(repoPath, ["log", "--format=%B%x00", `${range[0]}..${range[1]}`])
  if (messages.status !== 0) throw new Error(`git log of ${pull.number} failed: ${messages.stderr.trim()}`)
  pull.files = names.stdout.split("\0").filter(Boolean)
  pull.commitMessages = messages.stdout.split("\0").map((text) => text.trim()).filter(Boolean)
  if (readsLock(repoKey)) pull.lock = await readLock(env, repoKey, repoPath, pull)
}

/** The text of a file at a git revision, or null when the revision holds no such file. */
const showAt = async (env, repoPath, revision, path) => {
  const shown = await env.git(repoPath, ["show", `${revision}:${path}`])
  return shown.status === 0 && !shown.stdout.startsWith(`tree ${revision}:`) ? shown.stdout : null
}

/**
 * The locked paths that depend on the files of main, and the changed JSON files whose locked value differs between the merge base and the head.
 * The sets come from `origin/main` and are read once for each repository in a tick, so a change of the pull request never edits its own lock.
 * A read that git cannot answer gives empty sets, and the fixed lists of `locks.mjs` still apply. A repository with no path lock reads only `flag`, the files of `flagLockedPaths`.
 */
const readLock = async (env, repoKey, repoPath, pull, worktree = repoPath) => {
  const pathLocked = pathLockOf(repoKey)
  const sets = !pathLocked ? { design: [], gate: [] } : await readOnce(env, `lock-sets ${repoPath}`, async () => {
    try {
      const main = `origin/${PROTECTED_BRANCH}`
      if (!env.dryRun) await env.git(repoPath, ["fetch", "origin", PROTECTED_BRANCH])
      const grep = async (pattern) => {
        const found = await env.git(repoPath, ["grep", "-l", "-E", pattern, main, "--", "apps/web"])
        return found.status === 0 ? found.stdout.split("\n").filter(Boolean).map((line) => line.slice(main.length + 1)) : []
      }
      return await lockSetsOf({ read: (path) => showAt(env, repoPath, main, path), grep })
    } catch {
      return { design: [], gate: [] }
    }
  })
  const jsonFiles = pathLocked ? pull.files.filter(isLockedJsonName) : []
  const ciFiles = pathLocked ? pull.files.filter((path) => CI_CONTENT_LOCKED.has(path)) : []
  const flagFiles = FLAG_REPOSITORIES.has(repoKey) ? pull.files.filter(isFlagSource) : []
  const changedJson = []
  const openCi = {}
  let flag = []
  if (jsonFiles.length > 0 || ciFiles.length > 0 || flagFiles.length > 0) {
    const base = (await env.git(worktree, ["merge-base", pull.baseSha, pull.headSha])).stdout.trim() || pull.baseSha
    for (const path of jsonFiles) {
      if (jsonLockChanged(path, await showAt(env, worktree, base, path), await showAt(env, worktree, pull.headSha, path))) changedJson.push(path)
    }
    for (const path of ciFiles) {
      const open = ciOpenChanges(await showAt(env, worktree, base, path), await showAt(env, worktree, pull.headSha, path))
      if (open !== null) openCi[path] = open
    }
    if (flagFiles.length > 0) flag = await readFlagLock(env, repoKey, worktree, pull, base, flagFiles)
  }
  return { ...sets, changedJson, openCi, flag }
}

/** The own key file of each repository of the flag lock, and the field of `flagKeysOf` that its text fills. */
const FLAG_KEY_SOURCES = { ui: { file: FEATURE_KEY_FILE, field: "config" }, api: { file: FLAG_KEYS_FILE, field: "keysClass" } }

/**
 * The changed files that need `flag:approved`. The keys come from the own key file of the repository at the merge base and at the head. Only a file whose diff
 * names a key, `features`, a flag call or a block comment delimiter is read in full. A diff that git cannot answer, and a file with no section that the parse reads, read the file in full.
 */
const readFlagLock = async (env, repoKey, worktree, pull, base, files) => {
  const own = FLAG_KEY_SOURCES[repoKey]
  const found = []
  for (const revision of [base, pull.headSha]) found.push(flagKeysOf(repoKey, { [own.field]: await showAt(env, worktree, revision, own.file) }))
  const keys = { values: [...new Set(found.flatMap((entry) => entry.values))], names: [...new Set(found.flatMap((entry) => entry.names))] }
  // A pull request that only removes `/*` and `*/` turns a commented reference on, and its diff names no key.
  const words = new RegExp(["features", "FeatureFlagKeys", "useFlag", "resolveFlag", "isFeatureEnabled", ...keys.values, ...keys.names, "/*", "*/"].map(escapeRegex).join("|"))
  const diff = await env.git(worktree, ["diff", "-U0", "--no-color", "--no-ext-diff", "--no-renames", `${base}...${pull.headSha}`, "--", ...files])
  const sections = new Map((diff.stdout ?? "").split(/^diff --git /m).slice(1).map((section) => [section.slice(0, section.indexOf("\n")).split(" b/").at(-1), section]))
  const candidates = diff.status === 0 ? files.filter((path) => path === own.file || !sections.has(path) || words.test(sections.get(path))) : files
  const changes = []
  for (const path of candidates) changes.push({ path, base: await showAt(env, worktree, base, path), head: await showAt(env, worktree, pull.headSha, path) })
  return flagLockedPaths(changes, keys)
}

/** The summary text of the open changes of a locked workflow (`ciOpenChanges`), or an empty string when there is none. */
const openCiText = (lock) => Object.entries(lock?.openCi ?? {}).map(([path, kinds]) => `${path}: ${kinds.join("; ")}`).join(" | ")

/** The report text of a locked path that the ticket does not open. The same paths give the same text, so the report comes once. */
const UNNAMED_CLAUSE = "the `## Permanent fix` section must name each path"
const lockReason = (item, locked) => `${item} cannot merge: it changes ${locked.map(({ failure, label, paths }) => `${paths.join(", ")} (${failure === `lock-unnamed:${label}` ? `on a Bug ticket with \`${label}\`, ${UNNAMED_CLAUSE}` : `needs the \`${label}\` label${label === "design-system" ? ", and on a Bug ticket the `## Permanent fix` section must name each path" : ""}`})`).join("; ")}.`

const GITHUB_ACTIONS_APP = 15368
/** GitHub builds the test merge commit at the push, before the first job starts, so the CI sees main from a little before its first start. */
const TEST_MERGE_LEAD_MS = 5 * 60 * 1000
/** The files that a break between two changes can come from. A Markdown file never counts. */
const CODE_PATH = /\.(?:js|mjs|cjs|ts|tsx|json|yml|yaml|cs)$/

/** The time before which the CI of the head saw the base branch: the earliest start of a GitHub Actions check run, less the lead of the test merge commit. Null when no such run exists. */
const ciSeenUntil = (pull) => {
  const starts = pull.checks.filter((check) => check.__typename === "CheckRun" && check.checkSuite?.app?.databaseId === GITHUB_ACTIONS_APP).map((check) => Date.parse(check.startedAt)).filter(Number.isFinite)
  return starts.length === 0 ? null : Math.min(...starts) - TEST_MERGE_LEAD_MS
}

/**
 * The code paths that the pull request changes and that a commit of the base branch changed after the CI of the head started. Such a commit
 * is a change that the CI never tested together with the pull request. A commit that the head holds is tested, so it never counts: this ends
 * the loop that an update would start. A read that git cannot answer throws, so no merge goes out on a base that the driver did not see.
 */
const sharedUnseenPaths = async (env, repoPath, pull, base, { held = new Set(), stacked = false } = {}) => {
  const seenUntil = ciSeenUntil(pull)
  const own = new Set(pull.files.filter((path) => CODE_PATH.test(path)))
  if (seenUntil === null || own.size === 0) return []
  await fetchPull(env, repoPath, pull, base)
  // The CI of a stacked child ran against its parent branch and saw no commit of main, whatever its age: the read has no `--since` window. Every commit of main that its head lacks counts, except the `held` squash commits.
  const since = stacked ? [] : [`--since=${new Date(seenUntil).toISOString()}`]
  // Each commit comes as \x01<sha>, then its paths. `held` names the squash commits whose content the head holds: only those commits are dropped, so a commit of main that landed before them still counts.
  const unseen = await env.git(repoPath, ["log", ...since, "--format=%x01%H", "--name-only", "--no-renames", "-z", `origin/${base}`, `^${pull.headSha}`])
  if (unseen.status !== 0) throw new Error(`git log of origin/${base} for ${pull.number} failed: ${unseen.stderr.trim()}`)
  const paths = new Set()
  let commit = null
  for (const entry of unseen.stdout.split(/[\0\n]/)) {
    if (entry.startsWith("\x01")) commit = entry.slice(1)
    else if (own.has(entry) && !held.has(commit)) paths.add(entry)
  }
  return [...paths].sort()
}

/** The log reason of an update for shared paths: every path. */
const staleReason = (shared) => `main changed ${shared.join(", ")} after the CI of this head started`

/**
 * Every plan of a repository ends before its first merge runs, so a merge of this tick is a commit that no plan read from main.
 * A planned merge into the default branch becomes an update when a pull request that merged earlier in the tick changed a code path that this one also changes.
 */
const afterMergesOfTick = (ctx, pull, action, plan) => {
  // A stacked child that the plan retargets merges into the default branch too. Its head holds the pull requests below it, so their merges never count.
  const retargeted = plan.some((entry) => entry.type === "retarget" && entry.base === ctx.state.defaultBranch)
  if (pull.baseRef !== ctx.state.defaultBranch && !retargeted) return action
  const below = retargeted ? pullsBelow(ctx.state.pulls, pull) : []
  const landed = new Set([...ctx.mergedPulls].filter((other) => (other.retargetedTo ?? other.baseRef) === ctx.state.defaultBranch && !below.includes(other)).flatMap((other) => other.files ?? []))
  const shared = [...new Set((pull.files ?? []).filter((path) => CODE_PATH.test(path) && landed.has(path)))].sort()
  return shared.length === 0 ? action : { type: "update", reason: staleReason(shared) }
}

/**
 * The plan with each merge checked against the merges of the tick. A merge that became an update leaves the marked update that follows it, because the merge never goes out and the update is already there.
 * The marked request stays: it is the plain path's request.
 */
const afterMerges = (ctx, pull, plan) => {
  const mapped = plan.map((action) => (action.type === "merge" ? afterMergesOfTick(ctx, pull, action, plan) : action))
  return mapped.some((action) => action.type === "merge") ? mapped : mapped.filter((action) => !(action.type === "update" && action.unlessMerged))
}

/** The own diff of a commit: its change against the base, with the context lines that anchor each hunk and the content of a binary file, and with the blob ids and the line numbers left out. An empty string means the diff is unknown. */
const ownDiff = async (env, repoPath, base, sha) => {
  const shown = await env.git(repoPath, ["diff", "--no-color", "--no-ext-diff", "--binary", `origin/${base}...${sha}`])
  if (shown.status !== 0) return ""
  return shown.stdout.split("\n").filter((line) => !line.startsWith("index ")).map((line) => (line.startsWith("@@") ? "@@" : line)).join("\n").trim()
}

/** The commits of an approving review pass or a passing gate review whose own diff equals the own diff of the head. A diff that git cannot show never matches. */
const sameDiffOf = async (env, repoPath, pull, base, { fetch = true } = {}) => {
  const gatePassed = ownerGateReviewsOf(pull)
    .filter((entry) => entry.verdict === "pass" && entry.head !== pull.headSha)
    .map((entry) => entry.head)
  const approved = [...new Set([
    ...pull.reviews.filter((review) => isReviewPass(review) && review.state === "APPROVED" && review.commit !== pull.headSha).map((review) => review.commit),
    ...gatePassed,
  ])].filter((sha) => pull.commits.some((commit) => commit.sha === sha))
  if (approved.length === 0) return []
  if (fetch) await fetchPull(env, repoPath, pull, base)
  const head = await ownDiff(env, repoPath, base, pull.headSha)
  if (head === "") return []
  const same = []
  for (const sha of approved) if ((await ownDiff(env, repoPath, base, sha)) === head) same.push(sha)
  return same
}

/** The runs that a request started: from the request to the next request. */
const runsBetween = (runs, request, next) => runs.filter((run) => Date.parse(run.createdAt) >= Date.parse(request.createdAt) && (next === undefined || Date.parse(run.createdAt) < Date.parse(next.createdAt)))

/**
 * The latest reset (epoch ms) that a usage limit of these runs names, or null when no run hit a limit. `limits` maps a run id to
 * the reset that its log named. A reset that is not an ISO time ends one hour after the run.
 */
const limitedUntil = (runs, limits) => {
  const ends = runs.filter((run) => limits.has(run.databaseId)).map((run) => {
    const reset = Date.parse(limits.get(run.databaseId) ?? "")
    return Number.isFinite(reset) ? reset : Date.parse(run.updatedAt) + HOUR_MS
  })
  return ends.length === 0 ? null : Math.max(...ends)
}

/** What the pull request waits on at its head, from the Pullfrog reviews and runs: a plain, incremental or whole-diff request, a fix, or nothing. */
const answeredReviewsOf = (launches) => launches.flatMap((entry) => entry.reviewAt ?? [])

/** Pullfrog edits the body of a review after it submits the review, so a review is final only when its run is complete and the settle time passed. */
const unsettledReview = (runs, now, review) => {
  const run = review === null ? null : runOfReview(runs, review)
  if (run === null) return null
  if (run.status !== "completed") return { wait: "a Pullfrog run is in progress" }
  return now - Date.parse(run.updatedAt) < CHECK_SETTLE_MS ? { wait: "the Pullfrog review is not yet final" } : null
}

/**
 * The newest verdict of Pullfrog when it asks for changes and no launch carried it, or null. Its findings stay open on every later
 * head until a launch reads them or an approval closes them. A COMMENTED review is no verdict.
 */
const openReviewOf = (pull, launches) => {
  const newest = passesOf(pull).filter((entry) => entry.state !== "COMMENTED").sort((left, right) => left.submittedAt.localeCompare(right.submittedAt)).at(-1)
  return newest?.state === CHANGES_REQUESTED && newest.blocking.length > 0 && !answeredReviewsOf(launches).includes(newest.submittedAt) ? newest : null
}

const reviewNeed = ({ pull, ticket, launches = [], now, runs, limits = new Map() }) => {
  const fixLaunches = launches.length
  const passes = passesOf(pull)
  const atHead = passes.filter((review) => review.commit === pull.headSha).sort((left, right) => left.submittedAt.localeCompare(right.submittedAt))
  const latest = atHead.at(-1) ?? null
  const sinceReview = unansweredRequests(pull, runs)
  const waiting = () => {
    const lastRequest = sinceReview.at(-1)
    const after = runs.filter((run) => Date.parse(run.createdAt) >= Date.parse(lastRequest.createdAt))
    const lastRun = after.sort((left, right) => left.createdAt.localeCompare(right.createdAt)).at(-1)
    if (lastRun && lastRun.status !== "completed") return { wait: "a Pullfrog run is in progress" }
    const again = lastRequest.whole ? WHOLE_DIFF_REQUEST : bodyAfterMarker(lastRequest) === INCREMENTAL_REQUEST ? INCREMENTAL_REQUEST : PLAIN_REQUEST
    // A run that hit a usage limit is no missing review: the request waits for the reset and then goes out again.
    const until = limitedUntil(after, limits)
    if (until !== null) return now < until ? { wait: `Pullfrog hit a usage limit until ${new Date(until).toISOString()}` } : { request: again, why: "the Pullfrog usage limit reset", lastRun }
    const missed = lastRun ? now - Date.parse(lastRun.updatedAt) >= MISSING_AFTER_RUN_MS : now - Date.parse(lastRequest.createdAt) >= MISSING_AFTER_REQUEST_MS
    if (!missed) return { wait: "waiting for the Pullfrog review" }
    // Only a request whose runs named no usage limit counts toward the park.
    const tried = sinceReview.filter((request, index) => limitedUntil(runsBetween(runs, request, sinceReview[index + 1]), limits) === null).length
    return tried === 1 ? { request: again, why: "no review after the first request", lastRun } : { park: "Pullfrog gave no review after two requests", lastRun }
  }
  // The first pass of a pull request reads the whole diff: a pull request that owes a whole-diff pass for its size or a manifest asks for it at once.
  // Every later head gets the incremental pass. The whole-diff pass comes once, at an approved head, whatever the fix launches.
  const first = passes.length > 0 ? INCREMENTAL_REQUEST : needsWholeDiff(pull) ? WHOLE_DIFF_REQUEST : PLAIN_REQUEST
  // A head that Pullfrog already reviewed gets no second plain request: the pull request parks.
  const demand = (text, why) => {
    if (sinceReview.length > 0) return waiting()
    if (text === PLAIN_REQUEST && latest !== null) return { park: "Pullfrog reviewed this head and gave no usable review", skip: "same head" }
    return { request: text, why }
  }
  // One blocking round: the gate review decides the fixed head. The incremental pass is asked once for each push and never awaited,
  // but a pass that did land is read when its run is complete, because a new finding in it opens a new round.
  const round = fixedBlockingFindings(pull, answeredReviewsOf(launches))
  if (round !== null) {
    const unsettled = unsettledReview(runs, now, latest)
    if (unsettled) return unsettled
    const pushedAt = launches.map((entry) => entry.at ?? "").sort().at(-1)
    // A guard comment at the head lists lost tests that the gate review never reads: the whole-diff pass of Pullfrog holds the merge until it approves.
    if (guardOwesReview(pull) && !wholeDiffApproved(pull, { wholeDiffRequests: wholeDiffRequestTimes(pull, runs), cleanMerges: pull.cleanMerges ?? [] })) {
      if (answeredWholeDiffRequests(pull, runs) >= 2) return { park: "Pullfrog answered two whole-diff requests at this head with no whole-diff approval of the guard items" }
      if (sinceReview.some((entry) => entry.whole && entry.createdAt > pushedAt)) return { round, ...waiting() }
      return { round, request: WHOLE_DIFF_REQUEST, first: true, why: "the guard lists lost tests that only the review can judge" }
    }
    const asked = latest !== null || requestsOf(pull).some((entry) => entry.createdAt > pushedAt)
    return { approved: true, round, skip: "fixed after the blocking review", ...(asked ? {} : { request: INCREMENTAL_REQUEST, first: true }) }
  }
  const carried = latest === null ? carriedApproval(pull) : null
  if (latest === null && carried === null) {
    const asked = demand(first, "no Pullfrog review at this head")
    // `first` marks the request that opens a head: no check holds it, because the review runs beside the CI.
    return asked.request ? { ...asked, first: true } : asked
  }
  if ((latest ?? carried).state === "APPROVED") {
    const context = { wholeDiffRequests: wholeDiffRequestTimes(pull, runs), cleanMerges: pull.cleanMerges ?? [] }
    if (!needsWholeDiff(pull, { fixLaunches }) || wholeDiffApproved(pull, context)) return carried === null ? { approved: true } : { approved: true, skip: "same diff" }
    // A whole-diff pass that lacks its "Whole diff:" line gets one re-request, then the park.
    const unsettled = unsettledReview(runs, now, latest)
    if (unsettled) return unsettled
    if (answeredWholeDiffRequests(pull, runs) >= 2) return { park: "Pullfrog answered two whole-diff requests at this head with no whole-diff review" }
    return demand(WHOLE_DIFF_REQUEST, "an approval-head pass is owed")
  }
  // A fix order reads the review, so it waits until Pullfrog stops editing the body: a late edit adds findings that the inline comments lack.
  const unsettled = unsettledReview(runs, now, latest)
  if (unsettled) return unsettled
  if (latest.state === CHANGES_REQUESTED && latest.blocking.length > 0) return { fix: latest }
  const unusable = atHead.filter((review) => review.state === "COMMENTED" || (review.state === CHANGES_REQUESTED && review.blocking.length === 0))
  if (unusable.length >= 2) return { park: "Pullfrog gave a review with no BLOCKING comment twice at the same head" }
  return demand(PLAIN_REQUEST, "the last review at this head names no BLOCKING class")
}

/** One read for each key in a tick: every caller of a key shares the first read. `env.reads` is new at the start of each tick. */
const readOnce = (env, key, read) => {
  if (!env.reads.has(key)) env.reads.set(key, read())
  return env.reads.get(key)
}

/** The failed log of a workflow run, read once for each run in a tick. */
const failedLogText = (env, repoKey, runId) => readOnce(env, `log ${repoKey} ${runId}`, () => env.gh(["run", "view", String(runId), "--repo", env.slugOf(repoKey), "--log-failed"]))

/** The log of one job, read once for each job in a tick. */
const jobLogText = (env, repoKey, jobId) => readOnce(env, `job log ${repoKey} ${jobId}`, () => env.gh(["api", "--allow-escape-sequences", `repos/${env.slugOf(repoKey)}/actions/jobs/${jobId}/logs`]))

/** The marker line that stands for a job log that could not be read, so a record never holds an empty block. */
const UNREADABLE_LOG = "The log of the job could not be read:"
const ANSI_CODES = /\u001b\[[0-9;?]*[ -/]*[@-~]/g

/**
 * The last lines of the log of one job, up to its last error. The read names the job: the tail of a run log holds only one of
 * its failed jobs, and after a rerun `gh run view --job` prints the log of the newer attempt.
 */
const failedLogLines = async (env, repoKey, jobId) => {
  try {
    const lines = (await jobLogText(env, repoKey, jobId)).replace(ANSI_CODES, "").split("\n")
    const lastError = lines.findLastIndex((line) => line.includes("##[error]"))
    return lines.slice(0, lastError === -1 ? lines.length : lastError + 1).slice(-120)
  } catch (error) {
    return [`${UNREADABLE_LOG} ${String(error?.message ?? error).split("\n")[0].replace(ANSI_CODES, "")}`]
  }
}

/** The check part of a plan: a rerun, a park, or a ci-fix order. Null when no check failed. */
const checkPlan = async (env, repoKey, pull) => {
  const failed = failedChecks(pull)
  if (failed.length === 0) return null
  const checks = []
  // One rerun comes before any launch. A check that failed for a test, not for the setup, the checkout or a gateway, is a suspect: a pass on the rerun at the same head proves a flake.
  const rerun = new Map()
  const running = new Set()
  for (const check of failed) {
    // A cancelled job never ran a failing step, so it has no failed lines to read: it gets a rerun and is no flake suspect.
    const cancelled = check.conclusion === "CANCELLED"
    const failedSteps = check.runId === null || cancelled ? [] : await env.github.readFailedSteps(repoKey, check.runId, check.jobId)
    // A failed job with no failed step ran no test: a needed job was cancelled or the runner hung. It gets a rerun and is no flake suspect.
    const noStepFailed = failedSteps.length === 0
    const verdict = cancelled || noStepFailed ? "rerun" : classifyCheckFailure({ name: check.name, failedSteps })
    if (verdict === "needs-owner") return { park: `${check.name} asks for a deployment barrier, which only the owner writes` }
    const already = pull.comments.some((entry) => entry.kind === "record" && bodyAfterMarker(entry) === `driver rerun ${check.runId}`)
    // A deterministic check gives the same result at the same head, so it never reruns: its failure goes to a fix order.
    const owesRerun = check.runId !== null && !already && !isDeterministicCheck(check.name)
    // GitHub refuses to rerun the failed jobs of a run that still runs, so the rerun waits for the run to end.
    if (owesRerun && runInProgress(pull, check.runId)) {
      running.add(check.name)
      continue
    }
    const logLines = check.runId === null || (owesRerun && verdict === "rerun") ? [] : await failedLogLines(env, repoKey, check.jobId)
    const gatewayTimeout = logLines.some((line) => /HTTP 504|504 Gateway/.test(line))
    if (owesRerun) rerun.set(check.runId, [...(rerun.get(check.runId) ?? []), ...(verdict === "rerun" || gatewayTimeout ? [] : [{ name: check.name, lines: logLines.slice(-FLAKE_LOG_LINES) }])])
    else checks.push({ name: check.name, failedSteps, logLines })
  }
  if (rerun.size > 0) return { rerun: [...rerun].map(([runId, suspects]) => ({ runId, suspects })) }
  return running.size > 0 ? { wait: `a workflow run still runs, so ${[...running].join(", ")} is not rerun yet` } : { checks }
}

/**
 * The base merge that the head of a red pull request is, or null. The head is a clean merge of the base, and the newest commit
 * before the clean merges had a green rollup, so the base commits that the merge brought in broke the check, not the change.
 * Returns the green commit and the base commits as `<short sha> <subject>` lines.
 */
const baseMergeOf = async (env, repoPath, pull) => {
  const clean = pull.cleanMerges ?? []
  let index = pull.commits.length - 1
  if (index < 1 || !clean.includes(pull.commits[index].sha)) return null
  index -= 1
  // A clean merge with no rollup of its own had no check run, so the commit before it decides.
  while (index > 0 && pull.commits[index].checkState === null && clean.includes(pull.commits[index].sha)) index -= 1
  const before = pull.commits[index]
  if (before.checkState !== "SUCCESS") return null
  const listed = await env.git(repoPath, ["log", "--no-merges", "--format=%h %s", `${before.sha}..${pull.headSha}`])
  const commits = listed.status === 0 ? listed.stdout.split("\n").filter(Boolean) : []
  return commits.length === 0 ? null : { before: before.sha, commits: commits.slice(0, BASE_COMMIT_LIMIT) }
}

/** The flake records of a pull request: a suspect names its run, its check and the failed lines, a filed record closes it. */
const flakeKey = (runId, name) => `${runId} ${name}`

/** The actions that file a Bug ticket for each suspect check that passed on the rerun of the same run. */
const flakeActions = (pull) => {
  const records = pull.comments.filter((entry) => entry.kind === "record").map((entry) => bodyAfterMarker(entry))
  const filed = new Set(records.filter((text) => text.startsWith("driver flake-filed ")).map((text) => text.slice("driver flake-filed ".length)))
  const passed = passedChecks(pull)
  return records.filter((text) => text.startsWith("driver flake-suspect ")).flatMap((text) => {
    const key = firstLine(text).slice("driver flake-suspect ".length)
    const run = key.slice(0, key.indexOf(" "))
    const name = key.slice(run.length + 1)
    return !filed.has(key) && passed.some((check) => check.name === name && check.runId === run) ? [{ type: "file-flake", runId: run, name, lines: text.split("\n").slice(1).join("\n") }] : []
  })
}

/** The facts file of a launch sits beside its log. */
const factsFileOf = (logFile) => logFile.replace(/\.log$/, ".facts.json")

/** True when a launch record names the coordinator model: the launch at a cap runs it once. */
const ranOpus = (entry) => entry.model === workerApi.COORDINATOR_MODEL

/** The `replan` records of a ticket, oldest first: the plan that a re-plan run chose, the branch it left and its count. */
const replansOf = (ticket) => recordsOf(ticket, "replan")

/**
 * The launches of re-plan runs since the newest `parked` comment: a review that takes the ticket back removes `parked`, so the count starts again.
 * The bound reads the launch records, which `startWorker` writes before the spawn, and never the `replan` records, which a step after the
 * run writes: a run whose record fails to land still counts. A launch that a usage limit refunded counts for nothing.
 */
const replansSincePark = (ticket) => launchesOf(ticket, newestOf(ticket.comments, PARKED)).filter((entry) => entry.kind === "replan" && !entry.overCap)

/** The launches of size re-plan runs since the newest `parked` comment. Their launch record names the over-cap branch and its reasons. They count toward `MAX_SIZE_REPLANS` and never toward `MAX_REPLANS`. */
const sizeReplansSincePark = (ticket) => launchesOf(ticket, newestOf(ticket.comments, PARKED)).filter((entry) => entry.kind === "replan" && entry.overCap)

/** The number of a cap reason, by kind: `size-over-cap:2575` gives `["size-over-cap", 2575]`. */
const capNumbers = (reasons) => (reasons ?? []).flatMap((reason) => { const match = /^([a-z-]+):(\d+)$/.exec(reason); return match === null ? [] : [[match[1], Number(match[2])]] })

/**
 * True when a split round left a piece that is no smaller than the piece before it. The piece before is the over-cap branch of the newest earlier
 * size re-plan run on another branch. Every cap reason that both pieces share must stay equal or grow. A retry on the same branch is no split round.
 */
const splitMadeNoProgress = (ticket, branch, overCap) => {
  const before = sizeReplansSincePark(ticket).findLast((entry) => entry.overCap.branch !== branch)
  if (before === undefined) return false
  const was = new Map(capNumbers(before.overCap.reasons))
  const shared = capNumbers(overCap).filter(([kind]) => was.has(kind))
  return shared.length > 0 && shared.every(([kind, now]) => now >= was.get(kind))
}

/**
 * The branches that a plan left: the branch of each re-plan record, and each branch with a launch before the newest `parked` comment.
 * A branch that no merged pull request used still counts as used, so the next plan takes a new one with its own launches.
 */
const leftBranches = (ticket) => {
  const parkedAt = newestOf(ticket.comments, PARKED)
  const beforePark = launchesOf({ comments: ticket.comments.filter((entry) => Date.parse(entry.createdAt) <= parkedAt) })
  return new Set([...replansOf(ticket), ...beforePark].map((entry) => entry.branch))
}

/** The branch of the re-plan run of a ticket. The run is read only and its worktree goes when the run ends. */
const replanBranch = (ticket) => `chore/ticket-${ticket.number}-replan`

/** True while a re-plan run of the ticket works. */
const replanRunning = (running, ticketNumber) => running.workers.some(({ record }) => record.kind === "replan" && record.ticketNumber === ticketNumber)

/** The longest Pullfrog run: the default `timeout` of its action, which pullfrog.yml leaves unset. A run that is older and still listed as live gives no verdict. */
const PULLFROG_RUN_LIMIT_MS = HOUR_MS
const VERDICT_WAIT = "a Pullfrog run is in progress"

const readReviewRuns = (env, mem, repoKey) => env.github.pullfrogRuns(repoKey).catch((error) => { noteReadError(mem, error); throw error })

/** The `pullfrog.yml` runs of a repository, read once in a tick. */
const reviewRunsOf = (env, mem, repoKey) => readOnce(env, `runs ${repoKey}`, () => readReviewRuns(env, mem, repoKey))

/** True while a Pullfrog run of one of these open pull requests can still give its verdict. */
const verdictPending = (env, runs, pulls) => pulls.some((pull) => env.github.runsNaming(runs, pull.number).some((run) => run.status !== "completed" && env.now() - Date.parse(run.createdAt) < PULLFROG_RUN_LIMIT_MS))

/**
 * True while a plan that would park or re-plan must wait for a verdict. A run can start after the tick read its list, so the
 * list is read again. A run that the list of the tick holds as live still counts: the reviews of the tick can predate its end.
 */
const verdictDueNow = async (env, mem, repoKey, runs, pulls) =>
  verdictPending(env, runs, pulls) || (pulls.length > 0 && verdictPending(env, await readReviewRuns(env, mem, repoKey), pulls))

/**
 * What a plan does when its ladder ends (1 launch on the worker model, then 1 on the coordinator model): one re-plan run, or
 * the park once the ticket used its re-plans. A running re-plan run makes the plan wait. So does a pending verdict:
 * a re-plan closes the stuck pull request and a park closes every open one of the ticket.
 */
const ladderEnd = async (env, mem, { ticket, repoKey, pull = null, part = null, branch, running, launches, pulls, cause = null, overCap = null, reviewRuns = [] }) => {
  if (ticket.labels.includes(OWNER) || pull?.labels.includes(OWNER)) return { type: "none", reason: "carries needs:owner" }
  if (replanRunning(running, ticket.number)) return { type: "none", reason: WAITS_FOR_REPLAN }
  if (overCap === null && await verdictDueNow(env, mem, repoKey, reviewRuns, pulls.filter((other) => other.tracks === ticket.number))) return { type: "none", reason: VERDICT_WAIT }
  if (overCap === null && replansSincePark(ticket).length >= MAX_REPLANS) {
    return { type: "park", repoKey, ticket, reason: `the plan on ${branch} used its launches after ${MAX_REPLANS} re-plans` }
  }
  // An over-cap pull request with no review pass closes and splits, within its own bound. A reviewed pull request never closes for size or file count, but it still closes for deleted chromium tests. A split that leaves no smaller piece parks the ticket at once.
  if (overCap !== null) {
    if (sizeReplansSincePark(ticket).length >= MAX_SIZE_REPLANS) return { type: "park", repoKey, ticket, reason: `the pull request on ${branch} is over the size cap (${overCap.join(", ")}) after ${MAX_SIZE_REPLANS} size re-plans` }
    if (splitMadeNoProgress(ticket, branch, overCap)) return { type: "park", repoKey, ticket, reason: `the split left the piece on ${branch} over the size cap (${overCap.join(", ")}) and no smaller than the piece before it` }
  }
  const asked = overCap === null ? cause : cause ?? sizeSplitCause(branch, pull, overCap)
  return { type: "order", kind: "replan", repoKey, ticket, pull, part, branch: replanBranch(ticket), stuckBranch: branch, model: workerApi.COORDINATOR_MODEL, openParts: openPartNumbers(ticket, partsOf(ticket), pulls, running.workers, branch), history: failureHistory(env, launches), ...(asked === null ? {} : { cause: asked, extra: asked }), ...(overCap === null ? {} : { overCap, closeOverCap: pull !== null }) }
}

/** The cause that a size re-plan order names: the branch is the source and the only answer is the split. */
const sizeSplitCause = (branch, pull, overCap) => `The pull request${pull ? ` #${pull.number}` : ""} on the branch \`${branch}\`${pull ? ` (\`pull/${pull.number}/head\`)` : ""} is over the size cap (${overCap.join(", ")}).${pull ? " The driver closed it and kept its branch." : ""} The owner ordered that this work comes back as parts under the cap. End your final message with \`Plan: split\`, never \`Plan: fresh\`.`

/**
 * The launch facts of one plan, newest first. A launch writes its facts file when it starts and adds its exit when it ends, so
 * every field comes from the driver and none from a worker's own summary. A launch with no facts file shows only its record.
 */
export const failureHistory = (env, launches) => [...launches].reverse().map((entry) => {
  const logFile = entry.log ? join(env.stateDir, "logs", `${entry.log}.log`) : null
  let facts = {}
  try { facts = JSON.parse(readFileSync(factsFileOf(logFile), "utf8")) } catch { /* a launch from before the facts files has none */ }
  return { kind: entry.kind, model: entry.model ?? workerApi.WORKER_MODEL, at: entry.at ?? null, exitCode: facts.exitCode ?? null, killReason: facts.killReason ?? null, headBefore: facts.headBefore ?? null, headAfter: facts.headAfter ?? null, gate: facts.gate ?? null, blocking: facts.blocking ?? [], checks: facts.checks ?? [], result: logFile === null ? "" : (facts.runner === "gemini" ? geminiResultText : resultText)(tailOf(logFile)) }
})

/**
 * The cap reasons of a stacked pull request against main before its retarget. A parent that closed unmerged left its lines out of
 * main, so the retarget adds them to the child. A merged parent gives none: its squash is on main, so `main...head` would count it again.
 */
const overCapOnMain = async (env, { repoKey, state, mergedPulls }, pull) => {
  if (state.pulls.some((other) => !other.crossRepository && other.headRef === pull.baseRef && mergedPulls.has(other))) return []
  const merged = JSON.parse(await env.gh(["pr", "list", "--repo", env.slugOf(repoKey), "--head", pull.baseRef, "--state", "merged", "--json", "isCrossRepository"]))
  if (merged.some((entry) => !entry.isCrossRepository)) return []
  const repoPath = env.config.repos[repoKey]
  await fetchPull(env, repoPath, pull, state.defaultBranch)
  return (env.branchOverCap ?? branchOverCap)(repoPath, `origin/${state.defaultBranch}`, pull.headSha)
}

/** The recorded parent of each stacked branch of a checkout, read once for each repository in a tick. git prints the variable name in lower case. */
const parentsOf = (env, repoKey) => readOnce(env, `parents ${repoKey}`, async () => {
  const read = await env.git(env.config.repos[repoKey], ["config", "--get-regexp", "^branch\\..*\\.orbitparent$"])
  // git exits 1 when no key matches.
  if (read.status > 1) throw new Error(`git config of ${repoKey} failed: ${read.stderr.trim()}`)
  return new Map(read.stdout.split("\n").filter(Boolean).map((line) => {
    const [key, parent] = line.split(" ")
    return [key.slice("branch.".length, -".orbitparent".length), parent]
  }))
})

/**
 * True when a pull request into the default branch lacks the squash commit of its merged parent, so its diff still holds merged code.
 * The answer comes from GitHub and git at every tick, so no missed event and no failed step leaves such a head unseen.
 */
const lacksParentSquash = async (env, mem, { repoKey, state, mergedPulls }, pull) => {
  if (pull.crossRepository || pull.baseRef !== state.defaultBranch) return false
  const parent = (await parentsOf(env, repoKey)).get(pull.headRef)
  if (parent === undefined) return false
  const key = `${repoKey} ${parent}`
  if (!mem.parentMerges.has(key)) {
    const listed = await env.gh(["pr", "list", "--repo", env.slugOf(repoKey), "--head", parent, "--state", "merged", "--base", state.defaultBranch, "--json", "number,isCrossRepository,mergeCommit"])
    const merged = JSON.parse(listed).find((entry) => !entry.isCrossRepository)
    if (merged === undefined) return false
    mem.parentMerges.set(key, { number: merged.number, squash: merged.mergeCommit.oid })
  }
  const { number, squash } = mem.parentMerges.get(key)
  // The list of a tick can still hold the merged pull request as open.
  if (state.pulls.some((other) => !other.crossRepository && other.headRef === parent && other.number !== number && !mergedPulls.has(other))) return false
  const repoPath = env.config.repos[repoKey]
  await fetchPull(env, repoPath, pull, state.defaultBranch)
  return (await env.git(repoPath, ["merge-base", "--is-ancestor", squash, pull.headSha])).status !== 0
}

/** The ordered actions for one pull request. The plan writes nothing. */
/** The first words of each hold report, which tell it apart from each other `needs-owner` comment of a pull request. */
const HOLD_REPORT = /^\S+#\d+ cannot merge: (?:it changes |it is a cross-repository pull request\.)/
/** The first words of the answer that ends a hold with no decision of the owner. */
const HOLD_ENDED = "The hold ended:"

/**
 * The hold of a pull request with an open ticket, `{ reason, lockLabel }`, or null: a lock that no review settles, a lock that the
 * lock judge named and that still holds, or a cross-repository head. It comes from the lock itself, so each tick computes it again.
 */
const pullHoldOf = ({ item, pull, ownerLocked, unnamedOnly }) => {
  if (unnamedOnly) return ownerLockReviewsOf(pull).at(-1)?.verdict === "name" ? { reason: `${lockReason(item, ownerLocked)} The lock judge named them, and the \`## Permanent fix\` section still leaves them out.`, lockLabel: null } : null
  if (ownerLocked.length > 0) return { reason: lockReason(item, ownerLocked), lockLabel: ownerLocked[0].label }
  return pull.crossRepository === true ? { reason: `${item} cannot merge: it is a cross-repository pull request.`, lockLabel: null } : null
}

/** The locked paths of a pull request, the ones that only the owner or the lock judge opens, and its hold. */
const pullLocksOf = (env, { repoKey, ticket, states, pull }) => {
  const { ticketLabels, grantedPaths } = pullLockGrant(ticket, { repoKey, pull: pull.number, grants: openLockGrants(env, states) })
  const lockContext = { pathLock: pathLockOf(repoKey), ticketLabels, grantedPaths, lock: pull.lock, fixPaths: permanentFixOf(ticket?.body)?.paths ?? [] }
  const locked = lockReport(pull, lockContext)
  const ownerLocked = locked.filter((entry) => entry.label !== GATE_LABEL || pull.crossRepository === true)
  // A Bug ticket with the label whose `## Permanent fix` leaves a path out is a technical question. The lock judge settles it before the owner sees it. A missing label stays the owner's.
  const unnamedOnly = !pull.crossRepository && ownerLocked.length > 0 && typeof env.judgeLock === "function" && ownerLocked.every((entry) => entry.failure === `lock-unnamed:${DESIGN_LABEL}`)
  const hold = ticket === null ? null : pullHoldOf({ item: `${repoKey}#${pull.number}`, pull, ownerLocked, unnamedOnly })
  return { lockContext, locked, ownerLocked, unnamedOnly, hold }
}

export const planPull = async (env, mem, tickContext, pull) => {
  const { repoKey, state, ticketMap, now, runs, running, mergedPulls, states, limits = reviewLimits(env, mem, mem.limitedRuns, now) } = tickContext
  const dependabot = pull.author === "dependabot"
  const item = `${repoKey}#${pull.number}`
  if (pull.draft) return [{ type: "none", reason: "draft" }]
  if (pull.tracks === null && !dependabot) return [{ type: "none", reason: "untracked: no Tracks line" }]
  const ticket = pull.tracks === null ? null : ticketMap.get(pull.tracks) ?? null
  // An open blocker whose pull request sits under this one is a stack, not a wait: the pull request is built, reviewed and fixed as any other, and it merges after its parent.
  // A blocker that waits only on an owner step is no open blocker (see openBlockers).
  const below = tickContext.stackBelow ?? pullsBelow(state.pulls, pull)
  const openNumbers = ticket === null ? [] : openBlockers(env, ticket, ticketMap, states)
  const blockers = openNumbers.filter((number) => !below.some((other) => other.tracks === number))
  const viaStack = ticket !== null && blockers.length === 0 && openNumbers.length > 0
  if (blockers.length > 0) return [{ type: "none", reason: `blocked by ${blockers.join(", ")}` }]
  if (pull.labels.includes(PARKED) || ticket?.labels.includes(PARKED)) return [{ type: "none", reason: PARKED }]
  const hasTicketComment = pull.comments.some((entry) => entry.kind === "ticket")
  // A second run on one head costs a full review and answers nothing new, so no request goes out while a run for the pull request is queued or in progress.
  const runBusy = runs.some((run) => run.status !== "completed")
  const request = (text) => (runBusy ? { type: "none", reason: "a Pullfrog run is in progress" } : { type: "request", text, ticketComment: !dependabot && ticket !== null && !hasTicketComment })
  const launches = launchesOf(ticket).filter((entry) => entry.branch === pull.headRef && FIX_KINDS.includes(entry.kind))
  // A ci-fix launch for a base merge and a merge-forward launch are no fault of the change, so the cap does not count them. A base-merge mark holds the head it ran at.
  const counted = launches.filter((entry) => !entry.baseMerge && entry.kind !== "merge-forward")
  const actions = pull.crossRepository ? [] : flakeActions(pull)
  // A technical stop parks the ticket, or the pull request when no open ticket tracks it. Only a step that needs the owner's hands or a refused ticket check writes `needs:owner`.
  const parked = (reason) => ({ type: "park", repoKey, ticket, reason })
  const park = (reason) => [...actions, parked(reason)]
  const waitingOnOwner = pull.labels.includes(OWNER) || Boolean(ticket?.labels.includes(OWNER)) || heldByReport(env, pull, ticket) || gateReviewOf(pull)?.verdict === "owner"
  // A `design-system` lock or a cross-repository pull request goes to the owner before any order, except the order of an unapplied ticket change. An in-repository `gate` lock runs the independent driver review pass first.
  const { lockContext, locked, ownerLocked: nonGateLocked, unnamedOnly, hold } = pullLocksOf(env, { repoKey, ticket, states: states ?? (state ? [state] : []), pull })
  const holdAction = () => ({ type: "needs-owner", hold: true, ticket, pull, ...hold })
  const capContext = { cwd: env.config.repos[repoKey], base: pull.baseSha, head: pull.headSha }
  // A re-plan record names the branch that it left. A pull request that is still open on it closes, unless it waits on the owner.
  const replanned = ticket === null || waitingOnOwner ? undefined : replansOf(ticket).findLast((record) => record.branch === pull.headRef && record.plan !== SIZE_PLAN)
  const needsRetarget = pull.baseRef !== state.defaultBranch && !state.pulls.some((other) => !other.crossRepository && other.headRef === pull.baseRef && !mergedPulls.has(other))
  // The same tick stack merge proves that the child holds the merged head of its parent.
  const waitsForMain = tickContext.stackBelow === undefined && await lacksParentSquash(env, mem, tickContext, pull)
  // While a worker runs on the branch, only the first Pullfrog request goes out. Every other action waits for the worker to exit.
  // A lock, a re-plan record, a retarget, a missing parent squash or the size cap holds that request too. A fork can name its head like a worker branch, so it is never held here.
  if (!pull.crossRepository && running.branches.has(pull.headRef)) {
    const requested = requestsOf(pull).length > 0 || pull.comments.some((entry) => entry.kind === null && /@pullfrog review/.test(entry.body))
    const first = !waitsForMain && !requested && !runBusy && passesOf(pull).length === 0 && locked.length === 0 && replanned === undefined && !needsRetarget && pullOverCap(pull, capContext).length === 0
    return [first ? request(reviewNeed({ pull, ticket, now, runs, limits }).request) : { type: "none", reason: "a worker runs on the branch" }]
  }
  const reviewRuns = await reviewRunsOf(env, mem, repoKey)
  // A park closes every open pull request of the ticket, so a park waits for a live run of any of them.
  const verdictDue = () => verdictDueNow(env, mem, repoKey, reviewRuns, ticket === null ? [pull] : state.pulls.filter((other) => other.tracks === ticket.number))
  const awaitVerdict = () => [...actions, { type: "none", reason: VERDICT_WAIT }]
  const orderOrWait = async (order) => {
    // A worker order is recorded on a ticket, so a pull request with no open ticket parks.
    if (ticket === null) return order.review && await verdictDue() ? awaitVerdict() : park(`${item} needs a ${order.kind} order and no open ticket tracks it`)
    // The free launch runs once for each head, so a worker that pushes nothing meets the cap at its next launch.
    if (order.failure?.baseMerge && !launches.some((entry) => entry.baseMerge === pull.headSha)) return [...actions, { ...order, baseMergeHead: pull.headSha }]
    // A conflict with the base branch is no fault of the change, so a merge-forward order skips the fix cap. The branch gets MAX_CONFLICT_ROUNDS rounds on every head, then the re-plan.
    // The rounds before the newest grant are answered, so a decided conflict gets its first round again.
    if (order.kind === "merge-forward") {
      const rounds = launchesOf(ticket, grantAt(env, ticket)).filter((entry) => entry.branch === pull.headRef && entry.kind === "merge-forward")
      if (rounds.length < MAX_CONFLICT_ROUNDS) return [...actions, { ...order, baseMergeHead: pull.headSha }]
      const part = partsOf(ticket).find((entry) => partBranch(ticket.number, entry.number).test(pull.headRef)) ?? null
      return [...actions, await ladderEnd(env, mem, { ticket, repoKey, pull, part, branch: pull.headRef, running, launches, pulls: state.pulls, reviewRuns, cause: `The branch \`${pull.headRef}\` still conflicts with \`origin/main\` after ${rounds.length} merge-forward rounds.` })]
    }
    if (order.kind === "apply-comment") {
      const rounds = launchesOf(ticket, Date.parse(order.change.through)).filter((entry) => entry.branch === pull.headRef && entry.kind === "apply-comment")
      if (rounds.length < MAX_APPLY_ROUNDS) return [...actions, order]
      return [...actions, await ladderEnd(env, mem, { ticket, repoKey, pull, part: order.part, branch: pull.headRef, running, launches: rounds, pulls: state.pulls, reviewRuns, cause: `The branch \`${pull.headRef}\` still does not apply a ticket change after ${rounds.length} apply-comment rounds.` })]
    }
    if (counted.length < MAX_FIX_LAUNCHES) return [...actions, order]
    // At the cap the driver grants itself one launch on the coordinator model, with the failure history of every earlier launch.
    if (!counted.some(ranOpus)) return [...actions, { ...order, model: workerApi.COORDINATOR_MODEL, history: failureHistory(env, launches) }]
    const part = partsOf(ticket).find((entry) => partBranch(ticket.number, entry.number).test(pull.headRef)) ?? null
    return [...actions, await ladderEnd(env, mem, { ticket, repoKey, pull, part, branch: pull.headRef, running, launches, pulls: state.pulls, reviewRuns })]
  }
  // A newer ticket change comes before every review, order and merge of the head, so the pull request never merges an older ticket.
  const applyChange = (change) => {
    const queued = readPushes(env).some((entry) => entry.repoKey === repoKey && entry.branch === pull.headRef && entry.gate === "gate green" && Date.parse(entry.applies) >= Date.parse(change.through))
    if (queued) return [...actions, { type: "none", reason: "the commits that apply the ticket change wait for their push" }]
    // The pull requests of one ticket apply a change one at a time. The launch step keeps one such order of a tick.
    if (running.workers.some(({ record }) => record.kind === "apply-comment" && record.ticketNumber === ticket.number)) return [...actions, { type: "none", reason: "another pull request of the ticket applies the change" }]
    const part = partsOf(ticket).find((entry) => partBranch(ticket.number, entry.number).test(pull.headRef)) ?? null
    return orderOrWait({ type: "order", kind: "apply-comment", repoKey, pull, ticket, part, change, failure: { changes: change.items } })
  }
  const closeStuck = () => [{ type: "close-stuck", plan: replanned.plan, count: replanned.count }]
  const change = ticket === null ? null : changeOf(ticket, pull.headRef)
  if (locked.length > 0 && ticket === null) return waitingOnOwner ? [...actions, { type: "none", reason: "carries needs:owner" }] : park(`${item} changes a locked path and no open ticket tracks it`)
  // A ticket change can take the locked path out, so it reaches the branch before the lock report and the lock judge. A fork gets no worker.
  // A re-plan that left the branch ends the apply rounds, so the pull request closes and the ladder starts no second re-plan.
  if (nonGateLocked.length > 0 && !pull.crossRepository && change !== null) return replanned === undefined ? applyChange(change) : closeStuck()
  if (nonGateLocked.length > 0 && !unnamedOnly) {
    const lock = lockOf(hold.reason)
    if (lock !== null && lockDeclined(env, ticket, pull, hold.reason)) return [...actions, { type: "park", reason: declinedLockReason(lock) }]
    return [...actions, holdAction()]
  }
  if (pull.crossRepository === true) {
    if (ticket === null) return waitingOnOwner ? [...actions, { type: "none", reason: "carries needs:owner" }] : park(`${item} is a cross-repository pull request and no open ticket tracks it`)
    return [...actions, holdAction()]
  }
  // The size and file caps decide only before the first review pass. A reviewed pull request stays open, and its review fixes push over them. The chromium deletion cap always applies.
  const reviewed = passesOf(pull).length > 0
  // A fix that the driver refused to push for its size leaves the pull request at its old head, so the queue entry holds the cap reasons.
  const queuedCap = readPushes(env).find((entry) => entry.repoKey === repoKey && entry.branch === pull.headRef && entry.overCap)?.overCap ?? []
  const cap = [...new Set(capAfterReview([...pullOverCap(pull, capContext), ...queuedCap], reviewed))]
  const gateLocked = locked.find((entry) => entry.label === GATE_LABEL) ?? null
  // Nothing reads or merges the head before it takes main. A park and a lock report came before this.
  if (waitsForMain) {
    if (ticket?.labels.includes(OWNER_WORK)) return [...actions, { type: "none", reason: `the ticket carries ${OWNER_WORK}` }]
    if (pull.mergeState === "DIRTY") return orderOrWait({ type: "order", kind: "merge-forward", repoKey, pull, ticket, failure: {} })
    return [...actions, { type: "update" }]
  }
  if (unnamedOnly) {
    const unnamed = nonGateLocked.flatMap((entry) => entry.paths)
    const key = `${item}@${pull.headSha}`
    const review = ownerLockReviewsOf(pull).at(-1) ?? null
    if (review === null) {
      if ((mem.lockFailures.get(key) ?? 0) >= LOCK_JUDGE_ATTEMPTS) return park(`${item} changes ${unnamed.join(", ")} and the lock judge gave no valid verdict ${LOCK_JUDGE_ATTEMPTS} times`)
      if ((mem.lockRetryUntil.get(key) ?? 0) > now) return [...actions, { type: "none", reason: "waiting to retry the lock judge" }]
      return [...actions, { type: "lock-review", unnamed }]
    }
    if (review.verdict === "owner" && waitingOnOwner) return [...actions, { type: "none", reason: "carries needs:owner" }]
    // A `name` verdict that meets the lock again means that the body write did not name the paths: the owner sees it.
    if (review.verdict === "name") return [...actions, holdAction()]
    if (cap.length === 0) {
      const dropped = review.verdict === "drop" ? review : { paths: unnamed, instruction: "Apply the owner decision in `## Owner decisions` of the ticket." }
      return orderOrWait({ type: "order", kind: "fix", repoKey, pull, ticket, review: { state: CHANGES_REQUESTED, commit: pull.headSha, blocking: lockBlockingFindings(dropped) } })
    }
  }
  if (replanned !== undefined) return closeStuck()
  const splitOverCap = async (overCap) => {
    if (waitingOnOwner) return [...actions, { type: "none", reason: "carries needs:owner" }]
    if (ticket === null) return park(`${item} is over the size cap (${overCap.join(", ")}) and no open ticket tracks it`)
    const part = partsOf(ticket).find((entry) => partBranch(ticket.number, entry.number).test(pull.headRef)) ?? null
    const branchLaunches = launchesOf(ticket).filter((entry) => entry.branch === pull.headRef)
    return [...actions, await ladderEnd(env, mem, { ticket, repoKey, pull, part, branch: pull.headRef, running, launches: branchLaunches, pulls: state.pulls, overCap })]
  }
  if (cap.length > 0) return splitOverCap(cap)
  // A retarget updates the branch, so it waits while the ticket carries `owner-work`. The pull request keeps its base, so its diff stays its own.
  if (needsRetarget && !ticket?.labels.includes(OWNER_WORK)) {
    const overMain = capAfterReview(await overCapOnMain(env, tickContext, pull), reviewed)
    if (overMain.length > 0) return splitOverCap(overMain)
    const plain = [{ type: "retarget", base: state.defaultBranch }, { type: "update" }, request(PLAIN_REQUEST)]
    // The retarget fires `pull_request` `edited`, which runs `PR Metadata`, a required check of main, at the head again. The merge waits for that run (`settle`).
    // A wait that ends without green takes the rest of the plain path: the update and the request follow the merge as top level actions, marked `unlessMerged`, so every hold of a request reads them.
    // A stacked pull request whose parent merged in this tick lands in the same tick when it holds the merged head of its parent and meets the bar on main, with the required checks of main. Otherwise it takes the plain retarget path.
    if (!viaStack || !mergedPulls.has(below.at(-1)) || below[0].baseRef !== state.defaultBranch) return plain
    // The child must hold the head that its parent merged at. A review fix of the parent after the child launched leaves the old copy in the child, and its diff against the parent hides that. The squash merge of the child would restore the lines that the fix removed.
    const parent = below.at(-1)
    const repoPath = env.config.repos[repoKey]
    await Promise.all([fetchPull(env, repoPath, pull, state.defaultBranch), fetchPull(env, repoPath, parent)])
    if ((await env.git(repoPath, ["merge-base", "--is-ancestor", parent.headSha, pull.headSha])).status !== 0) return plain
    const onMain = await planPull(env, mem, { ...tickContext, stackBelow: below }, { ...pull, baseRef: state.defaultBranch, requiredChecks: below[0].requiredChecks })
    const [, update, asking] = plain
    return onMain.some((action) => action.type === "merge") ? [{ type: "retarget", base: state.defaultBranch }, ...onMain.flatMap((action) => (action.type === "merge" ? [{ ...action, settle: true }, { ...update, unlessMerged: true }, { ...asking, unlessMerged: true }] : [action]))] : plain
  }
  if (change !== null) return applyChange(change)
  // The plan of the gate review of this head, or null when it passed. `findings` are the BLOCKING findings that the head must settle.
  const gateStep = (lockedPaths, findings) => {
    const reviewed = gateReviewOf(pull)
    if (reviewed === null) {
      if ((mem.gateRetryUntil.get(`${item}@${pull.headSha}`) ?? 0) > now) return [...actions, { type: "none", reason: "waiting to retry the gate review" }]
      if (mem.gateRuns.get(`${item}@${pull.headSha}`)?.done === false) return [...actions, { type: "none", reason: "the gate review runs" }]
      return [...actions, { type: "gate-review", lockedPaths, findings }]
    }
    if (reviewed.verdict === "pass") return null
    // A verdict `owner` that no judge answered yet goes to the judge. A held ticket or pull request waits for its step.
    if (reviewed.verdict === "owner") return typeof env.judgeReport === "function" && ticket !== null ? [...actions, { type: "gate-judge", lockedPaths, review: reviewed }] : [...actions, { type: "none", reason: "carries needs:owner" }]
    return orderOrWait({ type: "order", kind: "fix", repoKey, pull, ticket, review: { state: CHANGES_REQUESTED, commit: pull.headSha, blocking: gateBlockingFindings(reviewed) } })
  }
  const need = reviewNeed({ pull, ticket, launches, now, runs, limits })
  const reviewFix = () => orderOrWait({ type: "order", kind: "fix", repoKey, pull, ticket, review: need.fix })
  const conflictOrder = () => orderOrWait({ type: "order", kind: "merge-forward", repoKey, pull, ticket, failure: {} })
  if (gateLocked !== null) {
    if (pull.labels.includes(OWNER) || ticket.labels.includes(OWNER)) return [...actions, { type: "none", reason: "carries needs:owner" }]
    // The merge of main replaces a head that conflicts, and the gate review binds to its head. So the order goes out first, and only a verdict that asks for work comes before it.
    if (pull.mergeState === "DIRTY" && (gateReviewOf(pull)?.verdict ?? "pass") === "pass") return need.fix ? reviewFix() : conflictOrder()
    const round = fixedBlockingFindings(pull, answeredReviewsOf(launches))
    // A fixed head asks for its incremental pass before the gate review, so the pass runs beside it.
    const asked = round === null || redApplies({ labels: ticket.labels, files: pull.files }) ? undefined : need.request
    if (asked !== undefined && !runBusy) actions.push(request(asked))
    return await gateStep(gateLocked.paths, round ?? []) ?? [...actions, { type: "gate-seal" }]
  }
  if (need.skip) logChange(env, mem, { scope: `review-skip ${item}`, signature: `${pull.headSha} ${need.skip}`, item, action: "review skip", reason: need.skip })
  // A fixed head keeps its threads open until the gate review passes.
  if (need.approved && (!need.round || gateReviewOf(pull)?.verdict === "pass")) {
    const open = pull.threads.filter((thread) => !thread.resolved && thread.author === "pullfrog")
    if (open.length > 0) {
      actions.push({ type: "resolve-threads", ids: open.map((thread) => thread.id) })
      for (const thread of open) thread.resolved = true
    }
  }
  if (need.fix) return reviewFix()
  // A ci-fix order also carries the open review findings, so one launch reads both.
  const ciFix = (failure) => {
    const review = openReviewOf(pull, launches)
    const unsettled = unsettledReview(runs, now, review)
    return unsettled ? [...actions, { type: "none", reason: unsettled.wait }] : orderOrWait({ type: "order", kind: "ci-fix", repoKey, pull, ticket, failure, ...(review === null ? {} : { review }) })
  }
  // The first request of a head goes out at once, whatever its checks show. Only the red test check of a Bug ticket holds it, because that check decides whether the head owes a new test.
  const opening = need.first === true && !redApplies({ labels: ticket?.labels ?? [], files: pull.files })
  const withOpening = (plan) => (!opening || plan.some((action) => action.type === "park" || (action.type === "order" && action.kind === "replan")) ? plan : [...actions, request(need.request), ...plan.slice(actions.length)])
  // GitHub starts no `pull_request` workflow on a head that conflicts, so no rerun and no ci-fix order comes before the merge of main.
  if (pull.mergeState === "DIRTY") return withOpening(await conflictOrder())
  const checks = await checkPlan(env, repoKey, pull)
  if (checks?.park) return await verdictDue() ? awaitVerdict() : park(checks.park)
  if (checks?.wait) return withOpening([...actions, { type: "none", reason: checks.wait }])
  if (checks?.rerun) return withOpening([...actions, ...checks.rerun.map(({ runId, suspects }) => ({ type: "rerun", runId, suspects }))])
  if (checks?.checks) {
    const baseMerge = await baseMergeOf(env, env.config.repos[repoKey], pull)
    return withOpening(await ciFix({ checks: checks.checks, ...(baseMerge === null ? {} : { baseMerge }) }))
  }
  // The red test check comes before the review request, so a head that owes a new test spends no review.
  const red = redStep(env, mem, pull, ticket)
  if (red?.fact) return ciFix({ checks: [{ name: RED_CHECK_NAME, failedSteps: [], logLines: [red.fact] }] })
  // The part parks the pull request only: the ticket and the branch stay.
  if (red?.park) return [...actions, { type: "park", repoKey, pull, reason: red.park }]
  if (red?.wait) return [...actions, ...(red.start ? [red.start] : []), { type: "none", reason: red.wait }]
  if (red?.pending && need.request && !need.round) return [...actions, { type: "none", reason: "the review request waits for green CI and the red test check" }]
  if (need.park) return await verdictDue() ? awaitVerdict() : park(need.park)
  // The request of a fixed head holds nothing: the gate review and the merge go on beside it.
  if (need.request) {
    const asking = request(need.request)
    if (!need.round) return [...actions, asking]
    if (asking.type === "request") actions.push(asking)
  }
  if (need.wait) return [...actions, { type: "none", reason: need.wait }]
  if (need.round) {
    const held = await gateStep([], need.round)
    if (held !== null) return held
  }
  // A hold that only a body edit lifts starts a body-fix order, so a worker comes for it.
  const bodyFix = (failure = { lines: closingLines(pull.body, pull.ticketRepository, pull.formerTicketRepositories ?? []) }) => orderOrWait({ type: "order", kind: "body-fix", repoKey, pull, ticket, failure })
  const context = { red: red?.verdict, fixLaunches: launches.length, answeredReviews: answeredReviewsOf(launches), wholeDiffRequests: wholeDiffRequestTimes(pull, runs), cleanMerges: pull.cleanMerges ?? [], blockers: [], lintCheck: lintCheckOf(repoKey), ...lockContext, ...capContext, reportHeld: heldByReport(env, pull, ticket), permanentFix: await permanentFixOfTicket(env, repoKey, pull, ticket), updateTypes: dependabot ? await dependabotTypes(env, mem, repoKey, pull) : undefined }
  const bar = mergeBar(pull, context)
  if (dependabot && bar.includes("dependabot-major")) return park(`Dependabot pull request ${item} is a major update`)
  if (bar.length === 0) {
    // A stacked pull request merges into its parent branch, so only a merge into the default branch can meet a base that the CI did not see.
    // The squash commits of the pull requests below that merged in this tick hold content that the head holds: the retarget path proved that the head holds its parent's head.
    const held = new Set(below.filter((other) => mergedPulls.has(other)).map((other) => other.mergeCommit).filter(Boolean))
    const shared = pull.baseRef === state.defaultBranch ? await sharedUnseenPaths(env, env.config.repos[repoKey], pull, state.defaultBranch, { held, stacked: tickContext.stackBelow !== undefined }) : []
    // Being behind the base branch alone never updates a branch. A code path that the base gained after the CI started, and that this pull request also changes, does.
    // A re-run never helps: it runs on the old test merge commit, and only a push builds a new one.
    if (shared.length > 0) return [...actions, { type: "update", reason: staleReason(shared) }]
    // A plain item after an owner item is build work that the line cut off the step before it. The merge waits for the body fix.
    const split = plainAfterOwnerOf(pull)
    if (split !== null) {
      if (!pull.comments.some((entry) => entry.kind === "remaining-split" && entry.body.includes(split.item))) actions.push({ type: "remaining-split", ...split })
      return bodyFix({ request: splitRequest(split) })
    }
    // A `wait:` item that no run can meet stops the merge before it, not after.
    // The text change is one string replacement, so it takes no worker and spends no launch: the item becomes an `owner-work:` item and the merge goes on.
    const unreadable = await unreadableWaitsOf(env, pull)
    if (unreadable.length > 0) {
      actions.push({ type: "wait-unreadable", items: unreadable })
    }
    // The last pull request of a ticket with a real measure carries the measured number. The comment comes once.
    if (missesMeasured(pull, ticket)) {
      if (!pull.comments.some((entry) => entry.kind === "measured" && commentMeasuredRunIds(entry.body).length === 0)) actions.push({ type: "measured-missing" })
      return bodyFix({ request: MEASURED_REQUEST })
    }
    const staleRuns = await staleMeasuredRunsOf(env, mem, tickContext, pull)
    if (staleRuns.length > 0) {
      const request = staleMeasuredRequest(pull, staleRuns)
      const ids = [...new Set(staleRuns.map(({ id }) => id))].sort()
      if (!pull.comments.some((entry) => entry.kind === "measured" && sameRunSet(commentMeasuredRunIds(entry.body), ids))) actions.push({ type: "measured-stale", request })
      return bodyFix({ request })
    }
    // The board of the tick can be older than the ticket: an answer of this tick, or an edit during a long review. So the merge reads it again.
    if (ticket !== null) {
      const { body, bodyEditedAt, comments } = await env.github.readTicket(ticket.number)
      const newer = changeOf({ ...ticket, body, bodyEditedAt, comments }, pull.headRef)
      if (newer !== null) {
        Object.assign(ticket, { body, bodyEditedAt, comments })
        return applyChange(newer)
      }
    }
    // A stacked pull request merges after its parent, in the same tick: it never merges into the branch of its parent.
    if (viaStack && pull.baseRef !== state.defaultBranch) return [...actions, { type: "none", reason: "waits for the pull request below it in the stack" }]
    return [...actions, { type: "merge" }]
  }
  // The bar text holds `behind:N`, which changes at each commit to main, and the `needs-owner` token: a stable reason keeps the log to one line.
  if (bar.includes("needs-owner")) return [...actions, { type: "none", reason: "carries needs:owner" }]
  // The owner session runs a step before the merge, so no report and no park comes first. A closing line in the body still gets its order.
  if (bar.includes(OWNER_WORK)) return bar.includes(BODY_KEYWORD_FAILURE) ? bodyFix() : [...actions, { type: "none", reason: `the ticket carries ${OWNER_WORK}` }]
  // The lint workflow runs only for a pull request into the default branch, so a stacked one gets its check after the retarget.
  const fixFailures = bar.filter((failure) => OWNER_FIX_FAILURES.has(failure))
  // Another open pull request of the ticket can still change the named path, and a report would label the ticket and hold that pull request too. Only the unchanged-path failure waits for it.
  const partOpen = state.pulls.some((other) => other !== pull && other.tracks === pull.tracks && !mergedPulls.has(other))
  if (fixFailures.length > 0 && partOpen && fixFailures.every((failure) => failure === "permanent-fix-unchanged")) return [...actions, { type: "none", reason: "another open pull request of the ticket can still change the permanent fix" }]
  if (fixFailures.length > 0) return [...actions, { type: "needs-owner", ticket, reason: fixReason(item, fixFailures, context.permanentFix) }]
  const ownerFailures = bar.filter((failure) => OWNER_BAR_FAILURES.has(failure) && !(failure === "lint-missing" && pull.baseRef !== state.defaultBranch))
  if (ownerFailures.length > 0) return park(`${item} cannot merge: the bar fails on ${ownerFailures.join(", ")}`)
  // A closing line in the body only: the worker rewrites the body. A closing line in a commit message parks above, because the worker never force-pushes.
  if (bar.includes(BODY_KEYWORD_FAILURE)) return bodyFix()
  return [...actions, { type: "none", reason: `the bar fails: ${bar.join(", ")}` }]
}

const RED_CHECK_NAME = "Red test check"
const RED_ATTEMPTS = 2
const RED_PARALLEL = 2
const redFileOf = (env, sha) => join(env.stateDir, "red", `${sha}.json`)
const redResultOf = (env, sha) => { try { return JSON.parse(readFileSync(redFileOf(env, sha), "utf8")) } catch { return null } }

/**
 * The red test check of a Bug fix, or null where it does not apply: `{ pending }` (CI is not green yet), `{ verdict: "red" }`, `{ fact }`
 * (no test failed by assertion), `{ wait, start }` (the child runs, or `start` is the action that starts it) or `{ park }` (a second crash
 * or timeout). `red/<head sha>.json` of the state directory caches the result. A park that the pull request left behind starts the count again.
 */
const redStep = (env, mem, pull, ticket) => {
  if (!redApplies({ labels: ticket?.labels ?? [], files: pull.files })) return null
  if (!checksGreen(pull)) return { pending: true }
  const saved = redResultOf(env, pull.headSha)
  if (saved?.verdict === "red") return { verdict: "red" }
  if (saved?.verdict === "notred") return { fact: saved.fact }
  if (mem.red.has(pull.headSha)) return { wait: "the red test check runs" }
  const failures = saved?.at > newestOf(pull.comments, PARKED) ? saved.failures : 0
  if (failures >= RED_ATTEMPTS) return { park: `The red test check of pull request ${pull.number} at ${pull.headSha} crashed or timed out ${failures} times, last at ${new Date(saved.at).toISOString()}. Log: ${saved.log}` }
  return { wait: "the red test check starts", start: { type: "red-start", failures } }
}

/** Starts the child of the red test check for the head, unless the head runs already or `RED_PARALLEL` children run. Only an ended child writes the result. */
const startRed = (env, mem, repoKey, pull, { failures }) => {
  if (mem.red.has(pull.headSha) || mem.red.size >= RED_PARALLEL) return
  const item = `${repoKey}#${pull.number}`
  const run = async () => {
    let outcome = null
    let failure = null
    try {
      const { listed, path } = await worktreePathOf(env, repoKey, pull.headRef)
      const child = await env.redCheck(env.config.repos[repoKey], pull.baseSha, pull.headSha, listed ? path : null)
      if (child.status === 0) outcome = JSON.parse(child.stdout.trim().split("\n").at(-1))
      else failure = child.timedOut ? "timeout" : child.stderr || child.error?.message || `exit ${child.status}`
    } catch (error) {
      failure = error.message
    }
    mkdirSync(dirname(redFileOf(env, pull.headSha)), { recursive: true })
    writeFileSync(redFileOf(env, pull.headSha), `${JSON.stringify(outcome ?? { failures: failures + 1, at: env.now(), log: cut(failure, 600) })}\n`)
    log(env, item, "red-check", outcome?.verdict ?? `failed: ${cut(failure, 200)}`)
  }
  log(env, item, "red-check", "start")
  mem.red.set(pull.headSha, run().catch((error) => log(env, item, "red-check-error", error.message)).finally(() => {
    mem.red.delete(pull.headSha)
    mem.woken = true
    mem.wake()
  }))
}

/** True when a pull request that says `Remaining: none` tracks a ticket with a real `Measure:` line and its body has no `Measured: <value> on <where>` line. */
const missesMeasured = (pull, ticket) => ticket !== null && REMAINING_NONE.test(pull.body) && measureOf(ticket.body)?.real === true && !MEASURED_LINE.test(pull.body)

const MEASURED_RUN_URL = /(?:^|[/:(\s[<"'`])(?:([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/)?actions\/runs\/(\d+)\b/gi
const MEASURED_RUN_ITEM = String.raw`[` + "`" + String.raw`[]*(\d+)\b(?!\.\d)` + "`" + String.raw`*(?:\]` + "`" + String.raw`*(?:\([^)\s]*\))?)?` + "`*"
const MEASURED_RUN_LIST = new RegExp(String.raw`(?<!\/)\bruns?` + "`" + String.raw`*[\t ]+` + MEASURED_RUN_ITEM + String.raw`(?:(?:[\t ]*,[\t ]*(?:and[\t ]+)?|[\t ]+and[\t ]+)` + MEASURED_RUN_ITEM + String.raw`)*`, "gi")

const citedRunsInLines = (lines) => {
  const urlSlugs = new Map()
  const entries = []
  for (const line of lines) {
    for (const match of line.matchAll(MEASURED_RUN_URL)) {
      const slug = match[1] ?? null
      if (slug !== null && !urlSlugs.has(match[2])) urlSlugs.set(match[2], slug)
      entries.push({ id: match[2], slug })
    }
    for (const list of line.matchAll(MEASURED_RUN_LIST)) {
      const cleaned = list[0].replace(/^runs?`*\s+/i, "").replace(/\]\([^)\s]*\)/g, "]")
      for (const item of cleaned.matchAll(/\d+/g)) entries.push({ id: item[0], slug: null })
    }
  }
  const seen = new Set()
  return entries.flatMap((entry) => {
    const slug = entry.slug ?? urlSlugs.get(entry.id) ?? null
    const key = `${slug ?? ""}:${entry.id}`
    if (seen.has(key)) return []
    seen.add(key)
    return [{ id: entry.id, slug }]
  })
}

const citedMeasuredRuns = (body) => citedRunsInLines(String(body ?? "").split(/\r?\n/).filter((line) => line.startsWith("Measured:")))
const commentMeasuredRunIds = (body) => [...new Set(citedRunsInLines(String(body ?? "").split(/\r?\n/)).map(({ id }) => id))].sort()
const sameRunSet = (left, right) => left.length === right.length && left.every((id, index) => id === right[index])

const staleMeasuredRequest = (pull, stale) => [
  `The \`Measured:\` line of this pull request (head \`${pull.headSha}\`) cites ${stale.length === 1 ? "a CI run that does" : "CI runs that do"} not match this head, or a \`main\` run of a pull request:`,
  "",
  ...stale.map(({ id, headSha }) => (headSha === null ? `- run \`${id}\` (no repository has this run)` : `- run \`${id}\` (commit \`${headSha}\`)`)),
  "",
  "Fix the body in one of two ways:",
  `1. Cite a run of the head (\`gh run list --commit ${pull.headSha}\`), or a run of \`main\` that is not a pull request run.`,
  "2. When no run of the head holds the number, delete the `Measured:` line and replace `Remaining: none` with an `owner-work:` or `wait:` item.",
  "",
  "Never keep a number of another commit and remove only its run id.",
].join("\n")

const readActionRun = (env, mem, slug, id) => {
  const cache = (mem.actionRuns ??= new Map())
  const key = `${slug}/${id}`
  if (!cache.has(key)) {
    const pending = (async () => {
      let raw
      try {
        raw = await env.gh(["api", `repos/${slug}/actions/runs/${id}`])
      } catch (error) {
        if (/\bHTTP 404\b/.test(error.message)) return null
        if (isRateLimited(error)) noteReadError(mem, error)
        throw error
      }
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return null
      if (typeof parsed?.head_sha !== "string") throw new Error(`gh api repos/${slug}/actions/runs/${id} returned no head_sha`)
      return { headSha: parsed.head_sha, headBranch: parsed.head_branch ?? null, event: parsed.event ?? null }
    })().catch((error) => {
      cache.delete(key)
      throw error
    })
    cache.set(key, pending)
  }
  return cache.get(key)
}

const resolveMeasuredRun = async (env, mem, repoKey, cited) => {
  if (cited.slug !== null) return { id: cited.id, repoKey: waitRepoKey(env, cited.slug), run: await readActionRun(env, mem, cited.slug, cited.id) }
  for (const key of [repoKey, ...REPOSITORY_KEYS.filter((other) => other !== repoKey)]) {
    const run = await readActionRun(env, mem, env.slugOf(key), cited.id)
    if (run !== null) return { id: cited.id, repoKey: key, run }
  }
  return { id: cited.id, repoKey: null, run: null }
}

/** The cited runs of the `Measured:` lines of a pull request that do not match its head, an earlier commit before clean base merges, or a non-pull-request run of the default branch. */
const staleMeasuredRunsOf = async (env, mem, { repoKey, state, states }, pull) => {
  const cited = citedMeasuredRuns(pull.body)
  if (cited.length === 0) return []
  const resolved = []
  for (const entry of cited) resolved.push(await resolveMeasuredRun(env, mem, repoKey, entry))
  const needsClean = pull.cleanMerges === undefined && resolved.some(({ run }) => run !== null && run.headSha !== pull.headSha && pull.commits.some((commit) => commit.sha === run.headSha))
  const cleanMerges = needsClean ? await cleanMergesOf(env, env.config.repos[repoKey], pull) : (pull.cleanMerges ?? [])
  return resolved.flatMap(({ id, repoKey: hitKey, run }) => {
    if (run === null) return [{ id, headSha: null }]
    if (run.headSha === pull.headSha) return []
    const position = pull.commits.findIndex((commit) => commit.sha === run.headSha)
    if (position >= 0 && pull.commits.slice(position + 1).every((commit) => commit.parents === 2 && cleanMerges.includes(commit.sha))) return []
    const defaultBranch = states?.find((entry) => entry.repositoryKey === hitKey)?.defaultBranch ?? state?.defaultBranch ?? PROTECTED_BRANCH
    if (run.headBranch === defaultBranch && run.event !== "pull_request" && run.event !== "pull_request_target") return []
    return [{ id, headSha: run.headSha }]
  })
}

const waitNote = ({ items }) => `The Remaining line of this pull request had ${items.length === 1 ? "an item" : "items"} that no run can meet. The driver rewrote ${items.length === 1 ? "it" : "each"} as an \`owner-work:\` item with the same text, so the owner session runs the step:\n\n${items.map(({ item, reason }) => `- \`${item}\`: ${reason}`).join("\n")}`

const splitRequest = ({ item, before }) => `The Remaining line of this pull request has the plain item \`${item}\` after the owner item \`${before}\`. A plain item is build work. ${SPLIT_REQUEST}`

/** The first plain item of the Remaining line that comes right after an owner-session item, as `{ item, before }`, or null. The line splits on `;`, so a `;` inside an owner step makes the rest of it a build item. */
const plainAfterOwnerOf = (pull) => {
  const line = remainingLineOf(pull)
  if (line === null) return null
  const items = remainingItems(line)
  const at = items.findIndex((item, index) => index > 0 && OWNER_ITEM.test(items[index - 1]) && !OWNER_ITEM.test(item))
  return at < 0 ? null : { item: items[at], before: items[at - 1] }
}

/** Every `wait:` item of the Remaining line of a pull request that no workflow run can meet, as `{ item, reason }`. A failed read throws, so the pull request waits for the next tick. */
const unreadableWaitsOf = async (env, pull) => {
  const line = remainingLineOf(pull)
  if (line === null) return []
  const found = []
  for (const item of remainingItems(line).filter((entry) => /^wait:/i.test(entry))) {
    const parsed = parseWaitItem(env, item)
    if (parsed === null) { found.push({ item, reason: "it names no repository, workflow and check" }); continue }
    const file = await workflowFileOf(env, parsed.repoKey, parsed.workflow)
    if (!(await workflowFilesOf(env, parsed.repoKey)).includes(file)) found.push({ item, reason: `${env.slugOf(parsed.repoKey)} has no workflow "${parsed.workflow}"` })
  }
  return found
}

/** The body with each `wait:` item of `waits` on its Remaining line written as an `owner-work:` item of the same text. */
const ownerWorkBody = (body, waits) => {
  const line = REMAINING_LINE.exec(body)?.[0]
  if (line === undefined) return body
  const items = new Set(waits.map(({ item }) => item))
  const rewritten = remainingParts(line).map((part) => (items.has(part.trim()) ? part.replace(/wait:/i, "owner-work:") : part)).join(";")
  return body.replace(line, () => `Remaining:${rewritten}`)
}

/** Rewrites each `{ item, reason }` of `waits` in the body of `pull`, then comments why. The body goes first: a failed edit throws before the comment. */
const rewriteWaitsAsOwnerWork = async (env, repoKey, pull, waits) => {
  const body = ownerWorkBody(pull.body, waits)
  await env.github.updatePullBody(repoKey, pull.number, body)
  pull.body = body
  return env.github.comment(repoKey, pull.number, marked("wait-unreadable", waitNote({ items: waits })))
}

/**
 * The permanent fix of the Bug ticket that a pull request ends, for the merge bar; undefined for every other pull request. A path that the section names counts
 * as changed on main when a commit that touches it came after the ticket was created. The git read runs only when this pull request leaves the paths alone.
 * A read that fails throws, so the pull request waits for the next tick.
 */
const permanentFixOfTicket = async (env, repoKey, pull, ticket) => {
  if (ticket === null || !ticket.labels.includes("Bug") || !REMAINING_NONE.test(pull.body)) return undefined
  const fix = permanentFixOf(ticket.body)
  if (fix === null) return { section: "missing", paths: [], changedOnMain: false }
  if (fix.none) return { section: "none", paths: [], changedOnMain: false }
  if (fix.paths.length === 0 || (Array.isArray(pull.files) && touchesPath(pull.files, fix.paths)) || !ticket.createdAt) return { section: "paths", paths: fix.paths, changedOnMain: false }
  const seen = await env.git(env.config.repos[repoKey], ["log", `--since=${ticket.createdAt}`, "--name-only", "--format=", `origin/${PROTECTED_BRANCH}`, "--", ...fix.paths])
  if (seen.status !== 0) throw new Error(`git log of the permanent fix of ${pull.number} failed: ${seen.stderr.trim()}`)
  return { section: "paths", paths: fix.paths, changedOnMain: seen.stdout.trim() !== "" }
}

/** The text of the `needs-owner` report of a permanent fix failure. The same paths give the same text, so the report comes once. */
const fixReason = (item, failures, fix, verb = "merge") => `${item} cannot ${verb}: the bar fails on ${failures.join(", ")}. ${fix.paths.length > 0 ? `The \`## Permanent fix\` section names ${fix.paths.join(", ")}, and none of them changed in this pull request or on main after the ticket was created.` : "The ticket needs a \`## Permanent fix\` section that names the code that holds the class, or \`none: <reason>\`."}`

const dependabotTypes = async (env, mem, repoKey, pull) => {
  const key = `${repoKey}#${pull.number}@${pull.headSha}`
  if (!mem.updateTypes.has(key)) mem.updateTypes.set(key, await env.github.readDependabotUpdateTypes(repoKey, pull.number))
  return mem.updateTypes.get(key)
}

/** Writes the record comments of the commits that a worker pushed. */
const recordCommits = async (env, repoKey, number, sessionId, shas) => {
  for (const sha of shas) await env.github.comment(repoKey, number, marked("record", `worker ${sessionId} -> ${sha}`))
}

const readFindings = (stateDir) => {
  try {
    const list = JSON.parse(readFileSync(join(stateDir, FINDINGS_FILE), "utf8"))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

const writeFindings = (stateDir, list) => writeFileSync(join(stateDir, FINDINGS_FILE), `${JSON.stringify(list)}\n`)

const findingLine = (key) => `Finding: ${key}`

/** True when the body holds the line `Finding: <key>`. */
const holdsFinding = (body, key) => String(body ?? "").split("\n").some((line) => line.trim() === findingLine(key))

/** The title of the notice that `endFinding` opens when two runs file no ticket for `key`. */
const findingNoticeTitle = (key) => `The driver could not file a finding: ${cut(key, 80)}`

const FINDING_NOTICE_COOLDOWN_MS = 24 * 60 * 60 * 1000
const FINDING_NOTICE_CAP = 3

/**
 * True when the driver gave up on `key` too lately or too often: a notice of `issues` for it is under a day old, or 3 of them exist.
 * A notice is for `key` when its body holds the whole key that `endFinding` writes, because the title cuts a long key.
 * The cap counts only a notice created at or after `since`, so a Sentry issue that regressed after its notices starts over.
 * The cooldown counts every notice, so a regressed issue that keeps firing comes back at most once a day.
 * A notice holds no ticket, so this bound keeps a finding that fails every run from coming back each hour.
 */
const findingGivenUp = (env, issues, key, since = 0) => {
  const forKey = (issue) => isNotice(issue) && String(issue.body ?? "").includes(`for ${findingLine(key)}. Last cause:`)
  const times = issues.filter(forKey).map((issue) => Date.parse(issue.createdAt)).filter(Number.isFinite)
  return times.filter((time) => time >= since).length >= FINDING_NOTICE_CAP || times.some((time) => env.now() - time < FINDING_NOTICE_COOLDOWN_MS)
}

/** True when the queue or an open ticket of `tickets` holds the finding, or when a notice of `tickets` shows that the driver gave up on it. */
const findingHeld = (env, tickets, key) => readFindings(env.stateDir).some((entry) => entry.key === key) || findingGivenUp(env, tickets, key) || tickets.some((ticket) => ticket.state !== "CLOSED" && !isNotice(ticket) && holdsFinding(ticket.body, key))

/**
 * Queues one finding for a `/ticket --auto` run. It writes no ticket and runs nothing: `startFinding` runs the queue outside the tick.
 * The key is the `Finding:` line. A key that the queue or an open ticket holds is queued once. Returns true when it queued the finding.
 */
const fileFinding = (env, tickets, { key, title, labels, body, optional = false }) => {
  if (env.dryRun || findingHeld(env, tickets, key)) return false
  writeFindings(env.stateDir, [...readFindings(env.stateDir), { key, title, labels, body, ...(optional ? { optional } : {}), tries: 0, queuedAt: new Date(env.now()).toISOString() }])
  log(env, "finding", "queued", key)
  return true
}

/** The order of a finding run: the finding is the input of `/ticket --auto`. The order states the run rules, so no copy of the skill has to hold them. */
const findingOrder = ({ key, title, labels, body }) => `${FINDING_RUN.order}\n\nThis run has no owner and no approval gate. Ask nothing and decide each choice with your recommendation. Write the lines \`Filed by: driver\` and \`${findingLine(key)}\` in each ticket body.\n\n${findingLine(key)}\nTitle: ${title}\nLabels: ${labels.join(", ")}\n\n${body}`

const FINDING_TARGET = /^(?:sentry|alert) (\S+)$/

/**
 * A ticket that satisfies `finding`, or null. Any open ticket with `Finding: <key>` (or naming a Sentry short id or alert URL) counts.
 * A closed ticket counts when it was created at or after `finding.queuedAt` (a run that finished across a driver switch), or when a
 * non-regressed Sentry or alert finding was already fixed on another closed ticket while queued.
 */
const filedFinding = async (env, finding) => {
  const { key, body = "", queuedAt } = typeof finding === "string" ? { key: finding } : finding
  const target = FINDING_TARGET.exec(key)?.[1] ?? null
  const regressed = /^The issue regressed after the fix of /m.test(body)
  const matchesTarget = (issue) => target !== null && holds(`${issue.title ?? ""}\n${issue.body ?? ""}`, target)
  const open = JSON.parse(await env.gh(["issue", "list", "--repo", env.config.tickets.repository, "--state", "open", "--limit", "1000", "--json", "number,title,body,labels"]))
  const openHit = open.filter((issue) => !isNotice(issue)).find((issue) => holdsFinding(issue.body, key) || matchesTarget(issue)) ?? null
  if (openHit !== null) return openHit
  const queuedMs = typeof queuedAt === "string" ? Date.parse(queuedAt) : Number.NaN
  if (!Number.isFinite(queuedMs) && (target === null || regressed)) return null
  const closed = JSON.parse(await env.gh(["issue", "list", "--repo", env.config.tickets.repository, "--state", "closed", "--limit", "5000", "--json", "number,title,body,createdAt,labels"]))
  return closed.filter((issue) => !isNotice(issue)).find((issue) => (holdsFinding(issue.body, key) && Number.isFinite(queuedMs) && Date.parse(issue.createdAt) >= queuedMs) || (!regressed && matchesTarget(issue))) ?? null
}

const dropFinding = (env, key) => writeFindings(env.stateDir, readFindings(env.stateDir).filter((entry) => entry.key !== key))

const refundFinding = (env, finding, why) => {
  writeFindings(env.stateDir, readFindings(env.stateDir).map((entry) => (entry.key === finding.key ? { ...entry, tries: Math.max(0, entry.tries - 1) } : entry)))
  log(env, "finding", "refund", `${finding.key}: ${why}, so it counts no try`)
}

/**
 * Holds the account of a headless run that a hook refused, and stops the account of one that ended on a usage limit or a sign-in
 * failure. The next run then waits for a free account. `name` starts the cause in the log and in the stop notice.
 */
const stopForRun = async (env, mem, row, result, name) => {
  if (row === null) return
  const limited = result.result?.usageLimitReached === true
  if (!limited && result.result?.authenticationFailed !== true) return
  await stopAccount(env, mem, row, limited ? limitEnd(env, mem, row, result.result.error) : env.now() + HOUR_MS, limited ? `${name} hit a usage limit` : `${name} sign-in failed`, { signIn: !limited })
}

const ALERT_FINDING = /^alert https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/security\/(dependabot|code-scanning|secret-scanning)\/(\d+)$/

/**
 * The live `state` of the GitHub alert that a finding key names, or null for a finding that is no alert.
 * A failed read, or an alert with no state, logs `finding unread` and gives "unread".
 */
const alertState = async (env, key) => {
  const alert = ALERT_FINDING.exec(key)
  if (alert === null) return null
  const [, slug, type, number] = alert
  try {
    const state = (await env.gh(["api", `repos/${slug}/${type}/alerts/${number}`, "--jq", ".state // empty"])).trim()
    if (state === "") throw new Error("the alert has no state")
    return state
  } catch (error) {
    log(env, "finding", "unread", `${key}: ${error.message}`)
    return "unread"
  }
}

/** Drops a finding whose alert is no longer open: nothing is left to file and nobody has to hear of it. */
const dropStaleFinding = (env, key, state) => {
  dropFinding(env, key)
  log(env, "finding", "none", `${key}: the alert is ${state}`)
}

/**
 * After a finding run: a ticket with the key ends the finding. No ticket keeps it for the retry, and the second miss opens a `needs:owner` notice.
 * A run that ends on a usage limit or a sign-in failure is no miss: it gives its try back, stops its account (as `stopAndRefund` does) and opens no notice.
 * An alert that is no longer open ends the finding with no notice. An unread alert stays queued.
 */
const endFinding = async (env, mem, row, finding, result) => {
  let filed
  try { filed = await filedFinding(env, finding) } catch (error) { return log(env, "finding", "unread", `${finding.key}: ${error.message}`) }
  if (filed !== null) return dropFinding(env, finding.key)
  const limited = result.result?.usageLimitReached === true
  if (limited || result.result?.authenticationFailed === true) {
    refundFinding(env, finding, `${limited ? "a usage limit" : "a sign-in failure"} ended the run`)
    return stopForRun(env, mem, row, result, "a finding run")
  }
  // An optional finding (the gap audit) may end with no ticket: the run found nothing to file, and nobody has to hear of it.
  if (finding.optional === true && result.exitCode === 0 && result.killReason == null) {
    dropFinding(env, finding.key)
    return log(env, "finding", "none", `${finding.key}: the run found nothing to file`)
  }
  const tries = readFindings(env.stateDir).find((entry) => entry.key === finding.key)?.tries ?? FINDING_TRIES
  const cause = result.killReason ?? (result.exitCode === 0 ? "the run filed no ticket" : `exit ${result.exitCode ?? result.spawnError ?? "none"}`)
  if (tries < FINDING_TRIES) return log(env, "finding", "retry", `${finding.key}: ${cause}`)
  const state = await alertState(env, finding.key)
  if (state === "unread") return
  if (state !== null && state !== "open") return dropStaleFinding(env, finding.key, state)
  dropFinding(env, finding.key)
  await openProblem(env, { title: findingNoticeTitle(finding.key), body: `Two \`/ticket --auto\` runs filed no ticket for ${findingLine(finding.key)}. Last cause: ${cause}.\n\nTitle: ${finding.title}\n\n${finding.body}`, notice: { key: `finding ${finding.key}`, lines: ["⚠️ O driver do Orbit não conseguiu abrir o ticket de um achado.", cut(finding.key, DETAIL_LIMIT)] } })
}

/**
 * Starts the `/ticket --auto` run of the first queued finding when no finding run is live, a slot of the first claude row with room is free.
 * The run is a detached child with a timeout and holds the slot until it ends. An open ticket with the key ends the finding first,
 * and so does an alert that is no longer open. An unread alert moves to the back of the queue, so it never holds up the other findings.
 */
const startFinding = async (env, mem, { blocked, free, row }) => {
  if (!env.driverWorktree || blocked !== null || row === null || (free[row] ?? 0) <= 0 || runLive(env, mem, FINDING_RUN)) return
  const [next] = readFindings(env.stateDir)
  if (next === undefined) return
  if (await filedFinding(env, next) !== null) return dropFinding(env, next.key)
  const state = await alertState(env, next.key)
  if (state === "unread") return writeFindings(env.stateDir, [...readFindings(env.stateDir).filter((entry) => entry.key !== next.key), next])
  if (state !== null && state !== "open") return dropStaleFinding(env, next.key, state)
  writeFindings(env.stateDir, readFindings(env.stateDir).map((entry) => (entry.key === next.key ? { ...entry, tries: entry.tries + 1 } : entry)))
  free[row] -= 1
  mem.findingRow = row
  await startRunOf(env, mem, { ...FINDING_RUN, order: findingOrder(next) }, env.worker.findingInvocation, { row, limits: { ...env.worker.WORKER_LIMITS, hardCeilingMs: FINDING_TIMEOUT_MS }, onExit: (result) => endFinding(env, mem, row, next, result), onRefused: () => refundFinding(env, next, "a hook refused the start of the run") })
}

/**
 * The work finder: with a free slot and no admissible order, the driver looks for work on the ladder of `lib/work-finder.mjs` and
 * queues one finding for each hit of the first rung that has one. A finding that a ticket (open or closed) already holds is skipped,
 * and so is a failing workflow that an open ticket holds with an earlier run.
 * `startFinding` then files the ticket, and the next tick drives it. Returns the name of the rung that queued work, or null.
 */
const findOwnWork = async (env, mem) => {
  mem.lastFindAt = env.now()
  const repository = env.config.tickets.repository
  const known = JSON.parse(await env.gh(["issue", "list", "--repo", repository, "--state", "all", "--limit", "5000", "--json", "number,title,body,state,createdAt,labels"]))
  const open = known.filter((ticket) => ticket.state === "OPEN")
  const queue = (findings) => findings.filter((finding) => !findingGivenUp(env, known, finding.key) && !known.some((ticket) => (!isNotice(ticket) && holdsFinding(ticket.body, finding.key)) || (ticket.state === "OPEN" && holdsWorkflow(ticket.body, finding.workflowKey))) && fileFinding(env, open, finding)).length
  const rungs = [
    ["failing-ci", async () => {
      let queued = 0
      for (const repoKey of REPOSITORY_KEYS) {
        const slug = env.slugOf(repoKey)
        const workflows = JSON.parse(await env.gh(["workflow", "list", "--repo", slug, "--limit", "1000", "--json", "id"]))
        // One read for each workflow: in one shared window, the runs of a busy workflow push the last run of a quiet one out of view.
        // The newest run of any status: while the run of a fix has not finished, the older failing run is no new work.
        // 20 runs, so the dispatch runs of the release train and of the reviewer (`failingRuns` skips them) never hide the newest push or schedule run.
        const newest = await Promise.all(workflows.map(async ({ id }) => JSON.parse(await env.gh(["run", "list", "--repo", slug, "--workflow", String(id), "--branch", "main", "--limit", "20", "--json", "databaseId,workflowName,status,conclusion,createdAt,url,headSha,event"]))))
        queued += queue(newest.flatMap(failingRuns).map((run) => ciFinding({ repoKey, slug, run })))
      }
      return queued
    }],
    ["alert", async () => {
      // The end of the intake wakes the driver, so the next tick runs a finding that it queued. The ladder goes on now.
      // Under one hour after the saved intake, each tick skips this rung, not only the first tick of a start.
      if (env.now() - readLastIntake(env.stateDir) < HOUR_MS) return 0
      startIntake(env, mem)
      return 0
    }],
    ["stale-pr", async () => {
      let queued = 0
      for (const repoKey of REPOSITORY_KEYS) {
        const slug = env.slugOf(repoKey)
        const pulls = JSON.parse(await env.gh(["pr", "list", "--repo", slug, "--state", "open", "--limit", "1000", "--json", "number,title,url,body,isDraft,updatedAt,labels"]))
        queued += queue(stalePulls({ pulls, tickets: open, now: env.now() }).map((pull) => stalePullFinding({ repoKey, slug, pull })))
      }
      return queued
    }],
    ["gap", async () => {
      const day = dayOf(env.now())
      const state = readFinderState(env.stateDir)
      if (state.gapAt !== undefined && env.now() - Date.parse(state.gapAt) < GAP_EVERY_MS) return 0
      const gates = env.launchGates === undefined ? null : await env.launchGates()
      if (gates === null) {
        log(env, "finder", "unread", "the launch gates of Orbit State.md cannot be read")
        return 0
      }
      writeFinderState(env.stateDir, { ...state, gapAt: new Date(env.now()).toISOString() })
      return queue([gapFinding({ gates, date: day })])
    }],
  ]
  for (const [name, run] of rungs) {
    let queued = 0
    try { queued = await run() } catch (error) { log(env, "finder", "unread", `${name}: ${error.message}`) }
    if (queued > 0) {
      log(env, "finder", "found", `${name}: ${queued} finding(s) queued`)
      return name
    }
  }
  log(env, "finder", "none", "no rung has work")
  return null
}

export const outsideBody = ({ slug, number, sections }) => `Pullfrog reported blocking-class defects outside ${slug}#${number}:\n\n${sections.map((text) => `> ${text.split("\n").join("\n> ")}`).join("\n\n")}`

const outsideTicket = async (env, ctx, pull) => {
  const sections = sectionsOutside(pull.reviews)
  if (sections.length === 0) return
  const slug = env.slugOf(ctx.repoKey)
  fileFinding(env, ctx.tickets, { key: `outside ${slug}#${pull.number}`, title: `Outside this change: ${slug}#${pull.number}`, labels: [`repo:${ctx.repoKey}`, "Bug"], body: outsideBody({ slug, number: pull.number, sections }) })
}

export const classBody = ({ key, repoKey, check, at, sentence, slug, number, closed }) => {
  const earlier = closed.length === 0 ? "none" : closed.map((ticket) => `#${ticket.number} ${ticket.title}`).join("\n")
  const said = sentence.replace(/[.!?]+$/, "")
  return `Class: ${key}

## Problem and why

Pullfrog named the class \`${key}\` in ${slug}#${number} at \`${at}\`: ${said}. The fix round fixed only that instance. The owner rule is to fix the class of a defect, not the instance, and a class that a tool can catch gets a deterministic check.

## Permanent fix

Add one ${check} that fails on every instance of this class in the repository. Fix every instance it finds in the same pull request, and keep the check on. Prefer a type or a test. A lint rule under \`eslint-rules/\` or a change of an \`eslint.config.*\` file needs the owner's \`design-system\` label. When a rule of \`CODING_STANDARDS.md\` names the class, add the name of the check to that rule.

## Acceptance criteria

- The check fails at the base commit on \`${at}\`, or on a copy of that instance in a fixture.
- The check passes after the fix, and no instance is left.

## Earlier tickets of this class

${earlier}`
}

/** Queues one Improvement finding for each class that the `## Class checks` sections of the reviews name, unless the queue or an open ticket holds its `Finding:` line. */
const classTickets = async (env, ctx, pull) => {
  const { repoKey } = ctx
  for (const line of classLines(pull.reviews)) {
    const key = `class ${repoKey} ${line.key}`
    if (findingHeld(env, ctx.tickets, key)) {
      log(env, "class-ticket", `held ${line.key}`)
      continue
    }
    let closed = []
    try { closed = JSON.parse(await env.gh(["issue", "list", "--repo", env.config.tickets.repository, "--state", "closed", "--search", `"Class: ${line.key}" in:body`, "--json", "number,title", "--limit", "20"])) } catch (error) { log(env, "class-ticket", "closed-unread", `${line.key}: ${error.message}`) }
    const slug = env.slugOf(repoKey)
    const title = `A ${line.check} finds every case of: ${line.sentence}`.slice(0, 100)
    fileFinding(env, ctx.tickets, { key, title, body: classBody({ ...line, repoKey, slug, number: pull.number, closed }), labels: [`repo:${repoKey}`, "Improvement", ...(repoKey === "ui" ? ["parity:no"] : [])] })
    log(env, "class-ticket", `${line.key} ${repoKey}`)
  }
}

/** Merges the base branch into a pull request and records the merge commit that this makes. */
const updateBranch = async (env, repoKey, pull) => {
  await env.github.updateBranch(repoKey, pull.number)
  const head = (await env.gh(["pr", "view", String(pull.number), "--repo", env.slugOf(repoKey), "--json", "headRefOid", "--jq", ".headRefOid"])).trim()
  if (head !== pull.headSha) await env.github.comment(repoKey, pull.number, marked("record", `driver update-branch -> ${head}`))
}

export const flakeBody = ({ name, slug, number, headSha, runId, lines }) => `The check "${name}" failed on ${slug}#${number} at the head \`${headSha}\` and passed on a rerun of the run ${runId} at the same head. The test is flaky.\n\nFailed lines:\n\n\`\`\`\n${lines}\n\`\`\`\n\nFind the test that failed. Remove the timing or the shared state that makes it fail.`

/** Queues one Bug finding for a check that failed and then passed on a rerun at the same head, unless the queue or an open ticket holds it. */
const fileFlake = async (env, ctx, pull, action) => {
  // A flake is a test that both fails and passes on the same code: a suspect with no failed line names no test, so it files nothing.
  if (action.lines.trim() === "" || action.lines.startsWith(UNREADABLE_LOG)) {
    await env.github.comment(ctx.repoKey, pull.number, marked("record", `driver flake-filed ${flakeKey(action.runId, action.name)}`))
    return
  }
  const title = `Flaky check: ${action.name}`
  const slug = env.slugOf(ctx.repoKey)
  const body = flakeBody({ name: action.name, slug, number: pull.number, headSha: pull.headSha, runId: action.runId, lines: action.lines })
  fileFinding(env, ctx.tickets, { key: `flake ${ctx.repoKey} ${action.name}`, title, body, labels: [`repo:${ctx.repoKey}`, "Bug"] })
  await env.github.comment(ctx.repoKey, pull.number, marked("record", `driver flake-filed ${flakeKey(action.runId, action.name)}`))
}

const describeRequired = ({ strict, checks }) => `strict ${strict}: ${checks.map((check) => `${check.context} [${check.app_id ?? "any"}]`).join(", ")}`

const logRequiredChecks = (env, item, from, to, why = "") => log(env, item, "required-checks", `${describeRequired(from)} -> ${describeRequired(to)}${why}`)

/**
 * Applies the required checks file of the protected branch to its protection when the two differ. A repository with no file
 * keeps its protection. `before` is the protection from before a merge that changed the file: the file then goes out even
 * when the protection already equals it.
 */
/**
 * A repository with no required checks file keeps its protection, less each check of the Pullfrog app: the review state gives
 * that verdict, and a head whose approval carries gets no Pullfrog run. The driver reads that protection once in each process.
 */
const dropPullfrogChecks = async (env, mem, repoKey) => {
  if (mem === null || mem.pullfrogChecksRead?.has(repoKey)) return
  const current = await env.github.readProtectionChecks(repoKey, PROTECTED_BRANCH)
  const wanted = { ...current, checks: current.checks.filter((check) => check.app_id !== PULLFROG_APP_ID) }
  if (wanted.checks.length < current.checks.length) {
    if (!env.dryRun) await env.github.writeProtectionChecks(repoKey, PROTECTED_BRANCH, wanted)
    logRequiredChecks(env, repoKey, current, wanted, env.dryRun ? ", dry run" : "")
  }
  if (!env.dryRun) (mem.pullfrogChecksRead ??= new Set()).add(repoKey)
}

const applyRequiredChecks = async (env, repoKey, { before = null, mem = null } = {}) => {
  const file = await env.github.readRequiredChecksFile(repoKey, PROTECTED_BRANCH)
  if (file === null) return dropPullfrogChecks(env, mem, repoKey)
  if (file.required === null) throw new Error(`${REQUIRED_CHECKS_FILE} on ${PROTECTED_BRANCH} has a wrong shape`)
  const current = before ?? await env.github.readProtectionChecks(repoKey, PROTECTED_BRANCH)
  if (before === null && sameRequiredChecks(current, file.required)) return
  if (!env.dryRun) await env.github.writeProtectionChecks(repoKey, PROTECTED_BRANCH, file.required)
  logRequiredChecks(env, repoKey, current, file.required, env.dryRun ? ", dry run" : "")
}

const requiredChecksError = (env, mem, repoKey, error) => {
  if (isRateLimited(error)) noteReadError(mem, error)
  log(env, repoKey, "required-checks-error", error.message)
}

/** The drift check of each tick. A repository that fails is logged and the tick goes on. */
const syncRequiredChecks = (env, mem) => Promise.all(REPOSITORY_KEYS.map((repoKey) => applyRequiredChecks(env, repoKey, { mem }).catch((error) => requiredChecksError(env, mem, repoKey, error))))

/**
 * The change that a pull request into the protected branch makes to the required checks file: `{ base, head }`, the file at
 * its merge base (null when there is none) and at its head (null when its shape is wrong). Null when it makes no change or
 * its head holds no file. `pull.files` comes from git and holds every changed path. A draft has none, so its check comes first.
 */
const requiredChecksChangeOf = async (env, repoKey, pull) => {
  if (pull.draft || pull.baseRef !== PROTECTED_BRANCH || !pull.files.includes(REQUIRED_CHECKS_FILE)) return null
  const head = await env.github.readRequiredChecksFile(repoKey, pull.headSha)
  if (head === null) return null
  const repoPath = env.config.repos[repoKey]
  await fetchPull(env, repoPath, pull)
  const mergeBase = await gitText(env, repoPath, ["merge-base", `origin/${PROTECTED_BRANCH}`, pull.headSha])
  const base = (await env.github.readRequiredChecksFile(repoKey, mergeBase))?.required ?? null
  const unchanged = base !== null && head.required !== null && sameRequiredChecks(base, head.required)
  return unchanged ? null : { base, head: head.required }
}

/**
 * Merges a pull request. One that changes the required checks file also moves the protection. GitHub refuses a merge while
 * the protection requires a check that the head no longer reports, so such a check leaves just before the merge, and a failed
 * merge puts it back. After the merge the file of the protected branch goes to the protection.
 */
const mergePull = async (env, mem, repoKey, pull) => {
  const merge = () => env.github.merge(repoKey, pull.number, pull.headSha)
  const item = `${repoKey}#${pull.number}`
  if (!pull.requiredChecksChange) return merge()
  const before = await env.github.readProtectionChecks(repoKey, PROTECTED_BRANCH)
  const during = protectionForMerge(before, pull.requiredChecksChange)
  if (during !== null) {
    await env.github.writeProtectionChecks(repoKey, PROTECTED_BRANCH, during)
    logRequiredChecks(env, item, before, during, ", before the merge")
  }
  try {
    await merge()
  } catch (error) {
    if (during !== null) await env.github.writeProtectionChecks(repoKey, PROTECTED_BRANCH, before).then(() => logRequiredChecks(env, item, during, before, ", the merge failed"), (failure) => requiredChecksError(env, mem, repoKey, failure))
    throw error
  }
  // The pull request is merged, so a failure here never fails the merge action: the drift check of the next tick applies the file.
  await applyRequiredChecks(env, repoKey, { before }).catch((error) => requiredChecksError(env, mem, repoKey, error))
}

/** The wait for the checks of a head after a retarget: the job of `PR Metadata` stops after 3 minutes (`timeout-minutes` of .github/workflows/pr-metadata.yml). The first read comes one poll later, because the run of the `edited` event queues a moment after the base changes. */
const SETTLE_MS = 3 * 60 * 1000
const SETTLE_POLL_MS = 10 * 1000

/** True while a check of a head has not finished. */
const checkPending = (node) => (node.__typename === "CheckRun" ? node.status !== "COMPLETED" : node.state === "PENDING" || node.state === "EXPECTED")

/**
 * True when every required check of the head of a retargeted pull request is green at its newest run, read again from GitHub. It waits while a check
 * runs, and it ends false when a check failed, when the head moved, or when SETTLE_MS pass. The pull request keeps no stale copy of the checks that it read before the retarget.
 */
const settledAfterRetarget = async (env, repoKey, pull) => {
  const until = env.now() + SETTLE_MS
  // The wait takes its own timer: a wake of the tick must not end it.
  for (;;) {
    await env.sleep(SETTLE_POLL_MS, {})
    const fresh = await env.github.readPull(repoKey, pull.number)
    if (fresh.headSha !== pull.headSha) return false
    if (checksGreen(fresh)) return true
    if (!fresh.checks.some(checkPending) || env.now() >= until) return false
  }
}

/** The squash commit of a merged pull request, or null when GitHub does not name it. The merge went through, so a failed read never fails it. */
const squashOf = async (env, repoKey, pull) => {
  const oid = (await env.gh(["pr", "view", String(pull.number), "--repo", env.slugOf(repoKey), "--json", "mergeCommit", "--jq", ".mergeCommit.oid"]).catch(() => "")).trim()
  return /^[0-9a-f]{40}$/.test(oid) ? oid : null
}

const STAGE_TIMES_FILE = "stage-times.jsonl"

const readStageTimes = (env) => {
  try {
    return readFileSync(join(env.stateDir, STAGE_TIMES_FILE), "utf8").split("\n").filter((line) => line !== "").flatMap((line) => { try { return [JSON.parse(line)] } catch { return [] } })
  } catch (error) {
    if (error.code === "ENOENT") return []
    throw error
  }
}

/** Appends samples to `stage-times.jsonl` and keeps the newest `SAMPLES_KEPT` lines. A failed read or write logs once, until a write works, and never stops the tick. */
const appendStageTimes = (env, mem, samples) => {
  if (env.dryRun || samples.length === 0) return
  try {
    const lines = [...readStageTimes(env), ...samples].slice(-SAMPLES_KEPT).map((sample) => JSON.stringify(sample))
    writeFileSync(join(env.stateDir, STAGE_TIMES_FILE), `${lines.join("\n")}\n`)
    mem.stageTimesFailed = false
  } catch (error) {
    if (!mem.stageTimesFailed) log(env, "stage-times", "error", error.message)
    mem.stageTimesFailed = true
  }
}

/** The workflow runs of the checks at the head of a merged pull request, each with its jobs. A failed read of a run gives no jobs for it. */
const readRunJobs = async (env, repoKey, pull) => {
  const jobs = []
  for (const runId of new Set(passedChecks(pull).map((entry) => entry.runId).filter((id) => id !== null))) {
    try { jobs.push(...(JSON.parse(await env.gh(["api", `repos/${env.slugOf(repoKey)}/actions/runs/${runId}/jobs?per_page=100`])).jobs ?? [])) } catch (error) { log(env, "stage-times", "jobs-error", `run ${runId}: ${error.message}`) }
  }
  return jobs
}

/**
 * The six numbers of the log line of one merge. `lead` starts at the author date of the oldest commit of the branch, which a
 * rebase keeps, and `open` starts at the creation of the pull request. The size is the count of `lib/diff-size.mjs`.
 */
const mergeNumbers = (pull, ticket, mergedAt) => {
  const minutesSince = (time) => Math.round((mergedAt - time) / 60_000)
  const firstAuthored = Math.min(...pull.commits.map((commit) => Date.parse(commit.authoredAt)))
  const launches = launchesOf(ticket).filter((entry) => entry.branch === pull.headRef).length
  return `lead ${minutesSince(firstAuthored)} min, open ${minutesSince(Date.parse(pull.createdAt))} min, ${diffSize.changedLines(pull.diffFiles)} lines, ${diffSize.changedFiles(pull.diffFiles).length} files, ${passesOf(pull).length} reviews, ${launches} launches`
}

/** After a merge: one sample for each stage of the merged pull request. A failure here never fails the merge. */
export const recordMergeSamples = async (env, mem, { repoKey, pull, ticket }) => {
  try {
    const mergedAt = new Date(env.now()).toISOString()
    appendStageTimes(env, mem, mergeSamples({ repoKey, item: `${repoKey}#${pull.number}`, pull, launches: launchesOf(ticket), approvedAt: approvalTime(pull), mergedAt, jobs: await readRunJobs(env, repoKey, pull) }))
  } catch (error) {
    log(env, "stage-times", "error", error.message)
  }
}

/**
 * The hourly judge of the stage budgets. A key that turns slow logs one `SLOW` line, and `mem.slow` holds each slow key for `health.json`.
 * It changes nothing else: no hold, no failure, no order and no rank.
 */
export const judgeStages = (env, mem) => {
  mem.lastJudgeAt = env.now()
  let verdicts
  try { verdicts = judge(readStageTimes(env)) } catch (error) { return log(env, "stage-times", "error", error.message) }
  const slow = new Map(verdicts.filter((verdict) => verdict.judged && verdict.slow).map((verdict) => [verdict.key, { key: verdict.key, detail: slowDetail(verdict), samples: verdict.samples }]))
  for (const [key, entry] of slow) if (!mem.slow?.has(key)) env.log(`${new Date(env.now()).toISOString()} SLOW ${key}: ${entry.detail}, ${entry.samples.length} samples`)
  mem.slow = slow
}

/** `--budgets`: one line for each key, the 7-day Pullfrog runner minutes line, then the result. It always exits 0. */
export const runBudgets = async (env, { out }) => {
  const verdicts = judge(readStageTimes(env)).sort((left, right) => left.key.localeCompare(right.key))
  const sinceIso = new Date(env.now() - PULLFROG_DAYS * 24 * HOUR_MS).toISOString()
  const weeks = await Promise.all(REPOSITORY_KEYS.map((key) => env.github.pullfrogWeek(key, sinceIso)))
  const pullfrog = pullfrogVerdict(weeks.reduce((sum, week) => ({ pulls: sum.pulls + week.pulls, minutes: sum.minutes + week.minutes }), { pulls: 0, minutes: 0 }))
  for (const verdict of verdicts) out(budgetLine(verdict))
  out(pullfrogLine(pullfrog))
  out(budgetResult([...verdicts, pullfrog]))
  return 0
}

const gateReviewRuns = (mem) => [...mem.gateRuns.values()].some((run) => !run.done)

/**
 * The verdict of the gate review of `key` as `{ review }` or `{ error }`, or null while a review runs. The first call starts the review and waits
 * `GATE_WINDOW_MS` for it. A slower review wakes the driver at its end, so it holds no slot, merge or order of another item. Every review
 * uses the one `gate-review` worktree, so one runs at a time. Only a tick writes the verdict to GitHub.
 */
const gateVerdictOf = async (env, mem, { item, key, start }) => {
  let run = mem.gateRuns.get(key)
  if (run === undefined) {
    if (gateReviewRuns(mem)) return null
    // A review of an earlier head of the pull request has no reader.
    for (const old of mem.gateRuns.keys()) if (old.startsWith(`${item}@`)) mem.gateRuns.delete(old)
    run = { done: false, late: false, outcome: null }
    mem.gateRuns.set(key, run)
    const ended = (outcome) => {
      run.outcome = outcome
      run.done = true
      if (!run.late) return
      log(env, item, "gate-review-end", "the next tick takes the verdict")
      mem.woken = true
      mem.wake()
    }
    const running = start().then((review) => ended({ review }), (error) => ended({ error }))
    // Only a loop run (`selfUpdate`) has a later tick that can take the verdict, so a single run waits for the end of the review.
    await settledWithin(running, env.selfUpdate ? env.gateWindowMs ?? GATE_WINDOW_MS : HOUR_MS)
  }
  if (!run.done) { run.late = true; return null }
  mem.gateRuns.delete(key)
  return run.outcome
}

/** False when no claude row can take a judge or a review on this tick, so the caller starts none and counts no failed attempt. */
const claudeHasRoom = (env) => {
  if (env.claudeRows?.some((row) => row.room) ?? true) return true
  env.claudeHold?.(nextRoomOf(env, env.claudeRows))
  return false
}

/**
 * Runs the independent AI review pass for a pull request that changes `gate` paths. A passing review seals the pull request with
 * the `gate` label; a rework review posts its findings so the driver orders a fix worker; a review that finds a loosened safety
 * rule sends a full-context decision with a recommendation and its reason to the owner in Ecliptic.
 */
const runGateReview = async (env, mem, ctx, pull, { lockedPaths, findings }) => {
  const { repoKey, ticketMap } = ctx
  const item = `${repoKey}#${pull.number}`
  const ticket = pull.tracks === null ? null : ticketMap.get(pull.tracks) ?? null
  const retryKey = `${item}@${pull.headSha}`
  let review = null
  if (typeof env.reviewGatePull === "function") {
    // A review that already runs still hands over its verdict.
    if (!mem.gateRuns.has(retryKey) && !claudeHasRoom(env)) return
    const outcome = await gateVerdictOf(env, mem, { item, key: retryKey, start: async () => parseGateReview(await env.reviewGatePull({ item, repoKey, pull, ticket, lockedPaths, findings })) })
    if (outcome === null) return
    if (outcome.error) log(env, item, "gate-review-error", outcome.error.message)
    else review = outcome.review
  }
  if (review === null) {
    mem.gateRetryUntil.set(retryKey, env.now() + PREPARE_RETRY_MS)
    log(env, item, "gate-review-hold", "the independent gate review returned no valid verdict; retrying later")
    return
  }
  mem.gateRetryUntil.delete(retryKey)
  const openSummary = openCiText(pull.lock)
  if (openSummary !== "" && !review.summary.includes(openSummary)) review = { ...review, summary: `${review.summary} (open CI lock: ${openSummary})` }
  const stamp = new Date(env.now()).toISOString()
  const owner = env.config.tickets.projectOwner
  const reviewBody = marked("gate-review", gateReviewComment({ head: pull.headSha, review }))
  if (review.verdict === "pass") {
    // The `gate` label seals driver paths. A review of a fixed head with none of them adds no seal.
    if (lockedPaths.length > 0) {
      await env.github.ensureLabel(repoKey, GATE_LABEL_SPEC)
      if (!pull.labels.includes(GATE_LABEL)) {
        await env.github.editLabels(repoKey, pull.number, { add: [GATE_LABEL] })
        pull.labels.push(GATE_LABEL)
      }
    }
    await env.github.comment(repoKey, pull.number, reviewBody)
    pull.comments.push({ kind: "gate-review", author: owner, body: reviewBody, createdAt: stamp })
    log(env, item, "gate-review pass", oneLine(review.summary))
    return
  }
  if (pull.labels.includes(GATE_LABEL)) {
    await env.github.editLabels(repoKey, pull.number, { remove: [GATE_LABEL] })
    pull.labels = pull.labels.filter((label) => label !== GATE_LABEL)
  }
  await env.github.comment(repoKey, pull.number, reviewBody)
  pull.comments.push({ kind: "gate-review", author: owner, body: reviewBody, createdAt: stamp })
  if (review.verdict === "rework") {
    log(env, item, "gate-review rework", oneLine(review.summary))
    return
  }
  log(env, item, "gate-review owner", `${review.area}: ${oneLine(review.summary)}`)
  if (ticket === null) return
  await holdGateVerdict(env, mem, { repoKey, pull, ticket, lockedPaths, review })
}

/**
 * A gate verdict `owner` goes to the judge first. It answers with a pass, a fix order or a held step, and only a step of the owner-steps
 * `allowed` list keeps `needs:owner`. Without a judge the question goes to the owner in Ecliptic, as before.
 */
const holdGateVerdict = async (env, mem, { repoKey, pull, ticket, lockedPaths, review }) => {
  const item = `${repoKey}#${pull.number}`
  const owner = env.config.tickets.projectOwner
  const stamp = new Date(env.now()).toISOString()
  if (typeof env.judgeReport === "function") {
    const text = `${item} ${lockedPaths.length > 0 ? `changes driver gate paths (${lockedPaths.join(", ")})` : "fixed a blocking review"} and loosens ${review.area}: ${review.summary}`
    return needsOwner(env, mem, { ticket, pull, repoKey, reason: `${item} gate review at ${pull.headSha}: NEEDS_DECISION: ${text}\nRecommendation: ${review.recommendation}\nReason: ${review.reason}`, lockLabel: GATE_LABEL })
  }
  if (!ticket.labels.includes(OWNER)) {
    await env.github.editLabels("tickets", ticket.number, { add: [OWNER] })
    ticket.labels.push(OWNER)
  }
  const questionText = `${item} ${lockedPaths.length > 0 ? `changes driver gate paths (${lockedPaths.join(", ")})` : "fixed a blocking review"} and loosens ${review.area}: ${review.summary}`
  const ownerBody = formatOwnerQuestion({ category: "safety", question: questionText, recommendation: review.recommendation, reason: review.reason })
  const ownerMarked = marked("owner-question", ownerBody)
  await env.github.comment("tickets", ticket.number, ownerMarked)
  ticket.comments.push({ kind: "owner-question", author: owner, body: ownerMarked, createdAt: stamp })
  const ownerReport = { ...reportOf(ownerBody, stamp, "owner-question"), question: questionText, reason: questionText }
  const prLink = `https://github.com/${env.slugOf(repoKey)}/pull/${pull.number}`
  await ask(env, { ticket, report: ownerReport, link: `${prLink}\n${issueLink(env, ticket.number)}`, recommendation: review.recommendation, reason: review.reason, lockLabel: GATE_LABEL, repoKey, prNumber: pull.number, headSha: pull.headSha })
}

/**
 * Runs the lock judge for a pull request whose Bug ticket carries `design-system` and whose `## Permanent fix` leaves locked paths out.
 * `name`: the judge adds the paths to the section with a decision note, and the next plan finds the lock open. `drop`: the verdict
 * orders the worker to remove the change. `owner`: only a path of a kind that the section does not name goes to the owner, and his yes names the paths.
 * The lock itself never changes: the code that decides the kinds is `lockKindOf`, and it overrules the judge.
 */
const runLockReview = async (env, mem, ctx, pull, { unnamed }) => {
  const { repoKey, ticketMap } = ctx
  const item = `${repoKey}#${pull.number}`
  const ticket = pull.tracks === null ? null : ticketMap.get(pull.tracks) ?? null
  if (ticket === null || !claudeHasRoom(env)) return
  const key = `${item}@${pull.headSha}`
  const kinds = permanentFixKinds(ticket.body)
  const widening = unnamed.filter((path) => !kinds.includes(lockKindOf(path)))
  let verdict = null
  try {
    verdict = parseLockVerdict(await env.judgeLock({ item, repoKey, pull, ticket, unnamed, kinds }), { unnamed, widening })
  } catch (error) {
    log(env, item, "lock-review-error", error.message)
  }
  if (verdict === null) {
    mem.lockFailures.set(key, (mem.lockFailures.get(key) ?? 0) + 1)
    mem.lockRetryUntil.set(key, env.now() + PREPARE_RETRY_MS)
    log(env, item, "lock-review-hold", `the lock judge returned no valid verdict (attempt ${mem.lockFailures.get(key)} of ${LOCK_JUDGE_ATTEMPTS})`)
    return
  }
  mem.lockFailures.delete(key)
  mem.lockRetryUntil.delete(key)
  const stamp = new Date(env.now()).toISOString()
  const day = stamp.slice(0, 10)
  const owner = env.config.tickets.projectOwner
  if (verdict.verdict === "name") {
    const decision = { disposition: "decided", answer: `Name ${verdict.paths.join(", ")} in the \`## Permanent fix\` section: ${verdict.reason}`, source: verdict.source, nextStep: `Merge ${item} through the bar.` }
    const named = withPermanentFixPaths(ticket.body ?? "", verdict.paths, `named by the lock judge ${day}`)
    if (named === null) throw new Error(`the ticket of ${item} has no Permanent fix section to name ${verdict.paths.join(", ")} in`)
    const held = heldReportOf(env, ticket)
    const updated = withOwnerDecision(named, judgeDecisionLine(decision, day))
    await env.github.updateBody(ticket.number, updated)
    ticket.body = updated
    const note = `${DECISION_NOTE_MARKER}\n${judgeDecisionNote(decision)}`
    await env.github.comment("tickets", ticket.number, note)
    ticket.comments.push({ kind: null, author: owner, body: note, createdAt: stamp })
    if (held !== null && held.reason.includes(UNNAMED_CLAUSE)) {
      await env.github.editLabels("tickets", ticket.number, { remove: [OWNER] })
      ticket.labels = ticket.labels.filter((label) => label !== OWNER)
    }
    if (pull.labels.includes(OWNER)) {
      await env.github.editLabels(repoKey, pull.number, { remove: [OWNER] })
      pull.labels = pull.labels.filter((label) => label !== OWNER)
    }
  }
  const reviewBody = marked(LOCK_REVIEW_KIND, lockReviewComment({ head: pull.headSha, review: verdict }))
  await env.github.comment(repoKey, pull.number, reviewBody)
  pull.comments.push({ kind: LOCK_REVIEW_KIND, author: owner, body: reviewBody, createdAt: stamp })
  log(env, item, `lock-review ${verdict.verdict}`, oneLine(verdict.reason))
  if (verdict.verdict !== "owner") return
  // A lock verdict `owner` goes to the judge first, like each other held report. It names the paths or drops them, and only a step for the owner's hands stays his.
  if (typeof env.judgeReport === "function") {
    const text = `${item} changes locked paths that the Permanent fix does not name (${unnamed.join(", ")}): ${verdict.question}`
    return needsOwner(env, mem, { ticket, pull, repoKey, reason: `${item} lock review at ${pull.headSha} (paths: ${JSON.stringify(unnamed)}): NEEDS_DECISION: ${text}\nRecommendation: ${verdict.recommendation}\nReason: ${verdict.reason}`, lockLabel: DESIGN_LABEL })
  }
  if (!ticket.labels.includes(OWNER)) {
    await env.github.editLabels("tickets", ticket.number, { add: [OWNER] })
    ticket.labels.push(OWNER)
  }
  const ownerBody = `${formatOwnerQuestion({ category: "safety", question: verdict.question, recommendation: verdict.recommendation, reason: verdict.reason })}\n<!-- orbit-drive-key:${createHash("sha256").update(`${key} ${unnamed.join(",")}`).digest("hex").slice(0, 16)} -->`
  const ownerMarked = marked("owner-question", ownerBody)
  await env.github.comment("tickets", ticket.number, ownerMarked)
  ticket.comments.push({ kind: "owner-question", author: owner, body: ownerMarked, createdAt: stamp })
  const ownerReport = { ...reportOf(ownerBody, stamp, "owner-question"), question: verdict.question, reason: verdict.question }
  const prLink = `https://github.com/${env.slugOf(repoKey)}/pull/${pull.number}`
  await ask(env, { ticket, report: ownerReport, link: `${prLink}\n${issueLink(env, ticket.number)}`, recommendation: verdict.recommendation, reason: verdict.reason, repoKey, prNumber: pull.number, namePaths: unnamed })
}

const executeAction = async (env, mem, ctx, pull, action) => {
  const { repoKey, ticketMap } = ctx
  const ticket = pull.tracks === null ? null : ticketMap.get(pull.tracks) ?? null
  const part = ticket === null ? null : partsOf(ticket).find((entry) => partBranch(ticket.number, entry.number).test(pull.headRef)) ?? null
  // The update and the request that follow a merge after a retarget run only when that merge did not go out.
  if (action.unlessMerged && pull.state === "MERGED") return undefined
  switch (action.type) {
    case "retarget":
      await env.github.retarget(repoKey, pull.number, action.base)
      // The list keeps the old base for the plans of this tick. The tick-merge guard of a later pull request reads the new base here.
      pull.retargetedTo = action.base
      return undefined
    case "resolve-threads": return env.github.resolveThreads(action.ids)
    case "request":
      if (action.ticketComment) await env.github.comment(repoKey, pull.number, ticketComment({ repository: env.config.tickets.repository, ticket, part }))
      await env.github.comment(repoKey, pull.number, marked("request", action.text))
      // A gate review plans the pull request again in the same tick, and that plan must see this request.
      pull.comments.push({ kind: "request", body: marked("request", action.text), createdAt: new Date(env.now()).toISOString() })
      return undefined
    case "rerun":
      await env.github.rerunFailed(repoKey, action.runId)
      await env.github.comment(repoKey, pull.number, marked("record", `driver rerun ${action.runId}`))
      for (const suspect of action.suspects ?? []) await env.github.comment(repoKey, pull.number, marked("record", `driver flake-suspect ${flakeKey(action.runId, suspect.name)}\n${suspect.lines.join("\n")}`))
      return undefined
    case "file-flake": return fileFlake(env, ctx, pull, action)
    case "red-start": return startRed(env, mem, repoKey, pull, action)
    case "wait-unreadable":
      return rewriteWaitsAsOwnerWork(env, repoKey, pull, action.items)
    case "remaining-split": return env.github.comment(repoKey, pull.number, marked("remaining-split", splitRequest(action)))
    case "measured-missing": return env.github.comment(repoKey, pull.number, marked("measured", MEASURED_REQUEST))
    case "measured-stale": return env.github.comment(repoKey, pull.number, marked("measured", action.request))
    case "gate-review": return runGateReview(env, mem, ctx, pull, action)
    case "gate-judge": return holdGateVerdict(env, mem, { repoKey, pull, ticket, lockedPaths: action.lockedPaths, review: action.review })
    case "lock-review": return runLockReview(env, mem, ctx, pull, action)
    case "gate-seal":
      await env.github.ensureLabel(repoKey, GATE_LABEL_SPEC)
      if (!pull.labels.includes(GATE_LABEL)) {
        await env.github.editLabels(repoKey, pull.number, { add: [GATE_LABEL] })
        pull.labels.push(GATE_LABEL)
      }
      return undefined
    case "needs-owner": return action.hold
      ? holdPull(env, mem, { ticket: action.ticket, pull: action.pull, repoKey, reason: action.reason, lockLabel: action.lockLabel })
      : needsOwner(env, mem, { ticket: action.ticket, pull: action.pull ?? pull, repoKey, reason: action.reason, lockLabel: action.lockLabel ?? null })
    case "park": return action.ticket ? parkTicket(env, ctx.tickets, ctx.state.pulls.filter((entry) => entry.tracks === action.ticket.number), action) : parkPull(env, { repoKey, pull, reason: action.reason })
    case "close-stuck":
      await closeStuck(env, { repoKey, ticketNumber: pull.tracks, number: pull.number, branch: pull.headRef, plan: action.plan, count: action.count })
      pull.state = "CLOSED"
      return undefined
    // Two triggers update a branch: a retargeted child still holds its parent's commits, so main is merged in before the first pass reads its diff,
    // and a merge candidate whose changed code path main gained after the CI started needs a new CI on the new base.
    case "update": return updateBranch(env, repoKey, pull)
    case "merge":
      if (action.settle && !await settledAfterRetarget(env, repoKey, pull)) {
        log(env, `${repoKey}#${pull.number}`, "wait", "the checks of the retargeted head are not green: no merge, the update and the request follow")
        return undefined
      }
      // A child that stacks on this pull request and merges in this tick holds this squash commit's content, so its check of unseen paths drops it.
      await mergePull(env, mem, repoKey, pull)
      pull.mergeCommit = await squashOf(env, repoKey, pull)
      // The list of the repository keeps the pull request for this tick, so its state says that it left OPEN.
      pull.state = "MERGED"
      dropPullLockGrants(env, repoKey, pull.number)
      mem.health.merged = true
      log(env, `${repoKey}#${pull.number}`, "merge", mergeNumbers(pull, ticket, env.now()))
      if (openCiText(pull.lock) !== "") log(env, `${repoKey}#${pull.number}`, "lock open", openCiText(pull.lock))
      await recordMergeSamples(env, mem, { repoKey, pull, ticket })
      mem.merged.delete(pull.tracks)
      // A child that stacks on the branch of this pull request reads a parent that is gone and takes the retarget path.
      // Admission still reads `state.pulls`, so the list keeps the pull request and this set holds it.
      ctx.mergedPulls.add(pull)
      await outsideTicket(env, ctx, pull)
      await classTickets(env, ctx, pull)
      return undefined
    default: return undefined
  }
}

const describe = (action) => (action.type === "none" ? `wait: ${action.reason}` : action.type === "order" ? `order ${action.kind}${action.model ? ` on ${action.model}` : ""}` : action.type === "park" ? `park: ${action.reason}` : action.type === "needs-owner" ? `needs-owner: ${action.reason}` : action.type === "gate-review" ? `gate-review (${action.lockedPaths.join(", ") || "fixed head"})` : action.type === "gate-seal" ? "gate-seal" : action.type === "lock-review" ? `lock-review (${action.unnamed.join(", ")})` : action.type === "close-stuck" ? `close the pull request of a re-plan (${action.plan})` : action.type === "request" ? `request ${action.text}${action.ticketComment ? " after the ticket comment" : ""}` : action.type === "update" ? (action.reason ? `wait: ${action.reason}` : "update branch (retargeted child)") : action.type)

/** True when the ticket carries a label that the act step can write and that stops its pull requests: `needs:owner` or `parked`. */
const holdsTicket = (ticket) => ticket !== undefined && (ticket.labels.includes(OWNER) || ticket.labels.includes(PARKED))

/** The pull requests of a repository that the plan reads: tracked or not, in number order. */
const planOrder = (state) => [...state.pulls].sort((left, right) => left.number - right.number)

/**
 * Plans every open pull request of one repository, up to `PLAN_PARALLEL` of the tick at once, and writes nothing. The
 * repository's Pullfrog runs come from one list for all its pull requests. Returns one entry for each pull request, in
 * number order: its plan and whether its failed Pullfrog runs name a usage limit, or the error that the plan met.
 */
const planPullRequests = (env, mem, repoKey, state, tickets, { running, stopped, confirm, gate, limitSeen, states }) => {
  const ticketMap = new Map(tickets.map((ticket) => [ticket.number, ticket]))
  const ctx = { repoKey, state, ticketMap, tickets, states, mergedPulls: new Set(), now: env.now(), running, confirm }
  const repoPath = env.config.repos[repoKey]
  const planOne = async (pull) => {
    const item = `${repoKey}#${pull.number}`
    try {
      // An earlier pull request of the ticket can label it in the act step, so the act step plans again when the label is new.
      const ownerAtPlan = pull.tracks !== null && holdsTicket(ticketMap.get(pull.tracks))
      const runs = pull.draft ? [] : env.github.runsNaming(await reviewRunsOf(env, mem, repoKey), pull.number)
      if (!pull.draft && (pull.reviews.some((review) => review.state === "APPROVED") || failedChecks(pull).length > 0)) pull.cleanMerges = await cleanMergesOf(env, repoPath, pull)
      if (!pull.draft) await readPullDiff(env, repoKey, repoPath, pull)
      if (!pull.draft) pull.sameDiffAs = await sameDiffOf(env, repoPath, pull, state.defaultBranch)
      pull.requiredChecksChange = await requiredChecksChangeOf(env, repoKey, pull).catch((error) => { noteReadError(mem, error); throw error })
      const newestRequest = requestsOf(pull).reduce((newest, entry) => (entry.createdAt > newest ? entry.createdAt : newest), "")
      // A run from before the newest request is settled history: a request that came after it started a new run.
      const limit = await readPullfrogLimit(env, mem, repoKey, runs.filter((run) => Date.parse(run.createdAt) >= Date.parse(newestRequest)))
      // The plan reads the limit of this tick at once. The act step writes it to memory.
      const limits = reviewLimits(env, mem, limit.found ? new Map([...mem.limitedRuns, [limit.found.runId, limit.found]]) : mem.limitedRuns, ctx.now)
      const planAgain = async () => {
        const planned = await planPull(env, mem, { ...ctx, runs, limits }, pull)
        return stopped ? planned.map((action) => (action.type === "request" ? { type: "none", reason: "the weekly usage stop holds Pullfrog requests" } : action)) : planned
      }
      const plan = await planAgain()
      // The act step applies the limit only after every plan ends. This flag tells the early launch at once.
      if (limit.found && !limit.found.login) {
        limitSeen.found = true
        for (const row of pullfrogLimitRows(mem, limit.found.row)) limitSeen.rows.add(row)
      }
      return { pull, item, plan, limit, ownerAtPlan, planAgain }
    } catch (error) {
      return { pull, item, error }
    }
  }
  return { ctx, planned: Promise.all(planOrder(state).map((pull) => gate(() => planOne(pull)))) }
}

/** Runs the plans of one repository in number order. Returns the order candidates. Every pull request that meets the bar merges in the same tick. */
const actOnPlans = async (env, mem, { ctx, tickets, planned }) => {
  const orders = []
  for (const [index, { pull, item, plan: planned1, limit, error, ownerAtPlan, planAgain }] of planned.entries()) {
    if (error) {
      log(env, item, "error", error.message)
      mem.health.failure ??= error
      keepLogged(mem, item)
      continue
    }
    // False until the final plan of the pull request exists. An error before that leaves the pull request unchecked against the bar.
    let checked = false
    try {
      for (const id of limit.read) mem.checkedRuns.add(id)
      if (limit.found) {
        mem.limitedRuns.set(limit.found.runId, limit.found)
        await applyPullfrogLimit(env, mem, tickets, ctx.repoKey, limit.found)
      }
      // A plan writes nothing, so a second plan against the label that an earlier pull request set is safe.
      // The first plan marked the threads resolved in memory, so its resolve step stays.
      const labelled = !ownerAtPlan && pull.tracks !== null && holdsTicket(ctx.ticketMap.get(pull.tracks))
      // The plan ran before any action, so a child whose base pull request merged in this tick planned against an open base. It plans again and takes the retarget path.
      const baseMerged = pull.baseRef !== ctx.state.defaultBranch && ctx.state.pulls.some((other) => other.headRef === pull.baseRef && ctx.mergedPulls.has(other))
      const replanned = labelled || baseMerged ? [...planned1.filter((action) => action.type === "resolve-threads"), ...await planAgain()] : planned1
      const plan = firstRequestOnly(ctx.confirm, item, afterMerges(ctx, pull, replanned))
      checked = true
      env.lines.push(`pull ${item}: ${plan.map(describe).join("; ")}${limit.found ? (limit.found.login ? " (the Pullfrog login failed)" : " (Pullfrog hit a usage limit)") : ""}`)
      const waits = plan.filter((action) => action.type === "none").map((action) => action.reason)
      if (waits.length > 0 && !env.dryRun) logChange(env, mem, { scope: `wait ${item}`, signature: waits.join("; "), item, action: "wait", reason: waits.join("; ") })
      let finalPlan = plan
      try {
        if (!env.dryRun && !pull.draft) await endHolds(env, ctx, pull)
        for (const action of plan) {
          if (action.type === "order") orders.push(action)
          else if (action.type !== "none") {
            log(env, item, describe(action))
            if (!env.dryRun) await executeAction(env, mem, ctx, pull, action)
          }
        }
        const gateRan = plan.some((action) => action.type === "gate-review" || action.type === "gate-seal" || action.type === "gate-judge") && (pull.labels.includes(GATE_LABEL) || ["pass", "rework"].includes(gateReviewOf(pull)?.verdict))
        if (!env.dryRun && (gateRan || plan.some((action) => action.type === "lock-review"))) {
          const again = await planAgain()
          finalPlan = firstRequestOnly(ctx.confirm, item, afterMerges(ctx, pull, again))
          const nextWaits = finalPlan.filter((action) => action.type === "none").map((action) => action.reason)
          if (nextWaits.length > 0) logChange(env, mem, { scope: `wait ${item}`, signature: nextWaits.join("; "), item, action: "wait", reason: nextWaits.join("; ") })
          for (const action of finalPlan) {
            if (action.type === "order") orders.push(action)
            else if (action.type !== "none") {
              log(env, item, describe(action))
              await executeAction(env, mem, ctx, pull, action)
            }
          }
        }
      } finally {
        // A merge action means that the pull request meets the bar. It stays unmerged when no merge of this tick took it.
        if (finalPlan.some((action) => action.type === "merge" && !action.settle) && !ctx.mergedPulls.has(pull)) mem.health.green.push({ key: item, approvedAt: approvalTime(pull) })
      }
    } catch (failure) {
      log(env, item, "error", failure.message)
      if (!checked) mem.health.failure ??= failure
      keepLogged(mem, item)
    }
    if (ctx.merged) {
      for (const skipped of planned.slice(index + 1)) keepLogged(mem, skipped.item)
      break
    }
  }
  return orders
}

/** Plans the pull requests of every repository at the same time, then runs their actions one repository after another. Never rejects. */
const pullActions = async (env, mem, states, tickets, { running, stopped, confirm, limitSeen }) => {
  const gate = createGate(PLAN_PARALLEL)
  const plans = states.map((state) => ({ ...planPullRequests(env, mem, state.repositoryKey, state, tickets, { running, stopped, confirm, gate, limitSeen, states }), tickets }))
  const orders = []
  for (const plan of plans) orders.push(...await actOnPlans(env, mem, { ...plan, planned: await plan.planned }))
  return orders
}

/** A function that runs at most `limit` tasks at once and queues the rest in order. */
const createGate = (limit) => {
  let active = 0
  const queue = []
  const next = () => {
    if (active >= limit || queue.length === 0) return
    active += 1
    const { task, resolve, reject } = queue.shift()
    task().then(resolve, reject).finally(() => { active -= 1; next() })
  }
  return (task) => new Promise((resolve, reject) => { queue.push({ task, resolve, reject }); next() })
}

/** True when the promise settles within `ms`. */
const settledWithin = async (promise, ms) => {
  let timer
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms) })
  try { return await Promise.race([promise.then(() => true, () => true), timeout]) } finally { clearTimeout(timer) }
}

/**
 * Reads the failed Pullfrog runs that no earlier tick read, until one log names a usage limit. Writes nothing: `read` lists the
 * run ids that were read and `found` is the limit that a log named, or null. The act step marks the runs and pauses.
 */
const readPullfrogLimit = async (env, mem, repoKey, runs) => {
  const read = []
  for (const run of runs.filter((entry) => entry.status === "completed" && entry.conclusion === "failure" && !mem.checkedRuns.has(entry.databaseId))) {
    let logText
    try {
      logText = await failedLogText(env, repoKey, run.databaseId)
    } catch (error) {
      // A log that was not read is read again on the next tick: only a read log marks its run as checked.
      log(env, repoKey, "pullfrog-log-unread", error.message)
      continue
    }
    read.push(run.databaseId)
    const found = pullfrogLimitIn(logText)
    if (found) return { read, found: { ...found, runId: run.databaseId, row: limitedRowOf(env, mem, run.createdAt) } }
    // A run that failed to log in names no limit: the row that ran it holds a bad login, and the run waits for the move of the role.
    const login = pullfrogLoginErrorIn(logText)
    if (login) return { read, found: { message: login, reset: new Date(env.now() + LOGIN_RETRY_MS).toISOString(), runId: run.databaseId, row: limitedRowOf(env, mem, run.createdAt), login: true } }
  }
  return { read, found: null }
}

/**
 * The usage limit that the end of a failed Pullfrog log names, with its reset, or null. The Pullfrog line comes first: it holds an
 * ISO reset. A claude CLI limit line is the fallback. The Pullfrog matcher stays out of `LIMIT_PREFIXES`, so worker results keep their class.
 */
export const pullfrogLimitIn = (logText) => {
  const lines = logText.split("\n")
  // The runner's post-job cleanup prints its own lines after the failed step. The tail starts before them.
  const cleanup = lines.findIndex((line) => POST_JOB_LINE.test(line.trimEnd()))
  // A run that stops at a limit ends on the message. Text that the run only read or echoed sits far before the end.
  const tail = (cleanup === -1 ? lines : lines.slice(0, cleanup)).slice(-PULLFROG_LOG_END_LINES).join("\n")
  const found = workerApi.usageLimitIn(tail, (message) => PULLFROG_LIMIT.test(message))
  return found ? { message: found.message, reset: PULLFROG_LIMIT.exec(found.message)[1] } : workerApi.usageLimitIn(tail)
}

/** The login error that the end of a failed Pullfrog log names (`LOGIN_ERROR`), or null. It reads the same tail as `pullfrogLimitIn`. */
export const pullfrogLoginErrorIn = (logText) => {
  const lines = logText.split("\n")
  const cleanup = lines.findIndex((line) => POST_JOB_LINE.test(line.trimEnd()))
  const tail = (cleanup === -1 ? lines : lines.slice(0, cleanup)).slice(-PULLFROG_LOG_END_LINES)
  return tail.findLast((line) => LOGIN_ERROR.test(line))?.replace(/^\S+Z\s+/, "").trim() ?? null
}

/**
 * A usage limit in a Pullfrog log stops the account that Pullfrog runs on, or pauses the driver. A login error marks the row that ran
 * the failed run as bad: `settleReviewer` moves the role to another row, and the failed run is no missing review that parks a ticket.
 */
const applyPullfrogLimit = async (env, mem, tickets, repoKey, found) => {
  if (found.login) {
    log(env, repoKey, "pullfrog-login", found.message)
    if (found.row !== null && found.row === holderOf(env, mem)) mem.badLogins.set(found.row, env.now())
    return
  }
  // Pullfrog runs on the row that held the secret when the run started. With a second account only that account stops (or that row alone for a foreign login), and the other rows keep their slots.
  const reviewer = found.row
  if (reviewer !== null && knownAccounts(mem).length > 1) {
    log(env, repoKey, "pullfrog-limit", found.message)
    const reset = Date.parse(found.reset ?? "")
    const foreign = foreignLogin(mem, reviewer)
    const stoppedRows = pullfrogLimitRows(mem, reviewer)
    for (const entry of env.claudeRows ?? []) if (stoppedRows.includes(entry.name)) entry.room = false
    if (!env.dryRun) await stopAccount(env, mem, reviewer, reset > env.now() ? reset : limitEnd(env, mem, reviewer), "Pullfrog hit a usage limit", { foreign })
  } else await pauseDriver(env, mem, tickets, { source: "Pullfrog", ...found })
}

const gitText = async (env, cwd, args) => {
  const result = await env.git(cwd, args)
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

/** The path of the worktree of an order, read without a change: the listed worktree of the branch, or the path that a build order adds. */
const worktreePathOf = async (env, repoKey, branch) => {
  const repoPath = env.config.repos[repoKey]
  const listed = parseWorktreeList(await gitText(env, repoPath, ["worktree", "list", "--porcelain"])).find((entry) => entry.branch === branch)
  return { listed: listed !== undefined, path: listed?.path ?? join(dirname(repoPath), "orbit-worktrees", repoKey, branch.replaceAll("/", "-")) }
}

/** The git config key that holds the base branch of a stacked branch. The driver rewrites it from the open pull request at every launch, and a worker hook reads it with `baseRefOf` of `lib/diff-size.mjs`. */
const baseKeyOf = (branch) => diffSize.baseConfigKey(branch)

/** The git config key that holds the parent of a stacked branch. Unlike the base key, it stays when the pull request targets main. */
const parentKeyOf = (branch) => `branch.${branch}.orbitParent`

/**
 * Writes the base key of `branch`, or removes it for a branch on main, and throws when git did not set it: a worker on a kept old value counts
 * its size against the wrong base. `--replace-all` and `--unset-all` also take a key with several values. A removal exits 5 when no key exists.
 */
export const writeBaseKey = async (git, repoPath, branch, base, key = baseKeyOf(branch)) => {
  const remove = base === PROTECTED_BRANCH
  const args = remove ? ["config", "--unset-all", key] : ["config", "--replace-all", key, base]
  const result = await git(repoPath, args)
  if (result.status !== 0 && !(remove && result.status === 5)) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`)
}

/** The worktree of an order: a build order adds one from `origin/<base>` (main unless it stacks), the rest reuse the pull request's. */
const prepareWorktree = async (env, repoKey, branch, fresh, place, base = PROTECTED_BRANCH) => {
  const repoPath = env.config.repos[repoKey]
  const { listed, path } = place
  if (listed) {
    if (!fresh) {
      await gitText(env, path, ["fetch", "origin", branch])
      await gitText(env, path, ["merge", "--ff-only", `origin/${branch}`])
    }
  } else if (fresh) {
    await gitText(env, repoPath, ["fetch", "origin", base])
    // `-b` refuses a branch that exists, and `-B` would reset one that holds commits. The branch decides: commits are reused, an empty local branch is deleted.
    const local = (await env.git(repoPath, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])).status === 0
    let reuse = false
    if (local) {
      const ahead = Number(await gitText(env, repoPath, ["rev-list", "--count", `origin/${base}..${branch}`]))
      const onRemote = (await gitText(env, repoPath, ["ls-remote", "--heads", "origin", branch])) !== ""
      reuse = ahead > 0 || onRemote
      if (!reuse) {
        const deleted = await deleteLocalBranch(env, repoKey, branch)
        // A kept branch still exists, so the worktree takes it as it is: `-b` refuses it.
        reuse = deleted === null
        if (!reuse) {
          if (deleted.status !== 0) throw new Error(`git branch -D ${branch} failed: ${deleted.stderr.trim()}`)
          log(env, repoKey, "branch-reset", `${repoKey} ${branch}: 0 commits ahead, deleted`)
        }
      }
    }
    await gitText(env, repoPath, reuse ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, `origin/${base}`])
  } else {
    await gitText(env, repoPath, ["fetch", "origin", branch])
    const local = (await env.git(repoPath, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])).status === 0
    await gitText(env, repoPath, local ? ["worktree", "add", path, branch] : ["worktree", "add", "-b", branch, path, `origin/${branch}`])
    if (local) await gitText(env, path, ["merge", "--ff-only", `origin/${branch}`])
  }
  return path
}

/** The notes of the `fresh` re-plans of a ticket, added to a build order so the next worker reads what the re-plan run found. */
const withReplanNotes = (ticket, extra) => {
  const notes = ticket.comments.filter((entry) => entry.kind === "replan-note").map((entry) => bodyAfterMarker(entry).trim()).filter(Boolean)
  return notes.length === 0 ? extra : `${extra === "" ? "" : `${extra}\n\n`}## Notes of the re-plan\n\n${notes.join("\n\n")}`
}

/**
 * A find part is done when its findings comment exists. A build part is done when its comment names a merged pull request on
 * a line `Merged in #<number>`, or when a merged pull request ran on its part branch and the newest such one leaves no rest.
 * A re-plan writes the `Merged in` line for work that merged before the split, on a branch with no part number.
 * A build part that a re-plan replaced is done when each part that it names on its `Replaced by` line is done. It never builds.
 */
const partIsDone = (ticket, entry, history) => (entry.find
  ? ticket.comments.some((comment) => comment.kind === "findings" && firstLine(bodyAfterMarker(comment)) === `Findings, part ${entry.number}`)
  : entry.replacedBy.length > 0
  ? partsOf(ticket).filter((part) => entry.replacedBy.includes(part.number)).every((part) => partIsDone(ticket, part, history))
  : namesMerge(entry, history) || (history.some((pull) => partBranch(ticket.number, entry.number).test(pull.headRefName)) && partRest(ticket, entry, history) === null))

/** The pull request numbers on the lines `Merged in #<number>` of a part comment. */
const mergedInLines = (body) => [...body.matchAll(/^Merged in #(\d+)\b/gm)].map((match) => Number(match[1]))

/** The part numbers on the line `Replaced by Part <n>[, Part <m>]` of a part comment, or an empty list. */
const replacedByOf = (body) => {
  const match = /^Replaced by Part (\d+)((?:,? (?:and )?Part \d+)*)/m.exec(body)
  return match === null ? [] : [match[1], ...[...match[2].matchAll(/\d+/g)].map((number) => number[0])].map(Number)
}

const namesMerge = (entry, history) => history.some((pull) => mergedInLines(entry.comment.body).includes(pull.number))

/** The rest that the newest merged pull request of a build part left on its `Part remaining:` line, with that pull request, or null. */
const partRest = (ticket, entry, history) => {
  if (entry.find || namesMerge(entry, history)) return null
  const pull = history.findLast((candidate) => partBranch(ticket.number, entry.number).test(candidate.headRefName))
  const text = PART_REMAINING_LINE.exec(pull?.body ?? "")?.[1].trim() ?? ""
  return text === "" || text === "none" ? null : { pull, text }
}

/** What the build order of a part says about the rest of an earlier pull request. A part comment newer than that merge, as a split posts it, states its own scope. */
const partRestOrderText = (env, ticket, entry, history) => {
  const rest = partRest(ticket, entry, history)
  if (rest === null || Date.parse(entry.comment.createdAt) > Date.parse(rest.pull.mergedAt)) return ""
  return `The earlier pull request ${env.slugOf(ticket.repoKey)}#${rest.pull.number} of this part merged with "Part remaining: ${rest.text}". Build only that rest.`
}

/** True when a merged pull request says `Remaining: none` and every part is done. A part that never ran is not done. */
export const ticketIsFinished = (ticket, history) => history.some((pull) => REMAINING_NONE.test(pull.body)) && partsOf(ticket).every((entry) => partIsDone(ticket, entry, history))

/**
 * The numbers of the parts that stand in flight apart from the stuck plan: a part with an open tracking pull request on a branch
 * other than `exceptBranch`, or a part build that a worker runs. A split keeps each of them with its number, as it keeps a merged
 * part, because the pull request of the part still merges under that number.
 */
const openPartNumbers = (ticket, parts, pulls, workers, exceptBranch) => parts
  .filter((entry) => pulls.some((pull) => !pull.crossRepository && pull.tracks === ticket.number && pull.headRef !== exceptBranch && partBranch(ticket.number, entry.number).test(pull.headRef))
    || workers.some(({ record }) => record.ticketNumber === ticket.number && record.partNumber === entry.number && record.kind === "build part" && record.branch !== exceptBranch))
  .map((entry) => entry.number)

/** The facts that a re-plan order names: the merged parts (read fresh), the open parts that the order carries, and the total of the part set in force. */
const replanFacts = async (env, mem, ticket, stuck, openParts, order) => {
  const history = await mergedHistory(env, mem, ticket, { fresh: true })
  const parts = partsOf(ticket)
  return { stuckBranch: stuck.branch, stuckPull: stuck.pr ?? null, overCap: order.overCap ?? null, cause: order.cause ?? null, openParts, mergedParts: parts.filter((entry) => partIsDone(ticket, entry, history)).map((entry) => entry.number), currentTotal: parts[0]?.total ?? 0, highestTotal: highestTotal(ticket.comments.filter((comment) => comment.kind === null)) }
}

/** Gives a new worktree its dependencies: a clone of the main checkout's, or one `npm ci`. A failure only logs, because the worker installs for itself. */
const provisionDependencies = async (env, repoKey, ticket, worktree) => {
  const item = `ticket#${ticket.number}`
  const result = await env.dependencies(env.config.repos[repoKey], worktree)
  if (result.action === "clone") log(env, item, "worktree deps clone", `${result.ms} ms, ${result.directories.length} directories`)
  else if (result.action === "install") log(env, item, "worktree deps install", `${result.ms} ms, ${result.reason}`)
  else if (result.action === "failed") log(env, item, "worktree deps failed", `${result.ms} ms, ${result.reason}`)
}

/**
 * The session that a fix, ci-fix or merge-forward launch resumes, or null for a cold start. The launch must run the worker model: a launch at a
 * cap starts cold with its failure history. A resumed order holds no ticket text, so a ticket body, part or comment written after the
 * launch of the session read the ticket starts cold too, also one written while that worker ran. The newest session that a worker of the branch left must belong to the same account, hold at most
 * `RESUME_TOKEN_LIMIT` tokens and still have its transcript on disk.
 */
const resumableSession = (env, ticket, { kind, branch, model, account, invocation, worktree, runner = "claude" }) => {
  const item = `ticket#${ticket.number}`
  const cold = (reason) => { log(env, item, "fix cold start", `${kind}, ${reason}`); return null }
  if (runner === "gemini") return cold("a Gemini order starts cold")
  if (model !== workerApi.WORKER_MODEL) return cold(`the launch runs ${model}`)
  const recordIn = (entry) => recordsOf({ comments: [entry] }, entry.kind)[0]
  const onBranch = (entry, type) => entry.kind === type && recordIn(entry)?.branch === branch
  const left = ticket.comments.findLast((entry) => onBranch(entry, "launch-session"))
  if (left === undefined) return cold("no session of the branch is recorded")
  const saved = recordIn(left)
  const started = ticket.comments.findLast((entry) => onBranch(entry, "launch") && Date.parse(entry.createdAt) <= Date.parse(left.createdAt))
  const launch = started && recordIn(started)
  const heldAt = Date.parse(launch?.read ?? started?.createdAt ?? left.createdAt)
  // A class step writes the body in its own session.
  const bodyHeldAt = launch?.classStep ? Date.parse(left.createdAt) : heldAt
  if ((Date.parse(ticket.bodyEditedAt) || 0) > bodyHeldAt || ticket.comments.some((entry) => entry.kind === null && noteKind(entry) !== "driver" && writtenAt(entry) > heldAt)) return cold("the ticket changed after the session read it")
  if (saved.account !== account) return cold("the session belongs to another account")
  if (!(saved.tokens <= workerApi.RESUME_TOKEN_LIMIT)) return cold(`the session holds ${saved.tokens} tokens`)
  const configDirectory = invocation.environment.CLAUDE_CONFIG_DIR ?? join(env.home, ".claude")
  if (!env.worker.sessionExists({ configDirectory, worktree, sessionId: saved.session })) return cold("the session transcript is gone")
  log(env, item, `fix resume ${saved.session}`, `${kind}, ${saved.tokens} tokens`)
  return saved.session
}

const ticketForOrder = (env, ticket, extra = "") => ({ number: ticket.number, title: ticket.title, body: extra === "" ? ticket.body : `${ticket.body.trim()}\n\n${extra}`, repository: env.config.tickets.repository })

/** Takes one launch back from a ticket, so it counts toward no cap. */
const refundLaunch = async (env, ticket, { kind, partNumber, branch, prNumber }, why) => {
  const body = marked("launch-refund", JSON.stringify({ kind, part: partNumber, branch, pr: prNumber }))
  await env.github.comment("tickets", ticket.number, body)
  ticket.comments.push({ kind: "launch-refund", body, createdAt: new Date(env.now()).toISOString() })
  log(env, `ticket#${ticket.number}`, "launch-refund", why)
}

const preparationKey = (repoKey, branch) => `worktree ${repoKey} ${branch}`

const preparationHeld = (env, mem, repoKey, branch) => (mem.unprepared.get(preparationKey(repoKey, branch))?.until ?? 0) > env.now()

/**
 * True when the pull request of an order merged after the read of this tick and its branch left the remote. `ls-remote
 * --exit-code` exits 2 only for a ref that the remote does not hold. A read that fails is no proof of a merge.
 */
const mergedAfterRead = async (env, { repoKey, branch, pull }) => {
  if (!pull) return false
  const remote = await env.git(env.config.repos[repoKey], ["ls-remote", "--exit-code", "--heads", "origin", `refs/heads/${branch}`])
  if (remote.status !== 2) return false
  const state = await env.gh(["pr", "view", String(pull.number), "--repo", env.slugOf(repoKey), "--json", "state", "--jq", ".state"]).catch(() => "")
  return state.trim() === "MERGED"
}

/**
 * A worktree that git cannot prepare starts no worker: the log names the git error, the owner is told once, and the branch waits.
 * A branch that a merge removed is no fault, so it only logs and the next tick plans from a new read. Returns the reason.
 */
const holdUnprepared = async (env, mem, order, error) => {
  const { repoKey, ticket, branch } = order
  const key = preparationKey(repoKey, branch)
  const reason = `the worktree of ${branch} was not prepared: ${oneLine(error.message)}`
  if (await mergedAfterRead(env, order)) {
    log(env, `ticket#${ticket.number}`, "worktree-gone", `the pull request of ${branch} merged after the read of this tick`)
    return reason
  }
  mem.unprepared.set(key, { until: env.now() + PREPARE_RETRY_MS })
  log(env, `ticket#${ticket.number}`, "worktree-failed", reason)
  await say(env, { key, lines: [`⚠️ O Orbit não consegue começar: ${cut(ticket.title, TITLE_LIMIT)}`, `O Git não preparou a worktree de ${branch}. O driver tenta de novo em ${PREPARE_RETRY_MS / 60000} minutos.`, cut(error.message, DETAIL_LIMIT)], link: issueLink(env, ticket.number) })
  return reason
}

/**
 * Starts one worker for an order. The launch goes on the ticket after every preparation step and before the worker starts, so a
 * worker crash still counts and a launch with no prepared worktree counts toward no cap. `blocked` is read after the last wait
 * of the start: a reason takes the launch back and starts no worker. Returns null when the worker started, else the reason it
 * did not.
 */
const startWorker = async (env, mem, candidate, accountName = MAIN, blocked = () => null) => {
  const order = { ...candidate, branch: candidate.branch ?? candidate.pull.headRef }
  const { kind, repoKey, ticket, part = null, branch, classStep = false } = order
  // A re-plan run reads the code in a worktree of its own: it never builds on the pull request that it replaces.
  const pull = kind === "replan" ? null : order.pull ?? null
  const stuck = kind === "replan" ? { branch: order.stuckBranch, pr: order.pull?.number ?? null, partNumber: part?.number ?? null } : null
  const extra = kind === "build" || kind === "build part" ? withReplanNotes(ticket, order.extra ?? "") : kind === "apply-comment" ? editedPartText(order.change) : order.extra ?? ""
  const token = await env.worker.readWorkerToken({ owner: ownerOf(env.slugOf(repoKey)) })
  if (token === null) {
    await say(env, { key: "worker-token", lines: ["⚠️ O Orbit não consegue começar trabalho.", "Falta o item orbit-worker-github-token no Keychain do Mac."] })
    log(env, `ticket#${ticket.number}`, "refused", "no worker token in the Keychain")
    return "no worker token in the Keychain"
  }
  forget(env, "worker-token")
  const location = await worktreePathOf(env, repoKey, branch)
  // A second process in one worktree races the first on its files and its commits, so the launch waits for the next tick.
  const occupants = env.worker.worktreeOccupants(location.path, { stateDirectory: env.stateDir })
  if (occupants.length > 0) {
    const reason = `another process holds the worktree ${location.path}: pid ${occupants.join(", ")}`
    log(env, `ticket#${ticket.number}`, "wait", reason)
    return reason
  }
  const replan = kind === "replan" ? await replanFacts(env, mem, ticket, stuck, order.openParts ?? [], order) : null
  const baseMergeMark = order.baseMergeHead ? { baseMerge: order.baseMergeHead } : {}
  const row = rowOf(mem, accountName)
  const runner = runnerOfAccount(mem, accountName)
  // A build order runs the Model of its row. A launch at a cap names its own model and runs on a claude row only.
  const model = order.model ?? row?.model ?? workerApi.WORKER_MODEL
  if (runner !== "claude" && order.model && order.model !== workerApi.WORKER_MODEL) return `an order on ${model} never takes a ${runner} slot`
  // The record names the model that really runs.
  const ranModel = model
  const startedIso = new Date(env.now()).toISOString()
  const stem = branch.replaceAll("/", "-")
  // The log name goes into the launch record, so the next order at a cap finds the facts and the log of this launch.
  const logName = `${stem}-${startedIso.replace(/[:.]/g, "-")}`
  // The base of an open pull request is the base that GitHub holds: a retarget moves it to main when its parent merged.
  const base = order.base ?? pull?.baseRef ?? PROTECTED_BRANCH
  let worktree
  try {
    worktree = await prepareWorktree(env, repoKey, branch, pull === null, location, base)
  } catch (error) {
    return holdUnprepared(env, mem, order, error)
  }
  if (!location.listed) await provisionDependencies(env, repoKey, ticket, worktree)
  const headBefore = await gitText(env, worktree, ["rev-parse", "HEAD"])
  // The remote ref of a merged parent stays after its branch leaves GitHub, because no fetch prunes. The size hook and the push step read the base of this launch here, at every launch: a worktree that a launch without a pull request left behind holds the base of that launch.
  try {
    await writeBaseKey(env.git, env.config.repos[repoKey], branch, base)
    // A launch on main keeps the parent key: the branch can still lack the squash of that parent.
    if (base !== PROTECTED_BRANCH) await writeBaseKey(env.git, env.config.repos[repoKey], branch, base, parentKeyOf(branch))
  } catch (error) {
    return holdUnprepared(env, mem, order, error)
  }
  // Forgotten only now, so a base key that stays unset tells the owner once, not at every retry.
  mem.unprepared.delete(preparationKey(repoKey, branch))
  forget(env, preparationKey(repoKey, branch))
  const place = { repoKey, repoPath: env.config.repos[repoKey], worktree, branch, base }
  const logFile = join(env.stateDir, "logs", `${logName}.log`)
  // The GitHub hook of the worker lets it edit only the pull request of this branch, from this worktree.
  // A `find` or `replan` run writes no code, so it gets no gate hook. Every other run gates its stop on the head it started from.
  const gate = kind === "find" || kind === "replan" ? null : { run: logName, head: headBefore }
  // A class ticket orders an edit of the coding standards, and each later order of its pull request works on the same edit.
  const namesStandards = workerApi.ticketLiftsStandards(ticket)
  const baseInvocation = await env.invocation(token, accountName, { worktree, branch, ...(namesStandards ? { standards: true } : {}) }, model, runner, gate, row)
  const account = stateOf(mem, accountName).account?.key ?? null
  const runnerMark = runner === "claude" ? {} : { runner }
  // Each launch names the Name cell of its row, so the owner finds the row of a worker in its record and its log line.
  const rowName = row?.table ?? accountName
  const rowMark = { row: rowName }
  // A fix or ci-fix order names the Pullfrog review that it carries. A gate or lock finding has no review time.
  const reviewMark = (kind === "fix" || kind === "ci-fix") && order.review?.submittedAt ? { reviewAt: order.review.submittedAt } : {}
  // `read` is the time up to which the order holds the ticket, so a note written while the tick ran is still a change.
  const readMark = { ...(ticket.readAt ? { read: ticket.readAt } : {}), ...(classStep ? { classStep: true } : {}) }
  const sizeMark = kind === "replan" && Array.isArray(order.overCap) ? { overCap: { branch: stuck.branch, reasons: order.overCap } } : {}
  const launchRecord = { kind, part: part?.number ?? null, branch, pr: pull?.number ?? null, ...baseMergeMark, ...sizeMark, ...reviewMark, model: ranModel, ...runnerMark, ...rowMark, log: logName, ...readMark }
  await env.github.comment("tickets", ticket.number, marked("launch", JSON.stringify({ ...launchRecord, at: startedIso })))
  ticket.comments.push({ kind: "launch", body: marked("launch", JSON.stringify({ ...launchRecord, at: startedIso })), createdAt: startedIso })
  const refusal = blocked()
  if (refusal !== null) {
    await refundLaunch(env, ticket, { kind, partNumber: part?.number ?? null, branch, prNumber: pull?.number ?? null }, `${kind} on ${branch} starts no worker: ${refusal}`)
    return refusal
  }
  const session = FIX_KINDS.includes(kind) ? resumableSession(env, ticket, { kind, branch, model, account, invocation: baseInvocation, worktree, runner }) : null
  const invocation = session === null ? baseInvocation : workerApi.resumeInvocation(baseInvocation, session)
  const text = session === null
    ? renderOrder({ kind, ticket: ticketForOrder(env, ticket, extra), comments: ticket.comments, findings: kind === "build part" ? ticket.comments.filter((entry) => entry.kind === "findings") : [], pull, review: order.review, failure: order.failure, history: order.history ?? [], place, partNumber: kind === "replan" ? null : part?.number ?? null, replan, wait: order.wait ?? null, runner, classStep })
    : renderResumeOrder({ kind, pull, review: order.review, failure: order.failure, base })
  // A class step edits the ticket body in its git directory, because the worker token cannot read the ticket repository. Any other launch leaves no such file.
  const ticketFile = join(await gitText(env, worktree, ["rev-parse", "--absolute-git-dir"]), TICKET_FILE)
  if (classStep) writeFileSync(ticketFile, `${ticket.body.trim()}\n`)
  else rmSync(ticketFile, { force: true })
  // The worker writes its rate limit event right after its first message, so the reading belongs to the launch time.
  const startedAt = env.now()
  // What a reap needs lives on disk beside the pid file, so a worker that outlives a restart of the driver is still reaped.
  writeFileSync(factsFileOf(logFile), `${JSON.stringify({ kind, model: ranModel, at: startedIso, headBefore, blocking: order.review?.blocking ?? [], checks: order.failure?.checks ?? [], ...runnerMark, ...rowMark })}\n`)
  writeFileSync(launchRecordPath(env, stem), `${JSON.stringify({ kind, repoKey, ticketNumber: ticket.number, partNumber: part?.number ?? null, branch, prNumber: pull?.number ?? null, ...(stuck === null ? {} : { stuck }), ...(order.wait ? { wait: order.wait } : {}), ...(order.change ? { applies: order.change.through } : {}), ...(classStep ? { ticketBody: ticket.body.trim() } : {}), worktree, headBefore, logFile, account, startedAt, ...runnerMark, ...rowMark })}\n`)
  const running = env.worker.launch({ invocation, worktree, order: text, logFile, pidFile: join(env.stateDir, `${stem}.pid`) })
  log(env, `ticket#${ticket.number}`, `launch ${kind} model ${ranModel}`, `row ${rowName}, branch ${branch}, worktree ${worktree}`)
  mem.running.set(stem, running.then((result) => {
    mem.running.delete(stem)
    mem.results.set(stem, result)
    mem.woken = true
    mem.wake()
  }))
  // The size re-plan run started, so the over-cap pull request closes on this tick. A failed close leaves it open for the answer of the run to close.
  if (order.closeOverCap && stuck?.pr != null) await closeOverCap(env, { repoKey, ticket, number: stuck.pr, branch: stuck.branch, overCap: order.overCap, part: stuck.partNumber }).catch((error) => log(env, `${repoKey}#${stuck.pr}`, "close-over-cap-failed", error.message))
  return null
}

const FORBIDDEN_PUSH = /The requested URL returned error: 403|remote: Permission to .* denied/

const PUSHES_FILE = "pushes.json"

/** The branches whose commits wait for a push of the driver. A missing or unreadable file holds none. */
const readPushes = (env) => {
  try { return JSON.parse(readFileSync(join(env.stateDir, PUSHES_FILE), "utf8")) } catch { return [] }
}

/** The rename is atomic, so a driver that stops during the write leaves the earlier list whole. */
const writePushes = (env, list) => {
  const path = join(env.stateDir, PUSHES_FILE)
  writeFileSync(`${path}.tmp`, `${JSON.stringify(list)}\n`)
  renameSync(`${path}.tmp`, path)
}

const samePush = (left, right) => left.repoKey === right.repoKey && left.branch === right.branch

const dropPush = (env, entry) => writePushes(env, readPushes(env).filter((other) => !samePush(other, entry)))

/**
 * The only code of the driver that deletes a local branch. A branch that `pushes.json` names stays, because its queued commits
 * can have no other ref. The queue is read at the moment of the deletion. Returns the git result, or null when the branch stays.
 */
export const deleteLocalBranch = async (env, repoKey, branch) => {
  if (readPushes(env).some((entry) => samePush(entry, { repoKey, branch }))) {
    log(env, repoKey, "branch-kept", `${branch}: a queued push holds it`)
    return null
  }
  return env.git(env.config.repos[repoKey], ["branch", "-D", branch])
}

/** True when the remote branch holds `head`. It throws when the remote cannot be read. */
const remoteHolds = async (env, worktree, branch, head) => {
  const remoteHead = (await gitText(env, worktree, ["ls-remote", "origin", `refs/heads/${branch}`])).split(/\s/)[0]
  if (remoteHead === head) return true
  if (remoteHead === "") return false
  await env.git(worktree, ["fetch", "origin", branch])
  return (await env.git(worktree, ["merge-base", "--is-ancestor", head, `origin/${branch}`])).status === 0
}

/** Records that the commits of an `apply-comment` run are on its pull request, so the branch has applied every change up to `through`. */
const recordApplied = async (env, ticket, { branch, prNumber, through }) => {
  const body = marked("applied", JSON.stringify({ branch, pr: prNumber, through }))
  await env.github.comment("tickets", ticket.number, body)
  ticket.comments.push({ kind: "applied", body, createdAt: new Date(env.now()).toISOString() })
}

/** Queues the commits that a code worker left unpushed, so a restart keeps them, with the gate result of the launch. Returns false when the worker left none. `applies` is the change that the push applies. */
const queueUnpushed = async (env, { kind, repoKey, branch, ticketNumber, partNumber, headBefore, worktree, result }, prNumber, gate = null, applies = null) => {
  if (kind === "find" || kind === "replan") return false
  const read = await env.git(worktree, ["rev-parse", "HEAD"])
  const head = read.status === 0 ? read.stdout.trim() : headBefore
  const queue = readPushes(env)
  const waiting = queue.find((entry) => samePush(entry, { repoKey, branch }))
  const mark = applies === null ? {} : { applies }
  if (head === headBefore) {
    if (waiting?.head === head && gate === "gate green") writePushes(env, queue.map((entry) => (entry === waiting ? { ...waiting, gate, worktree, ...mark } : entry)))
    return false
  }
  // A remote that cannot be read queues the branch: the push step reads it again.
  if (await remoteHolds(env, worktree, branch, head).catch(() => false)) return false
  const listed = await env.git(worktree, ["log", "--format=%H", `${headBefore}..HEAD`])
  // One entry for each branch: a push that still waits hands its commits on to the new entry.
  const shas = [...(waiting?.shas ?? []), ...listed.stdout.split("\n").filter(Boolean).reverse()]
  writePushes(env, [...queue.filter((entry) => entry !== waiting), { repoKey, branch, ticketNumber, partNumber, prNumber, head, finishedAt: new Date(env.now()).toISOString(), worktree, sessionId: result.sessionId ?? null, shas, gate, ...(waiting?.applies ? { applies: waiting.applies } : {}), ...mark }])
  return true
}

const openPullNumber = async (env, repoKey, branch) => {
  const number = Number((await env.gh(["pr", "list", "--repo", env.slugOf(repoKey), "--head", branch, "--json", "number", "--jq", ".[0].number"])).trim())
  return Number.isInteger(number) && number > 0 ? number : null
}

/** The base of a new pull request: the branch that the worker stacked on while the remote still holds it (a parent that merged is gone), else main. */
const pullBaseOf = async (env, worktree, branch) => {
  const read = await env.git(worktree, ["config", "--get", baseKeyOf(branch)])
  const configured = read.status === 0 ? read.stdout.trim() : ""
  const held = configured !== "" && (await env.git(worktree, ["ls-remote", "--heads", "origin", configured])).stdout.trim() !== ""
  return held ? configured : PROTECTED_BRANCH
}

/**
 * The labels among `wanted` that the new pull request gets. The driver runs `gh pr create` outside the worker hook, so it
 * keeps the lock of `PROTECTED_PULL_LABELS` itself. `gh pr create` fails on an unknown label. Each dropped label is logged once.
 */
const knownLabels = async (env, mem, repoKey, branch, wanted) => {
  if (wanted.length === 0) return []
  // The default limit of `gh label list` is 30, and a repository holds more labels than that.
  const listed = JSON.parse(await env.gh(["label", "list", "--repo", env.slugOf(repoKey), "--limit", "1000", "--json", "name"]))
  const names = new Map(listed.map(({ name }) => [name.toLowerCase(), name]))
  const locked = (label) => PROTECTED_PULL_LABELS.includes(label.toLowerCase())
  const opens = (label) => !locked(label) && names.has(label.toLowerCase())
  for (const label of wanted.filter((entry) => !opens(entry))) {
    logChange(env, mem, { scope: `label ${repoKey} ${branch} ${label}`, signature: label, item: `${repoKey} ${branch}`, action: locked(label) ? "label-protected" : "label-unknown", reason: `the pull request opens without the ${locked(label) ? "protected " : ""}label "${label}"` })
  }
  return wanted.filter(opens).map((label) => names.get(label.toLowerCase()))
}

/**
 * Opens the pull request of a pushed branch from `orbit-pull.md` in the git directory of its worktree: the first line is the
 * title and the rest is the body, less an optional `Labels:` line right after the title. Returns its number, or null when no
 * pull request opens: the file is missing, or the ticket is closed or parked.
 */
const openPull = async (env, mem, ticket, { repoKey, branch, worktree, ticketNumber }) => {
  const file = join(await gitText(env, worktree, ["rev-parse", "--absolute-git-dir"]), "orbit-pull.md")
  if (!ticket || ticket.labels.includes(PARKED) || !existsSync(file)) {
    log(env, `ticket#${ticketNumber}`, "push-no-pull", `${branch} is pushed and opens no pull request: it needs an open ticket that is not parked, and orbit-pull.md`)
    return null
  }
  const [title, ...rest] = readFileSync(file, "utf8").split("\n")
  const first = rest.findIndex((line) => line.trim() !== "")
  const labelLine = /^Labels:(.*)$/i.exec(rest[first]?.trim() ?? "")
  const labels = await knownLabels(env, mem, repoKey, branch, labelLine?.[1].split(",").map((label) => label.trim()).filter(Boolean) ?? [])
  const bodyFile = join(env.stateDir, "pull-body.md")
  writeFileSync(bodyFile, `${(labelLine ? rest.slice(first + 1) : rest).join("\n").trim()}\n`)
  const created = await env.workerRun(worktree, "gh", ["pr", "create", "--base", await pullBaseOf(env, worktree, branch), "--head", branch, "--title", title.trim(), "--body-file", bodyFile, ...labels.flatMap((label) => ["--label", label])])
  rmSync(bodyFile, { force: true })
  if (created.status !== 0) throw new Error(`gh pr create failed: ${created.timedOut ? "timed out: " : ""}${oneLine(created.stderr)}`)
  return Number(/\/pull\/(\d+)/.exec(created.stdout)?.[1]) || null
}

/**
 * The size of the branch in `worktree` against `base`, by the one count of `lib/diff-size.mjs`: why it is over the cap, or an empty list.
 * With `head`, the size of that commit against `base`, with no proved path, as the cap of an open pull request counts it.
 */
export const branchOverCap = (worktree, base = diffSize.baseRefOf(worktree), head) => {
  const files = diffSize.gitFiles({ cwd: worktree, base, head })
  const proved = head === undefined ? { proved: diffSize.provedPaths({ cwd: worktree, base }) } : {}
  return diffSize.overCap(files, { ...proved, cwd: worktree, base, head })
}

/** Rewrites the queue entry of `entry` with `patch`, so a step that finished is not repeated after a failure. Returns the new entry. */
const markPush = (env, entry, patch) => {
  const next = { ...entry, ...patch }
  writePushes(env, readPushes(env).map((other) => (samePush(other, entry) ? next : other)))
  return next
}

/**
 * Why the driver pushes nothing for a queued branch: `{ overCap }` for a branch over the size cap, which goes to the re-plan,
 * or `{ gateRed }` for a branch whose launch ended with no green gate on this head. The cap comes first. Null lets the push go on.
 */
const pushRefusal = async (env, entry, reviewed = false) => {
  const measure = env.branchOverCap ?? branchOverCap
  // The main checkout holds another branch, so a rehomed entry is counted by its branch and not by the tree.
  const measured = entry.worktree === env.config.repos[entry.repoKey]
    ? await measure(entry.worktree, `origin/${await pullBaseOf(env, entry.worktree, entry.branch)}`, `refs/heads/${entry.branch}`)
    : await measure(entry.worktree)
  const cap = capAfterReview(measured, reviewed)
  if (cap.length > 0) return { overCap: cap }
  return entry.gate === "gate green" ? null : { gateRed: true }
}

/** Reads the changed paths and the rename-detected file count of `head` against `origin/<base>` in `worktree`, or null when git cannot answer. */
const branchDiffOf = async (env, worktree, base, head) => {
  const [names, counted] = await Promise.all([
    env.git(worktree, ["diff", "--name-only", "--no-renames", "-z", `origin/${base}...${head}`]),
    env.git(worktree, ["diff", "-M", "--name-only", "-z", `origin/${base}...${head}`]),
  ])
  if (names.status !== 0 || counted.status !== 0) return null
  return { files: names.stdout.split("\0").filter(Boolean), changedFiles: counted.stdout.split("\0").filter(Boolean).length }
}

/**
 * Asks Pullfrog for the review in the push step, beside the CI, with the same text and holds that `reviewNeed` and `planPull`
 * choose for the head. A new pull request gets the ticket comment first, because Pullfrog cannot read the ticket repository.
 * When a hold applies (an existing request, a busy Pullfrog run, a stopped or unconfirmed Reviewer row, a lock or the Bug red
 * test check), the push step posts nothing and the plan asks when the hold ends.
 */
const requestAtPush = async (env, mem, ticket, entry, number, { tickets, states, running, isStopped, confirm }) => {
  if (entry.requested === entry.head || await isStopped()) return entry
  const state = states.find((candidate) => candidate.repositoryKey === entry.repoKey)
  const existing = state?.pulls.find((pull) => pull.number === number) ?? null
  if (state === undefined || (existing === null && entry.prNumber !== null)) return entry
  const created = existing === null
  const runs = created ? [] : env.github.runsNaming(await readOnce(env, `runs ${entry.repoKey}`, () => env.github.pullfrogRuns(entry.repoKey)), number)
  if (!created && runs.some((run) => run.status !== "completed")) return entry
  const passes = existing === null ? [] : passesOf(existing)
  const humanRequested = existing?.headSha === entry.head && existing.comments.some((comment) => comment.kind === null && /@pullfrog review/.test(comment.body) && !passes.some((pass) => answers(runs, pass, comment)))
  if (passes.some((pass) => pass.commit === entry.head) || humanRequested || (existing?.headSha === entry.head && unansweredRequests(existing, runs).length > 0)) {
    return markPush(env, entry, { requested: entry.head })
  }
  if (existing !== null && unansweredRequests(existing, runs).length > 0) return entry
  const base = existing?.baseRef ?? await pullBaseOf(env, entry.worktree, entry.branch)
  const diff = await branchDiffOf(env, entry.worktree, base, entry.head)
  if (diff === null) return entry
  const sameDiffAs = existing === null ? [] : await sameDiffOf(env, entry.worktree, { ...existing, headSha: entry.head }, base, { fetch: false })
  const pullAtHead = {
    ...(existing ?? { draft: false, crossRepository: false, author: null, labels: [], tracks: ticket?.number ?? null, reviews: [], comments: [], commits: [{ sha: entry.head, parents: 1 }] }),
    number, state: "OPEN", headRef: entry.branch, headSha: entry.head, baseRef: base, baseSha: `origin/${base}`,
    mergeState: "CLEAN", diffFiles: [], checks: [], checksComplete: false, requiredChecks: [], threads: [], threadsComplete: true,
    ticketRepository: env.config.tickets.repository, ...diff, sameDiffAs,
  }
  if (readsLock(entry.repoKey) && diff.files.length > 0) pullAtHead.lock = await readLock(env, entry.repoKey, env.config.repos[entry.repoKey], pullAtHead, entry.worktree)
  if (carriedApproval(pullAtHead) !== null) return entry
  const ticketMap = new Map(tickets.map((candidate) => [candidate.number, candidate]))
  const planned = await planPull({ ...env, log: () => {} }, mem, { repoKey: entry.repoKey, state, ticketMap, now: env.now(), runs, running, mergedPulls: new Set(), states }, pullAtHead)
  if (planned.some((action) => action.type === "retarget")) return entry
  const action = firstRequestOnly(confirm(), `${entry.repoKey}#${number}`, planned).find((candidate) => candidate.type === "request")
  if (!action) return entry
  let current = entry
  if (action.ticketComment && !entry.ticketCommented) {
    const part = partsOf(ticket).find((candidate) => partBranch(ticket.number, candidate.number).test(entry.branch)) ?? null
    await env.github.comment(entry.repoKey, number, ticketComment({ repository: env.config.tickets.repository, ticket, part }))
    current = markPush(env, current, { ticketCommented: true })
  }
  await env.github.comment(entry.repoKey, number, marked("request", action.text))
  return markPush(env, current, { requested: entry.head })
}

/** The classes of `errorClassOf` that name a failure of GitHub or of the way to it, and never of the work. */
const GITHUB_FAILURES = new Set(["server", "network", "timeout", "rate-limit"])

/**
 * Opens the pull request of a pushed branch, or finds it, then runs the steps that need its number. A failure of GitHub marks the
 * queue entry `awaitsPull`: `admissionVerdict` then launches nothing until the pull request is in the read. Any other failure clears it.
 */
const openAndRecord = async (env, mem, ticket, entry, context) => {
  const { repoKey, branch, sessionId, shas } = entry
  try {
    const number = entry.prNumber ?? await openPullNumber(env, repoKey, branch) ?? await openPull(env, mem, ticket, entry)
    if (number === null) return
    // Before the request, so its plan sees the change as applied.
    if (entry.applies && ticket) await recordApplied(env, ticket, { branch, prNumber: number, through: entry.applies })
    await requestAtPush(env, mem, ticket, entry, number, context)
    if (sessionId) await recordCommits(env, repoKey, number, sessionId, shas)
  } catch (error) {
    // Read again: `requestAtPush` may have marked the entry before it failed.
    const queued = readPushes(env).find((other) => samePush(other, entry))
    if (queued) markPush(env, queued, { awaitsPull: GITHUB_FAILURES.has(errorClassOf(error)) })
    throw error
  }
}

/**
 * Pushes one queued branch with the worker token, opens its pull request when it has none, asks for the review, and writes the
 * record comments of its commits. A branch that the remote holds already gets no push. A branch over the size cap, or with no
 * green gate on its head, gets no push: the first stays queued with its cap reasons for the re-plan, and the second stays
 * queued for the next launch. A fix of a pull request that a review pass read skips the size and file caps, and the chromium deletion cap still refuses it. Returns "refused" for those, "forbidden" for HTTP 403, and throws for any other failure.
 */
const pushOne = async (env, mem, ticket, entry, context) => {
  const { repoKey, branch, worktree, head } = entry
  if (!(await remoteHolds(env, worktree, branch, head))) {
    // A fix of a pull request that a review pass read is never refused for its size or its file count. The chromium deletion cap still refuses it.
    const current = entry.prNumber === null ? null : context.states.find((state) => state.repositoryKey === repoKey)?.pulls.find((pull) => pull.number === entry.prNumber) ?? null
    const reviewed = current !== null && passesOf(current).length > 0
    if (capAfterReview(entry.overCap ?? [], reviewed).length > 0) return "refused"
    const refusal = await pushRefusal(env, entry, reviewed)
    if (refusal !== null) {
      const why = refusal.overCap ? `it is over the size cap (${refusal.overCap.join(", ")})` : "its gate is not green on this head"
      logChange(env, mem, { scope: `push-refused ${repoKey} ${branch}`, signature: `${head} ${why}`, item: `ticket#${entry.ticketNumber}`, action: "push-refused", reason: `${branch} stays local: ${why}` })
      if (refusal.overCap) markPush(env, entry, { overCap: refusal.overCap })
      return "refused"
    }
    const pushed = await env.workerRun(worktree, "git", ["push", "origin", branch])
    if (pushed.status !== 0) {
      if (FORBIDDEN_PUSH.test(`${pushed.stdout}\n${pushed.stderr}`)) return "forbidden"
      throw new Error(`git push failed: ${oneLine(pushed.stderr)}`)
    }
  }
  await openAndRecord(env, mem, ticket, entry, context)
  return "pushed"
}

/**
 * A queued entry whose worktree is gone moves to the main checkout, which shares its refs and objects. It leaves only when
 * the local branch no longer holds its head, or the remote holds it. Returns the rehomed entry, or null when it left.
 */
const rehomePush = async (env, item, entry) => {
  const repoPath = env.config.repos[entry.repoKey]
  const { branch, head } = entry
  // Exit 0 is yes and exit 1 is no. Any other exit answers nothing, so the entry stays.
  const answers = async (args) => {
    const result = await env.git(repoPath, args)
    if (result.status !== 0 && result.status !== 1) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.trim()}`)
    return result.status === 0
  }
  const drop = (why) => {
    dropPush(env, entry)
    log(env, item, "push-dropped", `${branch} at ${head}: worktree gone, ${why}`)
    return null
  }
  const ref = `refs/heads/${branch}`
  if (!(await answers(["rev-parse", "--verify", "--quiet", ref])) || !(await answers(["merge-base", "--is-ancestor", head, ref]))) return drop("local branch no longer holds head")
  if (await remoteHolds(env, repoPath, branch, head)) return drop("remote holds head")
  log(env, item, "push-rehomed", `${branch} at ${head}: worktree ${entry.worktree} does not exist, so ${repoPath} pushes it`)
  return markPush(env, entry, { worktree: repoPath })
}

/**
 * Pushes each branch of `pushes.json`: the branches of open pull requests first, then the new branches, each group in
 * `finishedAt` order. An entry whose worktree does not exist goes through `rehomePush` first. An entry leaves after its
 * push and its pull request, and a failure keeps it for the next tick. A branch with a running worker waits, so a push
 * never takes half of its work. Returns true when a push finished.
 */
const pushFinished = async (env, mem, { tickets, states }, { running, status }) => {
  if (env.dryRun) return false
  let stopped = null
  let gate
  const isStopped = () => (stopped ??= reviewerStoppedAt(env, mem, tickets, running, status))
  const confirm = () => (gate === undefined ? (gate = confirmGate(env, mem, states, holderOf(env, mem))) : gate)
  const isNew = (entry) => Number(entry.prNumber === null)
  let left = false
  for (let entry of readPushes(env).sort((a, b) => isNew(a) - isNew(b) || a.finishedAt.localeCompare(b.finishedAt))) {
    if (running.branches.has(entry.branch)) continue
    const item = `ticket#${entry.ticketNumber}`
    try {
      if (!entry.worktree || !env.exists(entry.worktree)) entry = await rehomePush(env, item, entry)
      if (entry === null) continue
      const ticket = tickets.find((candidate) => candidate.number === entry.ticketNumber)
      // After a 403 the branch waits while the owner holds the ticket or a blocker of the ticket is open.
      if (entry.forbidden && (ticket?.labels.includes(OWNER) || ticket?.blockedBy.some((blocker) => blocker.open))) continue
      const pushed = await pushOne(env, mem, ticket, entry, { tickets, states, running, isStopped, confirm })
      if (pushed === "refused") continue
      if (pushed === "forbidden") {
        if (!ticket) throw new Error("git push failed with HTTP 403, and the ticket is closed")
        await needsOwner(env, mem, { ticket, reason: `The worker push failed with HTTP 403 on ${entry.branch}` })
        writePushes(env, readPushes(env).map((other) => (samePush(other, entry) ? { ...other, forbidden: true } : other)))
        continue
      }
      dropPush(env, entry)
      left = true
    } catch (error) {
      logChange(env, mem, { scope: `push ${entry.repoKey} ${entry.branch}`, signature: error.message, item, action: "push-failed", reason: `${entry.branch}: ${error.message}` })
    }
  }
  return left
}

const launchRecordPath = (env, stem) => join(env.stateDir, `${stem}.launch.json`)
const RECORD_SUFFIX = ".launch.json"

/** The launch records on disk, each with the stem of its branch. */
const launchRecords = (env) => readdirSync(env.stateDir).filter((name) => name.endsWith(RECORD_SUFFIX)).flatMap((name) => {
  try { return [{ stem: name.slice(0, -RECORD_SUFFIX.length), record: JSON.parse(readFileSync(join(env.stateDir, name), "utf8")) }] } catch { return [] }
})

/** True while the worker of a record runs: this process started it and holds its promise, or its pid file names a live process. */
const workerRuns = (env, mem, stem) => mem.running.has(stem) || pidFileOf(env, stem) !== null

/** The workers that run now, from their launch records, and the branches they work on. A pid file with no record names no worker, because a launch writes its record first. */
const runningWorkers = (env, mem) => {
  const workers = launchRecords(env).filter(({ stem }) => workerRuns(env, mem, stem))
  return { workers, branches: new Set(workers.map(({ record }) => record.branch)) }
}

/** The pid file of a worker whose process is alive, or null. A pid file whose pid names another program is a stale file, not a worker. */
const pidFileOf = (env, stem) => {
  try {
    const file = JSON.parse(readFileSync(join(env.stateDir, `${stem}.pid`), "utf8"))
    return env.processAlive(file.pid) ? file : null
  } catch {
    return null
  }
}

/** True when the run of a pid file spent its hard ceiling. The time of its `Stop` hook gates does not count. */
const pastCeiling = (env, file, limits) => env.worker.ceilingLeftMs({ ...file, startedAt: Date.parse(file.startedAt) }, env.now(), limits) <= 0

/**
 * A worker that this process did not start has no timer here, so each tick checks its three clocks from its pid file, its
 * launch record and its log: the hard ceiling, the log cap and the no-progress window. It gets SIGTERM at a clock and
 * SIGKILL on the next tick if it still lives. The reap then reads its log and counts the launch.
 */
const enforceOrphanClocks = async (env, mem) => {
  if (env.dryRun) return
  for (const { stem, record } of launchRecords(env)) {
    if (mem.running.has(stem)) continue
    const file = pidFileOf(env, stem)
    if (file === null) continue
    try {
      const entry = mem.orphans.get(stem) ?? { watch: env.worker.progressWatch({ worktree: record.worktree, logFile: record.logFile, startedAt: env.now(), clock: { now: env.now } }), reason: null }
      mem.orphans.set(stem, entry)
      if (entry.reason !== null) { env.worker.killWorkerTree(file.pid, "SIGKILL"); continue }
      const reason = pastCeiling(env, file) ? "hard-ceiling" : await entry.watch()
      if (reason === null) continue
      entry.reason = reason
      log(env, `ticket#${record.ticketNumber}`, "kill", `a worker that this process did not start ${env.worker.KILL_REASONS[reason]}: ${record.branch}`)
      env.worker.killWorkerTree(file.pid, "SIGTERM")
    } catch (error) {
      log(env, `ticket#${record.ticketNumber}`, "error", error.message)
    }
  }
}

/**
 * A coordinator run that this process did not start has no timer here, so each tick checks its hard ceiling from its pid file.
 * It gets SIGTERM at the ceiling and SIGKILL on the next tick if it still lives.
 */
const enforceRunCeiling = (env, mem, { stem, slot, limits }) => {
  if (env.dryRun || mem[slot] !== null) return
  const file = pidFileOf(env, stem)
  if (file === null) return void mem.orphans.delete(stem)
  if (mem.orphans.has(stem)) return env.worker.killWorkerTree(file.pid, "SIGKILL")
  if (!pastCeiling(env, file, limits)) return
  mem.orphans.set(stem, { reason: "hard-ceiling" })
  log(env, stem, "kill", `a run that this process did not start ${env.worker.KILL_REASONS["hard-ceiling"]}`)
  env.worker.killWorkerTree(file.pid, "SIGTERM")
}

/**
 * Marks the account of a worker that ended on a usage limit (or a sign-in failure) as stopped, and takes the launch back so the
 * order starts again on the other account without a count toward its cap. A limit lasts until the `resetsAt` of the account;
 * a sign-in failure or an unknown reset lasts one hour. A refused start takes the launch back too, and holds the row.
 */
const stopAndRefund = async (env, mem, ticket, exit, result) => {
  const { kind, branch, partNumber, prNumber, account } = exit
  const name = nameOfKey(mem, account, exit.row ?? null)
  if (result.result.refusedStart) holdRefused(env, mem, name, result.result.refusedStart, branch)
  // A worker of a login that no account holds now stops no account: the login is gone, so its limit binds no slot.
  else if (name === null) log(env, `ticket#${ticket.number}`, "stop-skipped", "the login of the worker ended on a stop, and no account holds it now")
  else await stopAccount(env, mem, name, result.result.usageLimitReached ? limitEnd(env, mem, name, result.result.error) : env.now() + HOUR_MS, result.result.usageLimitReached ? "a worker hit a usage limit" : "a worker sign-in failed", { signIn: !result.result.usageLimitReached })
  await refundLaunch(env, ticket, { kind, partNumber, branch, prNumber }, `${kind} on ${branch} starts again on ${result.result.refusedStart ? "a later tick" : "the other account"}`)
}

/** Records the session that a worker leaves and the size of its context on the ticket, so a later fix of the branch can resume it. A log with no usage records nothing. */
const recordSession = async (env, ticket, { kind, partNumber, branch, prNumber, account, logFile }, sessionId) => {
  const tokens = env.worker.logContextTokens(logFile)
  if (tokens === null) return
  const body = marked("launch-session", JSON.stringify({ kind, part: partNumber, branch, pr: prNumber, session: sessionId, account, tokens }))
  await env.github.comment("tickets", ticket.number, body)
  ticket.comments.push({ kind: "launch-session", body, createdAt: new Date(env.now()).toISOString() })
}

/** The exit of a worker that this process did not wait for: the session, the reading and the verdict that its log holds. */
const exitFromLog = ({ logFile, runner }) => ({ spawnError: null, exitCode: null, killed: null, killReason: null, ...workerApi.logOutcome(logFile, { gemini: runner === "gemini" }) })

/**
 * The gate result of a launch: `gate green` or `gate red`, from the record that the `Stop` hook wrote in the git directory of the worktree.
 * A record of another launch, a record for another head, a missing record and a worktree with an uncommitted file read as red,
 * because a run that never passed its gate has no green result. A `find` or `replan` run has no gate, so it gives null.
 * A Claude launch and a Gemini launch write the same record: the gate hook runs at the stop of both.
 * The status comes from `worktreeStatus` of the gate hook, so the driver and the hook see the same files.
 */
export const gateResultOf = async (env, { kind, worktree, logFile, runner }, headAfter) => {
  if (kind === "find" || kind === "replan") return null
  const dir = await env.git(worktree, ["rev-parse", "--absolute-git-dir"])
  if (dir.status !== 0) return "gate red"
  const record = readGate(dir.stdout.trim())
  let status
  try { status = worktreeStatus(worktree) } catch { return "gate red" }
  // The record names a commit and the gate tested the files, so a green record counts only for a worktree that holds no uncommitted file.
  return record?.run === basename(logFile, ".log") && record.green === true && headAfter !== null && record.head === headAfter && status === "" ? "gate green" : "gate red"
}

/** Adds the exit of a launch to its facts file: the exit code, the kill reason, the head that the worktree holds now and the gate result. A failed write loses only history. Returns the gate result, or null when the launch has none. */
const recordExit = async (env, exit, result) => {
  const head = await env.git(exit.worktree, ["rev-parse", "HEAD"])
  const headAfter = head.status === 0 ? head.stdout.trim() : null
  const gate = await (env.gateResultOf ?? gateResultOf)(env, exit, headAfter)
  try {
    const file = factsFileOf(exit.logFile)
    const facts = JSON.parse(readFileSync(file, "utf8"))
    writeFileSync(file, `${JSON.stringify({ ...facts, exitCode: result.exitCode ?? null, killReason: result.killReason ?? null, headAfter, ...(gate === null ? {} : { gate }) })}\n`)
  } catch { /* no facts file means a launch from before the facts files */ }
  return gate
}

/** Closes the pull request that a re-plan replaces, with a marked `replan` comment, and deletes its remote branch. The branch name stays used through the `replan` record. */
const closeStuck = async (env, { repoKey, ticketNumber, number, branch, plan, count }) => {
  await env.github.comment(repoKey, number, marked("replan", `Closed by the driver: the plan on \`${branch}\` used its launches. Re-plan ${count} of ${MAX_REPLANS} chose ${plan}. The answer of the re-plan run is on ${issueLink(env, ticketNumber)}.`))
  await env.github.closePull(repoKey, number)
  dropPullLockGrants(env, repoKey, number)
  try { await env.github.deleteBranch(repoKey, branch) } catch (error) { log(env, `${repoKey}#${number}`, "branch-delete-failed", error.message) }
  await removeWorktrees(env, repoKey, [branch]).catch((error) => log(env, repoKey, "worktree-kept", error.message))
}

/**
 * Closes an open pull request over the size cap, with a marked `replan` comment. Its branch stays: the re-plan run reads it as the source of the split.
 * The `replan` record on the ticket comes first, so a crashed or killed run never leaves a closed pull request with a branch and no record: the plan takes a new branch.
 * A record that fails to land leaves the pull request open.
 */
const closeOverCap = async (env, { repoKey, ticket, number, branch, overCap, part = null }) => {
  const ticketNumber = ticket.number
  const count = sizeReplansSincePark(ticket).length
  const body = marked("replan", JSON.stringify({ plan: SIZE_PLAN, branch, pr: number, part, count, overCap, at: new Date(env.now()).toISOString() }))
  await env.github.comment("tickets", ticketNumber, body)
  ticket.comments.push({ kind: "replan", body, createdAt: new Date(env.now()).toISOString() })
  await env.github.comment(repoKey, number, marked("replan", `Closed by the driver: the pull request is over the size cap (${overCap.join(", ")}). Its branch \`${branch}\` is kept. A re-plan run splits the work into parts under the cap. The answer of the run is on ${issueLink(env, ticketNumber)}.`))
  await env.github.closePull(repoKey, number)
  dropPullLockGrants(env, repoKey, number)
}

/**
 * Applies the answer of a re-plan run. The `replan` record comes first: it names the branch that the plan left and it counts toward
 * `MAX_REPLANS`, so a step that fails later never lets a re-plan run twice for free. Then the pull request closes, then the
 * new part set or the note of the `fresh` plan is posted. A split that is no usable part set counts as `fresh`. The record keeps
 * each part of a split and the note of a `fresh` plan whole, so `resumeReplans` posts what a failed post left out.
 */
const applyReplan = async (env, mem, states, exit, ticket, text) => {
  const { repoKey, stuck } = exit
  const item = `ticket#${ticket.number}`
  if (!stuck || ticket.repoKey === undefined) return log(env, item, "replan-skipped", "the ticket is closed or the launch record names no stuck plan")
  const answer = parseReplanAnswer(text)
  const parts = partsOf(ticket)
  let { plan, note } = answer
  if (plan === "split") {
    const problem = splitProblem(answer.parts, highestTotal(ticket.comments.filter((comment) => comment.kind === null)))
    if (problem !== null) {
      log(env, item, "replan-split-refused", problem)
      plan = "fresh"
      note = `The re-plan run asked for a split that the driver could not read: ${problem}.`
    }
  }
  // The launch of this run is on the ticket already, so it is part of the count.
  const count = Math.max(1, replansSincePark(ticket).length)
  const recordOf = (kept) => ({ plan, branch: stuck.branch, pr: stuck.pr, part: stuck.partNumber, count, at: new Date(env.now()).toISOString(), ...kept })
  // The new set is complete before the record, so the record holds every part that the posts below write.
  let bodies = []
  if (plan === "split") {
    const merged = await mergedHistory(env, mem, ticket, { fresh: true })
    const flying = new Set(openPartNumbers(ticket, parts, states.find((entry) => entry.repositoryKey === repoKey)?.pulls ?? [], runningWorkers(env, mem).workers, stuck.branch))
    bodies = answer.parts.map((body, index) => {
      const kept = parts.find((entry) => entry.number === index + 1 && (partIsDone(ticket, entry, merged) || flying.has(entry.number)))
      return kept === undefined ? body : withTotal(kept.comment.body.trim(), answer.parts.length)
    })
  }
  // GitHub refuses a comment over its limit, and a record that never lands never counts. A split whose record is too long counts as fresh.
  if (plan === "split" && marked("replan", JSON.stringify(recordOf({ parts: bodies }))).length > TICKET_COMMENT_LIMIT) {
    log(env, item, "replan-split-refused", "the part set is too long for one record")
    plan = "fresh"
    note = "The re-plan run asked for a split whose part set is too long to keep on the ticket."
    bodies = []
  }
  note = note.slice(0, ANSWER_KEPT_CHARS)
  const record = recordOf(plan === "split" ? { parts: bodies } : { answer: text.slice(0, ANSWER_KEPT_CHARS), ...(note !== "" ? { note } : {}) })
  log(env, item, `replan ${plan}`, `re-plan ${count} of ${MAX_REPLANS}, after ${stuck.branch}`)
  await env.github.comment("tickets", ticket.number, marked("replan", JSON.stringify(record)))
  // The plan leaves this branch, so a queued push must not bring it back.
  dropPush(env, { repoKey, branch: stuck.branch })
  const open = findPullByBranch(states, stuck.branch)
  if (open !== undefined && !ticket.labels.includes(OWNER) && !open.pull.labels.includes(OWNER)) {
    await closeStuck(env, { repoKey, ticketNumber: ticket.number, number: open.pull.number, branch: stuck.branch, plan, count })
  }
  if (plan === "fresh") {
    if (note !== "") await env.github.comment("tickets", ticket.number, marked("replan-note", note))
    return
  }
  for (const body of bodies) await env.github.comment("tickets", ticket.number, body)
}

/**
 * Posts what the newest `replan` record holds and the ticket lacks, before any plan reads the ticket: the note of a `fresh` plan,
 * or each part of a split. A post can fail after the record, and the launch record is gone by then, so this read is the retry.
 * A part counts as posted when a plain comment announces its number with the new total, or holds its first line (a comment that superseded it).
 */
const resumeReplans = async (env, tickets) => {
  for (const ticket of tickets) {
    const record = replansOf(ticket).findLast((entry) => entry.plan !== SIZE_PLAN)
    if (typeof record?.note === "string" && !ticket.comments.some((entry) => entry.kind === "replan-note" && bodyAfterMarker(entry).trim() === record.note.trim())) {
      log(env, `ticket#${ticket.number}`, "replan note-resumed", `re-plan ${record.count}`)
      const body = marked("replan-note", record.note)
      await env.github.comment("tickets", ticket.number, body)
      ticket.comments.push({ kind: "replan-note", body, createdAt: new Date(env.now()).toISOString() })
    }
    if (!Array.isArray(record?.parts)) continue
    const total = record.parts.length
    for (const body of record.parts) {
      const part = partOf({ body })
      if (part === null) continue
      const first = body.split("\n", 1)[0]
      const posted = ticket.comments.some((entry) => entry.kind === null && ((partOf(entry)?.number === part.number && partOf(entry)?.total === total) || entry.body.includes(first)))
      if (posted) continue
      log(env, `ticket#${ticket.number}`, "replan split-resumed", `Part ${part.number} of ${total}`)
      await env.github.comment("tickets", ticket.number, body)
      ticket.comments.push({ kind: null, body, createdAt: new Date(env.now()).toISOString() })
    }
  }
}

/**
 * Parks a ticket whose plans used their launches and re-plans: the label `parked` on the ticket, and one marked `parked` comment with
 * the reason, each plan with its launches and each pull request that the park closes. Each open pull request of the ticket gets one
 * marked `parked` comment that names its branch, then closes. Every remote branch stays, and a closed pull request gets no label.
 * `runs` are the failed workflow runs of a wait park: the park comment lists them, so the unpark reads them again. It sends no notice.
 */
const parkTicket = async (env, tickets, pulls, { ticket, repoKey, reason, runs = [] }) => {
  if (ticket.labels.includes(PARKED) || env.dryRun) return
  for (const key of ["tickets", ...REPOSITORY_KEYS]) await env.github.ensureLabel(key, PARKED_LABEL)
  const launches = launchesOf(ticket)
  const branches = [...new Set(launches.map((entry) => entry.branch))]
  const plans = branches.map((branch) => `- \`${branch}\`: ${launches.filter((entry) => entry.branch === branch).map((entry) => `${entry.kind} on ${entry.model ?? workerApi.WORKER_MODEL}`).join(", ")}`)
  const replans = replansOf(ticket).map((record) => `- Re-plan ${record.count} after \`${record.branch}\`: ${record.plan}`)
  // A pull request that merged or closed earlier in this tick, comes from a fork or waits on the owner is left open.
  const closing = pulls.filter((pull) => pull.state === "OPEN" && pull.headRef && !pull.crossRepository && !pull.labels.includes(OWNER) && !heldByReport(env, pull, null))
  const closed = closing.map((pull) => `- ${repoKey}#${pull.number}: branch \`${pull.headRef}\``)
  // The label comes first: a step that fails later leaves the ticket skipped, and the `parked` comment never resets the re-plan count without it.
  await env.github.editLabels("tickets", ticket.number, { add: [PARKED] })
  ticket.labels.push(PARKED)
  // Each park writes its own comment: a stop reads the newest park, and a ticket that the review took back parks again.
  const text = `Parked by the driver: ${reason.replace(/\.$/, "")}. The driver starts no launch for it. The harness review re-plans it.\n\nPlans and launches:\n${plans.join("\n")}\n\nRe-plans:\n${replans.join("\n")}\n\nClosed pull requests, with their branches kept:\n${closed.length > 0 ? closed.join("\n") : "- none"}${runs.length > 0 ? `\n\n${WAIT_RUNS_HEADING}\n${runs.map((run) => `- ${run.repoSlug} run ${run.runId}`).join("\n")}` : ""}`
  await env.github.comment("tickets", ticket.number, marked(PARKED, text))
  for (const pull of closing) {
    try {
      await env.github.comment(repoKey, pull.number, marked(PARKED, `Closed by the driver: ${issueLink(env, ticket.number)} is parked. The branch \`${pull.headRef}\` stays. The harness review re-plans the ticket.`))
      await env.github.closePull(repoKey, pull.number)
      pull.state = "CLOSED"
      dropPullLockGrants(env, repoKey, pull.number)
    } catch (error) { log(env, `${repoKey}#${pull.number}`, "park-close-failed", error.message) }
  }
  const today = new Date(env.now()).toISOString().slice(0, 10)
  const count = 1 + tickets.flatMap((entry) => entry.comments ?? []).filter((entry) => entry.kind === PARKED && entry.createdAt.startsWith(today)).length
  log(env, `ticket#${ticket.number}`, "parked", `${reason}; ${count} parked today`)
  // In memory too, so the harness review of this tick sees the park. It comes after the count, which adds this park itself.
  ticket.comments.push({ kind: PARKED, body: marked(PARKED, text), createdAt: new Date(env.now()).toISOString() })
}

/**
 * Parks a pull request that no open ticket tracks, or that a stop of the pull request holds: one marked `parked` comment with the
 * reason, then the label `parked`. It sends no notice. The comment names its reason, so a label write
 * that fails never makes the next tick write the same comment twice.
 */
const parkPull = async (env, { repoKey, pull, reason }) => {
  if (pull.labels.includes(PARKED) || env.dryRun) return
  await env.github.ensureLabel(repoKey, PARKED_LABEL)
  const text = `Parked by the driver: ${reason.replace(/\.$/, "")}. The driver starts no launch for it. The harness review re-plans it.`
  if (!pull.comments.some((entry) => entry.kind === PARKED && bodyAfterMarker(entry) === text)) {
    await env.github.comment(repoKey, pull.number, marked(PARKED, text))
    pull.comments.push({ kind: PARKED, body: marked(PARKED, text), createdAt: new Date(env.now()).toISOString() })
  }
  await env.github.editLabels(repoKey, pull.number, { add: [PARKED] })
  pull.labels.push(PARKED)
  log(env, `${repoKey}#${pull.number}`, "parked", reason)
}

/** The park reason of a ticket that waits on the reviewer: its cause ends when Pullfrog starts a review again. */
const REVIEWER_PARK = /^Parked by the driver: Pullfrog gave no review after two requests\b/
const WAIT_RUNS_HEADING = "Failed wait runs:"
const WAIT_RUN_LINE = /^- (\S+) run (\d+)$/gm
/** The park reason of a pull request whose red test check crashed at one head: its cause ends when the head changes. */
const RED_CHECK_PARK = /^Parked by the driver: The red test check of pull request \d+ at (\w+) crashed\b/
/** The newest park comment of a ticket or a pull request, or undefined when it has none. */
const newestPark = (item) => item.comments.filter((entry) => entry.kind === PARKED).sort((left, right) => left.createdAt.localeCompare(right.createdAt)).at(-1)

/** True when each failed run that a wait park lists now ends with the conclusion success, as `gh run view --json status,conclusion` reads it. */
const waitRunsGreen = async (env, text) => {
  const listed = text.split(WAIT_RUNS_HEADING)[1]
  const runs = listed === undefined ? [] : [...listed.matchAll(WAIT_RUN_LINE)].map(([, slug, id]) => ({ slug, id }))
  if (runs.length === 0) return false
  for (const { slug, id } of runs) {
    const read = JSON.parse(await readOnce(env, `wait-run-green ${slug} ${id}`, () => env.gh(["run", "view", id, "--repo", slug, "--json", "status,conclusion"])))
    if (read.status !== "completed" || read.conclusion !== "success") return false
  }
  return true
}

/**
 * Unparks by cause: removes `parked` from a ticket when the cause in its newest park comment no longer holds, and logs one line.
 * - The reviewer cause ends when a Pullfrog start comment or review follows a request that came after the park. `parkTicket` closed the
 *   pull requests that its comment lists and labelled none, so the first tick reopens each of them and keeps the ticket parked: admission then
 *   starts no new build. The next tick finds them open, removes the label and logs one line, and the plan sends one new request on each.
 *   A pull request that cannot reopen, or that stays out of the read after one reopen for this park, does not hold the unpark. The memory
 *   of a reopen names the park, so a later park of the same pull request reopens it again.
 * - The wait cause ends when each failed workflow run that the park comment lists is green: the wait resumes and reads the runs again.
 * - The red check cause of a pull request ends when its head is no longer the head that the park comment names. Another park cause of a
 *   pull request names no head, so it never ends this way.
 * A failed read or label write logs the error and leaves the item parked for the next tick.
 */
const unparkEnded = async (env, mem, tickets, states) => {
  if (env.dryRun) return
  const pulls = states.flatMap((state) => state.pulls)
  for (const ticket of tickets.filter((entry) => entry.labels.includes(PARKED))) {
    const park = newestPark(ticket)
    if (park === undefined) continue
    const reason = bodyAfterMarker(park)
    try {
      const reviewer = REVIEWER_PARK.test(reason) && pullfrogStart(pulls, Date.parse(park.createdAt)).started
      if (!reviewer && !(await waitRunsGreen(env, reason))) continue
      const closed = [...reason.matchAll(/^- (\w+)#(\d+): branch /gm)].map(([, repoKey, number]) => ({ repoKey, number: Number(number), key: `${repoKey}#${number}`, once: `${park.createdAt} ${repoKey}#${number}` }))
      const shut = reviewer ? closed.filter(({ repoKey, number, once }) => !states.some((state) => state.repositoryKey === repoKey && state.pulls.some((pull) => pull.number === number)) && !mem.reopened.has(once)) : []
      let reopened = 0
      for (const { repoKey, number, key, once } of shut) {
        mem.reopened.add(once)
        try { await env.github.reopenPull(repoKey, number); reopened += 1; log(env, key, "reopened", `the park of ticket#${ticket.number} ended`) } catch (error) { log(env, key, "reopen-failed", error.message) }
      }
      if (reopened > 0) continue
      await env.github.editLabels("tickets", ticket.number, { remove: [PARKED] })
      ticket.labels = ticket.labels.filter((label) => label !== PARKED)
      log(env, `ticket#${ticket.number}`, "unparked", reviewer ? "the reviewer ended" : "the failed wait run ended")
    } catch (error) { log(env, `ticket#${ticket.number}`, "unpark-failed", error.message) }
  }
  for (const state of states) {
    for (const pull of state.pulls.filter((entry) => entry.labels.includes(PARKED))) {
      const park = newestPark(pull)
      const parkedHead = park === undefined ? undefined : RED_CHECK_PARK.exec(bodyAfterMarker(park))?.[1]
      if (parkedHead === undefined || pull.headSha === parkedHead) continue
      try {
        await env.github.editLabels(state.repositoryKey, pull.number, { remove: [PARKED] })
        pull.labels = pull.labels.filter((label) => label !== PARKED)
        log(env, `${state.repositoryKey}#${pull.number}`, "unparked", "the parked head ended")
      } catch (error) { log(env, `${state.repositoryKey}#${pull.number}`, "unpark-failed", error.message) }
    }
  }
}

/**
 * Writes a judge decision the way an owner answer is written: a line under `## Owner decisions`, the `orbit-decision` note and the
 * `owner-answer` comment. It removes `needs:owner` from the ticket and the pull request, so the ticket goes on.
 */
const recordJudgeDecision = async (env, { ticket, pull = null, repoKey = ticket.repoKey, verdict, stamp }) => {
  const owner = env.config.tickets.projectOwner
  const line = judgeDecisionLine(verdict, stamp.slice(0, 10))
  const updated = withOwnerDecision(ticket.body ?? "", line)
  await env.github.updateBody(ticket.number, updated)
  ticket.body = updated
  const decisionNote = `${DECISION_NOTE_MARKER}\n${judgeDecisionNote(verdict)}`
  await env.github.comment("tickets", ticket.number, decisionNote)
  ticket.comments.push({ kind: null, author: owner, body: decisionNote, createdAt: stamp })
  const answerComment = marked("owner-answer", line.replace(/^- /, ""))
  await env.github.comment("tickets", ticket.number, answerComment)
  ticket.comments.push({ kind: "owner-answer", author: owner, body: answerComment, createdAt: stamp })
  if (ticket.labels.includes(OWNER)) {
    await env.github.editLabels("tickets", ticket.number, { remove: [OWNER] })
    ticket.labels = ticket.labels.filter((label) => label !== OWNER)
  }
  if (pull?.labels.includes(OWNER)) {
    await env.github.editLabels(repoKey, pull.number, { remove: [OWNER] })
    pull.labels = pull.labels.filter((label) => label !== OWNER)
  }
  log(env, `ticket#${ticket.number}`, `judge-${verdict.disposition}`, `${oneLine(verdict.answer)} (${oneLine(verdict.source)})`)
}

/**
 * Settles a `NEEDS_DECISION` question about the size cap without the owner and without a judge run: the answer is always the split of
 * `SIZE_LINE`. The question is kept as a `needs-owner` comment that the decision answers at once, so the ticket never waits.
 */
const settleSizeCapQuestion = async (env, { ticket, branch, question }) => {
  if (env.dryRun) return
  const reason = `${branch}: NEEDS_DECISION: ${question}`
  const asked = new Date(env.now()).toISOString()
  const body = marked("needs-owner", `${reason}\n${reportKeyLine(`ticket#${ticket.number} ${reason}`)}`)
  await env.github.comment("tickets", ticket.number, body)
  ticket.comments.push({ kind: "needs-owner", body, createdAt: asked })
  await recordJudgeDecision(env, { ticket, verdict: SIZE_CAP_DECISION, stamp: new Date(Date.parse(asked) + 1).toISOString() })
}

/**
 * Writes the ticket body that a class step left in `TICKET_FILE` of its git directory, with the owner's gh login of the driver.
 * The write passes the checks of `update-ticket.mjs body`: it adds no ticket check problem and no owner step outside the list.
 * A run that did not end clean, an unchanged file and a body that is no longer the one that filled the file write nothing. The file goes in each case.
 */
const applyTicketFile = async (env, ticket, { worktree, ticketBody }, result, states = []) => {
  const dir = await env.git(worktree, ["rev-parse", "--absolute-git-dir"])
  const file = dir.status === 0 ? join(dir.stdout.trim(), TICKET_FILE) : null
  if (file === null || !existsSync(file)) return
  const text = readFileSync(file, "utf8").trim()
  rmSync(file, { force: true })
  const item = `ticket#${ticket.number}`
  const clean = (result.exitCode ?? 0) === 0 && ![result.killReason, result.result.error].some(Boolean)
  if (!clean || text === "" || text === ticketBody || env.dryRun) return
  const after = { ...ticket, body: text }
  const checkOptions = { grants: openLockGrants(env, states) }
  const known = new Set(githubApi.checkTicket(ticket, await env.github.readBoardFor(ticket), checkOptions))
  const added = githubApi.checkTicket(after, await env.github.readBoardFor(after), checkOptions).filter((problem) => !known.has(problem))
  const outside = typeof env.ownerStepProblems === "function" ? await env.ownerStepProblems(addedLines(ticket.body, text)) : []
  if (added.length + outside.length > 0) return log(env, item, "ticket-body-refused", oneLine([...added, ...outside].join(" ")))
  // A conditional write, as HTTP If-Match (RFC 9110, 13.1.1). The read is the last step, because the owner step judge above takes time.
  const live = await env.github.readTicket(ticket.number)
  if (live.body.trim() !== ticketBody) return log(env, item, "ticket-body-refused", "the body changed after the driver filled the file")
  await env.github.updateBody(ticket.number, text)
  ticket.body = text
  log(env, item, "ticket-body", "the driver wrote the body of the class step")
}

/**
 * The refusal of a `DONE: <url>` answer, as `{ reason, owner }`, or null when it closes the ticket. The answer counts only for a clean build run
 * that leaves no commit that main lacks, no queued push and no open pull request, on a ticket with no other open part and no label that holds it for the owner. It then meets the bars
 * of every other close: the Bug permanent fix rule (the failure goes to the owner), no real `Measure:` line and no newer ticket change.
 */
const doneRefusal = async (env, mem, tickets, states, exit, measureHeld) => {
  const { kind, repoKey, branch, partNumber, worktree, result } = exit
  if (kind !== "build" && kind !== "build part") return { reason: `a ${kind} run` }
  if ((result.exitCode ?? 0) !== 0 || result.killReason) return { reason: "the run did not exit 0" }
  const ticket = tickets.find((entry) => entry.number === exit.ticketNumber)
  if (ticket === undefined) return { reason: "the ticket is not open" }
  if (env.dryRun) return { reason: "a dry run" }
  const held = [OWNER, OWNER_WORK].find((label) => ticket.labels.includes(label))
  if (held !== undefined) return { reason: `the ticket carries ${held}` }
  // The close deletes the branch, so every commit that main lacks counts, also one of an earlier launch, and so does a queued push of the branch.
  const commits = await env.git(worktree, ["log", "--format=%H", `origin/${PROTECTED_BRANCH}..HEAD`])
  if (commits.status !== 0) return { reason: "the commits of the branch are unreadable" }
  if (commits.stdout.trim() !== "") return { reason: "the branch has a commit that main lacks" }
  if (readPushes(env).some((entry) => samePush(entry, { repoKey, branch }))) return { reason: "the branch has a queued push" }
  if (findPullByBranch(states, branch) !== undefined || await openPullNumber(env, repoKey, branch) !== null) return { reason: "a pull request is open on the branch" }
  const history = await mergedHistory(env, mem, ticket, { fresh: true })
  const open = partsOf(ticket).filter((entry) => entry.number !== partNumber && !partIsDone(ticket, entry, history))
  const tracked = states.some((state) => state.pulls.some((pull) => !pull.crossRepository && pull.tracks === ticket.number))
  const working = runningWorkers(env, mem).workers.some(({ record }) => record.ticketNumber === ticket.number && record.branch !== branch)
  if (open.length > 0 || tracked || working) return { reason: "the ticket has an open part" }
  if (!measureHeld) return { reason: "the ticket has a real Measure line and a worker's word is no measured number" }
  // The close ends the ticket as a `Remaining: none` merge would, so the permanent fix rule of the merge bar holds here too.
  const ending = { number: 0, body: "Remaining: none" }
  const fix = await permanentFixOfTicket(env, ticket.repoKey, ending, ticket)
  const failures = fixFailures(ending, fix)
  if (failures.length > 0) return { reason: `the permanent fix rule fails on ${failures.join(", ")}`, owner: fixReason(`ticket#${ticket.number}`, failures, fix, "close on a DONE answer") }
  if (finishedChangeOf(ticket, history) !== null) return { reason: "a newer ticket change is not in a merged pull request" }
  return null
}

/** Closes the ticket that a clean build run proved done: one `done` comment with the evidence and the branch, the close, and the worktree. Returns true when it closed. */
const closeDoneTicket = async (env, mem, tickets, states, exit) => {
  const { repoKey, branch, result } = exit
  const item = `ticket#${exit.ticketNumber}`
  const ticket = tickets.find((entry) => entry.number === exit.ticketNumber)
  // A worker's `DONE:` answer is no close evidence, so only a ticket with no real Measure holds the bar.
  const refusal = await doneRefusal(env, mem, tickets, states, exit, ticket !== undefined && holdsMeasureBar(ticket))
  if (refusal !== null) {
    log(env, item, "done-refused", refusal.reason)
    if (refusal.owner === undefined) return false
    await needsOwner(env, mem, { ticket, reason: refusal.owner })
    return true
  }
  log(env, item, "close", `the build run on ${branch} found the work done: ${result.result.done}`)
  await env.github.comment("tickets", ticket.number, marked("done", `Done, found by the build run on \`${branch}\`: ${result.result.done}`))
  await env.github.closeTicket(ticket.number)
  await say(env, { key: `ticket#${ticket.number} finished`, lines: [`✅ O Orbit terminou: ${cut(ticket.title, TITLE_LIMIT)}`, "O trabalho já estava pronto."], link: issueLink(env, ticket.number) })
  mem.merged.delete(ticket.number)
  await removeWorktrees(env, repoKey, [branch])
  return true
}

/** What a worker's exit leaves to do: records, a pause, a question, or a findings comment. */
const reapExit = async (env, mem, tickets, states, exit) => {
  const { kind, repoKey, branch, partNumber, prNumber, headBefore, worktree, logFile, account, startedAt, result } = exit
  const exitRunner = runnerOfRecord(exit)
  const textOf = exitRunner === "gemini" ? geminiResultText : resultText
  // The ticket as this read holds it, so a label that the owner wrote is seen. A ticket that is closed by now keeps a bare stand-in.
  const ticket = tickets.find((entry) => entry.number === exit.ticketNumber) ?? { number: exit.ticketNumber, title: "", body: "", labels: [], comments: [], blockedBy: [] }
  const item = `ticket#${ticket.number}`
  const owner = nameOfKey(mem, account, exit.row ?? null)
  const newerReading = owner !== null && stateOf(mem, owner).reading?.account === account && stateOf(mem, owner).reading.at > startedAt
  if (result.utilization !== null && account !== null && owner !== null && !newerReading) setReading(env, mem, { utilization: result.utilization, resetsAt: result.resetsAt, at: startedAt, account }, owner)
  log(env, item, "worker-exit", `${kind}, exit ${result.exitCode}${result.killReason ? `, killed: ${result.killReason}` : ""}`)
  const gate = await recordExit(env, exit, result)
  const found = findPullByBranch(states, branch)
  // A run applied its change when it ended clean with a green gate. A run with no commit left to push applied it now.
  const { error, needsDecision, usageLimitReached, authenticationFailed, refusedStart } = result.result
  const applies = (result.exitCode ?? 0) === 0 && gate === "gate green" && ![result.killReason, error, needsDecision, usageLimitReached, authenticationFailed, refusedStart].some(Boolean) ? exit.applies ?? null : null
  // Before every early return below, so a usage limit or a question never leaves a commit local.
  const queued = await queueUnpushed(env, exit, prNumber ?? found?.pull.number ?? null, gate, applies)
  if (applies !== null && !readPushes(env).some((entry) => samePush(entry, { repoKey, branch }))) {
    await recordApplied(env, ticket, { branch, prNumber, through: applies })
    // An apply run on main that left no commit has no pull request, so nothing else removes its worktree.
    if (kind === "apply-comment" && prNumber === null && found === undefined) await removeWorktrees(env, repoKey, [branch])
  }
  const tail = tailOf(logFile)
  // A refused start did no work: it counts toward no launch cap, its text is no answer of the run, and its row waits.
  if (result.result.refusedStart) return stopAndRefund(env, mem, ticket, exit, result)
  if (result.result.usageLimitReached || result.result.authenticationFailed) {
    const message = result.result.error ?? "the worker stopped"
    // With a second account the stopped account waits and the order starts again on the other one. A lone account pauses the driver.
    if (account !== null && (knownAccounts(mem).length > 1 || owner === null)) return stopAndRefund(env, mem, ticket, exit, result)
    return pauseDriver(env, mem, tickets, { source: result.result.usageLimitReached ? "A worker" : "A worker sign-in", message, reset: workerApi.usageLimitIn(message)?.reset ?? null, account: account ?? undefined })
  }
  // Before the session record, so the class step edit of the body is older than its session.
  if (tickets.some((entry) => entry.number === ticket.number)) await applyTicketFile(env, ticket, exit, result, states).catch((error) => log(env, item, "error", `the ticket body is not written: ${error.message}`))
  // A Gemini order starts cold, so its session is no resume point.
  if (kind !== "find" && result.sessionId && exitRunner === "claude") await recordSession(env, ticket, exit, result.sessionId).catch((error) => log(env, item, "error", `the session is not recorded: ${error.message}`))
  if (result.result.needsDecision && isSizeCapQuestion(result.result.needsDecision)) return settleSizeCapQuestion(env, { ticket, branch, question: result.result.needsDecision })
  if (result.result.needsDecision) return needsOwner(env, mem, { ticket, reason: `${branch}: NEEDS_DECISION: ${result.result.needsDecision}` })
  if (result.result.done && await closeDoneTicket(env, mem, tickets, states, exit)) return
  if (kind === "replan") {
    await applyReplan(env, mem, states, exit, ticket, textOf(tail))
    return removeWorktrees(env, repoKey, [branch])
  }
  if (kind === "find") {
    const text = textOf(tail)
    if (exit.wait) {
      if (text !== "" && result.result.error === null) await applyWaitFind(env, mem, tickets, states, exit, ticket, text)
      return removeWorktrees(env, repoKey, [branch])
    }
    // A result that failed (an API error) is not a findings report: the part stays pending for its next launch.
    if (text !== "" && result.result.error === null) await env.github.comment("tickets", ticket.number, marked("findings", `Findings, part ${partNumber}\n\n${text}`))
    return removeWorktrees(env, repoKey, [branch])
  }
  // The push step writes the record comments of a queued branch, after its push.
  if (queued) return
  const shas = (await gitText(env, worktree, ["log", "--format=%H", `${headBefore}..HEAD`])).split("\n").filter(Boolean).reverse()
  const number = prNumber ?? found?.pull.number ?? await openPullNumber(env, repoKey, branch)
  if (shas.length > 0 && number !== null && result.sessionId) await recordCommits(env, repoKey, number, result.sessionId, shas)
}

/**
 * The reason a worktree cannot go: it holds a repository or a linked worktree in an ignored directory. `git worktree remove`
 * deletes an ignored path with all it holds, and neither status check shows a change inside it. Null when the tree holds none.
 * `registered` holds the path of each registered worktree of each driven repository, or null when a registry was unreadable.
 * A registered worktree under the tree needs no walk. Then the fast walk skips `node_modules`. No sweep and no removal reads
 * `node_modules`: the full walk, which finds a hand-made clone there, runs in the detached process of `env.emptyTrash`, on the
 * trash entry and before its deletion, and that process keeps an entry that holds a repository.
 */
const nestedRepositories = (env, path, registered) => {
  if (registered === null) return { reason: "the registered worktrees are unreadable", nested: [] }
  let nested = registered.filter((other) => resolve(other).startsWith(`${resolve(path)}${sep}`))
  if (nested.length === 0) {
    const found = env.findRepositories(path, { skipDependencies: true })
    if (found === null) return { reason: "the repositories inside it are unreadable", nested: [] }
    nested = found.filter((directory) => resolve(directory) !== resolve(path))
  }
  return { reason: nested.length > 0 ? `it holds a repository or worktree: ${nested.join(", ")}` : null, nested }
}

const nestedRepositoryReason = (env, path, registered) => nestedRepositories(env, path, registered).reason

/** The path of each registered worktree of each driven repository. Throws when one registry is unreadable. */
const registeredWorktrees = async (env) => (await Promise.all(REPOSITORY_KEYS.map(async (key) => parseWorktreeList(await gitText(env, env.config.repos[key], ["worktree", "list", "--porcelain"]))))).flat().map((entry) => entry.path)

/** The trash of the removed worktrees: beside them, so on their volume, and inside no worktree. */
const trashOf = (env) => join(dirname(env.config.repos.ui), "orbit-worktrees", ".trash")

/**
 * Moves a worktree to the trash and prunes its registry entry. Resolves why the tree stays, or null. The clean check runs
 * immediately before the move. A later `env.emptyTrash` walks the entry and deletes the files, so no tick waits for either.
 * `heldBy` runs after the clean check with no await before the move, and a reason from it keeps the tree.
 */
const trashWorktree = async (env, repoPath, path, heldBy = () => null) => {
  const status = await env.git(path, CLEAN_STATUS_ARGUMENTS)
  if (status.status !== 0) return status.stderr.trim()
  if (status.stdout.trim() !== "") return "the tree has a change"
  try {
    const held = heldBy()
    if (held !== null) return held
    env.moveToTrash(trashOf(env), path)
  } catch (error) { return error.message }
  const pruned = await env.git(repoPath, ["worktree", "prune"])
  return pruned.status === 0 ? null : pruned.stderr.trim()
}

const removeWorktrees = async (env, repoKey, branches) => {
  const repoPath = env.config.repos[repoKey]
  const listed = parseWorktreeList(await gitText(env, repoPath, ["worktree", "list", "--porcelain"]))
  for (const branch of branches) {
    const entry = listed.find((candidate) => candidate.branch === branch)
    if (entry) {
      if (entry.locked) { log(env, repoKey, "worktree-kept", `${entry.path}: it is locked`); continue }
      // A removal takes the directory from under a shell or a session whose cwd is in it.
      let holders, registered
      try { holders = env.worker.directoryHolders(env.worker.processDirectories(), entry.path); registered = await registeredWorktrees(env) } catch (error) { log(env, repoKey, "worktree-kept", `${entry.path}: unreadable: ${error.message}`); continue }
      if (holders.length > 0) { log(env, repoKey, "worktree-kept", `${entry.path}: a process holds it: pid ${holders.join(", ")}`); continue }
      const nested = nestedRepositoryReason(env, entry.path, registered)
      if (nested !== null) { log(env, repoKey, "worktree-kept", `${entry.path}: ${nested}`); continue }
      const kept = await trashWorktree(env, repoPath, entry.path)
      if (kept !== null) { log(env, repoKey, "worktree-kept", `${entry.path}: ${kept}`); continue }
    }
    await deleteLocalBranch(env, repoKey, branch)
  }
}

const UNPUSHED = "a commit is unpushed"
const SWEEP_LATE = "the sweep is past its budget"

/** Why a process keeps the worktree, or null. With null `processes`, the occupant check reads the process table itself. */
const occupiedReason = (env, path, processes, directories) => {
  const occupants = [...new Set([...env.worker.worktreeOccupants(path, { stateDirectory: env.stateDir, processes }), ...env.worker.directoryHolders(directories, path)])].sort((left, right) => left - right)
  return occupants.length > 0 ? `a process holds it: pid ${occupants.join(", ")}` : null
}

/**
 * The reason a worktree stays, or null when it is finished: its branch has a merged pull request and no open one, the tree has no
 * change (an untracked file counts), no commit is unpushed, no process holds it (by its command line, a pid file or its cwd), and it holds no other repository or worktree. The cheap local reads come before the one GitHub read. The walk of the tree comes last.
 * `openHeads` holds the head branches of the pull requests that the state read of this tick found open and the tick did not merge, or null
 * when the tick could not read the repository. A branch in it has its answer with no GitHub read.
 * `pullsOf` answers the pull requests of the branch from the one read of the repository that the sweep shares.
 * `sweep` holds the `cache` of the reasons that cost a GitHub read or a walk, and the `signal` of what this tick read for the branch.
 * No walk starts when `sweep.late()`: the answer is then `SWEEP_LATE`.
 * An unchanged branch, head and signal keep the cached reason with no GitHub read and no walk. A reason that names nested paths
 * holds only while each path exists, and a commit that was unpushed holds only while no remote branch has it.
 */
const worktreeStayReason = async (env, repoKey, entry, reads, registered, openHeads, pullsOf, sweep) => {
  const occupied = occupiedReason(env, entry.path, reads.processes(), reads.directories())
  if (occupied !== null) return occupied
  if ((await gitText(env, entry.path, CLEAN_STATUS_ARGUMENTS)) !== "") return "the tree has a change"
  if (hiddenChangesOf(await gitText(env, entry.path, HIDDEN_CHANGE_ARGUMENTS)).length > 0) return "the tree has a change that git status hides"
  if (openHeads?.has(entry.branch)) return "a pull request is open on the branch"
  const head = await gitText(env, entry.path, ["rev-parse", "HEAD"])
  const pushed = async () => (await gitText(env, entry.path, ["branch", "--remotes", "--contains", head])) !== ""
  const key = sweep.signal === null ? null : `${repoKey} ${entry.branch} ${head} ${sweep.signal}`
  const cached = sweep.cache.get(entry.path)
  if (key !== null && cached?.key === key && (cached.reason === UNPUSHED ? !(await pushed()) : cached.nested.every((path) => (registered?.includes(path) ? env.exists(path) : env.exists(join(path, ".git")))))) return cached.reason
  const keep = (reason, nested = []) => { if (key !== null) sweep.cache.set(entry.path, { key, reason, nested }); return reason }
  const pulls = await pullsOf(entry.branch)
  if (pulls.some((candidate) => candidate.state === "OPEN")) return "a pull request is open on the branch"
  const merged = pulls.filter((candidate) => candidate.state === "MERGED")
  if (merged.length === 0) return keep("no pull request of the branch is merged")
  // The merged head is on GitHub. Any other head needs a remote branch that holds it.
  if (!merged.some((candidate) => candidate.headRefOid === head) && !(await pushed())) return keep(UNPUSHED)
  if (sweep.late()) return SWEEP_LATE
  const found = nestedRepositories(env, entry.path, registered)
  return found.nested.length > 0 ? keep(found.reason, found.nested) : found.reason
}

/**
 * What this tick read on GitHub for `branch`: its open pull requests with their heads, and the merged pull requests that the
 * tickets read. Null when the tick did not read the repository, and then no reason is cached.
 */
const sweepSignalOf = (mem, state, branch) => {
  if (state === undefined) return null
  const read = state.pulls.filter((pull) => !pull.crossRepository && pull.headRef === branch).map((pull) => `${pull.number}:${pull.state}:${pull.headSha ?? ""}`).join(",")
  const merged = [...mem.merged.values()].flatMap((entry) => entry.history).filter((pull) => pull.headRefName === branch).map((pull) => pull.number).sort((left, right) => left - right).join(",")
  return `${read}|${merged}`
}

/**
 * The pull requests of each branch in `branches` of `repoKey`, newest first, from one GraphQL call. The call holds one aliased
 * `pullRequests(headRefName:)` field for each branch, so the cost does not grow with the worktrees. Returns a Map of branch to nodes.
 */
const sweepPullsOf = async (env, repoKey, branches) => {
  const [owner, name] = env.slugOf(repoKey).split("/")
  const fields = branches.map((branch, index) => `b${index}: pullRequests(headRefName: ${JSON.stringify(branch)}, first: 20, orderBy: {field: CREATED_AT, direction: DESC}) { nodes { number state headRefOid } }`).join(" ")
  const answer = JSON.parse(await env.gh(["api", "graphql", "-f", `query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields} } }`, "-f", `owner=${owner}`, "-f", `name=${name}`]))
  return new Map(branches.map((branch, index) => [branch, answer.data.repository[`b${index}`].nodes]))
}

/**
 * The ms of each phase of a sweep. The time of a phase counts once while its calls overlap. A synchronous read blocks the event
 * loop and the checks run in parallel, so each open asynchronous span subtracts the synchronous ms that ran inside it.
 */
const sweepTimer = (env) => {
  const phases = { lsof: 0, git: 0, gh: 0, find: 0, removal: 0 }
  const open = {}
  let synchronousMs = 0
  const timed = async (phase, task) => {
    const span = (open[phase] ??= { calls: 0 })
    if (span.calls++ === 0) Object.assign(span, { since: env.clock(), synchronousAtStart: synchronousMs })
    try { return await task() } finally {
      if (--span.calls === 0) phases[phase] += env.clock() - span.since - (synchronousMs - span.synchronousAtStart)
    }
  }
  const timedSync = (phase, task) => {
    const since = env.clock()
    try { return task() } finally {
      const ms = env.clock() - since
      phases[phase] += ms
      synchronousMs += ms
    }
  }
  return { phases, timed, timedSync }
}

/**
 * Removes each finished worktree of the ui, api and landing repositories, except the primary checkout and the driver's own worktree.
 * A removal moves a clean tree to the trash, and the sweep ends with the start of its deletion, which it does not wait for.
 * That process also runs the full walk of each entry, which reads `node_modules`, and keeps an entry that holds a repository.
 * A worktree that stays is logged once for each reason.
 * The checks of up to `SWEEP_PARALLEL` worktrees run at once, and the removals run one after the other in list order.
 * The checks share one `ps` read and one `lsof` read. Each removal reads both again, so a process that started later keeps its tree.
 * After the first worktree, no check, walk or removal starts past `SWEEP_BUDGET_MS`. `mem.sweepCursor` holds the worktrees that this
 * sweep did not reach, and the next sweep starts at the first of them that still exists.
 * The sweep logs its wall-clock seconds and the seconds of each phase: lsof, git, gh, find and removal.
 */
const sweepWorktrees = async (env, mem, states = []) => {
  const gate = createGate(SWEEP_PARALLEL)
  const startedAt = env.clock()
  const { phases, timed, timedSync } = sweepTimer(env)
  const timedEnv = {
    ...env,
    git: (...args) => timed("git", () => env.git(...args)),
    gh: (...args) => timed("gh", () => env.gh(...args)),
    findRepositories: (path, options) => timedSync("find", () => env.findRepositories(path, options)),
    worker: {
      ...env.worker,
      worktreeOccupants: (...args) => timedSync("lsof", () => env.worker.worktreeOccupants(...args)),
      processCommands: () => timedSync("lsof", () => env.worker.processCommands()),
      processDirectories: () => timedSync("lsof", () => env.worker.processDirectories()),
    },
  }
  // One ps read and one lsof read serve every check of the sweep, and a sweep with no candidate reads none.
  let processes = null
  let directories = null
  const reads = {
    processes: () => (processes ??= timedEnv.worker.processCommands()),
    directories: () => (directories ??= timedEnv.worker.processDirectories()),
  }
  // Every registry is read first: a worktree that holds a registered worktree of any repository stays. One unreadable registry keeps every tree.
  const lists = new Map()
  let registered = []
  for (const repoKey of REPOSITORY_KEYS) {
    try { lists.set(repoKey, parseWorktreeList(await gitText(timedEnv, env.config.repos[repoKey], ["worktree", "list", "--porcelain"]))) } catch (error) { registered = null; log(env, repoKey, "worktree-sweep-error", error.message) }
  }
  if (registered !== null) registered = [...lists.values()].flat().map((entry) => entry.path)
  const candidates = []
  for (const repoKey of REPOSITORY_KEYS) {
    const repoPath = env.config.repos[repoKey]
    const listed = lists.get(repoKey)
    if (listed === undefined) continue
    const state = states.find((entry) => entry.repositoryKey === repoKey)
    const openHeads = state === undefined ? null : new Set(state.pulls.filter((pull) => pull.state === "OPEN").map((pull) => pull.headRef))
    const entries = listed.slice(1).filter((entry) => !(entry.branch === null || entry.locked || entry.prunable || resolve(entry.path) === resolve(env.driverWorktree ?? "")))
    // The first check that needs GitHub starts the one read of the repository. Every check shares its promise, and a failed read stays failed for the sweep: no check repeats it.
    const branches = entries.filter((entry) => !openHeads?.has(entry.branch)).map((entry) => entry.branch)
    let read = null
    const pullsOf = async (branch) => (await (read ??= sweepPullsOf(timedEnv, repoKey, branches))).get(branch)
    // An open pull request ends the cached reason of its branch, also for a worktree that this sweep does not reach.
    for (const entry of entries) if (openHeads?.has(entry.branch)) mem.sweepCache.delete(entry.path)
    candidates.push(...entries.map((entry) => ({ repoKey, repoPath, entry, state, openHeads, pullsOf })))
  }
  const paths = candidates.map(({ entry }) => entry.path)
  const first = Math.max(0, paths.indexOf(mem.sweepCursor.find((path) => paths.includes(path))))
  const ordered = [...candidates.slice(first), ...candidates.slice(0, first)]
  // The first worktree of a sweep always runs to its end, so each sweep moves on.
  const late = (index) => index > 0 && env.clock() - startedAt >= SWEEP_BUDGET_MS
  const checks = ordered.map(({ repoKey, entry, state, openHeads, pullsOf }, index) => gate(async () => {
    if (late(index)) return SWEEP_LATE
    const sweep = { cache: mem.sweepCache, signal: sweepSignalOf(mem, state, entry.branch), late: () => late(index) }
    return worktreeStayReason(timedEnv, repoKey, entry, reads, registered, openHeads, pullsOf, sweep).catch((error) => `unreadable: ${error.message}`)
  }))
  let stoppedAt = null
  for (const [index, { repoKey, repoPath, entry }] of ordered.entries()) {
    const reason = await checks[index]
    // A finished tree whose removal would start late waits too: the next sweep checks it again before it goes.
    if (reason === SWEEP_LATE || (reason === null && late(index))) { stoppedAt = index; break }
    if (reason !== null) {
      if (mem.keptWorktrees.get(entry.path) !== reason) { mem.keptWorktrees.set(entry.path, reason); log(env, repoKey, "worktree-stays", `${entry.path}: ${reason}`) }
      continue
    }
    const kept = await timed("removal", () => trashWorktree(env, repoPath, entry.path, () => occupiedReason(timedEnv, entry.path, null, timedEnv.worker.processDirectories())))
    if (kept !== null) {
      const failure = `removal refused: ${kept}`
      if (mem.keptWorktrees.get(entry.path) !== failure) { mem.keptWorktrees.set(entry.path, failure); log(env, repoKey, "worktree-stays", `${entry.path}: ${failure}`) }
      continue
    }
    mem.keptWorktrees.delete(entry.path)
    mem.sweepCache.delete(entry.path)
    await timed("removal", () => deleteLocalBranch(env, repoKey, entry.branch))
    log(env, repoKey, "worktree-removed", `${entry.path}, branch ${entry.branch}`)
  }
  // A check that started before the stop ends before the sweep returns.
  await Promise.all(checks)
  mem.sweepCursor = stoppedAt === null ? [] : ordered.slice(stoppedAt).map(({ entry }) => entry.path)
  for (const path of mem.keptWorktrees.keys()) if (!paths.includes(path)) mem.keptWorktrees.delete(path)
  if (registered !== null) for (const path of mem.sweepCache.keys()) if (!paths.includes(path)) mem.sweepCache.delete(path)
  const seconds = (ms) => `${Math.round(ms / 1000)}s`
  const stop = stoppedAt === null ? [] : [`stopped after ${stoppedAt} of ${ordered.length} worktrees`]
  log(env, "worktrees", "sweep", [`total ${seconds(env.clock() - startedAt)}`, ...Object.entries(phases).map(([phase, ms]) => `${phase} ${seconds(ms)}`), ...stop].join(", "))
  // Each sweep also starts again the walk and deletion of what an earlier one left, and logs each entry that the process kept.
  env.emptyTrash(trashOf(env), { onKept: (path, reason) => log(env, "worktrees", "trash-kept", `${path}: ${reason}`) })
}

const MERGED_FIELDS = "number,body,mergedAt,headRefName,mergeCommit"

/** The recent merged pull requests of a repository from a plain list, read once for each repository in a tick. */
const recentMerged = (env, repoKey) => readOnce(env, `merged ${repoKey}`, async () => JSON.parse(await env.gh(["pr", "list", "--repo", env.slugOf(repoKey), "--state", "merged", "--json", MERGED_FIELDS, "--limit", "100"])))

/**
 * The merged pull requests that track a ticket, oldest merge first. GitHub search does not index every pull request, so the
 * recent plain list joins the search result. The search lists by relevance, so the order is sorted here.
 */
const mergedFor = async (env, ticket) => {
  const { search, tracks } = trackedSearch(env.config.tickets, ticket.number)
  const found = env.gh(["pr", "list", "--repo", env.slugOf(ticket.repoKey), "--state", "merged", "--search", search, "--json", MERGED_FIELDS, "--limit", "50"])
  const [listed, recent] = await Promise.all([found.then(JSON.parse), recentMerged(env, ticket.repoKey)])
  const pulls = new Map([...recent, ...listed].map((pull) => [pull.number, pull]))
  return [...pulls.values()].filter((pull) => tracks(pull.body)).sort((left, right) => Date.parse(left.mergedAt) - Date.parse(right.mergedAt) || left.number - right.number)
}

/**
 * The merged pull requests of a ticket, from a cache that a read renews each 10 minutes. The search API allows 30 reads a
 * minute, so a plain read spends at most 10 a tick and answers from an older read or an empty list after that. Only the
 * close pass takes a plain read, and it closes nothing before a fresh read confirms it. Admission takes a fresh read
 * for the ticket it is about to build, and builds nothing from a history that this tick did not read.
 */
const mergedHistory = async (env, mem, ticket, { fresh = false } = {}) => {
  const cached = mem.merged.get(ticket.number)
  if (cached && !fresh && env.now() - cached.at < MERGED_TTL_MS) return cached.history
  if (!fresh && mem.mergedReadsLeft <= 0) return cached?.history ?? []
  if (!fresh) mem.mergedReadsLeft -= 1
  const history = await mergedFor(env, ticket)
  mem.merged.set(ticket.number, { at: env.now(), history })
  mem.mergedReadThisTick.add(ticket.number)
  return history
}

/** `runs-last:board` waits for every other ticket, `runs-last:repo` for every other ticket of its repository. A later rank is never a reason for an earlier one to wait. */
const runsLastRank = (ticket) => (ticket.labels.includes("runs-last:board") ? 2 : ticket.labels.includes("runs-last:repo") ? 1 : 0)

/** The number of open tickets that a `runs-last` ticket waits for, or 0 for a ticket with no such label. */
const runsLastOpen = (tickets, ticket) => {
  const rank = runsLastRank(ticket)
  if (rank === 0) return 0
  return tickets.filter((other) => other.number !== ticket.number && runsLastRank(other) < rank && (rank === 2 || other.repoKey === ticket.repoKey)).length
}

/** The Remaining line of a merged pull request, or `null` when its body has none. */
const remainingLineOf = (pull) => REMAINING_LINE.exec(pull.body)?.[0].trim() ?? null

/**
 * The text of a Remaining line between its separators, untrimmed. A `;` separates two items, except inside a code span: as in CommonMark, a run of
 * backticks opens a span that the next run of the same length closes, and a run with no closing run is plain text.
 */
const remainingParts = (line) => {
  const text = line.replace(/^Remaining:/, "")
  const items = []
  let start = 0
  for (let index = 0; index < text.length; ) {
    if (text[index] === ";") {
      items.push(text.slice(start, index))
      start = ++index
      continue
    }
    const run = /^`+/.exec(text.slice(index))?.[0]
    if (run === undefined) {
      index += 1
      continue
    }
    const close = new RegExp(`(?<!\`)${run}(?!\`)`).exec(text.slice(index + run.length))
    index += run.length + (close === null ? 0 : close.index + run.length)
  }
  items.push(text.slice(start))
  return items
}

/** The items of a Remaining line, trimmed. A `none` item beside other items adds nothing, so the other items alone come back. */
const remainingItems = (line) => {
  const items = remainingParts(line).map((item) => item.trim()).filter(Boolean)
  const others = items.filter((item) => item !== "none")
  return others.length > 0 ? others : items
}

const waitBranch = (ticket, pullNumber) => `chore/ticket-${ticket.number}-wait-${pullNumber}`
const waitCloseLine = (pullNumber) => `Closed by the driver: #${pullNumber} wait met.`
/** The record that the owner session writes after its `owner-work:` step passed: a `owner-work-done` comment whose first line names the last merged pull request. On a ticket with a real `Measure:` line, the record also holds a `Measured: <value> on <where>` line, as every other close does. */
const ownerWorkPassLine = (pullNumber) => `Owner work passed for #${pullNumber}`
const ownerWorkRecord = (ticket, last) => last === undefined ? undefined : ticket.comments.find((entry) => entry.kind === "owner-work-done" && firstLine(bodyAfterMarker(entry)) === ownerWorkPassLine(last.number) && holdsMeasureBar(ticket, [bodyAfterMarker(entry)]))
const ownerWorkPassed = (ticket, last) => ownerWorkRecord(ticket, last) !== undefined
/** True when the driver wrote the `wait-done` record for the last merged pull request: its `wait:` items are met. */
const waitMetFor = (ticket, last) => last !== undefined && ticket.comments.some((entry) => entry.kind === "wait-done" && firstLine(bodyAfterMarker(entry)) === `Wait met for #${last.number}`)
/** The records of one outcome of the staging proof of the last merged pull request. */
const proofRecords = (ticket, last, outcome) => {
  const { kind, line } = PROOF_RECORDS[outcome]
  return last === undefined ? [] : ticket.comments.filter((entry) => entry.kind === kind && firstLine(bodyAfterMarker(entry)) === line(last.number))
}
/** The open tickets of this tick. The list holds every open ticket, so a number outside it is a closed ticket. */
const openNumbersOf = (tickets) => new Set(tickets.map((entry) => entry.number))
/** A `blocked by #<n>` item is met when no ticket number that it names is open. */
const blockerMet = (item, open) => /^blocked by\s+#\d+/i.test(item) && [...item.matchAll(/#(\d+)/g)].every((match) => !open.has(Number(match[1])))

/**
 * True when every item of the last merged Remaining line is met: an `owner-work:` item whose pass the session recorded, a `proof:` item with a
 * passed proof record, a met `wait:`, or a `blocked by` item of closed tickets. With every part done, the ticket is then finished.
 */
const remainingEnded = (ticket, history, open) => {
  const last = history.at(-1)
  const line = last === undefined ? null : remainingLineOf(last)
  if (line === null) return false
  const items = remainingItems(line)
  const passed = ownerWorkPassed(ticket, last)
  const proved = proofRecords(ticket, last, "passed").length > 0
  const met = (item) => (passed && /^owner-work:/i.test(item)) || (proved && PROOF_ITEM.test(item)) || (/^wait:/i.test(item) && waitMetFor(ticket, last)) || blockerMet(item, open)
  return items.length > 0 && items.every(met) && partsOf(ticket).every((entry) => partIsDone(ticket, entry, history))
}
const waitCloseRecord = (ticket, last) => last === undefined ? undefined : ticket.comments.find((entry) => entry.kind === "close" && firstLine(bodyAfterMarker(entry)) === waitCloseLine(last.number))
const waitClosed = (ticket, last) => waitCloseRecord(ticket, last) !== undefined
/** True when the first `Tracks` mention of a pull request is this ticket, so its merge bar checked this ticket. A joined pull request names it on a later line. */
const tracksFirst = (env, ticket, pull) => tracksOf(pull.body, env.config.tickets.repository, env.config.tickets.formerRepositories) === ticket.number

const waitRepoKey = (env, token) => {
  const lower = token.replace(/^[`"']+|[`"']+$/g, "").toLowerCase()
  if (REPOSITORY_KEYS.includes(lower)) return lower
  const name = lower.split("/").at(-1)
  if (Object.hasOwn(REPOSITORY_NAMES, name)) return REPOSITORY_NAMES[name]
  return REPOSITORY_KEYS.find((key) => {
    const slug = env.slugOf(key).toLowerCase()
    return lower === slug || name === slug.split("/").at(-1)
  }) ?? null
}

const parseWaitItem = (env, item) => {
  const match = WAIT_ITEM.exec(item.trim())
  const repoKey = match ? waitRepoKey(env, match[1]) : null
  return repoKey === null ? null : { repoKey, workflow: match[2].trim(), read: match[3].trim() }
}

/** The workflows of a repository, from one read for each tick: `{ name, path }` of each file in `.github/workflows/`. The page size is the API maximum, so no workflow falls off the first page. */
const workflowListOf = async (env, repoKey) => {
  const raw = await readOnce(env, `workflows ${repoKey}`, () => env.gh(["api", `repos/${env.slugOf(repoKey)}/actions/workflows?per_page=100`]))
  return JSON.parse(raw).workflows.filter((entry) => entry.path.startsWith(".github/workflows/"))
}

const workflowFilesOf = async (env, repoKey) => (await workflowListOf(env, repoKey)).map((entry) => basename(entry.path))

const workflowFileOf = async (env, repoKey, rawSpec) => {
  const spec = rawSpec.replaceAll("`", "").replace(/^["']+|["']+$/g, "").trim()
  const file = WORKFLOW_FILE.exec(spec)?.[1]
  if (file) return file
  const workflows = (await workflowListOf(env, repoKey)).sort((left, right) => right.name.length - left.name.length)
  const lower = spec.toLowerCase()
  const hit = workflows.find((entry) => { const name = entry.name.toLowerCase(); return lower === name || lower.startsWith(`${name} `) })
  return hit ? basename(hit.path) : spec
}

/**
 * The commit that a release run builds. A dispatch run has the commit of `main` at the dispatch as its `headSha`, and builds the `sha` or
 * `source_sha` input, which can be older. The run title ends with ` at <40 character commit>` when the dispatch names a commit. A run with
 * no commit in its title builds its `headSha`.
 */
const TITLE_COMMIT = / at ([a-f0-9]{40})$/
const builtCommitOf = (run) => TITLE_COMMIT.exec(run.displayTitle ?? "")?.[1] ?? run.headSha

const runContainsMerge = async (env, ticket, last, repoKey, run) => {
  const mergeSha = last.mergeCommit.oid
  const built = builtCommitOf(run)
  if (repoKey !== ticket.repoKey || built === mergeSha) return true
  try {
    return await readOnce(env, `compare ${repoKey} ${mergeSha} ${built}`, () => isAncestor(repoKey, mergeSha, built, { run: env.gh, slugOf: env.slugOf }))
  } catch (error) {
    // Without this branch, a 404 for the commit of one run reaches the missing workflow test of the caller and parks the ticket.
    if (/\bHTTP 404\b/.test(error.message)) return false
    throw error
  }
}

const waitRunKey = (runId, attempt) => `${runId}:${attempt}`
const waitPendingLine = (pullNumber, runId) => `Wait pending for #${pullNumber} after run ${runId}`
const WAIT_PENDING_LINE = /^Wait pending for #(\d+) after run (\d+)$/
const WAIT_PENDING_RUNS = /^Runs read: ([0-9: ]+)$/gm

/**
 * The runs that `Pending` answers read for this merge since the newest park, or null. A park after a `Pending` answer resumes the
 * wait, so the next find reads every run again.
 */
const pendingRunsOf = (ticket, last) => {
  const parkedAt = newestOf(ticket.comments, PARKED)
  const seen = new Set()
  let newest = null
  for (const entry of ticket.comments) {
    if (entry.kind !== "wait-pending" || (parkedAt > 0 && Date.parse(entry.createdAt) <= parkedAt)) continue
    const body = bodyAfterMarker(entry)
    const match = WAIT_PENDING_LINE.exec(firstLine(body))
    if (match === null || Number(match[1]) !== last.number) continue
    const id = Number(match[2])
    newest = newest === null ? id : Math.max(newest, id)
    for (const [, runs] of body.matchAll(WAIT_PENDING_RUNS)) for (const token of runs.trim().split(/\s+/)) seen.add(token)
  }
  return newest === null ? null : { newest, seen }
}

const waitVerdict = async (env, mem, ticket, { waits, hasOtherItems, last }) => {
  const parsed = waits.map((item) => parseWaitItem(env, item))
  if (parsed.some((entry) => entry === null)) {
    return { reason: "the wait item names no repository, workflow and check", park: `No workflow run can meet the Remaining line of the last merged pull request: ${remainingLineOf(last)}` }
  }
  const mergedAt = Date.parse(last.mergedAt)
  const pending = pendingRunsOf(ticket, last)
  const isPendingRead = (runId, attempt) => pending !== null && pending.seen.has(waitRunKey(runId, attempt))
  const matched = []
  try {
    for (const entry of parsed) {
      const workflowFile = await workflowFileOf(env, entry.repoKey, entry.workflow)
      const raw = await readOnce(env, `wait-runs ${entry.repoKey} ${workflowFile}`, () => env.gh(["run", "list", "--repo", env.slugOf(entry.repoKey), "--workflow", workflowFile, "--limit", String(WAIT_LIST_LIMIT), "--json", "databaseId,attempt,status,conclusion,headSha,displayTitle,createdAt"]))
      const candidates = JSON.parse(raw)
        .filter((run) => run.status === "completed" && !(Date.parse(run.createdAt) < mergedAt))
        .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt) || right.databaseId - left.databaseId)
      const found = []
      for (const run of candidates) {
        // A run in `pending.seen` already passed `runContainsMerge` in an earlier find, so a held tick repeats no compare call for it.
        if (found.length < WAIT_RUN_LIMIT && (pending?.seen.has(waitRunKey(run.databaseId, run.attempt)) || await runContainsMerge(env, ticket, last, entry.repoKey, run))) found.push(run)
      }
      if (found.length === 0) return { reason: `waiting for ${env.slugOf(entry.repoKey)} ${workflowFile} after #${last.number}` }
      matched.push(...found.map((run) => ({ repoSlug: env.slugOf(entry.repoKey), workflow: workflowFile, runId: run.databaseId, attempt: run.attempt, conclusion: run.conclusion, headSha: builtCommitOf(run), read: entry.read })))
    }
    if (pending !== null && matched.every((entry) => isPendingRead(entry.runId, entry.attempt))) {
      return { reason: `the wait is pending after run ${pending.newest}, and no unread run that contains the merge completed` }
    }
  } catch (error) {
    if (MISSING_WORKFLOW.test(error.message)) {
      return { reason: "the workflow named by the wait item was not found", park: `No workflow run can meet the Remaining line of the last merged pull request (${oneLine(error.message)}): ${remainingLineOf(last)}` }
    }
    if (isRateLimited(error)) noteReadError(mem, error)
    return { reason: `the workflow runs could not be read: ${oneLine(error.message)}` }
  }
  return { order: { kind: "find", repoKey: ticket.repoKey, ticket, branch: waitBranch(ticket, last.number), extra: `Remaining after the merged pull requests: ${remainingLineOf(last)}`, wait: { pullNumber: last.number, mergedAt: last.mergedAt, hasOtherItems, runs: matched } } }
}

/**
 * No later run can meet an unmeetable wait, so no further find starts: each `wait:` item of the merge becomes an `owner-work:` item,
 * and the Remaining stop of the next tick gives the ticket to the owner session. The answer names no item, so every wait item moves.
 */
const moveWaitsToOwnerWork = async (env, mem, ticket, exit, reason) => {
  const last = (await mergedHistory(env, mem, ticket, { fresh: true })).find((pull) => pull.number === exit.wait.pullNumber)
  const line = last === undefined ? null : remainingLineOf(last)
  const waits = line === null ? [] : remainingItems(line).filter((item) => /^wait:/i.test(item)).map((item) => ({ item, reason: oneLine(reason) }))
  if (waits.length === 0) return log(env, `ticket#${ticket.number}`, "wait-skipped", `#${exit.wait.pullNumber} holds no wait item`)
  await rewriteWaitsAsOwnerWork(env, exit.repoKey, last, waits)
  log(env, `ticket#${ticket.number}`, "wait-unmeetable", oneLine(reason))
}

const applyWaitFind = async (env, mem, tickets, states, exit, ticket, text) => {
  const item = `ticket#${ticket.number}`
  if (ticket.repoKey === undefined) return log(env, item, "wait-skipped", "the ticket is closed")
  const answer = parseWaitAnswer(text)
  if (answer.outcome === "unmeetable") return moveWaitsToOwnerWork(env, mem, ticket, exit, answer.reason)
  if (answer.outcome === "failed") {
    const pulls = (states.find((entry) => entry.repositoryKey === exit.repoKey)?.pulls ?? []).filter((entry) => entry.tracks === ticket.number)
    const runs = exit.wait.runs.filter((entry) => entry.conclusion !== "success").map(({ repoSlug, runId }) => ({ repoSlug, runId }))
    return parkTicket(env, tickets, pulls, { ticket, repoKey: exit.repoKey, reason: `the wait run failed: ${answer.reason}`, runs })
  }
  if (answer.outcome === "pending") {
    if (env.now() - Date.parse(exit.wait.mergedAt) >= WAIT_WINDOW_MS) {
      const pulls = (states.find((entry) => entry.repositoryKey === exit.repoKey)?.pulls ?? []).filter((entry) => entry.tracks === ticket.number)
      return parkTicket(env, tickets, pulls, { ticket, repoKey: exit.repoKey, reason: `the wait ran out after 14 days: ${answer.reason}` })
    }
    const newest = Math.max(...exit.wait.runs.map((entry) => entry.runId))
    // A launch record written before the attempt field existed has no `attempt`.
    const read = [...new Set(exit.wait.runs.map((entry) => waitRunKey(entry.runId, entry.attempt ?? 1)))].join(" ")
    const body = marked("wait-pending", `${waitPendingLine(exit.wait.pullNumber, newest)}\nRuns read: ${read}\n\nPending: ${answer.reason}`)
    await env.github.comment("tickets", ticket.number, body)
    ticket.comments.push({ kind: "wait-pending", body, createdAt: new Date(env.now()).toISOString() })
    await refundLaunch(env, ticket, exit, "the wait find answered Pending")
    return log(env, item, "wait-pending", oneLine(answer.reason))
  }
  if (exit.wait.hasOtherItems) {
    const body = marked("wait-done", `Wait met for #${exit.wait.pullNumber}\n\n${answer.line}`)
    await env.github.comment("tickets", ticket.number, body)
    ticket.comments.push({ kind: "wait-done", body, createdAt: new Date(env.now()).toISOString() })
    return log(env, item, "wait-met", oneLine(answer.line))
  }
  // The wait close ends the ticket as a `Remaining: none` merge would, so the permanent fix rule of the merge bar holds here too.
  const ending = { number: exit.wait.pullNumber, body: "Remaining: none" }
  const fix = await permanentFixOfTicket(env, ticket.repoKey, ending, ticket)
  const failures = fixFailures(ending, fix)
  if (failures.length > 0) return needsOwner(env, mem, { ticket, reason: fixReason(`${ticket.repoKey}#${exit.wait.pullNumber}`, failures, fix, "close its ticket") })
  if (!holdsMeasureBar(ticket, [answer.line])) return log(env, item, "close-held", `the wait answer holds no Measured line: ${oneLine(answer.line)}`)
  log(env, item, "close", `wait met: ${oneLine(answer.line)}`)
  const body = marked("close", `${waitCloseLine(exit.wait.pullNumber)}\n\n${answer.line}`)
  await env.github.comment("tickets", ticket.number, body)
  ticket.comments.push({ kind: "close", body, createdAt: new Date(env.now()).toISOString() })
  // A decision written during the wait is no part of the merged code: the apply-comment order runs first, and the close pass closes the ticket after it.
  if (finishedChangeOf(ticket, await mergedHistory(env, mem, ticket, { fresh: true })) !== null) return log(env, item, "close-held", "a newer ticket change is not in a merged pull request")
  await env.github.closeTicket(ticket.number)
  await say(env, { key: `ticket#${ticket.number} finished`, lines: [`✅ O Orbit terminou: ${cut(ticket.title, TITLE_LIMIT)}`, "O último pull request foi mergeado."], link: issueLink(env, ticket.number) })
  mem.merged.delete(ticket.number)
}

/**
 * What stops a build after the last merge, or `null`. The kind routes the stop:
 * - `wait`: every item is `wait:`, `owner:`, `owner-work:`, `proof:` or `blocked by`, and one item is `wait:`. The ticket waits for the workflow runs, then runs one read-only `find` order for each new run. A park of the wait find does not end the wait: when the ticket loses `parked`, the wait resumes.
 * - `owner`: every item is `owner:`, `owner-work:`, `proof:` or `blocked by`, and one item is `owner:`. The ticket gets `needs:owner`.
 * - `proof`: every item is `proof:`, `owner-work:` or `blocked by`, and one item is `proof:`. The ticket waits for the driver to run the staging proof.
 *   A passed proof record of the last merge meets every `proof:` item. After a failed one, the `proof:` item is build work, so it stops nothing.
 * - `owner-work`: every item is `owner-work:` or `blocked by`, and one item is `owner-work:`. The ticket gets `owner-work`.
 *   An `owner-work-done` comment after the last merge, `Owner work passed for #<merged pull request>`, meets every `owner-work:` item of that merge. The stop then ends, and a Remaining line of only `owner-work:` items closes the ticket.
 * - `blocked`: every item is `blocked by`. The ticket parks. A `parked` comment after the last merge lifts the stop.
 *   A `blocked by` item of closed tickets is met, so it takes no part in any kind. A line with no other item closes the ticket (`remainingEnded`).
 * - `repeat`: two merges in a row left the same line. The ticket goes to the re-plan. A `replan` record after the last merge lifts the stop.
 * A grant lifts every stop only when it answers a question that the driver raised after the last merge: a `needs-owner` or
 * `owner-question` record at `askedAt`. An answer to an older question decides nothing about the code that merged.
 */
const rebuildStop = (history, { decidedAt = 0, askedAt = 0, replannedAt = 0, parkedAt = 0, waitDone = false, waitParked = false, ownerWorkDone = false, proved = false, proofFailed = false, open = new Set() } = {}) => {
  const last = history.at(-1)
  const line = last === undefined ? null : remainingLineOf(last)
  if (line === null) return null
  const mergedAt = Date.parse(last.mergedAt)
  // GitHub stamps whole seconds, so an answer in the second of its question answers it.
  if (askedAt > mergedAt && decidedAt >= askedAt) return null
  const allItems = remainingItems(line)
  const withoutWait = waitDone ? allItems.filter((item) => !/^wait:/i.test(item)) : allItems
  // A pass that the owner session recorded after this merge meets every `owner-work:` item, so the same body asks for it no more.
  const items = withoutWait.filter((item) => !(ownerWorkDone && /^owner-work:/i.test(item)) && !(proved && PROOF_ITEM.test(item)) && !blockerMet(item, open))
  if (items.length === 0 && (ownerWorkDone || withoutWait.length > 0)) return null
  // A failed proof is build work: the next build reads the record, so its `proof:` item stops nothing.
  if (items.length > 0 && items.every((item) => OWNER_ITEM.test(item) && !(proofFailed && PROOF_ITEM.test(item)))) {
    const waits = items.filter((item) => /^wait:/i.test(item))
    if (waits.length > 0) return parkedAt > mergedAt && !waitParked ? null : { kind: "wait", waits, hasOtherItems: waits.length < items.length, last }
    if (items.some((item) => /^owner:/i.test(item))) return { kind: "owner", reason: `${line} (only owner items are left)` }
    if (items.some((item) => PROOF_ITEM.test(item))) return { kind: "proof", items: items.filter((item) => PROOF_ITEM.test(item)), last }
    if (items.some((item) => /^owner-work:/i.test(item))) return { kind: OWNER_WORK, reason: `${line} (only owner session items are left)` }
    return parkedAt > mergedAt ? null : { kind: "blocked", reason: `${line} (every item waits on another ticket)` }
  }
  const before = history.length > 1 ? remainingLineOf(history.at(-2)) : null
  if (before !== line || replannedAt > mergedAt) return null
  return { kind: "repeat", reason: `${line} (two merged pull requests in a row left the same line)` }
}

/** The verdict of a Remaining stop that no build can meet: `owner` asks the owner, `owner-work` gives the ticket to his own session, `blocked` parks it. */
const remainingVerdict = (stop) => {
  if (stop.kind === "proof") return { reason: "the driver runs the staging proof on the Remaining line" }
  const why = `No build can meet the Remaining line of the last merged pull request: ${stop.reason}`
  if (stop.kind === "owner") return { reason: "a rebuild cannot meet the Remaining line", owner: why }
  if (stop.kind === OWNER_WORK) return { reason: "the owner session runs the rest of the Remaining line", ownerWork: why }
  return { reason: "the Remaining line waits on another ticket", park: why }
}

/** The stop of the merged pull requests of a ticket, with the records that the ticket holds. */
const historyStop = (env, ticket, history, open) => {
  const last = history.at(-1)
  const parkedAt = newestOf(ticket.comments, PARKED)
  const waitParked = last !== undefined && ticket.comments.some((entry) => entry.kind === PARKED && entry.body.includes(`\`${waitBranch(ticket, last.number)}\``))
  const askedAt = Math.max(newestOf(ticket.comments, "needs-owner"), newestOf(ticket.comments, "owner-question"))
  return rebuildStop(history, {
    decidedAt: grantAt(env, ticket), askedAt, replannedAt: newestOf(ticket.comments, "replan"), parkedAt, waitDone: waitMetFor(ticket, last), waitParked,
    ownerWorkDone: ownerWorkPassed(ticket, last), proved: proofRecords(ticket, last, "passed").length > 0, proofFailed: proofRecords(ticket, last, "failed").length > 0, open,
  })
}

/**
 * What `checkTicket` says before a build or a find launch, after removing any ungranted lock label from a driver-filed ticket.
 * Null for a sound ticket. `classStep`: every reason is a body line, so the order fixes it first. `wait`: the board could not be read. `owner`: a part comment is broken.
 */
const ticketRefusal = async (env, ticket, grants = []) => {
  let board
  try { board = await env.github.readBoardFor(ticket) } catch (error) { return { wait: `the ticket check could not read the board: ${oneLine(error.message)}` } }
  // A lock label on a driver-filed ticket stays only for the pull request and paths that the owner approved with Sim in Ecliptic, and no comment or note grants it; any other lock label is the driver's own fault, so the driver removes it and never asks the owner.
  const locked = githubApi.driverLockedLabels(ticket, grants)
  if (locked.length > 0 && !env.dryRun) {
    await env.github.editLabels("tickets", ticket.number, { remove: locked })
    for (const label of locked) ticket.labels.splice(ticket.labels.indexOf(label), 1)
    log(env, `ticket#${ticket.number}`, "labels-removed", locked.join(", "))
  }
  const problems = githubApi.checkTicket({ ...ticket, labels: ticket.labels.filter((label) => !locked.includes(label)) }, board, { grants })
  if (problems.length === 0) return null
  // Only a broken part comment needs the owner's hands. Every other refusal is a line of the ticket body, so a worker writes it first.
  if (!problems.some(githubApi.isPartProblem)) return { classStep: problems }
  return { owner: `The ticket check refuses this ticket:\n${problems.map((problem) => `- ${problem}`).join("\n")}` }
}

/** The verdict of a ticket that the check stops. While an open pull request or a worker holds the ticket, that work goes on and the report waits. */
const refusedVerdict = (refusal, busy) => {
  if (refusal.wait !== undefined) return { reason: refusal.wait }
  return busy ? { reason: "the ticket check refuses it, and an open pull request or a worker holds the ticket" } : { reason: "the ticket check refuses it", owner: refusal.owner }
}

/** What admission does with one ticket: an order, or the reason it waits. A part whose worker runs counts as an open part, so it blocks another part whose `Paths:` overlap and never starts twice. */
const admissionVerdict = async (env, mem, states, tickets, ticket, { settled = null, running, stack }) => {
  const labels = ticket.labels
  const stop = (reason) => ({ reason })
  if (env.stateDir && isQueuePaused(readWorkQueue(env.stateDir), ticket.number)) return stop("paused in the work queue")
  const repoLabels = labels.filter((label) => label.startsWith("repo:"))
  if (repoLabels.length !== 1) return stop("needs exactly one repo label")
  for (const label of [OWNER, PARKED, NOTICE, "needs:conversation", OWNER_WORK]) if (labels.includes(label)) return stop(`carries ${label}`)
  const open = openBlockers(env, ticket, new Map(tickets.map((entry) => [entry.number, entry])), states)
  if (open.length > 0 && stack === null) return stop(`blocked by ${open.join(", ")}`)
  const waiting = runsLastOpen(tickets, ticket)
  if (waiting > 0) return stop(`runs last (${waiting} open)`)
  for (const blocker of ticket.blockedBy) {
    // Many tickets share a blocker, and its holds do not change within a tick, so one read serves every ticket of the tick.
    const unmet = await readOnce(env, `deploy-first ${blocker.number}`, () => env.github.unmetDeployFirst(blocker))
    if (unmet.length > 0) return stop(`deploy-first ${unmet.map((hold) => `${hold.environment}/${hold.task}`).join(", ")} of ${blocker.number} is not deployed`)
  }
  const state = states.find((entry) => entry.repositoryKey === ticket.repoKey)
  if (state === undefined) return stop(`the ${ticket.repoKey} repository could not be read this tick`)
  const tracking = state.pulls.filter((pull) => pull.tracks === ticket.number)
  const working = running.workers.filter(({ record }) => record.ticketNumber === ticket.number)
  const busy = tracking.length > 0 || working.length > 0
  // A pushed branch whose pull request GitHub failed to open is finished work: no launch and no re-plan until the read holds the pull request.
  const unopened = readPushes(env).find((entry) => entry.repoKey === ticket.repoKey && entry.ticketNumber === ticket.number && entry.awaitsPull && !tracking.some((pull) => pull.headRef === entry.branch))
  if (unopened !== undefined) return stop(`the pull request of ${unopened.branch} waits for GitHub`)
  const grants = openLockGrants(env, states)
  // A broken or doubled part comment changes which parts the ticket has, so its check runs before the driver reads the parts.
  if (partProblem(ticket.comments.filter((comment) => comment.kind === null)) !== null) return refusedVerdict(await ticketRefusal(env, ticket, grants), busy)
  const checked = async (order) => {
    const refusal = await ticketRefusal(env, ticket, grants)
    if (refusal === null) return { order }
    return refusal.classStep ? { order: { ...order, classStep: refusal.classStep } } : refusedVerdict(refusal, busy)
  }
  const parts = partsOf(ticket)
  if (parts.length === 0 && tracking.length > 0) return stop("an open pull request tracks it")
  // A ticket that its own open pull request or worker holds says so, so the log never blames a full set of slots for a ticket that waits on its own work.
  if (settled !== null) return stop(tracking.length > 0 ? "an open pull request tracks it" : working.length > 0 ? "a worker runs on its branch" : settled)
  if (parts.length === 0 && working.length > 0) return stop("a worker runs on its branch")
  // A finished branch that the driver refused to push for its size goes to the re-plan with that branch as the source. An open pull request does the same in `planPull`.
  const oversize = readPushes(env).find((entry) => entry.repoKey === ticket.repoKey && entry.ticketNumber === ticket.number && entry.prNumber === null && entry.overCap && !working.some(({ record }) => record.branch === entry.branch) && !tracking.some((pull) => !pull.crossRepository && pull.headRef === entry.branch))
  if (oversize !== undefined) {
    const part = parts.find((entry) => partBranch(ticket.number, entry.number).test(oversize.branch)) ?? null
    const end = await ladderEnd(env, mem, { ticket, repoKey: ticket.repoKey, part, branch: oversize.branch, running, launches: launchesOf(ticket).filter((entry) => entry.branch === oversize.branch), pulls: state.pulls, overCap: oversize.overCap })
    if (end.type === "order") return { order: end }
    return { reason: end.reason, ...(end.type === "park" ? { park: end.reason } : {}) }
  }
  const history = await mergedHistory(env, mem, ticket, { fresh: true })
  const lastMerge = history.at(-1)
  const remainingNone = ticketIsFinished(ticket, history)
  const openNumbers = openNumbersOf(tickets)
  const ended = remainingEnded(ticket, history, openNumbers)
  if (tracking.length === 0 && (remainingNone || waitClosed(ticket, lastMerge) || ended)) {
    // A change that no merged pull request holds gets one apply-comment order on main, never a build. The ticket closes after its applied record.
    const change = finishedChangeOf(ticket, history)
    if (change === null || working.length > 0) return stop(working.length > 0 ? "a worker runs on its branch" : remainingNone ? "a merged pull request says Remaining: none" : ended ? "every item of the last Remaining line is met" : "closed after the wait run")
    const used = new Set([...history.map((pull) => pull.headRefName), ...leftBranches(ticket)])
    return { order: { kind: "apply-comment", repoKey: ticket.repoKey, ticket, branch: applyBranchName(ticket, used), change, failure: { changes: change.items } } }
  }
  const doneBranches = new Set(history.map((pull) => pull.headRefName))
  // An open pull request keeps the order on its branch, so the cap counts every launch of one piece of work. One with no `Tracks` line parks the ticket.
  const usedBranches = new Set([...doneBranches, ...leftBranches(ticket)])
  const ownBranch = (part) => branchName(ticket, part, usedBranches)
  const untracked = (branch) => state.pulls.find((pull) => !pull.crossRepository && pull.headRef === branch && pull.tracks !== ticket.number)
  const held = (branch) => { const pull = untracked(branch); return pull === undefined ? null : { reason: `${ticket.repoKey}#${pull.number} is open on ${branch} with no Tracks line for this ticket`, park: `Pull request ${ticket.repoKey}#${pull.number} is open on ${branch} with no \`Tracks ${env.config.tickets.repository}#${ticket.number}\` line. Add the line or close it.` } }
  const stopOfHistory = () => historyStop(env, ticket, history, openNumbers)
  if (parts.length === 0) {
    const branch = ownBranch(null)
    if (held(branch)) return held(branch)
    const stop = stopOfHistory()
    if (stop?.kind === "wait") return waitVerdict(env, mem, ticket, stop)
    if (stop !== null && stop.kind !== "repeat") return remainingVerdict(stop)
    if (stop?.kind === "repeat") {
      const cause = `The branch \`${history.at(-1).headRefName}\` merged. It and the merge before it left the same Remaining line, so a build cannot finish the ticket: ${remainingLineOf(history.at(-1))}`
      const end = await ladderEnd(env, mem, { ticket, repoKey: ticket.repoKey, cause, branch: history.at(-1).headRefName, running, launches: launchesOf(ticket).filter((entry) => entry.branch === history.at(-1).headRefName), pulls: state.pulls })
      if (end.type === "order") return { order: end }
      return { reason: end.reason, ...(end.type === "park" ? { park: `No build can meet the Remaining line of the last merged pull request: ${stop.reason}, and the ticket used its re-plans` } : {}) }
    }
    const remaining = history.length === 0 ? "" : `Remaining after the merged pull requests: ${remainingLineOf(history.at(-1)) ?? "Remaining: unknown"}`
    return checked({ kind: "build", repoKey: ticket.repoKey, ticket, branch, extra: remaining })
  }
  // An open change reaches its own part first, so no other part starts beside it.
  if ([...working.map(({ record }) => record.branch), ...tracking.map((pull) => pull.headRef)].some((branch) => changeOf(ticket, branch) !== null)) return stop("a newer ticket change waits for an open part")
  const partDone = (entry) => partIsDone(ticket, entry, history)
  // A replaced part never builds. It waits for the parts that it names, so no part waits for it as an earlier part.
  const undone = parts.filter((entry) => !partDone(entry)).map((entry) => (entry.replacedBy.length > 0 ? { ...entry, needs: [...entry.needs, ...entry.replacedBy] } : entry))
  const cycle = needsCycle(undone)
  if (cycle !== null) {
    if (working.length > 0) return stop("a worker runs on its branch")
    const reason = `the Needs lines form a cycle (${cycle.map((number) => `Part ${number}`).join(" -> ")})`
    return { reason, park: reason }
  }
  const inFlight = (entry) => tracking.some((pull) => partBranch(ticket.number, entry.number).test(pull.headRef)) || working.some(({ record }) => record.partNumber === entry.number)
  const pending = undone.filter((entry) => !inFlight(entry) && entry.replacedBy.length === 0)
  const openParts = parts.filter(inFlight)
  const foreign = tracking.some((pull) => !parts.some((entry) => partBranch(ticket.number, entry.number).test(pull.headRef)))
  const waits = partWaits(undone)
  for (const entry of pending) {
    // A part waits for each part on its `Needs:` line, whatever its `Paths:` line says.
    if (!entry.needs.every((number) => parts.some((other) => other.number === number && partDone(other)))) continue
    const earlierDone = waits.get(entry.number).size === 0
    let free = earlierDone && openParts.length === 0 && !foreign
    if (!free && entry.paths !== null && !foreign && openParts.every((other) => other.paths !== null)) {
      free = true
      for (const other of openParts) if (await pathsOverlap(env, env.config.repos[ticket.repoKey], entry.paths, other.paths)) free = false
    }
    if (free) return held(ownBranch(entry.number)) ?? checked({ kind: entry.find ? "find" : "build part", repoKey: ticket.repoKey, ticket, part: entry, branch: ownBranch(entry.number), extra: partRestOrderText(env, ticket, entry, history) })
  }
  if (openParts.length > 0) return stop("the next part waits for an open part")
  if (tracking.length > 0) return stop("an open pull request tracks it")
  if (working.length > 0) return stop("a worker runs on its branch")
  if (pending.length > 0) {
    const isMissing = (number) => !parts.some((other) => other.number === number)
    const blocked = pending.find((entry) => entry.needs.some(isMissing))
    const missing = blocked.needs.find(isMissing)
    return stop(`Part ${blocked.number} waits for missing Part ${missing}`)
  }
  // Every part merged: the Remaining line of the last merge says who does the rest.
  const afterParts = stopOfHistory()
  if (afterParts?.kind === "wait") return waitVerdict(env, mem, ticket, afterParts)
  if (afterParts !== null && afterParts.kind !== "repeat") return remainingVerdict(afterParts)
  return stop("no part is left to run")
}

/**
 * A ticket whose open blockers each hold an open pull request builds on the head of the top one, in the same tick (a stacked pull request).
 * Only a build or a part build stacks: any other order of such a ticket waits for its blockers, as before.
 */
const ticketVerdict = async (env, mem, states, tickets, ticket, options) => {
  const open = ticket.blockedBy.filter((blocker) => blocker.open)
  const state = states.find((entry) => entry.repositoryKey === ticket.repoKey)
  const stack = open.length === 0 || state === undefined ? null : stackBaseOf(state, ticket)
  const verdict = await admissionVerdict(env, mem, states, tickets, ticket, { ...options, stack })
  if (stack === null || verdict.order === undefined) return verdict
  if (!["build", "build part"].includes(verdict.order.kind)) return { reason: `blocked by ${open.map((blocker) => blocker.number).join(", ")}` }
  return { ...verdict, order: { ...verdict.order, base: stack } }
}

/** Gives a ticket to the owner session: the `owner-work` label stops each build and merge of it. */
const addOwnerWork = async (env, ticket, reason) => {
  log(env, `ticket#${ticket.number}`, OWNER_WORK, reason)
  await env.github.editLabels("tickets", ticket.number, { add: [OWNER_WORK] })
  ticket.labels.push(OWNER_WORK)
}

/** The notice of an `owner-work` ticket: its comment and the message to the owner. */
const noticeOwnerWork = async (env, ticket, body) => {
  await env.github.comment("tickets", ticket.number, body)
  await say(env, { key: `ticket#${ticket.number} ready`, lines: [`⚠️ Tem trabalho pronto para uma sessão sua: ${cut(ticket.title, TITLE_LIMIT)}`], link: issueLink(env, ticket.number) })
}

/** Holds a close that fails the Measure bar: one comment that names the missing line, then the ticket goes to the owner session. Returns false. */
const holdClose = async (env, ticket, last) => {
  const reason = "the ticket names a real measure and no Measured line proves it"
  log(env, `ticket#${ticket.number}`, "close-held", reason)
  if (env.dryRun) return false
  const body = marked("notice", `The driver holds the close of this ticket. The \`Measure:\` line names a real measure, but no \`Measured: <value> on <where>\` line proves it.\n\nThe owner session reads the value on the real target. The owner session adds a ticket comment with these three lines. Then the owner session removes the \`${OWNER_WORK}\` label.\n\n\`\`\`\n${marked("owner-work-done", ownerWorkPassLine(last.number))}\nMeasured: <value> on <where>\n\`\`\``)
  if (!ticket.comments.some((entry) => entry.body === body)) await noticeOwnerWork(env, ticket, body)
  await addOwnerWork(env, ticket, reason)
  return false
}

/** The text of a `Remaining: none` merge that can prove the measure of a ticket: the whole body, or for a joined pull request only the `Measured:` lines that name the ticket as `#<N>`. */
const measureEvidence = (env, ticket, pull) => {
  if (tracksFirst(env, ticket, pull)) return [pull.body]
  const named = new RegExp(`#${ticket.number}(?!\\d)`)
  return pull.body.split("\n").filter((line) => named.test(line))
}

/** Closes a ticket after its last merge: the comment, the close, the board Status and the worktrees. A ticket that holds its wait close comment gets no second comment. Returns false when the Measure bar holds the close. */
const closeFinished = async (env, mem, ticket, merged) => {
  const last = merged.at(-1)
  const waitRecord = waitCloseRecord(ticket, last)
  const sessionRecord = ownerWorkRecord(ticket, last)
  const proofRecord = proofRecords(ticket, last, "passed")[0]
  const evidence = [...merged.filter((pull) => REMAINING_NONE.test(pull.body)).flatMap((pull) => measureEvidence(env, ticket, pull)), ...[waitRecord, sessionRecord, proofRecord].filter(Boolean).map(bodyAfterMarker)]
  if (!holdsMeasureBar(ticket, evidence)) return holdClose(env, ticket, last)
  const recorded = waitRecord !== undefined
  const unfinished = !recorded && !ticketIsFinished(ticket, merged)
  const passed = unfinished && sessionRecord !== undefined
  const proved = unfinished && !passed && proofRecord !== undefined
  const unblocked = unfinished && !passed && !proved
  log(env, `ticket#${ticket.number}`, "close", recorded ? "the wait close comment is on the ticket" : passed ? "the owner session passed the last owner-work step" : proved ? "the staging proof passed" : unblocked ? "every blocker of the Remaining line is closed" : "a merged pull request says Remaining: none")
  if (env.dryRun) return true
  const measuredRecord = sessionRecord ?? proofRecord
  const measured = measuredRecord === undefined ? undefined : bodyAfterMarker(measuredRecord).split("\n").find((line) => MEASURED_LINE.test(line))
  if (!recorded) await env.github.comment("tickets", ticket.number, marked("close", `Closed by the driver: ${merged.map((pull) => `#${pull.number}`).join(", ")} ${passed ? "merged, and the owner session passed the owner-work step." : proved ? "merged, and the staging proof passed." : unblocked ? "merged, and every blocker of the Remaining line is closed." : "merged with Remaining: none."}${measured === undefined ? "" : `\n\n${measured}`}`))
  await env.github.closeTicket(ticket.number)
  await say(env, { key: `ticket#${ticket.number} finished`, lines: [`✅ O Orbit terminou: ${cut(ticket.title, TITLE_LIMIT)}`, "O último pull request foi mergeado."], link: issueLink(env, ticket.number) })
  mem.merged.delete(ticket.number)
  await removeWorktrees(env, ticket.repoKey, merged.map((pull) => pull.headRefName))
  return true
}

/** Queues the staging proof of a ticket whose every part merged and whose Remaining line now waits on it. */
const queueProof = (env, mem, ticket, history, open) => {
  const stop = historyStop(env, ticket, history, open)
  if (stop?.kind !== "proof" || !partsOf(ticket).every((entry) => partIsDone(ticket, entry, history))) return
  const blockedAt = Math.max(0, ...proofRecords(ticket, stop.last, "blocked").map((entry) => Date.parse(entry.createdAt)))
  if (env.now() - blockedAt >= PROOF_RETRY_MS) mem.proofDue.set(ticket.number, { ticket, items: stop.items, last: stop.last })
}

/** Closes every finished ticket (`Remaining: none`, a met wait, or a `Remaining:` line with every item met) while no open pull request tracks it. It runs on every tick, paused or not, and before admission. */
const closeFinishedTickets = async (env, mem, tickets, states) => {
  const closed = new Set()
  const open = openNumbersOf(tickets)
  const closable = tickets.filter((ticket) => {
    const state = states.find((entry) => entry.repositoryKey === ticket.repoKey)
    return state !== undefined && ![OWNER, PARKED, "needs:conversation", OWNER_WORK].some((label) => ticket.labels.includes(label)) && !state.pulls.some((pull) => pull.tracks === ticket.number)
  }).sort((left, right) => (mem.merged.get(left.number)?.at ?? 0) - (mem.merged.get(right.number)?.at ?? 0) || left.number - right.number)
  // The reads start in the order of `closable`, so the same tickets take the read budget, and up to `PLAN_PARALLEL` run at once.
  // Each close still runs one after the other below. A failed read is thrown at its own ticket, as before.
  const gate = createGate(PLAN_PARALLEL)
  const histories = new Map(closable.map((ticket) => {
    const read = gate(() => mergedHistory(env, mem, ticket))
    read.catch(() => { /* The loop below awaits this read and logs its failure at its own ticket. */ })
    return [ticket.number, read]
  }))
  for (const ticket of closable) {
    try {
      const finishedIn = (history) => waitClosed(ticket, history.at(-1)) || ticketIsFinished(ticket, history) || remainingEnded(ticket, history, open)
      const read = await histories.get(ticket.number)
      if (!finishedIn(read)) { queueProof(env, mem, ticket, read, open); continue }
      const merged = mem.mergedReadThisTick.has(ticket.number) ? mem.merged.get(ticket.number).history : await mergedHistory(env, mem, ticket, { fresh: true })
      if (!finishedIn(merged)) continue
      // A change that no merged pull request holds keeps the ticket open: its apply-comment order runs first.
      if (finishedChangeOf(ticket, merged) !== null) { logChange(env, mem, { scope: `close-held ticket#${ticket.number}`, signature: "change", item: `ticket#${ticket.number}`, action: "close-held", reason: "a newer ticket change is not in a merged pull request" }); continue }
      // A `Remaining: none` merge that names this ticket first met the permanent fix rule at its merge bar. A met Remaining line and a joined merge meet it here.
      const finished = ticketIsFinished(ticket, merged)
      const barred = finished && merged.some((pull) => REMAINING_NONE.test(pull.body) && tracksFirst(env, ticket, pull))
      if (!barred && !waitClosed(ticket, merged.at(-1))) {
        const ending = { number: merged.at(-1).number, body: "Remaining: none" }
        const fix = await permanentFixOfTicket(env, ticket.repoKey, ending, ticket)
        const failures = fixFailures(ending, fix)
        if (failures.length > 0) { await needsOwner(env, mem, { ticket, reason: fixReason(`${ticket.repoKey}#${ending.number}`, failures, fix, finished ? "close on a joined pull request" : "close on a met Remaining line") }); continue }
      }
      if (await closeFinished(env, mem, ticket, merged)) closed.add(ticket.number)
    } catch (error) {
      log(env, `ticket#${ticket.number}`, "error", error.message)
    }
  }
  return closed
}

/** Writes each `priority:first` ticket that can never start as `priority-blocked` with its chain, once, and again when its chain changes. */
const reportPriorityBlocked = (env, mem, tickets) => {
  for (const fault of priorityBlocked(tickets, env.config.launchTicket ?? null)) {
    logChange(env, mem, { scope: `priority-blocked ${fault.ticket}`, signature: fault.chain.join(">"), item: `ticket#${fault.ticket}`, action: "priority-blocked", reason: `${fault.reason}: ${fault.chain.map((number) => `#${number}`).join(" -> ")}` })
  }
}

/** Notices for `owner-work` tickets whose blockers are all closed, once for each ticket. */
const ownerWorkNotices = async (env, mem, tickets) => {
  for (const ticket of tickets.filter((entry) => entry.labels.includes(OWNER_WORK) && entry.blockedBy.every((blocker) => !blocker.open) && !entry.comments.some((comment) => comment.kind === "notice"))) {
    log(env, `ticket#${ticket.number}`, "notice", "owner-work with every blocker closed")
    if (env.dryRun) continue
    await noticeOwnerWork(env, ticket, marked("notice", "Every blocker of this owner-work ticket is closed. It is ready for your session."))
  }
}

/**
 * Walks the open tickets in rank order and returns the build and find orders that fit `room`, the free worker slots, with
 * the decision for each ticket. `full` is the reason that a ticket waits once the room is used. A ticket whose worker runs
 * on its branch, or whose launches are spent, never gets a second order. A ticket in `skip` gets no order and no decision,
 * and it stays in `tickets`, so a `runs-last` ticket still waits for it. An order that takes a claude row only (`takesClaudeOnly`)
 * also needs a place in `claudeRoom`, the free slots of the claude rows, and it waits when none is left. `fixes` are the fix orders of
 * this tick: each takes a slot of `room` (and of `claudeRoom` when it needs a claude row) when the walk reaches its ticket, so a ticket
 * below it never takes that slot. `before` is a ticket number: the walk ends there, and that ticket and every ticket below it get no order.
 */
const admit = async (env, mem, tickets, states, { running, room, full, skip = new Set(), claudeRoom = Infinity, fixes = [], before = null }) => {
  const decisions = new Map()
  const chosen = []
  let fixing = 0
  let fixingClaude = 0
  for (const ticket of queuedRank(env, tickets)) {
    if (ticket.number === before) break
    const own = fixes.filter((order) => order.ticket.number === ticket.number)
    fixing += own.length
    fixingClaude += own.filter(takesClaudeOnly).length
    if (skip.has(ticket.number)) continue
    const settled = () => (chosen.length + fixing >= room ? full : null)
    let verdict = await ticketVerdict(env, mem, states, tickets, ticket, { settled: settled(), running })
    if (verdict.owner) {
      const beforeDecision = ownerDecisionAt(env, ticket)
      await needsOwner(env, mem, { ticket, reason: verdict.owner })
      if (!env.dryRun && !ticket.labels.includes(OWNER) && ownerDecisionAt(env, ticket) > beforeDecision) {
        verdict = await ticketVerdict(env, mem, states, tickets, ticket, { settled: settled(), running })
        if (verdict.owner) await needsOwner(env, mem, { ticket, reason: verdict.owner, allowJudge: false })
      }
    }
    if (verdict.reason) {
      decisions.set(ticket.number, verdict.owner ? `needs:owner: ${verdict.reason}` : verdict.park ? `parked: ${verdict.reason}` : verdict.ownerWork ? `${OWNER_WORK}: ${verdict.reason}` : `wait: ${verdict.reason}`)
      if (verdict.ownerWork && !env.dryRun) await addOwnerWork(env, ticket, verdict.ownerWork)
      if (verdict.park) await parkTicket(env, tickets, (states.find((entry) => entry.repositoryKey === ticket.repoKey)?.pulls ?? []).filter((entry) => entry.tracks === ticket.number), { ticket, repoKey: ticket.repoKey, reason: verdict.park })
      continue
    }
    // The launches before the newest grant are answered, so a decided order gets its full count again.
    // A wait find keeps one branch name across a park, so a wait that resumes after `parked` leaves gets its full count again too.
    const since = verdict.order.wait ? Math.max(grantAt(env, ticket), newestOf(ticket.comments, PARKED)) : grantAt(env, ticket)
    const launches = launchesOf(ticket, since).filter((entry) => entry.branch === verdict.order.branch && entry.kind === verdict.order.kind)
    if (running.branches.has(verdict.order.branch)) {
      decisions.set(ticket.number, "wait: a worker runs on its branch")
      continue
    }
    if (preparationHeld(env, mem, verdict.order.repoKey, verdict.order.branch)) {
      decisions.set(ticket.number, "wait: the worktree of its branch was not prepared")
      continue
    }
    let order = verdict.order
    if (verdict.order.kind !== "replan" && launches.length >= MAX_ORDER_LAUNCHES) {
      if (launches.some(ranOpus)) {
        // The Opus launch ran too: the ladder ends. One re-plan run, or the park after the re-plans.
        const pulls = states.find((entry) => entry.repositoryKey === ticket.repoKey)?.pulls ?? []
        const reviewRuns = pulls.some((entry) => entry.tracks === ticket.number) ? await reviewRunsOf(env, mem, ticket.repoKey) : []
        const end = await ladderEnd(env, mem, { ticket, repoKey: ticket.repoKey, part: order.part ?? null, branch: order.branch, running, launches, pulls, reviewRuns })
        if (end.type === "park") {
          await parkTicket(env, tickets, pulls.filter((entry) => entry.tracks === ticket.number), end)
          decisions.set(ticket.number, `parked: ${end.reason}`)
          continue
        }
        if (end.type === "none") {
          decisions.set(ticket.number, `wait: ${end.reason}`)
          continue
        }
        order = end
      } else {
        // At the cap the driver grants itself one launch on the coordinator model, with the failure history of every earlier launch.
        order = { ...order, model: workerApi.COORDINATOR_MODEL, history: failureHistory(env, launches) }
      }
    }
    // An order that takes a claude row only counts against the room of the claude rows, so it never holds a Gemini slot.
    if (takesClaudeOnly(order) && chosen.filter(takesClaudeOnly).length + fixingClaude >= claudeRoom) {
      decisions.set(ticket.number, `wait: ${CLAUDE_ONLY_WAIT}`)
      continue
    }
    chosen.push(order)
    decisions.set(ticket.number, `admit ${order.kind} on ${order.branch}${order.model ? ` on ${order.model}` : ""}`)
  }
  return { chosen, decisions }
}

/**
 * The dry-run line of the next ticket in line: the first ticket in rank order that gets an order when one slot is free. A
 * pause, a logout, the usage stop and a full set of slots do not change it. Admission logs its reports, so this walk is silent.
 */
const nextTicketLine = async (env, mem, tickets, states, running) => {
  const { chosen: [order] } = await admit({ ...env, log: () => {} }, mem, tickets, states, { running, room: 1, full: "another ticket is next" })
  if (order === undefined) return "next ticket none"
  const part = order.part ? `, partNumber ${order.part.number}` : ""
  return `next ticket ${env.config.tickets.repository}#${order.ticket.number}: ${order.kind} on ${order.branch}${part}`
}

/**
 * The pace of one account this tick: the newest reading of its login, its slots and its stop state. `weekly` is the stop at 90%
 * of the week, `limitedUntil` is the stop after a worker hit a usage limit and `heldUntil` is the hold after a hook refused a start;
 * `stopped` is any of them. The worker account is `absent` (0 slots) while no second login exists. The slots that the account's own
 * running workers hold come off its free slots.
 */
const decidePace = (env, mem, running, allowances, { name, table = name, pace: cap, workers, runner, from = null, until = null }) => {
  const row = { from, until }
  const state = stateOf(mem, name)
  const busy = running.workers.filter(({ record }) => nameOfKey(mem, record.account, record.row ?? null) === name).length
  if (name !== MAIN && state.account === null) return { name, table, runner, key: null, state: "absent", utilization: null, resetsAt: null, line: null, slots: 0, weekly: false, limitedUntil: null, heldUntil: null, stopped: false, running: busy, free: 0 }
  if (state.stoppedUntil !== null && state.stoppedUntil <= env.now()) state.stoppedUntil = null
  if (state.heldUntil !== null && state.heldUntil <= env.now()) state.heldUntil = null
  const [own, snapshot] = readingsOfAccount(env, mem, name)
  // While a probe is owed the status-line snapshot may belong to another organization of the same email, so only a reading of this account's key counts.
  const reading = newestReading(env.now(), own, state.probeOwed ? null : snapshot)
  const pace = cap === "off"
    ? { state: "unpaced", utilization: reading?.utilization ?? null, resetsAt: reading?.resetsAt ?? null, line: null, slots: workers, stopped: false }
    : paceState({ reading, now: env.now(), allowance: allowances[name], workersRun: busy > 0, cap, workers, from: row?.from ?? null, until: row?.until ?? null })
  const stopped = pace.stopped || state.stoppedUntil !== null || state.heldUntil !== null
  return { ...pace, name, table, runner, key: state.account?.key ?? null, weekly: pace.stopped, limitedUntil: state.stoppedUntil, signInStop: state.stoppedUntil !== null && state.signInStop === true, foreignStop: state.stoppedUntil !== null && state.foreignStop === true, heldUntil: state.heldUntil, stopped, running: busy, free: stopped ? 0 : Math.max(0, pace.slots - busy) }
}

/**
 * The paces of every row of this tick, with each claude account's usage-limit stop shared across every claude row of that account key.
 * Two Gemini rows of one login keep separate quotas. A sign-in stop, a foreign Pullfrog limit, a refused start hold and a weekly pace stop stay on their own row.
 */
const decidePaces = (env, mem, running, allowances = readAllowances(env)) => {
  const raw = Object.fromEntries(mem.rows.map((row) => [row.name, decidePace(env, mem, running, allowances, row)]))
  const claude = Object.fromEntries(mem.rows.filter((row) => (row.runner ?? "claude") === "claude").map(({ name }) => [name, raw[name]]))
  return Object.fromEntries(mem.rows.map(({ name, runner = "claude" }) => {
    const pace = raw[name]
    const limit = runner === "claude" ? limitRowOf(claude, name) : null
    return [name, limit === null ? pace : limit === name ? { ...pace, limitRow: name } : { ...pace, limitedUntil: raw[limit].limitedUntil, limitRow: limit, stopped: true, free: 0 }]
  }))
}

/**
 * The claude rows that a judge, a lock judge, a gate review or a notice rewrite can use this tick, in call order: the row `main` first
 * when it has room, then the other rows in table order. A row has no room when its login is unknown, it is not a claude row, it
 * is at or over the line of its day, or it waits on a usage limit. A row other than `main` also has no room at its weekly pace stop or its hold, so `/over-limit` still lets it serve.
 * `until` is the time that the row has room again. Precedent: the LiteLLM Router cools down a deployment after a 429 and serves from the
 * next one (https://docs.litellm.ai/docs/routing).
 */
export const claudeRowsOf = (env, mem, paces, marked = new Set()) => {
  const rows = [...mem.rows.filter((row) => row.name === MAIN), ...mem.rows.filter((row) => row.name !== MAIN)].filter((row) => row.runner === "claude" && paces[row.name] && paces[row.name].state !== "absent")
  return rows.map((row) => {
    const pace = paces[row.name]
    const ends = row.name === MAIN ? [pace.limitedUntil] : [pace.limitedUntil, pace.heldUntil, pace.weekly && pace.resetsAt !== null ? pace.resetsAt * 1000 : null]
    const until = ends.filter((end) => end !== null && end !== undefined).reduce((latest, end) => Math.max(latest, end), -Infinity)
    const room = !marked.has(row.name) && !pace.overLine && (row.name === MAIN ? pace.limitedUntil === null : !pace.stopped)
    return { name: row.name, configDirectory: claudeHomeOf(env.home, row.name, row), room, until: Number.isFinite(until) ? until : null }
  })
}

/**
 * The names of the claude rows that a questions run, a harness review or a finding run can start on, in start order: the row `main`
 * first, then the other rows in table order. A row has room when it has no stop of any kind (a usage limit, a hold or the weekly pace stop,
 * which only `/over-limit` lifts), is under the line of its day and is not in `skip`. Precedent: the LiteLLM Router cools down a deployment after a 429 and serves from the next one (https://docs.litellm.ai/docs/routing).
 */
export const runRowsOf = (mem, paces, skip = new Set()) => [...mem.rows.filter((row) => row.name === MAIN), ...mem.rows.filter((row) => row.name !== MAIN)]
  .filter((row) => row.runner === "claude" && paces[row.name] && paces[row.name].state !== "absent" && paces[row.name].stopped === false && !paces[row.name].overLine && !skip.has(row.name))
  .map((row) => row.name)

/**
 * Writes the claude rows that a run outside the driver can use, such as the grader of an eval, in the order of a worker launch: the most free slots first, the first
 * one in table order on a tie. A row is listed while it has a slot (Workers above 0, under the line of its day) and no stop. A grade
 * is one short call and takes no slot, so a row with every slot taken stays listed, last.
 */
const publishClaudeRows = (env, mem, paces) => {
  if (env.dryRun) return
  const marked = new Set((env.claudeRows ?? []).filter((row) => row.marked).map((row) => row.name))
  const rows = mem.rows.filter((row) => row.runner === "claude" && paces[row.name]?.slots > 0 && !paces[row.name].stopped && !marked.has(row.name))
    .sort((left, right) => paces[right.name].free - paces[left.name].free)
    .map((row) => ({ name: row.name, configDirectory: claudeHomeOf(env.home, row.name, row) }))
  writeClaudeRows(env.stateDir, rows, env.now())
}

/** Sets the rows that the judge and review calls of this tick read. A row that a call marked earlier in this tick stays marked. */
const armClaudeRows = (env, mem, paces) => {
  const marked = new Set((env.claudeRows ?? []).filter((row) => row.marked).map((row) => row.name))
  env.claudeRows = claudeRowsOf(env, mem, paces, marked).map((row) => (marked.has(row.name) ? { ...row, marked: true } : row))
  env.claudeHold = (until) => logChange(env, mem, { scope: "claude-hold", signature: until, item: "claude", action: "hold", reason: until === null ? "no claude row has room" : `no claude row has room; the next reset is ${new Date(until).toISOString()}` })
}

/**
 * One log line with every row, by the Name cell of the row and its key: utilization, line, slots, running and free workers, stop state, the seconds of the sweep, and the seconds of the tick.
 * A tick above `SLOW_TICK_SECONDS` also names its slowest phase.
 */
const logPace = (env, paces, startedAt, phases) => {
  const figure = (value) => (value === null ? "unknown" : value.toFixed(3))
  const describeAccount = (pace) => (pace.state === "absent"
    ? `${pace.table ?? pace.name} none`
    : `${pace.table ?? pace.name}${pace.runner === "claude" || pace.runner === undefined ? "" : ` ${pace.runner}`} ${pace.key ?? "unknown"}: utilization ${figure(pace.utilization)}, line ${pace.state === "unpaced" ? "off" : figure(pace.line)}, slots ${pace.slots}, running ${pace.running}, free ${pace.free}, stop ${pace.stopped ? "yes" : "no"}${pace.limitedUntil === null ? "" : ` (${pace.signInStop ? "sign-in stop" : "usage limit"} until ${new Date(pace.limitedUntil).toISOString()})`}${pace.heldUntil === null || pace.heldUntil === undefined ? "" : ` (held until ${new Date(pace.heldUntil).toISOString()})`}`)
  const names = [MAIN, ...Object.keys(paces).filter((name) => name !== MAIN)].filter((name) => paces[name])
  const tickSeconds = Math.round((env.clock() - startedAt) / 1000)
  const sweepMs = phases.find((phase) => phase.name === "sweep")?.ms ?? 0
  const slowest = phases.reduce((best, phase) => (phase.ms > best.ms ? phase : best))
  const slowNote = tickSeconds > SLOW_TICK_SECONDS ? `; slowest ${slowest.name} ${Math.round(slowest.ms / 1000)}s` : ""
  log(env, "pace", paces.main.state, `${names.map((name) => describeAccount(paces[name] ?? { name, state: "absent" })).join("; ")}; sweep ${Math.round(sweepMs / 1000)}s${slowNote}; tick ${tickSeconds}s`)
}

/** The allow file of the owner session: for each account, the week (its `resetsAt`) in which the driver continues over 90%. The main account fills the top level, the worker account `worker`. */
const readAllowances = (env) => {
  let saved = null
  try { saved = JSON.parse(readFileSync(join(env.stateDir, ALLOW_FILE), "utf8")) } catch { /* no file means no allowance */ }
  const entry = (value) => (Number.isInteger(value?.resetsAt) ? value : null)
  return { main: entry(saved), worker: entry(saved?.worker) }
}

/**
 * Opens one `needs:owner` issue and sends one notification when the weekly stop begins, and closes the issue with a comment
 * when the stop ends: the owner allowed the week, or the week reset. A tick with no reading changes nothing.
 */
const syncStop = async (env, tickets, pace, { holdsPullfrog = true } = {}) => {
  const issue = tickets.find((ticket) => ticket.title === STOP_TITLE) ?? null
  if (pace.weekly) {
    log(env, "driver", "stop", `weekly usage ${pace.utilization.toFixed(3)} of the main account is at 90%`)
    if (env.dryRun || issue !== null) return
    const message = `Weekly usage of the main account reached 90% (${pace.utilization.toFixed(3)}, resets ${new Date(pace.resetsAt * 1000).toISOString()}). ${holdsPullfrog ? "The main account starts no worker and Pullfrog posts no request." : "The main account starts no worker. The questions, review and finding runs start on another claude row with room. Pullfrog runs on another account and keeps posting requests."} Tell the owner session to continue over 90%.`
    const waiting = holdsPullfrog ? "As revisões esperam" : "As perguntas, a revisão e a busca de problemas seguem em outra conta com vaga. O trabalho da conta principal espera"
    const created = await openProblem(env, { title: STOP_TITLE, body: message, notice: { key: "weekly-stop", lines: ["⏸️ O Orbit não começa trabalho novo na conta principal: ela usou 90% da semana.", `${waiting} até ${clock(pace.resetsAt * 1000)}. Para seguir agora, rode /over-limit.`] } })
    tickets.push({ number: created.number, title: STOP_TITLE, labels: [OWNER], comments: [], blockedBy: [], body: message })
    return
  }
  if (pace.state !== "unknown") forget(env, "weekly-stop")
  if (issue === null || env.dryRun || pace.state === "unknown") return
  await closeIssue(env, tickets, issue, pace.state === "unpaced" ? "The owner turned the weekly pace of the main account off, so the stop ends. It runs 3 workers until its usage limit." : pace.state === "allowed" ? "The owner allowed use over 90% for this week. The driver runs 1 worker." : "The week reset, so the stop ends. The driver runs workers again.")
}

/** Each running worker's log holds its newest `rate_limit_event`, so a tick reads it and keeps the highest reading of the week of the account that the worker runs on. */
const readRunningReadings = (env, mem, running) => {
  for (const { record } of running.workers) {
    const runner = runnerOfRecord(record)
    const event = runner === "gemini" ? geminiLogEvent(record.logFile) : workerApi.readEvent(tailOf(record.logFile))
    const name = nameOfKey(mem, record.account, record.row ?? null)
    if (event.utilization === null || name === null || stateOf(mem, name).account?.key !== record.account) continue
    const known = stateOf(mem, name).reading
    if (known === null || Math.abs(event.resetsAt - known.resetsAt) >= RESET_TOLERANCE_SECONDS || event.utilization > known.utilization) setReading(env, mem, { utilization: event.utilization, resetsAt: event.resetsAt, at: env.now(), account: record.account }, name)
  }
}

/** The closed ticket numbers that name a regressed issue, or null when the issue gets no new ticket: an open ticket names it, or its last event is no later than the newest close, so the fix holds. */
const regressionOf = (candidate, named) => {
  if (candidate.regressedAt === undefined || named.some((ticket) => ticket.state === "OPEN")) return null
  return named.every((ticket) => Date.parse(ticket.closedAt) < candidate.regressedAt) ? named.map((ticket) => ticket.number) : null
}

/** The candidate of a Sentry issue with its latest event in the body. A read that fails or returns no event logs `intake event-unread` and keeps the candidate as it is, so the filing goes on. */
const withLatestEvent = async (env, token, candidate) => {
  let event = null
  let why = "no event"
  try { event = await sentryLatestEvent(env.fetchJson, token, candidate.issue) } catch (error) { why = error.message }
  if (event !== null) return sentryCandidate(candidate.issue, event)
  log(env, "intake", "event-unread", `${candidate.issue.shortId}: ${why}`)
  return candidate
}

const SENTRY_RESOLVED_FILE = "sentry-resolved.json"

/** The Sentry issues that the driver resolved: the issue id, then the time of the resolve and the number of the newest closed ticket whose fix release it named. */
const readResolved = (stateDir) => {
  try {
    const record = JSON.parse(readFileSync(join(stateDir, SENTRY_RESOLVED_FILE), "utf8"))
    return record !== null && typeof record === "object" && !Array.isArray(record) ? record : {}
  } catch {
    return {}
  }
}

/**
 * Settles the Sentry issue of a finding that only closed tickets name. It returns true when a new ticket is due: the issue regressed after a resolve of the driver
 * in the fix release of the fixed ticket, or the issue regressed and no closed ticket has a merged pull request. It returns false otherwise.
 * The fixed ticket is the newest closed ticket that a merged pull request tracks. A later close with no merged pull request (a duplicate or a not-planned close) is no fix.
 * The fix release is the newest production deployment that contains the merge of the fixed ticket. With no such deployment yet, the issue stays as it is, so nothing is filed and the next tick tries again.
 * With one, a regressed issue that the driver has not resolved for this ticket is resolved in that release instead of filed: Sentry then regresses it only on an event of that release or a newer one.
 * The resolve needs the `event:write` token, never the read token of the intake. A resolved issue leaves the unresolved list, so the call happens once. A failed call logs `intake resolve-failed` and the next tick tries again.
 */
const settleFixed = async (env, resolveToken, found, named, { regressed = false } = {}) => {
  if (found.issue === undefined || env.dryRun || named.length === 0 || named.some((ticket) => ticket.state === "OPEN")) return false
  try {
    let newest = null
    let release = null
    for (const ticket of [...named].sort((first, second) => Date.parse(second.closedAt) - Date.parse(first.closedAt))) {
      const fix = await env.github.sentryFixRelease(found.issue.project.slug, ticket.number)
      if (!fix.merged) continue
      newest = ticket
      release = fix.release
      break
    }
    if (newest === null) return regressed
    if (release === null) return false
    const resolved = readResolved(env.stateDir)
    const before = resolved[found.issue.id]
    if (regressed && before?.ticket === newest.number && found.regressedAt > before.at) return true
    if (resolveToken === null) return false
    await sentryResolve(env.fetchJson, resolveToken, found.issue, release)
    writeFileSync(join(env.stateDir, SENTRY_RESOLVED_FILE), `${JSON.stringify({ ...resolved, [found.issue.id]: { at: env.now(), ticket: newest.number } })}\n`)
    log(env, "intake", "resolved", `${found.issue.shortId} in ${release} (#${newest.number})`)
  } catch (error) {
    log(env, "intake", "resolve-failed", `${found.issue.shortId}: ${error.message}`)
  }
  return false
}

const SENTRY_EVIDENCE_FILE = "sentry-evidence.json"

/** The Sentry issues whose event the driver already put in an open ticket as a comment: the issue id, then the ticket number. */
const readEvidence = (stateDir) => {
  try {
    const record = JSON.parse(readFileSync(join(stateDir, SENTRY_EVIDENCE_FILE), "utf8"))
    return record !== null && typeof record === "object" && !Array.isArray(record) ? record : {}
  } catch {
    return {}
  }
}

/**
 * Puts the latest event of a Sentry issue in an open ticket that names the issue and holds no `## Event` section: a ticket filed before the intake read events, such as a finding of the old title-and-link form.
 * The worker of such a ticket has no Sentry access (--strict-mcp-config), so it builds from a title. One comment per issue and ticket, recorded in sentry-evidence.json of the state directory.
 * A failed read logs `intake event-unread` and a failed comment logs `intake evidence-failed`. The next tick tries again.
 */
const backfillEvidence = async (env, token, found, openNamed) => {
  if (found.issue === undefined || env.dryRun || token === null || openNamed.length === 0 || openNamed.some((ticket) => (ticket.body ?? "").includes("## Event"))) return
  const ticket = openNamed.reduce((newest, other) => (other.number > newest.number ? other : newest))
  const done = readEvidence(env.stateDir)
  if (done[found.issue.id] === ticket.number) return
  let event = null
  let why = "no event"
  try { event = await sentryLatestEvent(env.fetchJson, token, found.issue) } catch (error) { why = error.message }
  if (event === null) {
    log(env, "intake", "event-unread", `${found.issue.shortId}: ${why}`)
    return
  }
  try {
    await env.github.comment("tickets", ticket.number, `The latest event of Sentry ${found.issue.shortId}, read by the driver. The ticket body was filed without it.\n\n${sentryEventSection(found.issue, event)}`)
    writeFileSync(join(env.stateDir, SENTRY_EVIDENCE_FILE), `${JSON.stringify({ ...done, [found.issue.id]: ticket.number })}\n`)
    log(env, "intake", "evidence", `${found.issue.shortId} in #${ticket.number}`)
  } catch (error) {
    log(env, "intake", "evidence-failed", `${found.issue.shortId}: ${error.message}`)
  }
}

const INTAKE_FILE = "intake.json"

/** The start time of the last intake that ended, or 0 when no file holds a time. */
const readLastIntake = (stateDir) => {
  try { return Date.parse(JSON.parse(readFileSync(join(stateDir, INTAKE_FILE), "utf8")).at) || 0 } catch { return 0 }
}

/**
 * Starts the intake beside the ticks, unless one runs. Its end saves its start time, so a restart waits for the rest of the hour, and wakes the driver.
 * An intake that the end of the process cuts off saves no time, so the next start reads again.
 */
const startIntake = (env, mem) => {
  if (mem.intake !== null) return
  mem.lastIntakeAt = env.now()
  const saved = `${JSON.stringify({ at: new Date(mem.lastIntakeAt).toISOString() })}\n`
  const startedAt = env.clock()
  const run = async () => {
    try { await intake(env) } finally { writeFileSync(join(env.stateDir, INTAKE_FILE), saved) }
  }
  log(env, "intake", "start")
  mem.intake = run().catch((error) => log(env, "intake", "error", error.message)).finally(() => {
    log(env, "intake", "end", `${Math.round((env.clock() - startedAt) / 1000)}s`)
    mem.intake = null
    mem.woken = true
    mem.wake()
  })
}

/** Hourly: one `Bug` ticket for each Sentry issue and each alert that no ticket holds, and for each regressed issue that only closed tickets hold. */
const intake = async (env) => {
  const candidates = []
  const sentryToken = await env.keychain("orbit-sentry-token")
  // Sentry's Update an Issue endpoint needs event:write or event:admin (https://docs.sentry.io/api/events/update-an-issue/), and the read token has neither.
  const resolveToken = sentryToken === null ? null : await env.keychain("orbit-sentry-resolve-token")
  if (sentryToken === null) log(env, "intake", "skipped", "no orbit-sentry-token in the Keychain")
  else if (resolveToken === null) log(env, "intake", "resolve-skipped", "no orbit-sentry-resolve-token in the Keychain")
  if (sentryToken !== null) for (const issue of await sentryIssues(env.fetchJson, sentryToken)) {
    const candidate = sentryCandidate(issue)
    if (candidate !== null) candidates.push(candidate)
  }
  for (const key of REPOSITORY_KEYS) {
    const slug = env.slugOf(key)
    for (const [kind, path, describeAlert] of [
      ["Dependabot", "dependabot", (alert) => `${alert.security_advisory?.summary ?? "alert"} (${alert.dependency?.package?.name ?? "dependency"})`],
      ["Code scanning", "code-scanning", (alert) => `${alert.rule?.description ?? "alert"} (${alert.most_recent_instance?.location?.path ?? "file"})`],
      ["Secret scanning", "secret-scanning", (alert) => `${alert.secret_type_display_name ?? alert.secret_type ?? "secret"} alert`],
    ]) {
      let alerts = []
      try { alerts = JSON.parse(await env.gh(["api", `repos/${slug}/${path}/alerts?state=open&per_page=100`])) } catch (error) { log(env, "intake", "alerts-unread", `${kind} of ${slug}: ${error.message}`) }
      for (const alert of alerts) candidates.push({ repoKey: key, title: `${kind}: ${describeAlert(alert)}`.slice(0, 120), body: `${describeAlert(alert)}\n\n${alert.html_url}`, held: (text) => holds(text, alert.html_url), label: alert.html_url, finding: `alert ${alert.html_url}` })
    }
  }
  if (candidates.length === 0) return
  // A tick can end a queued finding while this run goes on. The issues below do not show its new ticket or notice, so this run never queues that finding again.
  const queuedBefore = new Set(readFindings(env.stateDir).map((entry) => entry.key))
  // Open and closed tickets both count, so a closed ticket keeps its issue from coming back, unless the issue regressed after the close.
  // A driver notice names a finding but holds none, so it is no ticket here. It still counts for the bound of findingGivenUp.
  const issues = JSON.parse(await env.gh(["issue", "list", "--repo", env.config.tickets.repository, "--state", "all", "--limit", "5000", "--json", "number,title,body,state,closedAt,createdAt,labels"]))
  const known = issues.filter((issue) => !isNotice(issue))
  const open = known.filter((ticket) => ticket.state === "OPEN")
  for (const found of candidates) {
    const named = known.filter((ticket) => found.held(`${ticket.title}\n${ticket.body}`))
    await backfillEvidence(env, sentryToken, found, named.filter((ticket) => ticket.state === "OPEN"))
    const earlier = named.length === 0 ? [] : regressionOf(found, named)
    if (earlier === null) {
      await settleFixed(env, resolveToken, found, named)
      continue
    }
    // A regressed issue that closed tickets name is filed after the driver resolved it in the fix release, or when no closed ticket has a merged fix. An event before the resolve is the live build without the fix.
    if (earlier.length > 0 && !(await settleFixed(env, resolveToken, found, named, { regressed: true }))) continue
    if (findingGivenUp(env, issues, found.finding, found.regressedAt ?? 0)) {
      log(env, "intake", "notice-held", found.label)
      continue
    }
    if (queuedBefore.has(found.finding)) continue
    log(env, "intake", "ticket", found.label)
    // The event read happens once for a finding that no queue entry or open ticket holds, so an hourly tick does not read it again.
    const candidate = found.issue === undefined || env.dryRun || findingHeld(env, open, found.finding) ? found : await withLatestEvent(env, sentryToken, found)
    const body = earlier.length === 0 ? candidate.body : `${candidate.body}\n\nThe issue regressed after the fix of ${earlier.map((number) => `#${number}`).join(", ")}.`
    if (!env.dryRun) fileFinding(env, open, { key: candidate.finding, title: candidate.title, body, labels: [`repo:${candidate.repoKey}`, "Bug"] })
  }
}

const noteReadError = (mem, error) => { mem.readErrors.push(error) }

/**
 * The tickets and the state of each repository. A repository that cannot be read after its half-size retry is `unknown` for this
 * tick, and the other repositories go on. The read fails when the tickets cannot be read or when no repository can.
 * Each failed read is a blind part of `health.json`, and it makes the tick no good tick. The tickets and the repositories read at once.
 * A failed ticket read fails the read before any repository result counts, as when the repositories read after it.
 */
const readWorld = async (env, mem) => {
  // The reap and the tick both read, so one part can fail twice in a tick. It is one blind part, and the first error stays the failure.
  const blind = (key, error) => {
    mem.health.failure ??= error
    if (!mem.health.blind.some((part) => part.key === key)) mem.health.blind.push({ key, detail: detailOf(error) })
  }
  // Taken before the reads: a note written during them is still a change, even when the order already holds it.
  const readAt = new Date(env.now()).toISOString()
  mem.proofWasLive = mem.proof !== null // These tickets can lack the record of a run that ends during the tick.
  const repositories = Promise.all(REPOSITORY_KEYS.map((key) => env.github.readRepositoryState(key, { knownNumbers: mem.known[key] ?? [] }).then((state) => ({ state }), (error) => ({ key, error }))))
  let tickets
  try { tickets = await env.github.readTickets() } catch (error) { noteReadError(mem, error); blind("tickets", error); throw error }
  const reads = await repositories
  const states = reads.flatMap((read) => (read.state ? [read.state] : []))
  const unknown = []
  for (const { key, error } of reads.filter((read) => read.error)) {
    noteReadError(mem, error)
    blind(key, error)
    log(env, key, "repository-unknown", error.message)
    unknown.push(key)
  }
  if (states.length === 0) throw new Error(`no repository could be read: ${mem.readErrors.at(-1).message}`)
  for (const state of states) mem.known[state.repositoryKey] = state.numbers
  for (const ticket of tickets) ticket.readAt = readAt
  return { tickets, states, unknown }
}

/**
 * The epoch milliseconds at which a rate limit resets: the latest reset of the exhausted core and GraphQL limits of `gh api rate_limit`,
 * or 0 when neither is exhausted or the read fails. A tick reads it once: `mem.health.resetAt` keeps it for `health.json`.
 */
const rateLimitReset = async (env, mem) => {
  mem.health.resetAt ??= (await rateLimitResetOf(env.gh, (error) => log(env, "tick", "rate-limit-unread", error.message))) ?? 0
  return mem.health.resetAt
}

/**
 * The wait after a tick, from `gh api rate_limit` (a read that costs no points). `read` is the read at the start of the tick. The `used` counter
 * that moved between the two reads is the cost of the tick, and the next tick spreads the points above the reserve over the time to the reset.
 * A tick that spent nothing (a held tick) or a limit that reset in between leaves the last cost. An unreadable limit gives `TICK_MS`.
 */
export const tickGap = async (env, mem, read) => {
  // A stale read never lowers the kept `used` of the window: `fresherBudget` keeps the highest one.
  const before = fresherBudget(mem.graphqlBudget, read ?? null)
  const after = fresherBudget(before ?? mem.graphqlBudget, await graphqlBudgetOf(env.gh, (error) => log(env, "tick", "rate-limit-unread", error.message)))
  if (after === null) return TICK_MS
  mem.graphqlBudget = after
  if (before !== null && before.reset === after.reset && after.used > before.used) mem.lastTickCost = after.used - before.used
  const wait = tickWaitMs({ tickMs: TICK_MS, remaining: after.remaining, reset: after.reset, now: env.now(), lastTickCost: mem.lastTickCost })
  if (wait > TICK_MS) log(env, "tick", "pace", `GraphQL points left ${after.remaining}, tick cost ${mem.lastTickCost}, next tick in ${Math.round(wait / 1000)}s`)
  return wait
}

/**
 * The pause between two ticks. A pause of `TICK_MS` ends at a worker exit, so a free slot starts at once. A longer pause, which protects the
 * shared GraphQL points, ignores that wake: its next tick is the cost that the pause pays for. A stop signal ends either pause.
 */
export const pauseBetweenTicks = async (env, mem, before, stopped = () => false) => {
  const wait = await tickGap(env, mem, before)
  if (wait <= TICK_MS) {
    if (!stopped() && !mem.woken) await env.sleep(TICK_MS, mem)
    return
  }
  const until = env.now() + wait
  while (!stopped() && env.now() < until) await env.sleep(until - env.now(), mem)
}

/**
 * Closes the reads of one tick. A rate limit holds the next tick until the reset. A third failed tick in a row holds each next tick
 * for 10 minutes, until one tick passes. A held tick reads nothing from GitHub.
 */
const settleReads = async (env, mem, { failed }) => {
  const errors = mem.readErrors
  mem.readErrors = []
  mem.failedTicks = failed ? mem.failedTicks + 1 : 0
  let until = errors.some(isRateLimited) ? await rateLimitReset(env, mem) : 0
  if (mem.failedTicks >= FAILED_TICKS_BEFORE_BACKOFF) until = Math.max(until, env.now() + BACKOFF_MS)
  mem.holdUntil = until
  if (until > env.now()) log(env, "tick", "hold", `GitHub reads wait until ${new Date(until).toISOString()}`)
}

/**
 * Sends SIGKILL to the process group of the worker that `${stem}.pid` names, only when no process holds that pid. A process that holds it
 * is a live worker or an unrelated program that reuses a stale pid, and its group is not a worker's. Once the leader is gone, the negative
 * pid reaches only its leftover children, because a group id is never reused while a member lives. A missing or unreadable file means
 * this process already ended the group.
 */
const killLeftoverGroup = (env, stem) => {
  let pid
  try { pid = JSON.parse(readFileSync(join(env.stateDir, `${stem}.pid`), "utf8")).pid } catch { return }
  if (Number.isInteger(pid) && !env.pidHeld(pid)) env.worker.killWorkerTree(pid, "SIGKILL")
}

/**
 * Reaps every worker whose launch record is on disk and whose process is gone, after a restart of the driver too. A tick
 * reaps before it reads GitHub for its own steps, so every later step reads what the reap wrote. The reap has its own
 * read, and it takes one only when a record waits. It returns the repositories that its read could not see. The record of each
 * waits for the next tick, so the tick treats each of them as unknown for the whole tick.
 */
const reapExits = async (env, mem) => {
  // A dry run writes nothing, so it leaves every record for the driver that runs. Until the account is known, a reading of a worker
  // belongs to no account, so the records wait for the tick that reads it.
  if (env.dryRun || mem.account === null) return []
  const gone = launchRecords(env).filter(({ stem }) => !workerRuns(env, mem, stem))
  if (gone.length === 0) return []
  const { tickets, states, unknown } = await readWorld(env, mem)
  for (const { stem, record } of gone) {
    // The record of a repository that this read could not see waits for the next tick.
    if (unknown.includes(record.repoKey)) continue
    rmSync(launchRecordPath(env, stem), { force: true })
    // A worker that this process did not wait for has no `finish` here to end the children it left in its group, and its pid file is still there.
    if (!mem.results.has(stem)) killLeftoverGroup(env, stem)
    rmSync(join(env.stateDir, `${stem}.pid`), { force: true })
    const killedBy = mem.orphans.get(stem)?.reason ?? null
    const result = mem.results.get(stem) ?? { ...exitFromLog(record), killed: killedBy, killReason: killedBy === null ? null : env.worker.KILL_REASONS[killedBy] }
    mem.results.delete(stem)
    mem.orphans.delete(stem)
    await reapExit(env, mem, tickets, states, { ...record, result }).catch((error) => log(env, `ticket#${record.ticketNumber}`, "error", error.message))
  }
  return unknown
}

/** The detached worktree of a coordinator run, on the current `origin/main` of the ui repository. It has no branch, so the worktree sweep keeps it. */
const runWorktree = async (env, { stem }) => {
  const repoPath = env.config.repos.ui
  const path = join(dirname(repoPath), "orbit-worktrees", "ui", stem)
  await gitText(env, repoPath, ["fetch", "origin", "main"])
  const listed = parseWorktreeList(await gitText(env, repoPath, ["worktree", "list", "--porcelain"])).some((entry) => resolve(entry.path) === resolve(path))
  if (listed) await gitText(env, path, ["checkout", "--detach", "origin/main"])
  else await gitText(env, repoPath, ["worktree", "add", "--detach", path, "origin/main"])
  return path
}

/** True while this process holds the run, or its pid file names a live run that an earlier driver process started. */
const runLive = (env, mem, { stem, slot }) => mem[slot] !== null || pidFileOf(env, stem) !== null

/**
 * Starts one headless coordinator run. The run takes no worker slot. It runs in its own worktree (`runWorktree`), not in the driver
 * worktree, so a driver switch does not wait for it. It runs on the login of `row` (a claude row with room, chosen by `runRowsOf`) with the coordinator model and the owner's gh login.
 * The start goes to `<stem>.json` before the launch, with `endedAt` null until the end of the run is recorded. A start that a hook
 * refused is no run: its row waits, `<stem>.json` goes back to the run before it, so no interval or retry wait counts the
 * start, and `onRefused` runs in place of `onExit`.
 */
const startRunOf = async (env, mem, run, invocationOf, { row = null, limits = null, state = null, onExit = null, onRefused = null } = {}) => {
  const { stem, slot, order } = run
  // The worker token cannot read the ticket repository, so the run uses the owner's gh login and never falls back to the worker token.
  const token = await env.worker.readOwnerToken({ parentEnvironment: process.env })
  if (token === null) return log(env, stem, "refused", "no owner gh login: run gh auth login")
  // The run uses the login of its row, because the slot, the block and the stop of that row gate it.
  const reviewer = row
  const configDirectory = reviewer === null || runnerOfAccount(mem, reviewer) !== "claude" ? null : claudeHomeOf(env.home, reviewer, rowOf(mem, reviewer))
  const invocation = invocationOf({ home: env.home, parentEnvironment: process.env, token, configDirectory })
  const worktree = await runWorktree(env, run)
  const startedAt = new Date(env.now()).toISOString()
  const logFile = join(env.stateDir, "logs", `${stem}-${startedAt.replace(/[:.]/g, "-")}.log`)
  const stateFile = join(env.stateDir, `${stem}.json`)
  const before = existsSync(stateFile) ? readFileSync(stateFile, "utf8") : null
  writeFileSync(stateFile, `${JSON.stringify({ startedAt, logFile, endedAt: null, ...state })}\n`)
  const running = env.worker.launch({ invocation, worktree, order, logFile, pidFile: join(env.stateDir, `${stem}.pid`), ...(limits === null ? {} : { limits }) })
  log(env, stem, "launch", reviewer ?? MAIN)
  mem[slot] = running.then(async (result) => {
    log(env, stem, "exit", String(result.exitCode ?? result.spawnError ?? result.killReason ?? "none"))
    // With no row no hold gates the next start, so the start record stays and its interval applies.
    const refused = reviewer === null ? null : result.result?.refusedStart ?? null
    if (refused !== null) {
      holdRefused(env, mem, reviewer, refused, stem)
      if (before === null) rmSync(stateFile, { force: true })
      else writeFileSync(stateFile, before)
      onRefused?.()
    } else if (onExit !== null) {
      // The slot stays held until `onExit` settles the run, so no second run starts on the same finding.
      await onExit(result, { startedAt, logFile, row: reviewer }).catch((error) => log(env, stem, "error", error.message))
    }
    mem[slot] = null
    mem.woken = true
    mem.wake()
  })
}

/** Writes the result of a proof on its ticket. A failed proof parks the ticket, and so does the last try with no result. */
const recordProof = async (env, tickets, ticket, last, { outcome, text }) => {
  const { kind, line } = PROOF_RECORDS[outcome]
  const body = marked(kind, `${line(last.number)}\n\n${text}`)
  await env.github.comment("tickets", ticket.number, body)
  ticket.comments.push({ kind, body, createdAt: new Date(env.now()).toISOString() })
  log(env, `ticket#${ticket.number}`, `proof-${outcome}`, oneLine(text))
  const tries = proofRecords(ticket, last, "blocked").filter((entry) => Date.parse(entry.createdAt) > newestOf(ticket.comments, PARKED)).length
  if (outcome === "passed" || (outcome === "blocked" && tries < PROOF_TRIES)) return
  const reason = outcome === "failed" ? `the staging proof failed: ${text}` : `the staging proof gave no result in ${tries} tries: ${text}`
  await parkTicket(env, tickets, [], { ticket, repoKey: ticket.repoKey, reason })
}

/** Records the answer of an ended proof run, then writes its end, which releases staging. A usage limit or a sign-in failure is no answer. */
const endProof = async (env, tickets, saved, result) => {
  const ticket = tickets.find((entry) => entry.number === saved.ticket)
  if (ticket !== undefined && result?.result?.usageLimitReached !== true && result?.result?.authenticationFailed !== true) {
    await recordProof(env, tickets, ticket, { number: saved.pullNumber }, parseProofAnswer(resultText(tailOf(saved.logFile))))
  }
  writeFileSync(join(env.stateDir, `${PROOF_RUN.stem}.json`), `${JSON.stringify({ ...saved, endedAt: new Date(env.now()).toISOString() })}\n`)
}

/** What keeps a proof from its start: a staging release that runs, or another run against staging. */
const stagingBusy = (env) => {
  const train = readTrainState(env.stateDir).train
  if (env.releaseRunning || (train?.status === "running" && train.steps.some((step) => step.kind === "release" && step.environment === "staging" && ["dispatching", "dispatched"].includes(step.state)))) return "a staging release runs"
  return liveHold(env.stateDir, env.now()) === null ? null : "an eval run holds staging"
}

/**
 * Starts the staging proof of the first queued ticket whose merge staging serves, on a claude row with room, and asks the release
 * train for a merge that staging does not serve. Reaps an unrecorded run first. One proof runs at a time.
 */
const startProof = async (env, mem, { tickets, blocked, row }) => {
  if (!env.driverWorktree || mem.proofWasLive || runLive(env, mem, PROOF_RUN)) return
  const saved = readRunState(env.stateDir, PROOF_RUN)
  if (saved !== null && saved.endedAt === null) return endProof(env, tickets, saved, null)
  const { stem } = PROOF_RUN
  for (const { ticket, items, last } of mem.proofDue.values()) {
    const wait = (reason) => logChange(env, mem, { scope: `wait ${stem} ${ticket.number}`, signature: reason, item: `ticket#${ticket.number}`, action: "proof-wait", reason })
    if (isQueuePaused(readWorkQueue(env.stateDir), ticket.number)) continue
    const serves = await stagingServes(env, ticket.repoKey, last.mergeCommit.oid).catch((error) => error.message)
    if (serves !== true) {
      const asked = mem.proofAsked.get(ticket.number) ?? { since: env.now(), at: 0 }
      mem.proofAsked.set(ticket.number, asked)
      if (env.now() - asked.since >= PROOF_SERVE_MS) {
        mem.proofAsked.delete(ticket.number)
        await recordProof(env, tickets, ticket, last, { outcome: "blocked", text: "staging did not serve the merge commit in 24 hours" })
      } else if (env.now() - asked.at >= HOUR_MS) {
        asked.at = env.now()
        requestTrain(env.stateDir)
      }
      wait(`staging does not serve its merge yet${serves === false ? "" : `: ${serves}`}`)
      continue
    }
    const busy = blocked ?? stagingBusy(env)
    if (busy !== null) return wait(busy)
    mem.proofAsked.delete(ticket.number)
    const order = proofOrder({ ticket, pull: last, items, measure: measureOf(ticket.body)?.text ?? "none" })
    // The train reads the start record, so no release tick runs until it is on disk.
    env.releaseRunning = true
    try {
      await startRunOf(env, mem, { ...PROOF_RUN, order }, env.worker.proofInvocation, {
        row,
        limits: PROOF_LIMITS,
        state: { ticket: ticket.number, pullNumber: last.number, until: new Date(env.now() + PROOF_LIMITS.hardCeilingMs).toISOString() },
        onExit: async (result, meta) => {
          await stopForRun(env, mem, meta.row, result, "a worker")
          await endProof(env, await env.github.readTickets(), readRunState(env.stateDir, PROOF_RUN), result)
        },
      })
    } finally {
      env.releaseRunning = false
    }
    return
  }
}

const questionsLogOf = (stateDir, startedAt) => join(stateDir, "logs", `${QUESTIONS_RUN.stem}-${String(startedAt ?? "").replace(/[:.]/g, "-")}.log`)

const questionsBefore = (env, tickets) => tickets.filter((ticket) => ticket.labels.includes(OWNER)).map((ticket) => ({
  number: ticket.number, title: ticket.title, answerAt: ownerDecisionAt(env, ticket), questionAt: newestOf(ticket.comments, "owner-question"),
}))

/** Writes the end of a `/questions --auto` run to `questions.json` and writes its Rotinas result file. */
const endQuestionsRun = async (env, saved, exit, afterTickets = null) => {
  const { startedAt } = saved
  const logFile = saved.logFile ?? questionsLogOf(env.stateDir, startedAt)
  let logText = ""
  try { logText = readFileSync(logFile, "utf8") } catch { /* a mock run writes no log */ }
  const after = afterTickets ?? await env.github.readTickets().catch(() => null)
  const endedAt = new Date(env.now()).toISOString()
  const owner = env.config.tickets.projectOwner
  const { state, runResult } = questionsRunSummary({ startedAt, endedAt, exit, logText, before: saved.before ?? [], after, owner, linkOf: (number) => issueLink(env, number) })
  writeFileSync(join(env.stateDir, `${QUESTIONS_RUN.stem}.json`), `${JSON.stringify(state)}\n`)
  await Promise.resolve(env.writeQuestionsResult?.(runResult)).catch((error) => log(env, QUESTIONS_RUN.stem, "result-error", error.message))
  log(env, QUESTIONS_RUN.stem, "result", `${state.outcome}: ${state.answered.length} answered, ${state.sentToOwner.length} sent to owner, ${state.failed.length} failed`)
  return state
}

/**
 * Starts one `/questions --auto` run when no run is live and a held item has a `needs-owner` report newer than the last run. While
 * held items remain, it also starts one after a failed run, and 2 hours after the end of a good run. Reaps an unended run first.
 */
const startQuestions = async (env, mem, { tickets, states, blocked, row }) => {
  if (!env.driverWorktree || runLive(env, mem, QUESTIONS_RUN)) return
  let saved = readRunState(env.stateDir, QUESTIONS_RUN)
  if (saved !== null && (saved.endedAt === null || (!("endedAt" in saved) && existsSync(questionsLogOf(env.stateDir, saved.startedAt))))) {
    saved = await endQuestionsRun(env, saved, null, tickets)
  }
  const startedAt = Number.isFinite(Date.parse(saved?.startedAt)) ? Date.parse(saved.startedAt) : 0
  const allHeld = heldWithNewReport(env, tickets, states, 0, { includeAsked: true })
  const due = saved?.outcome === "error" || env.now() - Date.parse(saved?.endedAt ?? saved?.startedAt) > QUESTIONS_EVERY_MS
  const held = due ? allHeld : heldWithNewReport(env, tickets, states, startedAt)
  if (held.length === 0) return
  const { stem } = QUESTIONS_RUN
  if (blocked !== null) return logChange(env, mem, { scope: `wait ${stem}`, signature: blocked, item: stem, action: "wait", reason: `${blocked}: ${held.join(", ")}` })
  const before = questionsBefore(env, tickets)
  await startRunOf(env, mem, QUESTIONS_RUN, env.worker.questionsInvocation, {
    row,
    state: { before },
    onExit: async (result, meta) => {
      await stopForRun(env, mem, meta.row, result, "a worker")
      await endQuestionsRun(env, { ...meta, before }, result)
    },
  })
}

/** The open tickets and pull requests that carry `parked`, each with its name and the time of its newest `parked` comment, or 0. */
const parkedItems = (tickets, states) => {
  const parked = (name, item) => (item.labels.includes(PARKED) ? [{ name, parkedAt: newestOf(item.comments, PARKED) }] : [])
  return [
    ...tickets.flatMap((ticket) => parked(`ticket#${ticket.number}`, ticket)),
    ...states.flatMap((state) => state.pulls.flatMap((pull) => parked(`${state.repositoryKey}#${pull.number}`, pull))),
  ]
}

/** Writes the end of a harness review beside its start. `goodEndAt` stays null unless the review ended well. */
const recordReviewEnd = (env, { startedAt, logFile }, good) => {
  const endedAt = new Date(env.now()).toISOString()
  const record = { startedAt, logFile, endedAt, goodEndAt: good ? endedAt : null }
  writeFileSync(join(env.stateDir, `${HARNESS_REVIEW_RUN.stem}.json`), `${JSON.stringify(record)}\n`)
  return record
}

/**
 * The end of the last good harness review in epoch milliseconds, or 0. No process saw the exit of a review that outlived its driver,
 * so the result line of its log decides.
 */
const lastGoodReview = (env) => {
  let saved = readRunState(env.stateDir, HARNESS_REVIEW_RUN)
  if (saved === null) return 0
  if (!saved.endedAt) {
    const logFile = saved.logFile ?? join(env.stateDir, "logs", `${HARNESS_REVIEW_RUN.stem}-${String(saved.startedAt).replace(/[:.]/g, "-")}.log`)
    const text = existsSync(logFile) ? readFileSync(logFile, "utf8") : ""
    const { hasResult, isError } = parseQuestionsLog(text)
    saved = recordReviewEnd(env, { ...saved, logFile }, hasResult && !isError && !workerApi.finalResult(text).refusedStart)
  }
  return Date.parse(saved.goodEndAt) || 0
}

/**
 * Starts one `/ticket --auto --parked` run, the harness review, when an open item carries `parked`, no review is live and either an
 * item was parked after the last good review started or that review ended more than 24 hours ago. A review that did not end well
 * starts again on the next free tick. It starts on the first claude row with room (`runRowsOf`). No owner run starts it, and the driver
 * sends no notice for it.
 */
const startHarnessReview = async (env, mem, { tickets, states, blocked, row }) => {
  if (!env.driverWorktree || runLive(env, mem, HARNESS_REVIEW_RUN)) return
  const parked = parkedItems(tickets, states)
  if (parked.length === 0) return
  if (env.now() - lastGoodReview(env) <= HARNESS_REVIEW_EVERY_MS) {
    const reviewStartedAt = Date.parse(readRunState(env.stateDir, HARNESS_REVIEW_RUN).startedAt)
    if (parked.every((item) => item.parkedAt <= reviewStartedAt)) return
  }
  const { stem } = HARNESS_REVIEW_RUN
  if (blocked !== null) return logChange(env, mem, { scope: `wait ${stem}`, signature: blocked, item: stem, action: "wait", reason: `${blocked}: ${parked.map((item) => item.name).join(", ")}` })
  await startRunOf(env, mem, HARNESS_REVIEW_RUN, env.worker.harnessReviewInvocation, {
    row,
    onExit: async (result, meta) => {
      const good = result.exitCode === 0 && !result.killReason && !result.result?.refusedStart && result.result?.usageLimitReached !== true
      recordReviewEnd(env, meta, good)
      await stopForRun(env, mem, meta.row, result, "a worker")
    },
  })
}

/**
 * Writes `health.json` at the end of a tick, so a check outside the driver sees a blind or stuck driver. A held tick reads nothing
 * from GitHub, so it keeps the last record and moves only `writtenAt`. A dry run writes nothing. A failed write never fails the tick.
 */
const writeTickHealth = async (env, mem) => {
  if (env.dryRun) return
  const { read, green, merged, blind, failure, held } = mem.health
  try {
    const previous = readHealth(env.stateDir)
    if (held && previous !== null) return writeHealth(env.stateDir, { ...previous, writtenAt: new Date(env.now()).toISOString() })
    const errorClass = failure === null ? null : errorClassOf(failure)
    const resetAt = errorClass === "rate-limit" ? await rateLimitReset(env, mem) : 0
    writeHealth(env.stateDir, healthRecord({
      previous, now: env.now(), merged, blind,
      read: read === null ? null : { ...read, green },
      slow: mem.slow === null ? null : [...mem.slow.values()],
      failure: failure === null ? null : { errorClass, detail: detailOf(failure), rateLimitedUntil: resetAt === 0 ? null : new Date(resetAt).toISOString() },
    }))
  } catch (error) {
    log(env, "health", "error", error.message)
  }
}

/** Runs one tick and writes `health.json`, whether the tick ends or throws. */
export const tick = async (env, mem) => {
  mem.health = newHealth()
  try {
    return await runTick(env, mem)
  } catch (error) {
    mem.health.failure ??= error
    throw error
  } finally {
    await writeTickHealth(env, mem)
  }
}

/** True when `row` owes a probe on this tick. */
const owesProbe = (env, mem, row, pace, paused) => {
  const { name } = row
  // A row with 0 workers takes no probe. The main row still probes while the driver is paused, because its probe ends the pause.
  if (row.workers === 0 && !(name === MAIN && paused)) return false
  const state = stateOf(mem, name)
  const isGemini = runnerOfAccount(mem, name) === "gemini"
  const probeDue = state.lastProbeAt === null || env.now() - state.lastProbeAt >= HOUR_MS
  // A Gemini log holds no weekly reading, so a gemini row reads `/usage` again each hour. That probe takes no model turn.
  const unlogged = isGemini && (state.reading === null || env.now() - state.reading.at >= HOUR_MS)
  const owed = pace.state === "unknown" || pace.state === "reset" || state.probeOwed || pace.limitedUntil !== null || unlogged || (name === MAIN && paused && pace.running === 0)
  // The first probe after a reset does not wait for the hour. One that gives no new week repeats each hour.
  const expired = pace.state === "reset" && (state.lastProbeAt ?? 0) < pace.resetsAt * 1000
  return !(pace.weekly && !isGemini) && pace.state !== "absent" && (expired || (probeDue && owed))
}

/**
 * True when the row that holds the Pullfrog secret is stopped on this tick, or when the Claude login could not be read so its
 * saved pace is unknown. Runs an owed probe of that row once so the push step and `planPullRequests` read the same stop state.
 */
const reviewerStoppedAt = async (env, mem, tickets, running, status) => {
  if (status?.loggedIn !== true) return true
  readRunningReadings(env, mem, running)
  const reviewer = holderOf(env, mem)
  const row = reviewer === null ? null : rowOf(mem, reviewer)
  if (row === null) return false
  const allowances = readAllowances(env)
  let paces = decidePaces(env, mem, running, allowances)
  if (!env.dryRun && owesProbe(env, mem, row, paces[reviewer], pauseIssue(tickets))) {
    await runProbe(env, mem, tickets, reviewer).catch((error) => log(env, "probe", "error", error.message))
    paces = decidePaces(env, mem, running, allowances)
  }
  return holderStopped(paces, reviewerOf(mem), reviewer)
}

/** One tick: rebuild the state, reap exits, act on pull requests, run the owner-work notices, admit, and start the hourly intake. */
const runTick = async (env, mem) => {
  const startedAt = env.clock()
  const phases = []
  let phaseAt = startedAt
  const markPhase = (name) => { const now = env.clock(); phases.push({ name, ms: now - phaseAt }); phaseAt = now }
  env.lines = []
  env.reads = new Map()
  // The rows of the earlier tick are stale. Until this tick sets its own, no claude call runs, also not on the row main.
  env.claudeRows = null
  await ensureGeminiCheck(env, mem)
  // A change of the table applies on the next tick, with no restart.
  mem.rows = rowsOf(env)
  await sendPending(env)
  await enforceOrphanClocks(env, mem)
  for (const run of COORDINATOR_RUNS) enforceRunCeiling(env, mem, run)
  if (env.now() < mem.holdUntil) {
    logChange(env, mem, { scope: "tick held", signature: mem.holdUntil, item: "tick", action: "held", reason: `GitHub reads wait until ${new Date(mem.holdUntil).toISOString()}` })
    mem.health.held = true
    return { retried: true, held: true }
  }
  // The workers that run when the read starts keep their slots for this whole tick, whatever the read shows.
  const running = runningWorkers(env, mem)
  const status = await readAccount(env, mem)
  await readWorkerAccount(env, mem)
  // Before the first judge call of the tick (the reap, the pushes and the questions), so no call reads the rows of an earlier tick or none.
  armClaudeRows(env, mem, decidePaces(env, mem, running))
  // Before the state read, so each pull request reads the protection that the file asks for.
  await syncRequiredChecks(env, mem)
  markPhase("setup")
  await repairBoard(env).catch((error) => log(env, "board", "repair-error", error.message))
  let world
  try {
    const unseen = await reapExits(env, mem)
    markPhase("reap")
    world = await readWorld(env, mem)
    // A push can move a head or open a pull request, so the plan then reads the world again.
    if (await pushFinished(env, mem, world, { running, status })) world = await readWorld(env, mem)
    world.states = world.states.filter((state) => !unseen.includes(state.repositoryKey))
    markPhase("read")
  } catch (error) {
    log(env, "tick", "retry", error.message)
    // A read that failed already holds the failure. Its gh error names the cause, and the wrapped error of `readWorld` does not replace it.
    mem.health.failure ??= error
    // A failed read that the read itself did not note (a failure of the reap) still counts as a failed tick.
    if (mem.readErrors.length === 0) noteReadError(mem, error)
    await settleReads(env, mem, { failed: true })
    return { retried: true }
  }
  const { tickets, states } = world
  // Before any plan reads the ticket: a re-plan that a failed post left short gets its missing note or parts.
  if (!env.dryRun) await resumeReplans(env, tickets).catch((error) => log(env, "replan", "resume-error", error.message))
  await settleQuestions(env, mem, tickets, states)
  await settleLockGrants(env, tickets, states)
  await unparkEnded(env, mem, tickets, states)
  const account = await trackAccount(env, mem, tickets, status)
  const paused = pauseIssue(tickets)
  if (account.ok) readRunningReadings(env, mem, running)
  const allowances = readAllowances(env)
  let paces = decidePaces(env, mem, running, allowances)
  // One probe for each account, only at a start with no reading, or each hour while the driver is paused or the account is stopped
  // by a usage limit. The weekly stop runs no probe on a claude row, while a gemini row still reads `/usage` each hour. The pause is the main account's: Pullfrog runs on it.
  for (const row of mem.rows) {
    const { name } = row
    if (!account.ok || env.dryRun || !owesProbe(env, mem, row, paces[name], paused)) continue
    await runProbe(env, mem, tickets, name).catch((error) => log(env, "probe", "error", error.message))
    paces = decidePaces(env, mem, running, allowances)
  }
  // The weekly stop of the declared Reviewer row has an issue that is the owner's to lift, whoever holds the secret.
  // The row that holds the secret decides the hold of Pullfrog requests, because Pullfrog runs on its login.
  const declared = reviewerOf(mem)
  const reviewer = await settleReviewer(env, mem, { declared, paces, tickets })
  if (account.ok && declared !== null) await syncStop(env, tickets, paces[declared], { holdsPullfrog: paces[reviewer].key === paces[declared].key })
  // Only the Pullfrog request hold reads the holder. The questions, harness review and finding runs pick their own row (`runRowsOf`).
  const reviewerStopped = holderStopped(paces, declared, reviewer)
  markPhase("settle")
  const names = mem.rows.map((row) => row.name)
  const stoppedAll = names.every((name) => paces[name].state === "absent" || paces[name].stopped)
  const free = Object.fromEntries(names.map((name) => [name, paces[name].free]))
  // The probes can change a pace, so the rows are set again. A row that a call marked in this tick stays marked.
  armClaudeRows(env, mem, paces)
  publishClaudeRows(env, mem, paces)
  // A live finding run holds one slot of the row that it started on.
  const findingRow = mem.findingRow ?? declared
  if (findingRow !== null && findingRow in free && runLive(env, mem, FINDING_RUN)) free[findingRow] = Math.max(0, free[findingRow] - 1)
  const sumFree = (rowNames) => rowNames.reduce((total, name) => total + free[name], 0)
  const claudeRoom = () => sumFree(mem.rows.filter((row) => row.runner === "claude").map((row) => row.name))
  const atLine = names.some((name) => paces[name].overLine) && names.every((name) => paces[name].state === "absent" || paces[name].stopped || paces[name].overLine)
  const full = stoppedAll ? "the weekly usage stop holds every worker" : atLine ? "every account is at the line of its day or stopped" : "every free worker slot is taken"
  // The plan of this tick can open the pause issue, so each launch reads the hold again.
  const held = () => paused || pauseIssue(tickets) || !account.ok
  // A launch takes the row with the most free slots, the first one in table order on a tie.
  // A plan that found a Pullfrog limit sets `limitSeen` before the pause applies: no early launch runs, and no launch uses a row that the limit stops.
  const limitSeen = { found: false, rows: new Set() }
  // The tickets whose order reached `startWorker` and kept its launch. Each other early order goes back to the late admission.
  const reached = new Set()
  const limitStop = (name = [...limitSeen.rows][0]) => (name === declared ? "a Pullfrog limit stops the main account" : `a Pullfrog limit stops the ${name} account`)
  // A fix order goes to the row of its build session when it has a free slot, so it resumes. An order on the coordinator model needs a claude row.
  // An order that runs on any row leaves the claude rows to the `claudeAhead` coordinator orders after it, while another row is open.
  const rowFor = (order, claudeAhead = 0) => {
    const isClaude = (name) => runnerOfAccount(mem, name) === "claude"
    const open = (name) => free[name] > 0 && (!takesClaudeOnly(order) || isClaude(name)) && !limitSeen.rows.has(name)
    const candidates = names.filter(open)
    const reserved = !takesClaudeOnly(order) && claudeAhead > 0 && claudeRoom() <= claudeAhead && candidates.some((name) => !isClaude(name))
    const allowed = reserved ? candidates.filter((name) => !isClaude(name)) : candidates
    const own = sessionAccountOf(mem, order)
    return own !== null && allowed.includes(own) ? own : [...allowed].sort((left, right) => free[right] - free[left])[0] ?? null
  }
  // The reason that each order of a ticket did not launch, by ticket number, when no row took it or its start refused it.
  const unlaunched = new Map()
  // Returns the reason that an order did not launch (the list stopped, or an order waited), or null.
  const launchAll = async (launchable, { early = false } = {}) => {
    let waits = null
    for (const [index, order] of launchable.entries()) {
      if (held()) return "the driver is paused"
      if (early && limitSeen.found) return limitStop()
      const name = rowFor(order, launchable.slice(index + 1).filter(takesClaudeOnly).length)
      if (name === null) {
        if (limitSeen.found) return limitStop()
        if (takesClaudeOnly(order)) { waits = CLAUDE_ONLY_WAIT; unlaunched.set(order.ticket.number, CLAUDE_ONLY_WAIT) }
        continue
      }
      // A park in this tick (the act step or admission) comes after the plan of a sibling pull request, so its order stops here.
      if (order.ticket.labels.includes(PARKED)) { log(env, `ticket#${order.ticket.number}`, "skip", `${order.kind} on ${order.pull?.headRef ?? order.branch}: the ticket is parked`); unlaunched.set(order.ticket.number, "the ticket is parked"); continue }
      reached.add(order.ticket.number)
      // A plan can find a limit while a start runs. With a second account, a start on the main account then launches no worker.
      let refused = null
      const refusal = () => (refused = limitSeen.rows.has(name) && knownAccounts(mem).length > 1 ? limitStop(name) : null)
      const reason = await startWorker(env, mem, order, name, refusal).catch((error) => (log(env, `ticket#${order.ticket.number}`, "error", error.message), error.message))
      if (refused !== null) { reached.delete(order.ticket.number); return refused }
      if (reason === null) { free[name] -= 1; unlaunched.delete(order.ticket.number) } else unlaunched.set(order.ticket.number, reason)
    }
    return waits
  }
  const planning = pullActions(env, mem, states, tickets, { running, stopped: reviewerStopped, confirm: confirmGate(env, mem, states, reviewer), limitSeen })
  planning.catch(() => { /* The `await planning` below throws this failure. This handler only covers the wait before that await. */ })
  // No ticket below another one in rank order takes a slot while the higher one can start. While the plan is slow, the driver cannot tell which
  // open pull request needs a fix order, so a free slot takes an admitted build order only for a ticket that ranks above every such pull request.
  const admitted = { chosen: [], decisions: new Map() }
  const slotsAtStart = sumFree(names)
  if (!env.dryRun && !held() && slotsAtStart > 0 && !await settledWithin(planning, env.planWindowMs ?? PLAN_WINDOW_MS) && !held() && !limitSeen.found) {
    log(env, "tick", "early-launch", `the pull request plan runs, ${slotsAtStart} free slot(s) take build orders of the tickets above every open pull request`)
    // A tick that ends before its plan lets the next tick act on the same pull requests again, so this failure never ends the tick.
    Object.assign(admitted, await admit(env, mem, tickets, states, { running, room: slotsAtStart, full, claudeRoom: claudeRoom(), before: planCeiling(env, tickets, states, running) }).catch((error) => (log(env, "tick", "early-launch-error", error.message), {})))
    await launchAll(admitted.chosen, { early: true })
  }
  const orders = await planning
  // A plan that read a failed Pullfrog login marked the holder bad: the role moves in this tick, and the next tick sends the request again.
  if (reviewer !== null && mem.badLogins.has(reviewer)) await settleReviewer(env, mem, { declared, paces, tickets })
  // A good read is the read of this tick with each open pull request checked against the bar. The read of a reap alone does not count.
  if (mem.health.failure === null) mem.health.read = { openPulls: states.reduce((total, state) => total + state.pulls.length, 0) }
  await settleReads(env, mem, { failed: false })
  await ownerWorkNotices(env, mem, tickets)
  reportPriorityBlocked(env, mem, tickets)
  markPhase("plan")
  mem.mergedReadsLeft = MERGED_READS_PER_TICK
  mem.mergedReadThisTick.clear()
  mem.proofDue.clear()
  const closed = await closeFinishedTickets(env, mem, tickets, states)
  markPhase("close")
  const holdReason = paused || pauseIssue(tickets) ? "the driver is paused" : account.ok ? null : account.reason
  const room = holdReason ? 0 : sumFree(names)
  // Two pull requests of one ticket can end their ladders in one tick, and one re-plan run serves the ticket. They apply a change one at a time.
  const taken = new Set()
  const onePerTicket = (order) => (order.kind !== "replan" && order.kind !== "apply-comment") || (!taken.has(`${order.kind} ${order.ticket.number}`) && taken.add(`${order.kind} ${order.ticket.number}`))
  const stillOpen = tickets.filter((ticket) => !closed.has(ticket.number))
  const placeOf = rankPlaces(env, stillOpen)
  // A fix order and a build order share one rank order, the one of their tickets. A fix order goes before a build order of the same ticket.
  const fixCandidates = room === 0 ? [] : orders.filter((order) => !running.branches.has(order.pull.headRef) && !preparationHeld(env, mem, order.repoKey, order.pull.headRef) && onePerTicket(order)).sort((left, right) => placeOf(left) - placeOf(right) || left.pull.number - right.pull.number)
  // A fix order on the coordinator model needs a claude slot, so it never crowds a Gemini slot out of the room.
  const fixOrders = withinClaudeRoom(fixCandidates, claudeRoom()).slice(0, room)
  const { chosen, decisions: later } = holdReason ? { chosen: [], decisions: new Map() } : await admit(env, mem, stillOpen, states, { running, room, full, skip: reached, claudeRoom: claudeRoom(), fixes: fixOrders })
  const decisions = new Map([...admitted.decisions, ...later])
  for (const ticket of tickets) {
    const decision = closed.has(ticket.number) ? "close" : holdReason ? `wait: ${holdReason}` : decisions.get(ticket.number) ?? "wait"
    env.lines.push(`ticket ${env.config.tickets.repository}#${ticket.number}: ${decision}`)
    // A needs:owner decision logs itself in `needsOwner`. Outside `--dry-run` the wait reason logs once when it changes.
    if (!env.dryRun && decision.startsWith("wait")) logChange(env, mem, { scope: `wait ticket#${ticket.number}`, signature: decision, item: `ticket#${ticket.number}`, action: "wait", reason: decision.replace(/^wait:? ?/, "") })
  }
  if (env.dryRun) env.lines.push(await nextTicketLine(env, mem, stillOpen, states, running))
  markPhase("admit")
  if (!env.dryRun) {
    const stoppedBy = await launchAll([...fixOrders, ...chosen].sort((left, right) => placeOf(left) - placeOf(right)).slice(0, room))
    // A ticket line never says admit for an order that no launch reached, and it names the reason that a row did not take the order.
    for (const { ticket } of chosen.filter((order) => !reached.has(order.ticket.number) || unlaunched.has(order.ticket.number))) {
      const prefix = `ticket ${env.config.tickets.repository}#${ticket.number}: `
      const decision = `wait: ${unlaunched.get(ticket.number) ?? stoppedBy}`
      env.lines[env.lines.findIndex((line) => line.startsWith(prefix))] = `${prefix}${decision}`
      logChange(env, mem, { scope: `wait ticket#${ticket.number}`, signature: decision, item: `ticket#${ticket.number}`, action: "wait", reason: decision.replace(/^wait: /, "") })
    }
    markPhase("launch")
    // The questions run, the harness review and the finding run start on the first claude row with room, the row `main` first.
    const runRows = runRowsOf(mem, paces, new Set([...limitSeen.rows, ...(env.claudeRows ?? []).filter((entry) => entry.marked).map((entry) => entry.name)]))
    const runBlock = holdReason ?? (runRows.length > 0 ? null : limitSeen.rows.size > 0 ? limitStop() : "no claude row has room")
    await startProof(env, mem, { tickets, blocked: runBlock, row: runRows[0] ?? null }).catch((error) => log(env, PROOF_RUN.stem, "error", error.message))
    await startQuestions(env, mem, { tickets, states, blocked: runBlock, row: runRows[0] ?? null }).catch((error) => log(env, QUESTIONS_RUN.stem, "error", error.message))
    await startHarnessReview(env, mem, { tickets, states, blocked: runBlock, row: runRows[0] ?? null }).catch((error) => log(env, HARNESS_REVIEW_RUN.stem, "error", error.message))
    await startFinding(env, mem, { blocked: runBlock, free, row: runRows.find((name) => (free[name] ?? 0) > 0) ?? null }).catch((error) => log(env, FINDING_RUN.stem, "error", error.message))
    markPhase("questions")
    // The driver never idles with budget: a free main slot, no admissible order and an empty finding queue send it to look for work.
    const idle = runBlock === null && fixOrders.length + chosen.length === 0 && (free[declared] ?? 0) > 0 && readFindings(env.stateDir).length === 0 && !runLive(env, mem, FINDING_RUN)
    if (idle && env.now() - mem.lastFindAt >= FINDER_EVERY_MS) {
      const rung = await findOwnWork(env, mem).catch((error) => (log(env, "finder", "error", error.message), null))
      if (rung !== null) await startFinding(env, mem, { blocked: runBlock, free, row: declared }).catch((error) => log(env, FINDING_RUN.stem, "error", error.message))
    }
    markPhase("finder")
    // Last of the tick's launches: no worker or run waits for the sweep.
    await sweepWorktrees(env, mem, states).catch((error) => log(env, "worktrees", "error", error.message))
    markPhase("sweep")
  }
  mem.lastIntakeAt ??= readLastIntake(env.stateDir)
  if (!env.dryRun && env.now() - mem.lastIntakeAt >= HOUR_MS) startIntake(env, mem)
  if (!env.dryRun && env.now() - mem.lastJudgeAt >= HOUR_MS) judgeStages(env, mem)
  markPhase("intake")
  logPace(env, paces, startedAt, phases)
  appendStageTimes(env, mem, [{ at: new Date(env.now()).toISOString(), key: "tick", ms: env.clock() - startedAt, item: "tick" }])
  if (env.dryRun && env.driverWorktree) env.lines.push(await pinLine(env).catch((error) => `driver pin unreadable (${error.message})`))
  if (env.dryRun) for (const line of env.lines) env.log(line)
  forgetUnseen(mem)
  const switched = await switchDriver(env, mem).catch((error) => (log(env, "driver", "switch-error", error.message), false))
  return { retried: false, lines: env.lines, switched }
}

const shortSha = (sha) => sha.slice(0, 9)

/**
 * The ticket writes of the release train: a held step and a stopped train each get one harness Bug ticket. No build clears a
 * held step (a paid eval gate, a Terraform step, a missing credential), so its ticket carries `owner-work` from the start.
 */
const releaseTickets = (env) => ({
  bug: async ({ title, body, repoKey }) => {
    // A stop that an earlier call already filed (its number was lost) keeps its one ticket.
    const open = JSON.parse(await env.gh(["issue", "list", "--repo", env.config.tickets.repository, "--state", "open", "--label", "Bug", "--json", "number,title", "--limit", "100"]))
    const known = open.find((ticket) => ticket.title === title)
    if (known) return known.number
    const created = await createKept(env, { title, body, labels: [`repo:${repoKey}`, "Bug"] })
    await say(env, { key: `issue ${created.number}`, lines: ["⚠️ Uma release do Orbit parou.", cut(title, DETAIL_LIMIT)], link: issueLink(env, created.number) })
    return created.number
  },
  hold: async ({ title, reason }) => {
    const open = JSON.parse(await env.gh(["issue", "list", "--repo", env.config.tickets.repository, "--state", "open", "--label", "harness", "--json", "number,title", "--limit", "100"]))
    const known = open.find((ticket) => ticket.title === title)
    if (known) return known.number
    const created = await createKept(env, { title, body: reason, labels: [...HARNESS_BUG_LABELS, OWNER_WORK] })
    await say(env, { key: `issue ${created.number}`, lines: ["⚠️ Um passo de release do Orbit está esperando.", cut(reason, DETAIL_LIMIT)], link: issueLink(env, created.number) })
    // The notice record stops the second message that `ownerWorkNotices` sends for an `owner-work` ticket with none.
    await env.github.comment("tickets", created.number, marked("notice", "No build can clear this release step. It is ready for your session, which closes the ticket after the step."))
    return created.number
  },
})

/** The pause between two release ticks of the release loop. */
export const RELEASE_LOOP_MS = 60 * 1000

/**
 * One tick of the release train: the driver releases every platform on its cadence, staging then production. One lock holds the
 * state of the train, so a call while another call runs does nothing, and the next call of the loop makes the step.
 */
export const runReleaseTrain = async (env) => {
  if (!env.releasePorts || env.releaseRunning) return false
  env.releaseRunning = true
  try {
    await releaseTick({ ports: env.releasePorts, stateDir: env.stateDir, now: env.now, dryRun: env.dryRun, log: (line) => env.log(line), tickets: releaseTickets(env) })
  } catch (error) {
    log(env, "release", "error", error.message)
  } finally {
    env.releaseRunning = false
  }
  return true
}

/**
 * The release loop: one release tick each `RELEASE_LOOP_MS`, whatever the length of the driver tick. A train step then moves
 * within one pause of the end of its run. Returns the promise that ends after `stopped()` turns true and the last tick ends.
 * `waker.wake` ends the pause at once.
 */
export const releaseLoop = async (env, stopped, waker) => {
  while (!stopped()) {
    await runReleaseTrain(env)
    if (!stopped()) await env.sleep(RELEASE_LOOP_MS, waker)
  }
}

/**
 * The commit of origin/main to switch to: it differs from the pin, it changes a driver file, and it is not the commit that
 * the last rollback left. Returns null when there is none. A real tick fetches first; a dry run reads the last fetch.
 */
const newerDriverCommit = async (env, { fetch }) => {
  if (fetch) await gitText(env, env.driverWorktree, ["fetch", "origin", "main"])
  const head = await gitText(env, env.driverWorktree, ["rev-parse", "HEAD"])
  const main = await gitText(env, env.driverWorktree, ["rev-parse", "origin/main"])
  const pin = readPin(env.stateDir)
  if (head === main || rolledBackFrom(pin, main)) return { head, next: null }
  // After a rollback the head is the old commit, so the driver files of the failed commit would count as new: compare with the failed commit.
  const base = pin?.rolledBack ? pin.from : head
  const files = (await gitText(env, env.driverWorktree, ["diff", "--name-only", base, main])).split("\n").filter(Boolean)
  return { head, base, next: changesDriver(files) ? main : null }
}

/**
 * The lag of a switch: the time from the merge of the first driver commit of `base..next` to now. `words` end the switch line and
 * `sample` is its `driver-switch` stage sample. A squash merge commits at its merge time, so the committer date is the merge time.
 * When git cannot say, `words` is an empty string and `sample` is null.
 */
const switchLag = async (env, base, next) => {
  const text = await gitText(env, env.driverWorktree, ["log", "--reverse", "--format=%x00%H %cI", "--name-only", `${base}..${next}`]).catch(() => "")
  const first = text.split("\0").map((block) => block.trim().split("\n")).find(([, ...files]) => changesDriver(files.filter(Boolean)))
  const [sha, committed] = first?.[0].split(" ") ?? []
  const ms = env.now() - Date.parse(committed)
  if (!Number.isFinite(ms)) return { words: "", sample: null }
  return { words: `, ${Math.round(ms / 1000)}s after the merge of ${shortSha(sha)}`, sample: { at: new Date(env.now()).toISOString(), key: "driver-switch", ms, item: shortSha(sha) } }
}

/** The dry-run line: the pinned commit of the driver and whether main has a newer driver commit. */
const pinLine = async (env) => {
  const { head, next } = await newerDriverCommit(env, { fetch: false })
  const pin = readPin(env.stateDir)
  return `driver pin ${shortSha(head)}: ${next === null ? "main has no newer driver commit" : `main has a newer driver commit ${shortSha(next)}`}${pin?.rolledBack ? `, rolled back from ${shortSha(pin.from)}` : ""}`
}

/** Checks a commit out in the worktree of the driver, detached and never on a branch. */
const checkoutPin = (env, sha) => gitText(env, env.driverWorktree, ["checkout", "--detach", sha])

/**
 * Writes the rollback pin, tells the owner once and opens one issue. The pin comes first, so a failed report loses nothing:
 * a report that fails is logged and the driver is already on the previous commit.
 */
const reportRollback = async (env, { failedSha, previousSha, error, reason }) => {
  writePin(env.stateDir, { from: failedSha, to: previousSha, at: new Date(env.now()).toISOString(), rolledBack: true, error })
  log(env, "driver", "rollback", `from ${shortSha(failedSha)} to ${shortSha(previousSha)}: ${error}`)
  const title = `Driver rolled back to ${shortSha(previousSha)}`
  try {
    await openBug(env, { title, body: `The driver went back from ${failedSha} to ${previousSha}. ${reason}\n\nLast error: ${error}\n\nThe driver does not switch to ${failedSha} again. A later commit of main that changes the driver is tried.`, notice: { key: `rollback ${failedSha}`, lines: ["⚠️ O driver do Orbit voltou para a versão anterior, porque a nova falhou.", cut(error, DETAIL_LIMIT)] } })
  } catch (reportError) {
    log(env, "driver", "rollback-report-failed", reportError.message)
  }
}

/**
 * At the end of a tick, moves the driver to the newer driver commit of origin/main, while workers run. A worker is a detached
 * process with its own pid file, launch record and worktree, so the restarted driver adopts it from them. The new commit must
 * start (`--preflight` exits 0); when it does not, the driver goes back at once and stays up. Returns true when the driver must
 * exit with code 0, so launchd starts the new version. A coordinator run is detached like a worker, so the new driver adopts it from its
 * pid file. No switch happens in a dry run, while a gate review runs, while a launch of this tick has no live pid file to adopt, or while a result of this process waits for its reap.
 * A result that lands after the reap at the start of the tick is reaped here first, so it holds the switch only when the reap cannot settle it
 * (a repository that the reap read could not see, or a failed read): that result waits for the next tick.
 */
const switchDriver = async (env, mem) => {
  if (!env.selfUpdate || env.dryRun) return false
  if (mem.results.size > 0) await reapExits(env, mem)
  if (mem.results.size > 0) return false
  // A gate review is a part of this process: a restart loses its verdict and runs it again.
  if (gateReviewRuns(mem)) return false
  const liveRuns = COORDINATOR_RUNS.filter(({ slot }) => mem[slot] !== null).map(({ stem }) => stem)
  if ([...mem.running.keys(), ...liveRuns].some((stem) => pidFileOf(env, stem) === null)) return false
  const { head, base, next } = await newerDriverCommit(env, { fetch: true })
  if (next === null) return false
  await checkoutPin(env, next)
  if (!(await env.smoke(env.driverWorktree))) {
    await checkoutPin(env, head)
    await reportRollback(env, { failedSha: next, previousSha: head, error: "tools/drive.mjs --preflight did not exit 0", reason: "The new version did not start." })
    return false
  }
  writePin(env.stateDir, { from: head, to: next, at: new Date(env.now()).toISOString(), rolledBack: false })
  markSwitch(env.stateDir)
  const lag = await switchLag(env, base, next)
  log(env, "driver", "switch", `from ${shortSha(head)} to ${shortSha(next)}${lag.words}`)
  appendStageTimes(env, mem, lag.sample === null ? [] : [lag.sample])
  return true
}

/**
 * The start code of a loop run. It moves the previous run into the crash list. When the new version of the last switch crashed
 * three times within ten minutes of it, it checks the previous commit out, reports once and returns true: the driver exits 0.
 * Otherwise it writes the record of this run.
 */
export const guardStart = async (env) => {
  const head = await gitText(env, env.driverWorktree, ["rev-parse", "HEAD"])
  const plannedStart = endedWithSwitch(env.stateDir)
  const crashes = crashesOfSwitch({ pin: readPin(env.stateDir), head, crashes: collectCrash(env.stateDir, env.now()) })
  if (crashes.length > 0) {
    const pin = readPin(env.stateDir)
    await checkoutPin(env, pin.from)
    await reportRollback(env, { failedSha: head, previousSha: pin.from, error: crashes.at(-1).error, reason: `The new version ended with an error ${crashes.length} times within 10 minutes of the switch.` })
    return true
  }
  startRun(env.stateDir, { sha: head, pid: process.pid, now: env.now(), plannedStart })
  return false
}

/**
 * Appends the start time and reports three unplanned starts in ten minutes. A start after a driver switch of the previous run
 * is planned: the run record says so, and the start log does not keep it.
 */
export const recordStart = async (env, tickets = []) => {
  const path = join(env.stateDir, "starts.json")
  let starts = []
  try { starts = JSON.parse(readFileSync(path, "utf8")) } catch { /* the first start has no file */ }
  const now = env.now()
  if (startedAfterSwitch(env.stateDir)) return false
  starts = [...starts, new Date(now).toISOString()].filter((time) => now - Date.parse(time) < 24 * HOUR_MS)
  writeFileSync(path, `${JSON.stringify(starts)}\n`)
  if (starts.filter((time) => now - Date.parse(time) < RESTART_WINDOW_MS).length < 3) {
    forget(env, "restart")
    return false
  }
  if (!tickets.some((ticket) => ticket.title === RESTART_TITLE)) await openBug(env, { title: RESTART_TITLE, body: "The driver started three times in ten minutes. Read ~/Library/Logs/brain-automations/orbit-drive.log.", notice: { key: "restart", lines: ["⚠️ O driver do Orbit reiniciou três vezes em dez minutos."] } })
  return true
}

/** The command that checks a commit of the driver the way a loop start does. */
export const smokeArguments = (worktree) => [process.execPath, join(worktree, "tools", "drive.mjs"), "--preflight"]

const toolOnPath = (name, pathText = process.env.PATH ?? "") => pathText.split(delimiter).some((directory) => directory !== "" && existsSync(join(directory, name)))
export const missingTools = (pathText) => REQUIRED_TOOLS.filter((name) => !toolOnPath(name, pathText))

export const parseArguments = (argv) => {
  const allowAt = argv.indexOf("--allow-over-limit")
  if (allowAt >= 0 && [MAIN, WORKER].includes(argv[allowAt + 1])) {
    const rest = argv.filter((argument, index) => index !== allowAt && index !== allowAt + 1 && argument !== "--help" && argument !== "-h")
    if (rest.length > 0) return { error: `unknown or conflicting argument: ${rest[0]}` }
    return { help: argv.includes("--help") || argv.includes("-h"), mode: "allow-over-limit", account: argv[allowAt + 1] }
  }
  const rowAt = argv.indexOf("--row")
  if (rowAt >= 0 && argv.includes("--reviewer-token")) {
    const rest = argv.filter((argument, index) => index !== rowAt && index !== rowAt + 1 && argument !== "--reviewer-token" && argument !== "--help" && argument !== "-h")
    if (rest.length > 0 || !validRowName(argv[rowAt + 1])) return { error: `--row takes one short kebab-case row name and only --reviewer-token: ${rest[0] ?? argv[rowAt + 1] ?? "no name"}` }
    return { help: argv.includes("--help") || argv.includes("-h"), mode: "reviewer-token", row: argv[rowAt + 1] }
  }
  if (argv.length === 2 && argv[0] === "--runner-check" && argv[1] === "gemini") return { help: false, mode: "runner-check", runner: "gemini" }
  const modes = new Set(["--dry-run", "--once", "--probe", "--allow-over-limit", "--reviewer-token", "--preflight", "--release-now", "--release-status", "--budgets"])
  const given = argv.filter((argument) => argument !== "--help" && argument !== "-h")
  const unknown = given.filter((argument) => !modes.has(argument))
  if (unknown.length > 0 || given.length > 1) return { error: `unknown or conflicting argument: ${(unknown[0] ?? given[1])}` }
  return { help: argv.length !== given.length, mode: given[0]?.slice(2) ?? "loop" }
}

const runText = async (file, args, options = {}) => {
  const result = await runBounded(file, args, { timeoutMs: 120 * 1000, ...options })
  if (result.error || result.status !== 0) throw new Error(`${file} ${args.slice(0, 3).join(" ")} failed: ${(result.stderr || result.error?.message || `exit ${result.status}`).trim()}`)
  return result.stdout
}

/**
 * Puts the worktree of the gate review on the merge of a pull request head with the current tip of its base branch, the tree that CI
 * tests (a `pull_request` workflow checks out the merge commit, not the head). The merge is built with no worktree and no index
 * (`git merge-tree --write-tree`), and a detached checkout takes it. A conflict throws an error that names it: the plan sends a
 * `merge-forward` order for a `DIRTY` pull request, and the gate review holds and retries. Returns the merge commit.
 */
export const checkoutGateMerge = async ({ repoPath, worktree, listed, baseRef, headSha, run = runBounded }) => {
  const text = async (cwd, args, label) => {
    const result = await run("git", ["-C", cwd, ...args], { timeoutMs: 120 * 1000, maxBuffer: 32 * 1024 * 1024 })
    if (result.error || result.status !== 0) throw new Error(`${label} failed: ${(result.stderr || result.error?.message || `exit ${result.status}`).trim()}`)
    return result.stdout.trim()
  }
  const baseTip = await text(repoPath, ["rev-parse", "--verify", `refs/remotes/origin/${baseRef}^{commit}`], `git rev-parse origin/${baseRef}`)
  const merged = await run("git", ["-C", repoPath, "merge-tree", "--write-tree", baseTip, headSha], { timeoutMs: 120 * 1000, maxBuffer: 32 * 1024 * 1024 })
  if (merged.error) throw new Error(`git merge-tree failed: ${merged.error.message}`)
  if (merged.status === 1) {
    const conflicts = merged.stdout.split("\n").filter((line) => line.startsWith("CONFLICT")).join("; ")
    throw new Error(`The head ${headSha} conflicts with origin/${baseRef} at ${baseTip}: ${conflicts || "see git merge-tree"}`)
  }
  if (merged.status !== 0) throw new Error(`git merge-tree failed: ${(merged.stderr || `exit ${merged.status}`).trim()}`)
  const tree = merged.stdout.split("\n", 1)[0].trim()
  const commit = await text(repoPath, ["-c", "user.name=orbit-driver", "-c", "user.email=driver@orbit.invalid", "-c", "commit.gpgsign=false", "commit-tree", tree, "-p", headSha, "-p", baseTip, "-m", "gate review merge"], "git commit-tree")
  if (listed) {
    await text(worktree, ["checkout", "--force", "--detach", commit], "git checkout")
    await run("git", ["-C", worktree, "clean", "-fd"], { timeoutMs: 60 * 1000 })
  } else {
    await text(repoPath, ["worktree", "add", "--detach", worktree, commit], "git worktree add")
  }
  return commit
}

const readStdin = async () => {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  return Buffer.concat(chunks).toString("utf8")
}

/**
 * Writes the allow file for the week of the newest reading of one logged-in account (`main`, or `worker` for the second login): the
 * saved reading of the driver, the snapshot of the status line, or one probe. While the file names the week, that account does
 * not stop at 90%. The main account fills the top level of the file and the worker account its `worker` member.
 */
export const allowOverLimit = async (env, { out, err }, name = MAIN) => {
  let status
  const row = (rowsOf(env) ?? []).find((entry) => entry.name === name) ?? null
  const runner = row?.runner ?? "claude"
  try { status = await env.authStatus(name, runner, row) } catch (error) { err(error.message); return 3 }
  if (status.loggedIn !== true) { err(`${runner === "gemini" ? "agy" : "Claude"} is not logged in on the ${row?.table ?? name} row, so the week of the usage is unknown.`); return 3 }
  const account = accountFrom(status)
  let saved = null
  try { saved = JSON.parse(readFileSync(join(env.stateDir, PACE_FILE), "utf8")) } catch { /* a first start has no file */ }
  const savedOfAccount = name === WORKER ? saved?.worker : saved
  const snapshot = env.snapshot()
  let reading = newestReading(env.now(), savedOfAccount?.account === account.key ? savedOfAccount.reading : null, snapshot?.email === status.email && runner === "claude" ? snapshot : null)
  if (reading === null || reading.resetsAt * 1000 <= env.now()) reading = await env.worker.probe({ invocation: await env.invocation(undefined, name, null, row?.model ?? undefined, runner, undefined, row) })
  if (reading === null || reading.resetsAt * 1000 <= env.now()) { err("No reading names the current week. Run: node tools/drive.mjs --probe"); return 3 }
  let allowed = {}
  try { allowed = JSON.parse(readFileSync(join(env.stateDir, ALLOW_FILE), "utf8")) } catch { /* no file means no other allowance */ }
  const entry = { resetsAt: reading.resetsAt, account: account.key, at: new Date(env.now()).toISOString() }
  writeFileSync(join(env.stateDir, ALLOW_FILE), `${JSON.stringify(name === WORKER ? { ...allowed, worker: entry } : { ...entry, ...(allowed.worker ? { worker: allowed.worker } : {}) })}\n`)
  out(`The ${name} account continues over 90% with 1 worker until ${new Date(reading.resetsAt * 1000).toISOString()}.`)
  return 0
}

/**
 * The push and the `gh pr create` of the driver. They run in the worker environment, so GitHub sees the author that the worker
 * was, with the token of the owner of the checkout at `cwd`.
 */
export const workerRunWith = ({ readToken = workerApi.readWorkerToken, run = runBounded, slugAt = repositorySlug } = {}) => async (cwd, file, args) => {
  const token = await readToken({ owner: ownerOf(slugAt(cwd)) })
  if (token === null) return { status: 1, stdout: "", stderr: "no worker token in the Keychain" }
  return run(file, args, { cwd, env: { ...workerApi.workerEnvironmentFor(process.env, token), GIT_TERMINAL_PROMPT: "0" }, timeoutMs: 300 * 1000 })
}

const TOKEN_FIELDS = ["input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"]

/** True for a call that exited 1 with no token and no cost, or whose text names a usage limit: the row has no quota. Any other failure is not a usage stop. */
const stoppedByUsage = (result) => {
  if (result.error || result.status !== 1) return false
  const text = String(result.stdout ?? "").trim()
  let envelope = null
  try { envelope = JSON.parse(text) } catch { /* a text call prints plain text */ }
  if (envelope === null || typeof envelope !== "object") return workerApi.isUsageLimitMessage(text)
  const tokens = TOKEN_FIELDS.reduce((total, field) => total + (Number(envelope.usage?.[field]) || 0), 0)
  return workerApi.isUsageLimitMessage(envelope.result) || (envelope.usage !== undefined && tokens === 0 && !(Number(envelope.total_cost_usd) > 0))
}

/** The earliest time that a row of `rows` has room again, or null when no row names one. */
const nextRoomOf = (env, rows) => {
  const ends = rows.map((row) => row.until).filter((end) => end !== null && end > env.now())
  return ends.length === 0 ? null : Math.min(...ends)
}

/**
 * Runs one `claude -p` call (a judge, a lock judge, a gate review or a notice rewrite) on the first row of `env.claudeRows` that has room.
 * A call that a usage limit stops marks its row for the rest of the tick and runs again on the next row. With no row left the call
 * logs one hold line that names the next reset and throws. Every call logs its row. With no rows yet no call runs, also not on `main`.
 */
export const askClaude = async (env, { label, args, input, cwd, timeoutMs, maxBuffer = undefined }) => {
  const rows = env.claudeRows ?? []
  for (const row of rows) {
    if (!row.room) continue
    const environment = row.configDirectory === null ? workerEnvironment(process.env) : workerApi.workerAccountEnvironment(process.env, row.configDirectory)
    const result = await env.claudeRun(args, { cwd, env: environment, input, timeoutMs, ...(maxBuffer === undefined ? {} : { maxBuffer }) })
    if (!stoppedByUsage(result)) { log(env, label, "claude-row", row.name); return result }
    row.room = false
    row.marked = true
    log(env, label, "claude-stop", `${row.name} exited 1 with no token; the call goes to the next row`)
  }
  const next = nextRoomOf(env, rows)
  env.claudeHold?.(next)
  throw new Error(next === null ? "no claude row has room" : `no claude row has room until ${new Date(next).toISOString()}`)
}

/** The owner step check of `text`, as one `askClaude` call, so it runs on no row without room. */
export const ownerStepsOn = (env, cwd) => (text) => ownerStepProblems(text, {
  cwd,
  run: async (args, options) => {
    const result = await askClaude(env, { label: "owner-steps", args, cwd: options.cwd, timeoutMs: options.timeoutMs }).catch(() => null)
    return result?.status === 0 && result.stdout ? result.stdout : null
  },
})

/** The real seams of the driver. A test builds its own with the same members. */
const realEnvironment = ({ dryRun = false } = {}) => {
  const config = readDriveConfig()
  const stateDir = join(commonDirOf(config.repos.ui), "orbit-drive")
  mkdirSync(join(stateDir, "logs"), { recursive: true })
  const home = homedir()
  const env = {
    config, dryRun, stateDir, home, github: { ...githubApi, readTickets: githubApi.ticketReader() }, worker: workerApi, now: () => Date.now(), clock: () => performance.now(), lines: [],
    accountTable: () => readAccountTable({ home }),
    reviewerSecret: reviewerSecretStore({ dir: stateDir, slugs: REPOSITORY_KEYS.map((key) => repositorySlug(config.repos[key])), runGh: (args, input) => runBounded("gh", args, { timeoutMs: 60 * 1000, input }) }),
    geminiVersion: memoFor(HOUR_MS, () => { const result = spawnSync("agy", ["--version"], { encoding: "utf8", timeout: 30 * 1000 }); const text = (result.stdout ?? "").trim(); return result.status === 0 && text !== "" ? text : null }),
    driverWorktree: dirname(dirname(fileURLToPath(import.meta.url))), selfUpdate: false,
    releasePorts: realPorts({ run: runBounded, toolsDirectory: dirname(fileURLToPath(import.meta.url)) }),
    smoke: async (worktree) => { const [file, ...args] = smokeArguments(worktree); return (await runBounded(file, args, { timeoutMs: 60 * 1000 })).status === 0 },
    log: (line) => console.log(line),
    slugOf: (key) => (key === "tickets" ? config.tickets.repository : repositorySlug(config.repos[key])),
    git: (cwd, args) => runBounded("git", ["-C", cwd, ...args], { timeoutMs: 300 * 1000 }),
    workerRun: workerRunWith(),
    findRepositories,
    exists: existsSync,
    moveToTrash,
    emptyTrash,
    dependencies: installDependencies,
    // The red test check runs in its own process group with a hard bound. Its last stdout line is the JSON outcome.
    redCheck: (repoPath, base, head, worktree) => runBounded(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "red-check.mjs"), repoPath, base, head, ...(worktree === null ? [] : [worktree])], { timeoutMs: RED_TIMEOUT_MS }),
    gh: (args) => runText("gh", args, { maxBuffer: 64 * 1024 * 1024 }),
    fetch: globalThis.fetch,
    ...(({ write, read, writeRunResult }) => ({ record: write, readRecord: read, writeQuestionsResult: writeRunResult }))(recordSeams({ home })),
    // The notice rewrite runs in the state directory, so no project file of a repository reaches it.
    claudeRun: (args, options) => runBounded("claude", args, options),
    rewriteNotice: async (text) => { const result = await askClaude(env, { label: "notice", args: rewriteArguments(), cwd: stateDir, input: text, timeoutMs: REWRITE_TIMEOUT_MS }).catch(() => null); return result?.status === 0 ? result.stdout : null },
    rewriteQuestion: async (text) => { const result = await askClaude(env, { label: "notice", args: questionArguments(), cwd: stateDir, input: text, timeoutMs: REWRITE_TIMEOUT_MS }).catch(() => null); return result?.status === 0 ? result.stdout : null },
    ownerStepProblems: (text) => ownerStepsOn(env, stateDir)(text),
    judgeReport: async (given) => {
      const directories = [...Object.values(config.repos), join(home, "Developer", "brain")].filter((dir) => existsSync(dir))
      const request = judgeRequest(given, { directories, rules: readOwnerSteps() })
      const result = await askClaude(env, {
        label: `ticket#${given.ticket.number} judge`,
        args: request.args,
        cwd: stateDir,
        input: request.input,
        timeoutMs: JUDGE_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      })
      if (result.error || result.status !== 0) throw new Error(`judge claude exited ${result.status ?? result.error?.message ?? "none"}: ${(result.stderr || result.stdout || "").trim().slice(0, 400)}`)
      return result.stdout
    },
    judgeLock: async ({ item, repoKey, pull, ticket, unnamed, kinds }) => {
      if (pull.crossRepository) throw new Error(`Refusing to run the lock judge on cross-repository pull request ${item}`)
      const repoPath = config.repos[repoKey]
      await runText("git", ["-C", repoPath, "fetch", "origin", pull.baseRef, `refs/pull/${pull.number}/head`])
      const diffResult = await runBounded("git", ["-C", repoPath, "diff", "--no-color", "--no-ext-diff", `${pull.baseSha}...${pull.headSha}`, "--", ...unnamed], { timeoutMs: 120 * 1000, maxBuffer: 32 * 1024 * 1024 })
      if (diffResult.error || diffResult.status !== 0) throw new Error(`git diff of the unnamed paths of ${item} failed: ${(diffResult.stderr || "").trim()}`)
      const result = await askClaude(env, {
        label: `${item} lock-judge`,
        args: lockJudgeArguments({ directories: [repoPath] }),
        cwd: stateDir,
        input: lockJudgeInput({ ticket, pull, unnamed, fixSection: sectionOf(ticket.body, "## Permanent fix"), namedKinds: kinds, diff: diffResult.stdout, otherFiles: (pull.files ?? []).filter((path) => !unnamed.includes(path)) }),
        timeoutMs: LOCK_JUDGE_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      })
      if (result.error || result.status !== 0) throw new Error(`lock-judge claude exited ${result.status ?? result.error?.message ?? "none"}: ${(result.stderr || result.stdout || "").trim().slice(0, 400)}`)
      return result.stdout
    },
    reviewGatePull: async ({ item, repoKey, pull, ticket, lockedPaths, findings }) => {
      if (pull.crossRepository) throw new Error(`Refusing to run gate review on cross-repository pull request ${item}`)
      // The review outlives its tick, and the start of the next tick clears `env.claudeRows`: without the rows, the call finds no row.
      const rows = env.claudeRows
      const repoPath = config.repos[repoKey]
      const worktree = join(dirname(repoPath), "orbit-worktrees", repoKey, "gate-review")
      await runText("git", ["-C", repoPath, "fetch", "origin", pull.baseRef, `refs/pull/${pull.number}/head`])
      const listed = parseWorktreeList(await runText("git", ["-C", repoPath, "worktree", "list", "--porcelain"])).some((entry) => resolve(entry.path) === resolve(worktree))
      await checkoutGateMerge({ repoPath, worktree, listed, baseRef: pull.baseRef, headSha: pull.headSha })
      await installDependencies(repoPath, worktree)
      const diffResult = await runBounded("git", ["-C", repoPath, "diff", "--no-color", "--no-ext-diff", `${pull.baseSha}...${pull.headSha}`], { timeoutMs: 120 * 1000, maxBuffer: 32 * 1024 * 1024 })
      if (diffResult.error || diffResult.status !== 0) throw new Error(`git diff for ${item} failed: ${(diffResult.stderr || "").trim()}`)
      const testPaths = (pull.files ?? []).some((path) => path.startsWith("tools/") || path.startsWith(".claude/")) ? pull.files : [...(pull.files ?? []), "tools/drive.mjs"]
      const commands = gateCommands(worktree, testPaths)
      const outputs = []
      let testsOk = true
      let failedSummary = ""
      for (const cmd of commands) {
        const ran = await runBounded(cmd.program, cmd.args, { cwd: join(worktree, cmd.directory), timeoutMs: 10 * 60 * 1000, maxBuffer: 32 * 1024 * 1024 })
        const ok = ran.status === 0 && !ran.error && !ran.timedOut
        const combined = `${ran.stdout ?? ""}${ran.stderr ?? ""}`.trim()
        outputs.push(`$ ${[cmd.program, ...cmd.args].join(" ")} (exit ${ran.status ?? "err"})\n${combined.slice(-3000)}`)
        if (!ok) {
          testsOk = false
          failedSummary ||= `${[cmd.program, ...cmd.args].join(" ")} failed (exit ${ran.status ?? "err"})`
        }
      }
      const testResult = { ok: testsOk, summary: failedSummary, output: outputs.join("\n\n") }
      const reviewRun = await askClaude({ ...env, claudeRows: rows }, {
        label: `${item} gate-review`,
        args: gateReviewArguments({ directories: [worktree] }),
        cwd: stateDir,
        input: gateReviewInput({ item, pull, ticket, lockedPaths, findings, diff: diffResult.stdout, testResult }),
        timeoutMs: GATE_REVIEW_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      })
      if (reviewRun.error || reviewRun.status !== 0) throw new Error(`gate-review claude exited ${reviewRun.status ?? reviewRun.error?.message ?? "none"}: ${(reviewRun.stderr || reviewRun.stdout || "").trim().slice(0, 400)}`)
      return evaluateGateVerdict(parseGateReview(reviewRun.stdout), testResult)
    },
    launchGates: async () => readLaunchGates(home),
    keychain: async (service) => { const result = await runBounded("security", ["find-generic-password", "-s", service, "-w"], { timeoutMs: 15 * 1000 }); return result.status === 0 && result.stdout.trim() !== "" ? result.stdout.trim() : null },
    fetchJson: async (url, { headers, method, body }) => { const response = await fetch(url, { headers, method, body }); if (!response.ok) throw new Error(`${url} returned ${response.status}`); return { body: await response.json(), link: response.headers.get("link") } },
    snapshot: () => workerApi.readSnapshot(join(home, ".claude", "usage-snapshot.json")),
    // A row of the table names its own home. Without a row, the worker account uses the worker directory.
    authStatus: async (name = MAIN, runner = "claude", row = null) => {
      if (runner === "gemini") return workerApi.geminiLoginStatus({ home })
      const configDirectory = claudeHomeOf(home, name, row)
      // A login other than the default one is optional: a missing directory is a signed-out account, and the check must not create it.
      if (configDirectory !== null && !existsSync(configDirectory)) return { loggedIn: false }
      const result = await runBounded("claude", ["auth", "status", "--json"], { timeoutMs: 30 * 1000, ...(configDirectory !== null ? { env: workerApi.workerAccountEnvironment(process.env, configDirectory) } : {}) })
      try { return JSON.parse(result.stdout) } catch { throw new Error(`claude auth status --json gave no JSON (exit ${result.status ?? "none"})`) }
    },
    processAlive: workerApi.isWorkerProcess,
    // EPERM means a process of another user holds the pid, so the pid is held.
    pidHeld: (pid) => { try { process.kill(pid, 0); return true } catch (error) { return error.code === "EPERM" } },
    // A run with no `own` (a probe) writes no code, so it gets no gate hook. It names no repository, so it takes the token of the `ui` owner.
    invocation: async (token, name = MAIN, own = null, model = undefined, runner = "claude", gate = own === null ? null : undefined, row = null) => {
      const workerToken = token ?? (await workerApi.readWorkerToken({ owner: ownerOf(repositorySlug(config.repos.ui)) })) ?? "probe-only"
      if (runner === "gemini") return workerApi.geminiInvocation({ home, parentEnvironment: process.env, token: workerToken, own, gate: gate ?? null, model: model ?? row?.model })
      return workerApi.workerInvocation({ home, parentEnvironment: process.env, token: workerToken, configDirectory: claudeHomeOf(home, name, row), own, model, gate })
    },
    sleep: (ms, mem) => new Promise((resolve) => { const timer = setTimeout(resolve, ms); mem.wake = () => { clearTimeout(timer); resolve() } }),
    }
  return env
}

/** A function that calls `read` at most once in each `ms`, and gives the last value between the calls. */
const memoFor = (ms, read) => {
  let value
  let at = -Infinity
  return () => {
    if (Date.now() - at >= ms) { value = read(); at = Date.now() }
    return value
  }
}

/** The `CLAUDE_CONFIG_DIR` of a claude row: the profile that holds its login when its own Home does not, else its Home, none for `~/.claude`, and the worker directory for the worker account with no row. */
export const claudeHomeOf = (home, name, row) => {
  const directory = row?.profile ?? row?.home ?? (name === WORKER ? workerApi.workerConfigDirectory(home) : null)
  return directory === null || directory === join(home, ".claude") ? null : directory
}

const commonDirOf = (repoPath) => {
  const result = spawnSync("git", ["-C", repoPath, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git could not name the common directory of ${repoPath}: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

/** The answer of `--release-now`. The release loop of the driver ticks each minute, and the GraphQL pause of the driver tick does not hold it. */
export const releaseNowText = (running) => running === null ? "The driver starts a release train on its next release tick, which runs each minute, when a service has unreleased work." : `A release train already runs: ${running}`

export const main = async (argv, { out = console.log, err = console.error, stdin = readStdin, runGh = (args, input) => runBounded("gh", args, { timeoutMs: 60 * 1000, input }), slugs = null, stateDir = null } = {}) => {
  const parsed = parseArguments(argv)
  if (parsed.error) { err(`${parsed.error}\n${USAGE}`); return 2 }
  if (parsed.help) { out(USAGE); return 0 }
  if (parsed.mode === "reviewer-token") {
    const token = (await stdin()).trim()
    if (token === "") { err(`The token is empty. Pipe it on stdin: pbpaste | node tools/drive.mjs --reviewer-token`); return 2 }
    let repositories = slugs
    let directory = stateDir
    try {
      const config = parsed.row === undefined || directory === null ? readDriveConfig() : null
      repositories ??= parsed.row === undefined ? REPOSITORY_KEYS.map((key) => repositorySlug(config.repos[key])) : []
      directory ??= join(commonDirOf(config.repos.ui), "orbit-drive")
    } catch (error) { err(error.message); return 3 }
    const store = reviewerSecretStore({ dir: directory, slugs: repositories, runGh })
    if (parsed.row !== undefined) { store.save(parsed.row, token); out(`saved the Pullfrog token of the row ${parsed.row}; the secret and its holder did not change`); return 0 }
    const code = await setReviewerToken({ token, slugs: repositories, runGh, out })
    store.clearHolder() // a set that failed in one repository leaves the secrets mixed, so the holder is unknown whatever the result
    if (code === 0) store.clearMixed()
    else store.markMixed()
    return code
  }
  const missing = missingTools()
  if (missing.length > 0) { err(`Missing from PATH: ${missing.join(", ")}`); return 3 }
  let env
  try { env = realEnvironment({ dryRun: parsed.mode === "dry-run" }) } catch (error) { err(error.message); return 3 }
  if (parsed.mode === "preflight") return 0
  const mem = createMemory()
  env.selfUpdate = parsed.mode === "loop"
  if (parsed.mode === "allow-over-limit") return allowOverLimit(env, { out, err }, parsed.account)
  if (parsed.mode === "runner-check") return geminiRunnerCheck(env, { out, err })
  if (parsed.mode === "budgets") return runBudgets(env, { out })
  if (parsed.mode === "release-status") { out(trainSummary(env.stateDir)); return 0 }
  if (parsed.mode === "release-now") {
    const running = requestTrain(env.stateDir)
    out(releaseNowText(running))
    return 0
  }
  if (parsed.mode === "probe") {
    const reading = await env.worker.probe({ invocation: await env.invocation() })
    if (reading === null) { out("The probe returned no rate limit event."); return 0 }
    out(`utilization ${reading.utilization}, resetsAt ${reading.resetsAt} (${new Date(reading.resetsAt * 1000).toISOString()}), age 0 minutes, status ${reading.status}`)
    return 0
  }
  if (parsed.mode !== "loop") return runDriver(env, mem, parsed.mode, err)
  if (await guardStart(env)) return 0
  const outcome = { exitCode: null, error: null }
  const keepError = (text) => { outcome.error = lastLine(text); err(text) }
  // A signal ends the run with code 0 at once, so a SIGKILL that follows a slow tick is no crash.
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => endRun(env.stateDir, { exitCode: 0, error: null, now: env.now() }))
  try {
    outcome.exitCode = await runDriver(env, mem, "loop", keepError)
    return outcome.exitCode
  } catch (error) {
    // The entry point exits with 3 on a thrown error.
    outcome.exitCode = 3
    outcome.error = lastLine(error.message)
    throw error
  } finally {
    endRun(env.stateDir, { ...outcome, now: env.now() })
  }
}

/** The ticks of one run: one tick for `--dry-run` and `--once`, the loop for the rest. Returns the exit code. */
const runDriver = async (env, mem, mode, err) => {
  const tokens = await Promise.all(REPOSITORY_KEYS.map((key) => env.worker.readWorkerToken({ owner: ownerOf(env.slugOf(key)) })))
  if (tokens.includes(null) && mode !== "dry-run") { err("The Keychain item orbit-worker-github-token is missing."); return 3 }
  if (mode !== "dry-run") {
    await recordStart(env, await env.github.readTickets().catch(() => []))
    spawn("caffeinate", ["-i", "-w", String(process.pid)], { detached: true, stdio: "ignore" }).unref()
  }
  let stopping = false
  const releaseWaker = { wake: () => {} }
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { stopping = true; mem.wake(); releaseWaker.wake() })
  // The loop mode runs the release train on its own loop. A dry run and a single run make one release tick after their tick.
  const releasing = mode === "loop" ? releaseLoop(env, () => stopping, releaseWaker) : null
  try {
    do {
      mem.woken = false
      const before = mode === "loop" ? await graphqlBudgetOf(env.gh) : null
      let result = null
      try { result = await tick(env, mem) } catch (error) { log(env, "tick", "error", error.message) }
      if (mode === "dry-run") { await runReleaseTrain(env); return 0 }
      if (mode === "once") { await runReleaseTrain(env); await Promise.all([...mem.running.values(), ...mem.red.values(), mem.intake, ...COORDINATOR_RUNS.map(({ slot }) => mem[slot])]); await reapExits(env, mem).catch((error) => log(env, "tick", "error", error.message)); return 0 }
      if (result?.switched) return 0
      // A worker that exited during the tick frees its slot, so the next tick starts at once, unless the GraphQL limit throttles the pause.
      if (!stopping) await pauseBetweenTicks(env, mem, before, () => stopping)
    } while (!stopping)
    return 0
  } finally {
    // A switch of the driver or a stop ends the loop after its last tick, so no release tick runs in a process that ends.
    stopping = true
    releaseWaker.wake()
    await releasing
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => { console.error(error.message); process.exit(3) })
}
