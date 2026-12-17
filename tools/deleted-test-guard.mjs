#!/usr/bin/env node

import { writeFileSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { parseArgs } from "node:util"
import { fileURLToPath } from "node:url"
import { DEFAULT_BUDGET_MINUTES } from "./lib/deleted-test-guard/budget.mjs"
import { checkCoverage } from "./lib/deleted-test-guard/coverage.mjs"
import { planLostTests } from "./lib/deleted-test-guard/lost-tests.mjs"
import { renderComment, renderSummary } from "./lib/deleted-test-guard/report.mjs"

const TOOL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const USAGE = `usage: deleted-test-guard.mjs --base <commit> [--head <commit>] [--repo <dir>] [--budget-minutes <n>] [--plan]
                              [--started-at <epoch ms>] [--summary-file <file>] [--comment-file <file> --comment-sha <sha>]

  Finds the test files of apps/web, apps/mobile and packages/shared that lose lines between two commits. Without --plan,
  it prints { lost, review, killed, survived } as JSON: the covered base lines of the lost tests that no head test covers, the lines
  to review (a mutant that times out twice on the head commit, and every lost test file over the budget), the base mutants that the lost tests killed in a Stryker run on the base commit, and the base kills that the head
  commit does not kill (a survived mutant, with its file, line, mutator and lost test).

  --base <commit>  the base commit (for a pull request run: HEAD^1)
  --head <commit>  the head commit, default HEAD. Without --plan it must be the checked out commit, with no local change.
  --repo <dir>     the checkout to check, default the repository of this tool
  --budget-minutes <n>  the time budget, default ${DEFAULT_BUDGET_MINUTES}, counted from the start. Over it, each run stops and each lost test file goes to review.
  --started-at <epoch ms>  the start of the CI job. The budget then counts from it and keeps the end of the job for the summary, the comment and the post steps.
  --summary-file <file>  write the Markdown summary: the surviving mutants, the lost lines and the items for the AI review, each with its file and line
  --comment-file <file>  write the comment that asks the AI review. It starts with <!-- deleted-test-guard:<sha> -->. With no item for the review, it writes no file. Needs --comment-sha.
  --comment-sha <sha>    the 40 character head sha of the pull request, never the merge commit
  --plan           print "deleted-test-guard=true|false" for GITHUB_OUTPUT and stop. It reads git only.
  --help, -h       print this usage and exit 0

exit codes: 0 success, 1 a covered line lost its coverage or a killed mutant survives, 2 invalid input or a failed run`

let options
try {
  ({ values: options } = parseArgs({
    options: { base: { type: "string" }, head: { type: "string", default: "HEAD" }, repo: { type: "string" }, "budget-minutes": { type: "string", default: String(DEFAULT_BUDGET_MINUTES) }, "started-at": { type: "string" }, "summary-file": { type: "string" }, "comment-file": { type: "string" }, "comment-sha": { type: "string" }, plan: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  }))
} catch (error) {
  console.error(`deleted-test-guard: ${error.message}\n\n${USAGE}`)
  process.exit(2)
}
if (options.help) { console.log(USAGE); process.exit(0) }
if (!options.base || options.base.startsWith("-") || !options.head || options.head.startsWith("-")) {
  console.error(`deleted-test-guard: --base and --head must name commits\n\n${USAGE}`)
  process.exit(2)
}

if (options["comment-file"] !== undefined && !/^[0-9a-f]{40}$/.test(options["comment-sha"] ?? "")) {
  console.error(`deleted-test-guard: --comment-file needs a 40 character --comment-sha\n\n${USAGE}`)
  process.exit(2)
}

const budgetMinutes = Number(options["budget-minutes"])
if (!(budgetMinutes > 0) || !Number.isFinite(budgetMinutes)) {
  console.error(`deleted-test-guard: --budget-minutes must be a number above 0\n\n${USAGE}`)
  process.exit(2)
}

// 13 digits: a time in seconds would read as a job that started decades ago and send every lost test to the review.
if (options["started-at"] !== undefined && !/^\d{13}$/.test(options["started-at"])) {
  console.error(`deleted-test-guard: --started-at must be a time in epoch milliseconds\n\n${USAGE}`)
  process.exit(2)
}
const startedAt = options["started-at"] === undefined ? undefined : Number(options["started-at"])

const repo = options.repo === undefined ? TOOL_ROOT : resolve(options.repo)
let lost
try {
  lost = planLostTests(repo, options.base, options.head)
} catch (error) {
  console.error(`deleted-test-guard: ${error.message}`)
  process.exit(2)
}
if (options.plan) {
  for (const test of lost) console.error(`lost: ${test.file} (${test.lostLines.length} line(s))`)
  console.log(`deleted-test-guard=${lost.length > 0}`)
  process.exit(0)
}
try {
  const result = await checkCoverage({ repo, base: options.base, head: options.head, budgetMs: budgetMinutes * 60 * 1000, startedAt, log: (line) => console.error(line) })
  console.log(JSON.stringify(result, null, 2))
  if (options["summary-file"]) writeFileSync(options["summary-file"], renderSummary(result))
  if (options["comment-file"] && result.review.length > 0) writeFileSync(options["comment-file"], renderComment(result, options["comment-sha"]))
  process.exit(result.lost.length > 0 || result.survived.length > 0 ? 1 : 0)
} catch (error) {
  console.error(`deleted-test-guard: ${error.message}`)
  process.exit(2)
}
