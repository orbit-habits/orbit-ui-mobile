import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { mergeBar } from "../lib/github.mjs"
import { RED_CLEANUP_MS, RED_DEADLINE_MS, RED_TIMEOUT_MS, isTestPath, redApplies, redOutcome } from "../lib/red-check.mjs"
import { REPO_ROOT, T, root, same, toolPath } from "./_harness.mjs"

const N = "lib/red-check.mjs"
const APP = "apps/web/lib/a.ts"
const TEST = "apps/web/__tests__/a.test.ts"

// The failure messages are the strings that Vitest 4 writes in its JSON report, and `meta` is what its `RedReporter` adds (measured on the real target).
const assertion = { status: "failed", fullName: "a asserts", failureMessages: ["AssertionError: expected 1 to be 2 // Object.is equality\n    at file.test.ts:3:5"], meta: { errorNames: ["AssertionError"] } }
const matcher = { status: "failed", fullName: "a matcher", failureMessages: ["Error: expect(1).toBeNice()\n    at Proxy.__VITEST_EXTEND_ASSERTION__ (file:///x.js:1:1)"], meta: { errorNames: ["JestExtendError"] } }
const thrown = { status: "failed", fullName: "a throws", failureMessages: ["TypeError: Cannot read properties of null (reading 'foo')\n    at file.test.ts:4:9"], meta: { errorNames: ["TypeError"] } }
const polled = { status: "failed", fullName: "a polls", failureMessages: ["Error: Cannot read properties of null (reading 'width')\n    at Proxy.__VITEST_POLL_CHAIN__ (file:///x.js:1:1)"], meta: { errorNames: ["TypeError"] } }
const passed = { status: "passed", fullName: "a passes", failureMessages: [] }
const file = (...assertionResults) => ({ status: assertionResults.some((test) => test.status === "failed") ? "failed" : "passed", message: "", assertionResults })
const unloaded = { status: "failed", message: "Cannot find module '../x' imported from file.test.ts", assertionResults: [] }

const pureCases = () => {
  same(`${N}: the check applies to a Bug ticket that changes a .ts or .tsx file under apps or packages/shared/src`, [redApplies({ labels: ["Bug"], files: [APP] }), redApplies({ labels: ["Bug"], files: ["apps/mobile/a.tsx"] }), redApplies({ labels: ["Bug"], files: ["packages/shared/src/a.ts"] })], [true, true, true])
  same(`${N}: it does not apply to another label, to a test-only or a docs change, or to a file outside the source roots`, [redApplies({ labels: ["Improvement"], files: [APP] }), redApplies({ labels: ["Bug"], files: [TEST] }), redApplies({ labels: ["Bug"], files: ["apps/web/a.md"] }), redApplies({ labels: ["Bug"], files: ["tools/a.ts"] }), redApplies({ labels: ["Bug"] })], [false, false, false, false, false])
  same(`${N}: it does not apply with a Playwright spec or a changed package-lock.json`, [redApplies({ labels: ["Bug"], files: [APP, "apps/web/e2e/a.spec.ts"] }), redApplies({ labels: ["Bug"], files: [APP, "package-lock.json"] })], [false, false])
  same(`${N}: a Vitest file and its fixture and mock folders are test paths, a Playwright spec is not`, [TEST, "apps/mobile/test-mocks/a.ts", "packages/shared/src/__tests__/a.test.ts", "apps/web/__fixtures__/a.json"].map(isTestPath).concat(isTestPath("apps/web/e2e/a.spec.ts"), isTestPath(APP)), [true, true, true, true, false, false])
  same(`${N}: an assertion failure is red`, redOutcome({ testResults: [file(assertion, passed)] }).verdict, "red")
  same(`${N}: a matcher of expect.extend is red`, redOutcome({ testResults: [file(matcher)] }).verdict, "red")
  same(`${N}: red with a file that failed to load beside it`, redOutcome({ testResults: [unloaded, file(assertion)] }), { verdict: "red", tests: ["a asserts"] })
  same(`${N}: an import error is not red and the fact says no test ran`, [redOutcome({ testResults: [unloaded] }).verdict, redOutcome({ testResults: [unloaded] }).fact.startsWith("No test ran on the old source: 1 test file failed to load")], ["notred", true])
  same(`${N}: a thrown error in a poll callback or a resolves callback is not red, though its stack holds an expect frame`, redOutcome({ testResults: [file(polled)] }).verdict, "notred")
  same(`${N}: a thrown error is not red`, [redOutcome({ testResults: [file(thrown)] }).verdict, redOutcome({ testResults: [file(thrown)] }).fact.includes("thrown errors, not assertions")], ["notred", true])
  same(`${N}: tests that all pass are not red`, redOutcome({ testResults: [file(passed)] }).fact.startsWith("1 test ran on the old source and none failed"), true)
  same(`${N}: an empty or missing report is not red`, [redOutcome({ testResults: [] }).verdict, redOutcome(null).verdict], ["notred", "notred"])
}

const barCases = () => {
  const head = "a".repeat(40)
  const pull = { number: 30, state: "OPEN", draft: false, author: "thomasluizon", labels: [], headSha: head, tracks: 7, body: "Tracks thomasluizon/orbit-tickets#7", ticketRepository: "thomasluizon/orbit-tickets", mergeState: "CLEAN", changedFiles: 1, files: [APP, TEST], commitMessages: ["fix: a"], checks: [], checksComplete: true, requiredChecks: [], requiredChecksChange: null, reviews: [{ state: "APPROVED", commit: head, submittedAt: "2026-11-20T10:00:00Z", body: "", author: "pullfrog", blocking: [] }], threads: [], threadsComplete: true }
  const at = (context, extra = {}) => mergeBar({ ...pull, ...extra }, { lintCheck: null, ...context })
  same(`${N}: the bar fails g3-red-missing for a Bug fix of app source with no result, a not red result or a crash`, [at({ ticketLabels: ["Bug"] }), at({ ticketLabels: ["Bug"], red: "notred" }), at({ ticketLabels: ["Bug"], red: "crash" })], [["g3-red-missing"], ["g3-red-missing"], ["g3-red-missing"]])
  same(`${N}: the bar passes with a red result, for another label and for a pull request that changes no app source`, [at({ ticketLabels: ["Bug"], red: "red" }), at({ ticketLabels: ["Improvement"] }), at({ ticketLabels: ["Bug"] }, { files: ["tools/README.md"] })], [[], [], []])
}

/** The fixture is a git repository with one workspace and the real Vitest of this checkout. Its `add` has a bug. */
const git = (cwd, ...args) => {
  const run = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", ...args], { cwd, encoding: "utf8" })
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr}`)
  return run.stdout.trim()
}
const write = (repo, path, text) => { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), text) }
const MATH = (operator) => `export const add = (a: number, b: number) => a ${operator} b\n`
const TEST_FILE = "packages/shared/src/__tests__/add.test.ts"
const SPEC = (imports, body) => `import { describe, it, expect } from "vitest"\n${imports}\ndescribe("add", () => { it("works", () => { ${body} }) })\n`

const runnerCases = () => {
  const repo = join(root, "red-fixture")
  const prWorktree = join(root, "red-pr-worktree")
  const lock = `${JSON.stringify({ lockfileVersion: 3, name: "fixture" })}\n`
  mkdirSync(repo, { recursive: true })
  mkdirSync(prWorktree, { recursive: true })
  git(repo, "init", "-q", "-b", "main")
  symlinkSync(join(REPO_ROOT, "node_modules"), join(prWorktree, "node_modules"))
  write(prWorktree, "package-lock.json", lock)
  write(repo, "package.json", JSON.stringify({ name: "fixture", private: true, workspaces: ["packages/*"] }))
  write(repo, "package-lock.json", lock)
  write(repo, "packages/shared/package.json", JSON.stringify({ name: "@fx/shared", private: true }))
  write(repo, "packages/shared/vitest.config.mjs", `export default { test: { include: ["src/__tests__/**/*.test.ts"] } }\n`)
  write(repo, "packages/shared/src/math.ts", MATH("-"))
  git(repo, "add", "package.json", "package-lock.json", "packages")
  git(repo, "commit", "-q", "-m", "base")
  const base = git(repo, "rev-parse", "HEAD")
  const branch = (name, files) => {
    git(repo, "checkout", "-q", "-b", name, base)
    for (const [path, text] of Object.entries(files)) write(repo, path, text)
    git(repo, "add", "packages")
    git(repo, "commit", "-q", "-m", name)
    return git(repo, "rev-parse", "HEAD")
  }
  const check = (head, worktree = prWorktree) => {
    const run = spawnSync(process.execPath, [toolPath("red-check.mjs"), repo, base, head, ...(worktree ? [worktree] : [])], { encoding: "utf8" })
    return [run.status, run.status === 0 ? JSON.parse(run.stdout.trim().split("\n").at(-1)) : run.stderr]
  }
  const fixed = branch("red", { "packages/shared/src/math.ts": MATH("+"), [TEST_FILE]: SPEC(`import { add } from "../math"`, "expect(add(1, 2)).toBe(3)") })
  const [redStatus, red] = check(fixed)
  same(`${N}: runner: links node_modules from the PR worktree when the main checkout has none, and fails by assertion on the old source`, [redStatus, red?.verdict, red?.tests], [0, "red", ["add works"]])
  const imports = branch("imports", { "packages/shared/src/subtract.ts": "export const subtract = (a: number, b: number) => a - b\n", [TEST_FILE]: SPEC(`import { subtract } from "../subtract"`, "expect(subtract(3, 1)).toBe(2)") })
  const [importStatus, imported] = check(imports)
  same(`${N}: runner: a new test that only imports a new module is not red`, [importStatus, imported?.verdict, imported?.fact?.startsWith("No test ran on the old source: 1 test file failed to load")], [0, "notred", true])
  const polls = branch("polls", { [TEST_FILE]: SPEC(`import { add } from "../math"`, `return expect.poll(() => (add(1, 2) < 0 ? null : {} as any).width, { timeout: 50 }).toBe(3)`) })
  same(`${N}: runner: a new test whose poll callback throws on the old source is not red`, check(polls)[1].verdict, "notred")
  const pidFile = join(root, "red-hang.pid")
  const hangs = branch("hangs", { [TEST_FILE]: `import { it } from "vitest"\nimport { writeFileSync } from "node:fs"\nit("hangs", () => { writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); return new Promise(() => {}) }, 600000)\n` })
  const hung = spawnSync(process.execPath, [toolPath("red-check.mjs"), repo, base, hangs, prWorktree], { encoding: "utf8", env: { ...process.env, RED_CHECK_DEADLINE_MS: "8000" }, timeout: 60 * 1000 })
  const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
  const vitestPid = Number(readFileSync(pidFile, "utf8"))
  for (let wait = 0; wait < 20 && alive(vitestPid); wait += 1) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
  same(`${N}: runner: at its deadline it kills Vitest, exits 2 and leaves no temporary worktree`, [hung.status, /vitest in packages\/shared timed out/.test(hung.stderr), alive(vitestPid), git(repo, "worktree", "list").split("\n").length], [2, true, false, 1])
  same(`${N}: runner: its deadline and cleanup end before the driver kills it`, RED_DEADLINE_MS + 2 * RED_CLEANUP_MS < RED_TIMEOUT_MS, true)
  const passes = branch("passes", { [TEST_FILE]: SPEC(`import { add } from "../math"`, `expect(typeof add(1, 2)).toBe("number")`) })
  same(`${N}: runner: a new test that passes on the old source is not red`, [check(passes)[1].verdict, check(passes)[1].fact.startsWith("1 test ran on the old source and none failed")], ["notred", true])
  const none = branch("none", { "packages/shared/src/math.ts": MATH("+") })
  same(`${N}: runner: a pull request with no added or changed test is not red`, check(none)[1].fact.startsWith("No test ran on the old source."), true)
  symlinkSync(join(REPO_ROOT, "node_modules"), join(repo, "node_modules"))
  write(repo, "package-lock.json", `${JSON.stringify({ lockfileVersion: 3, name: "stale" })}\n`)
  const [staleStatus, staleError] = check(fixed, null)
  same(`${N}: runner: with no PR worktree and a differing main checkout lock, exits 2 with the reason`, [staleStatus, /package-lock\.json.*main checkout differs from the merge base/.test(staleError)], [2, true])
  write(repo, "package-lock.json", lock)
  same(`${N}: runner: with no PR worktree and a matching main checkout lock, links from the main checkout`, [check(fixed, null)[0], check(fixed, null)[1].verdict], [0, "red"])
  same(`${N}: runner: an unknown head is a crash with the reason, and no temporary worktree stays`, [check("f".repeat(40))[0], git(repo, "worktree", "list").split("\n").length, existsSync(join(root, "red-fixture", "tree"))], [2, 1, false])
}

export const cases = async () => {
  pureCases()
  barCases()
  T(`${N}: the fixture uses the Vitest of this checkout`, existsSync(join(REPO_ROOT, "node_modules", ".bin", "vitest")))
  runnerCases()
}
