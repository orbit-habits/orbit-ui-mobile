import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { mergeBar } from "../lib/github.mjs"
import RedReporter, { isRedError, redApplies, redOutcome, serializeTaskError } from "../lib/red-check.mjs"
import { REPO_ROOT, T, root, same, toolPath } from "./_harness.mjs"

const N = "lib/red-check.mjs"
const FIXTURES_DIR = toolPath("__tests__/fixtures/red-kinds")
const PREFIX = "tools/__tests__/fixtures/red-kinds/"
const RECORDED = JSON.parse(readFileSync(join(FIXTURES_DIR, "errors.json"), "utf8"))

const TABLE = [
  ["expect-poll-throw.test.ts", false],
  ["expect-poll.test.ts", true],
  ["missing-export.test.ts", false],
  ["missing-file.test.ts", false],
  ["to-be-in-the-document-null.test.ts", true],
  ["to-be-in-the-document.test.ts", true],
  ["to-be.test.ts", true],
  ["to-equal.test.ts", true],
  ["to-have-been-called.test.ts", true],
  ["to-match-inline-snapshot.test.ts", true],
  ["type-error.test.ts", false],
]

const reportOf = (entry) => ({
  testResults: [
    entry.test === null
      ? { name: entry.file, status: "failed", message: entry.error.message, assertionResults: [] }
      : { name: entry.file, status: "failed", message: "", assertionResults: [{ fullName: entry.test, title: entry.test, status: "failed", failureMessages: [entry.error.stack ?? entry.error.message], meta: { errors: [entry.error] } }] },
  ],
})

const ASSERTION_KINDS_A4AFC55 = new Set(["AssertionError", "JestExtendError"])
const oldRule = (error) => ASSERTION_KINDS_A4AFC55.has(error.__vitest_error_context__ ? "JestExtendError" : error.name)
const mutantFailedTestRed = (report) => ((report.testResults ?? []).flatMap((file) => file.assertionResults ?? []).some((test) => test.status === "failed") ? "red" : "notred")
const mutantEveryFailureRed = (report) => ((report.testResults ?? []).some((file) => file.status === "failed" || (file.assertionResults ?? []).some((test) => test.status === "failed")) ? "red" : "notred")

const barCases = () => {
  const app = "apps/web/lib/a.ts"
  const applies = (files, labels = ["Bug"]) => redApplies({ labels, files })
  same(`${N}: the check applies to a Bug ticket that changes app source`, [[app], ["apps/mobile/a.tsx"], ["packages/shared/src/a.ts"]].map((files) => applies(files)), [true, true, true])
  same(`${N}: not for another label, a test or tool change, a Playwright spec or package-lock.json`, [applies([app], ["Improvement"]), applies(["apps/web/__tests__/a.test.ts", "tools/a.ts"]), applies([app, "apps/web/e2e/a.spec.ts"]), applies([app, "package-lock.json"])], [false, false, false, false])
  const head = "a".repeat(40)
  const pull = { state: "OPEN", draft: false, labels: [], headSha: head, tracks: 7, body: "", ticketRepository: "thomasluizon/orbit-tickets", changedFiles: 1, files: [app], commitMessages: [], checks: [], checksComplete: true, requiredChecks: [], reviews: [{ state: "APPROVED", commit: head, submittedAt: "2026-11-20T10:00:00Z", body: "", author: "pullfrog", blocking: [] }], threads: [], threadsComplete: true, mergeState: "CLEAN" }
  const missing = (labels, red) => mergeBar(pull, { lintCheck: null, ticketLabels: labels, red }).includes("g3-red-missing")
  same(`${N}: the bar fails g3-red-missing for a Bug fix until the result is red`, [missing(["Bug"]), missing(["Bug"], "notred"), missing(["Bug"], "red"), missing(["Improvement"])], [true, true, false, false])
}

/** The fixture is a git repository with one workspace, run by the Vitest of this checkout. Its `add` has a bug. */
const runnerCases = () => {
  const repo = join(root, "red-fixture")
  const prWorktree = join(root, "red-pr-worktree")
  const write = (directory, path, text) => { mkdirSync(dirname(join(directory, path)), { recursive: true }); writeFileSync(join(directory, path), text) }
  const git = (...args) => {
    const run = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" })
    if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`)
    return run.stdout.trim()
  }
  const math = (operator) => `export const add = (a: number, b: number) => a ${operator} b\n`
  const spec = (name, body) => `import { it, expect } from "vitest"\nimport { ${name} } from "../${name}"\nit("works", () => { ${body} })\n`
  const test = "packages/shared/src/__tests__/a.test.ts"
  for (const directory of [repo, prWorktree]) write(directory, "package-lock.json", "{}\n")
  symlinkSync(join(REPO_ROOT, "node_modules"), join(prWorktree, "node_modules"))
  write(repo, "package.json", JSON.stringify({ private: true, workspaces: ["packages/*"] }))
  write(repo, "packages/shared/package.json", JSON.stringify({ name: "@fx/shared", private: true }))
  write(repo, "packages/shared/vitest.config.mjs", "export default {}\n")
  write(repo, "packages/shared/src/add.ts", math("-"))
  git("init", "-q", "-b", "main")
  git("add", ".")
  git("commit", "-q", "-m", "base")
  const base = git("rev-parse", "HEAD")
  const branch = (name, files) => {
    git("checkout", "-q", "-b", name, base)
    for (const [path, text] of Object.entries(files)) write(repo, path, text)
    git("add", ".")
    git("commit", "-q", "-m", name)
    return git("rev-parse", "HEAD")
  }
  const check = (head, { worktree = prWorktree, env = {} } = {}) => {
    const run = spawnSync(process.execPath, [toolPath("red-check.mjs"), repo, base, head, ...(worktree ? [worktree] : [])], { encoding: "utf8", env: { ...process.env, ...env }, timeout: 120 * 1000 })
    return { ...(run.status === 0 ? JSON.parse(run.stdout.trim().split("\n").at(-1)) : {}), status: run.status, stderr: run.stderr, trees: git("worktree", "list").split("\n").length }
  }
  const fixed = branch("fixed", { "packages/shared/src/add.ts": math("+"), [test]: spec("add", "expect(add(1, 2)).toBe(3)") })
  const red = check(fixed)
  same(`${N}: runner: with the node_modules of the pull request worktree, a test that fails by assertion on the old source is red`, [red.status, red.verdict, red.tests, red.trees], [0, "red", ["works"], 1])
  const imports = check(branch("imports", { "packages/shared/src/sub.ts": "export const sub = (a: number, b: number) => a - b\n", [test]: spec("sub", "expect(sub(3, 1)).toBe(2)") }))
  same(`${N}: runner: a new test that only imports a new export is not red`, [imports.verdict, imports.fact?.startsWith("No test ran on the old source: 1 test file failed to load")], ["notred", true])
  const pidFile = join(root, "red-hang.pid")
  const hung = check(branch("hangs", { [test]: `import { it } from "vitest"\nimport { writeFileSync } from "node:fs"\nit("hangs", () => { writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); return new Promise(() => {}) }, 600000)\n` }), { env: { RED_CHECK_DEADLINE_MS: "20000" } })
  const alive = () => { try { return process.kill(Number(readFileSync(pidFile, "utf8")), 0) } catch { return false } }
  for (let wait = 0; wait < 20 && alive(); wait += 1) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
  same(`${N}: runner: a hanging test ends at the deadline, the Vitest group dies and no temporary worktree stays`, [hung.status, /vitest in packages\/shared timed out/.test(hung.stderr), existsSync(pidFile), alive(), hung.trees], [2, true, true, false, 1])
  const bare = check(fixed, { worktree: null })
  same(`${N}: runner: with no node_modules for the lock of the merge base, it exits 2 with the reason and leaves no worktree`, [bare.status, bare.stderr.includes("no node_modules for the package-lock.json of the merge base"), bare.trees], [2, true, 1])
}

export const cases = () => {
  barCases()
  runnerCases()
  const byFile = new Map(RECORDED.map((entry) => [entry.file.slice(PREFIX.length), entry]))
  same(`${N}: table covers every entry of errors.json in order`, RECORDED.map((entry) => entry.file.slice(PREFIX.length)), TABLE.map(([file]) => file))
  T(`${N}: source.ts and each fixture test file exist`, ["source.ts", ...TABLE.map(([file]) => file)].every((file) => existsSync(join(FIXTURES_DIR, file))))
  T(`${N}: tools/README.md records the command that writes errors.json`, readFileSync(toolPath("README.md"), "utf8").includes("--outputFile.errors=tools/__tests__/fixtures/red-kinds/errors.json"))

  for (const [file, wantRed] of TABLE) {
    const entry = byFile.get(file)
    same(`${N}: isRedError(${file})`, isRedError(entry.error), wantRed)
    const outcome = redOutcome(reportOf(entry))
    same(`${N}: redOutcome(${file})`, outcome.verdict, wantRed ? "red" : "notred")
    if (wantRed) same(`${N}: redOutcome(${file}) names the failing test`, outcome.tests, [entry.test])
  }

  const assertionEntries = TABLE.filter(([, wantRed]) => wantRed).map(([file]) => byFile.get(file))
  T(`${N}: red-first check: ASSERTION_KINDS of a4afc555b9 misclassifies assertion rows in errors.json`, assertionEntries.some((entry) => !oldRule(entry.error)))
  T(`${N}: red-first check: raw ASSERTION_KINDS.has(error.name) also misclassifies JestExtendError`, !ASSERTION_KINDS_A4AFC55.has(byFile.get("to-be-in-the-document.test.ts").error.name))
  same(`${N}: mutation check: treating every failed test as red fails TypeError and missing-export rows`, ["type-error.test.ts", "missing-export.test.ts", "expect-poll-throw.test.ts"].map((file) => mutantFailedTestRed(reportOf(byFile.get(file)))), ["red", "red", "red"])
  same(`${N}: mutation check: treating every failed file or test as red also fails missing-file row`, ["type-error.test.ts", "missing-export.test.ts", "missing-file.test.ts"].map((file) => mutantEveryFailureRed(reportOf(byFile.get(file)))), ["red", "red", "red"])

  same(`${N}: isRedError strips ANSI escape codes from a jest-dom receiver hint`, isRedError({ name: "Error", message: "\u001b[2mexpect(\u001b[22m\u001b[31mreceived\u001b[39m\u001b[2m).toBeInTheDocument()\u001b[22m" }), true)
  same(`${N}: isRedError rejects non-objects, plain thrown Errors and fake prefixes`, [isRedError(null), isRedError("AssertionError"), isRedError({ name: "Error", message: "boom" }), isRedError({ name: "Error", message: "expect(something) broke" }), isRedError({ name: "TypeError", actual: "1", expected: "2" })], [false, false, false, false, false])

  const setupFailure = { testResults: [{ name: "a.test.ts", status: "failed", message: "setup failed", assertionResults: [] }] }
  same(`${N}: a setup or import failure with no loaded test is not red`, [redOutcome(setupFailure).verdict, redOutcome(setupFailure).fact.startsWith("No test ran on the old source: 1 test file failed to load")], ["notred", true])
  const passingOnly = { testResults: [{ name: "a.test.ts", status: "passed", message: "", assertionResults: [{ fullName: "passes", status: "passed", failureMessages: [] }] }] }
  same(`${N}: a passing test on the old source is not red`, [redOutcome(passingOnly).verdict, redOutcome(passingOnly).fact.startsWith("1 test ran on the old source and none failed")], ["notred", true])
  same(`${N}: an empty report is not red`, [redOutcome({ testResults: [] }).verdict, redOutcome({}).fact.startsWith("No test ran on the old source.")], ["notred", true])

  const reporter = new RedReporter()
  const outFile = join(root, "captured-errors.json")
  reporter.onInit({ config: { root: "/repo/dir", outputFile: { errors: outFile } } })
  const meta = {}
  const rawError = { name: "AssertionError", message: "expected 1 to be 2", stack: "AssertionError: expected 1 to be 2\n    at /repo/dir/a.test.ts:2:3", showDiff: true, actual: "1", expected: "2" }
  reporter.onTestCaseResult({ meta: () => meta, result: () => ({ errors: [rawError] }) })
  same(`${N}: RedReporter attaches serialized errors to test meta`, meta.errors, [serializeTaskError(rawError, "/repo/dir")])
  reporter.onTestRunEnd([{ relativeModuleId: "a.test.ts", task: { result: { errors: [] } }, children: { allTests: () => [{ fullName: "checks a", task: { result: { errors: [rawError] } } }] } }])
  same(`${N}: RedReporter writes errors.json when outputFile.errors is set`, JSON.parse(readFileSync(outFile, "utf8"))[0].error.stack, "AssertionError: expected 1 to be 2")
}
