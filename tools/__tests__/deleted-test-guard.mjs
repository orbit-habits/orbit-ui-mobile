import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { mapLine, mapLines, parseDiff, toRanges } from "../lib/deleted-test-guard/diff.mjs"
import { BudgetExceeded, budgetReason, JOB_OVERHEAD_MS, SETTLE_MS, startBudget } from "../lib/deleted-test-guard/budget.mjs"
import { judgeMutants, mutantKey, reportKey } from "../lib/deleted-test-guard/compare.mjs"
import { CHANGED, CHROMIUM, NO_CASE_LINE, checkCoverage, reachReason } from "../lib/deleted-test-guard/coverage.mjs"
import { headMutants } from "../lib/deleted-test-guard/head-mutants.mjs"
import { coveredLines, hitsOfCases, mutationScope, parseLcov } from "../lib/deleted-test-guard/lcov.mjs"
import { onlyCases } from "../lib/deleted-test-guard/lost-cases.mjs"
import { groupReview, guardMarker, renderComment, renderSummary, verdictOf } from "../lib/deleted-test-guard/report.mjs"
import { findLostTests, isTestFile, planLostTests, workspaceOf } from "../lib/deleted-test-guard/lost-tests.mjs"
import { MAX_MUTATED_LINES, NO_SHARED_MUTANT, baseMutants, globOf, isMutable, mutateEntries, readMutants, runStryker, sampleLines, strykerConfig } from "../lib/deleted-test-guard/stryker.mjs"
import { projectsOf, relatedTests, writeGeneratedConfig } from "../lib/deleted-test-guard/vitest.mjs"
import { REPO_ROOT, T, root, same, toolPath } from "./_harness.mjs"

const git = (cwd, ...args) =>
  execFileSync("git", ["-c", "user.email=gate@orbit.test", "-c", "user.name=Orbit Gate", "-c", "core.quotepath=false", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })

const BASE_FILES = {
  "apps/web/lib/add.ts": "export const add = (a: number, b: number) => a + b\nexport const twice = (n: number) => add(n, n)\n",
  "apps/web/lib/sub.ts": "export const sub = (a: number, b: number) => a - b\n",
  "apps/web/lib/space name.ts": "const flag = true\n-- old note\n",
  "apps/web/__tests__/sub.test.ts": "import { sub } from '../lib/sub'\nit('subtracts', () => {\n  expect(sub(5, 2)).toBe(3)\n})\n",
  "apps/mobile/__tests__/math.test.tsx": "import { add } from '../../web/lib/add'\n// header comment\n\ndescribe('math', () => {\n  it('adds', () => { expect(add(1, 2)).toBe(3) })\n  it('doubles', () => { expect(add(2, 2)).toBe(4) })\n})\n",
  "packages/shared/src/__tests__/clamp.test.ts": "it('clamps', () => {\n  expect(Math.min(5, 3)).toBe(3)\n  expect(Math.max(0, -1)).toBe(0)\n})\n",
  "apps/desktop/__tests__/config.test.ts": "it('desktop', () => {\n  expect(1).toBe(1)\n})\n",
  "apps/web/public/icon.png": Buffer.from([0, 1, 2, 3, 4, 5]),
  "apps/web/public/old.png": Buffer.from([0, 9, 8, 7]),
}

const SCALE_TEST = "import { scale } from '../lib/scale'\n\nlet factor = 3\nbeforeEach(() => {\n  factor = 3\n})\n\nit('scales', () => {\n  expect(scale(2, factor)).toBe(2 * factor)\n})\n\nit('scales again', () => {\n  expect(scale(3, factor)).toBe(3 * factor)\n})\n"
const SHIFT_TEST = "import { shift } from '../lib/shift'\nimport { by } from './support/by'\n\nit('shifts', () => {\n  expect(shift(2, by())).toBe(2 + by())\n})\n\nit('spacer', () => {})\n\nit('adds a second time', () => {\n  expect(shift(3, by())).toBe(3 + by())\n})\n"
const COUNT_TEST = "import { count } from '../lib/count'\n\nit('counts', () => {\n  expect(count(3)).toBe(3)\n})\n\nit('counts none', () => {\n  expect(count(0)).toBe(0)\n})\n"
const dropSecond = (text) => text.slice(0, text.lastIndexOf("\nit("))
/** The first test removed. The kept test after it stays unchanged for the Stryker differ, so only a forced run sees an edit outside it. A test that borders a removed test counts as changed, so the helper case keeps a spacer test between the two. */
const dropFirst = (text) => text.replace(/\nit\('[^']*', \(\) => \{\n[^\n]*\n\}\)\n/, "")

const DBL_A_TEST = "import { dbl } from '../lib/dbl'\n\nit('doubles two', () => {\n  expect(dbl(2)).toBe(4)\n})\n"

/** One case runs a narrow module, one a wide module and one no source line. */
const NARROW_TEST = "import { narrow } from '../lib/narrow'\nimport { widen } from '../lib/wide'\n\nit('narrows', () => {\n  expect(narrow(1)).toBe(2)\n})\n\nit('widens', () => {\n  expect(widen(2)).toBe(20)\n})\n\nit('adds plainly', () => {\n  expect(1 + 1).toBe(2)\n})\n"

/** A web workspace with two Vitest projects and a shared folder. */
const GUARD_FILES = {
  ".gitignore": "node_modules\n.stryker-guard*\n",
  "packages/shared/src/clamp.ts": "export const clamp = (value: number, high: number) => {\n  if (value > high) return high\n  return value\n}\n",
  "apps/web/lib/sub.ts": "export function sub(a: number, b: number) {\n  return a - b\n}\n",
  "apps/web/lib/limit.ts": "import { clamp } from '../../../packages/shared/src/clamp'\n\nexport function limit(value: number) {\n  return clamp(value, 10)\n}\n",
  "apps/web/__tests__/sub.test.ts": "import { sub } from '../lib/sub'\n\nit('subtracts', () => {\n  expect(sub(5, 2)).toBe(3)\n})\n",
  "apps/web/__tests__/limit.test.ts": "import { limit } from '../lib/limit'\nimport { four } from '../../../packages/shared/src/__tests__/four'\n\nit('limits', () => {\n  expect(limit(20)).toBe(10)\n  expect(limit(four)).toBe(4)\n})\n",
  "packages/shared/src/__tests__/four.ts": "export const four = 4\n",
  "packages/shared/src/test-support/make.ts": "export function makeFive() {\n  return 5\n}\n\nexport function makeSix() {\n  return 6\n}\n",
  "packages/shared/src/labels.json": "{ \"at\": \"@\" }\n",
  "apps/web/app/(auth)/login/helpers.ts": "import labels from '../../../../../packages/shared/src/labels.json'\n\nexport function isEmail(value: string) {\n  return value.includes(labels.at)\n}\n",
  "apps/web/__tests__/helpers.test.ts": "import { isEmail } from '../app/(auth)/login/helpers'\n\nit('checks an email', () => {\n  expect(isEmail('a@b')).toBe(true)\n  expect(isEmail('ab')).toBe(false)\n})\n",
  "apps/web/lib/half.ts": "export function half(value: number) {\n  return value / 2\n}\n",
  "apps/web/__tests__/half.test.ts": "import { half } from '../lib/half'\nimport { makeFive } from '../../../packages/shared/src/test-support/make'\n\nit('halves', () => {\n  expect(half(makeFive())).toBe(2.5)\n})\n",
  "apps/web/__tests__/keep.test.ts": "import { makeSix } from '../../../packages/shared/src/test-support/make'\n\nit('keeps', () => {\n  expect(makeSix()).toBe(6)\n})\n",
  "packages/shared/src/__tests__/solo.test.ts": "it('solo', () => { expect(1).toBe(1) })\n",
  "apps/web/scripts/stray.test.ts": "it('stray', () => { expect(1).toBe(1) })\n",
  "apps/web/__tests__/broken.test.ts": "it('fails', () => { expect(1).toBe(2) })\n",
  "apps/web/lib/pick.ts": "export function pick(flag: boolean) {\n  return flag ? 'yes' : 'no'\n}\n",
  "apps/web/__tests__/pick.test.ts": "import { pick } from '../lib/pick'\n\nit('picks yes', () => {\n  expect(pick(true)).toBe('yes')\n})\n\nit('picks no', () => {\n  expect(pick(false)).toBe('no')\n})\n",
  "apps/web/lib/scale.ts": "export function scale(value: number, factor: number) {\n  return value * factor\n}\n",
  "apps/web/__tests__/scale.test.ts": SCALE_TEST,
  "apps/web/lib/shift.ts": "export function shift(value: number, by: number) {\n  return value + by\n}\n",
  "apps/web/__tests__/support/by.ts": "export const by = () => 3\n",
  "apps/web/__tests__/shift.test.ts": SHIFT_TEST,
  "apps/web/lib/count.ts": "export function count(limit: number) {\n  let total = 0\n  for (let index = 0; index < limit; index++) {\n    total += 1\n  }\n  return total\n}\n",
  "apps/web/__tests__/count.test.ts": COUNT_TEST,
  "apps/web/lib/spin.ts": "export const spin = (limit: number) => { let total = 0; while (total < limit) total++; return total }\nexport const name = 'spin'\n",
  "apps/web/__tests__/spin.test.ts": "import { spin } from '../lib/spin'\n\nit('terminates', () => {\n  spin(3)\n})\n",
  "apps/web/__tests__/name.test.ts": "import { name } from '../lib/spin'\n\nit('names', () => {\n  expect(name).toBe('spin')\n})\n",
  "apps/web/lib/gate.ts": "export function gate(admin: boolean, count: number) {\n  return admin ||\n    count > 0\n}\n\nexport function twice(value: number) {\n  return value * 2\n}\n",
  "apps/web/__tests__/gate.test.ts": "import { gate } from '../lib/gate'\n\nit('opens', () => {\n  expect(gate(false, 1)).toBe(true)\n})\n",
  "apps/web/__tests__/twice.test.ts": "import { twice } from '../lib/gate'\n\nit('doubles', () => {\n  expect(twice(2)).toBe(4)\n})\n",
  "apps/web/lib/stall.ts": "export const stall = (value: number) => value + 1\n",
  "apps/web/__tests__/stall.test.ts": "import { writeFileSync } from 'node:fs'\nimport { stall } from '../lib/stall'\n\nit('never ends', () => {\n  writeFileSync(process.env.GUARD_STALL_PID_FILE!, String(process.pid))\n  for (;;) { stall(1) }\n})\n",
  "apps/web/__tests__/support/chromium.ts": "export const page = () => 1\n",
  "apps/web/__tests__/frame.test.ts": "import { page } from './support/chromium'\n\nit('lays out', () => {\n  expect(page()).toBe(1)\n})\n",
  "apps/web/lib/boot.ts": "Object.assign(globalThis, { booted: true })\n",
  "apps/web/__tests__/other.test.ts": "it('runs', () => {\n  expect(1).toBe(1)\n})\n",
  "apps/web/__tests__/setup.ts": "import '../lib/boot'\n",
  "apps/web/__tests__/support/extra-setup.ts": "Object.assign(globalThis, { extra: true })\n",
  "apps/web/__tests__/support/global-setup.ts": "export default () => {}\n",
  "apps/web/lib/narrow.ts": "export const STEP = 1\n\nexport function narrow(value: number) {\n  return value + STEP\n}\n",
  "apps/web/lib/wide.ts": "export function widen(value: number) {\n  return value * 10\n}\n",
  "apps/web/__tests__/narrow.test.ts": NARROW_TEST,
  "apps/web/lib/helped.ts": "export function kept(value: number) {\n  return value - 1\n}\n\nexport function helped(value: number) {\n  return value * 3\n}\n",
  "apps/web/__tests__/support/helped-cases.ts": "import { helped } from '../../lib/helped'\n\nexport const describeHelped = () => {\n  it('triples', () => {\n    expect(helped(2)).toBe(6)\n  })\n}\n",
  "apps/web/__tests__/helped.test.ts": "import { kept } from '../lib/helped'\nimport { describeHelped } from './support/helped-cases'\n\ndescribeHelped()\n\nit('keeps one', () => {\n  expect(kept(2)).toBe(1)\n})\n",
  "apps/web/lib/dbl.ts": "export function dbl(value: number) {\n  return value * 2\n}\n",
  "apps/web/__tests__/dbl-a.test.ts": DBL_A_TEST,
  "apps/web/__tests__/dbl-b.test.ts": "import { dbl } from '../lib/dbl'\n\nit('doubles three', () => {\n  expect(dbl(3)).toBe(6)\n})\n",
  "apps/web/vitest.config.ts": `import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    setupFiles: ['./__tests__/setup.ts'],
    projects: [
      { extends: true, test: { name: 'unit', include: ['__tests__/**/*.test.ts'], exclude: ['__tests__/layout.test.ts'] } },
      { extends: true, test: { name: 'layout', setupFiles: ['./__tests__/support/extra-setup.ts'], globalSetup: ['./__tests__/support/global-setup.ts'], include: ['__tests__/layout.test.ts'] } },
    ],
    coverage: { provider: 'v8', include: ['lib/**/*.ts', 'app/**/*.ts'] },
  },
})
`,
}

const stageRepository = (name = "deleted-test-guard-repo", files = BASE_FILES) => {
  const repository = join(root, name)
  if (files === GUARD_FILES) { mkdirSync(repository, { recursive: true }); symlinkSync(join(REPO_ROOT, "node_modules"), join(repository, "node_modules")) }
  for (const [path, body] of Object.entries(files)) { mkdirSync(dirname(join(repository, path)), { recursive: true }); writeFileSync(join(repository, path), body) }
  git(repository, "init", "-q", "--initial-branch=main")
  git(repository, "add", "-A")
  git(repository, "commit", "-q", "-m", "base")
  return repository
}

const branch = (repository, name, changes) => {
  git(repository, "checkout", "-q", "-f", "main")
  git(repository, "clean", "-fdq", "-e", "node_modules")
  git(repository, "checkout", "-q", "-b", name)
  for (const [path, body] of Object.entries(changes)) {
    const full = join(repository, path)
    if (body === null) rmSync(full)
    else { mkdirSync(dirname(full), { recursive: true }); writeFileSync(full, body) }
  }
  git(repository, "add", "-A")
  git(repository, "commit", "-q", "-m", name)
}

const pureCases = () => {
  const files = parseDiff([
    "diff --git a/lib/a.ts b/lib/a.ts", "--- a/lib/a.ts", "+++ b/lib/a.ts", "@@ -3,2 +3,1 @@", "-  one", "-  two", "+  three", "@@ -10,0 +10,2 @@", "+  four", "+  five",
    "diff --git a/lib/gone.ts b/lib/gone.ts", "deleted file mode 100644", "--- a/lib/gone.ts", "+++ /dev/null", "@@ -1,2 +0,0 @@", "-x", "-y",
    "diff --git a/lib/old.ts b/lib/new.ts", "similarity index 90%", "rename from lib/old.ts", "rename to lib/new.ts", "--- a/lib/old.ts", "+++ b/lib/new.ts", "@@ -1 +1 @@", "-a", "+b", "",
  ].join("\n"))
  same("parseDiff reads modified, deleted and renamed entries", files.map((f) => [f.oldPath, f.newPath, f.status]), [["lib/a.ts", "lib/a.ts", "modified"], ["lib/gone.ts", null, "deleted"], ["lib/old.ts", "lib/new.ts", "renamed"]])
  same("parseDiff reads removed and added line numbers", [files[0].removed, files[0].added.map((l) => l.line)], [[{ line: 3, text: "  one" }, { line: 4, text: "  two" }], [3, 10, 11]])
  const hunks = files[0].hunks
  same("mapLine handles unchanged, changed and shifted lines", [mapLine(hunks, 2), mapLine(hunks, 3), mapLine(hunks, 4), mapLine(hunks, 5), mapLine(hunks, 12)], [2, null, null, 4, 13])
  same("mapLines joins consecutive runs and reports changed lines", mapLines(hunks, [1, 2, 3, 5, 6, 12]), { ranges: [{ start: 1, end: 2 }, { start: 4, end: 5 }, { start: 13, end: 13 }], changed: [3] })
  same("toRanges joins and sorts consecutive numbers", toRanges([5, 1, 2, 3, 9, 3]), [{ start: 1, end: 3 }, { start: 5, end: 5 }, { start: 9, end: 9 }])
  same("mutationScope adds the lines with no code after a covered line", mutationScope(new Map([[1, 1], [2, 1], [5, 0], [6, 1]]), 8), [1, 2, 3, 4, 6, 7, 8])
  same("globOf turns each glob character of a route folder into a class", globOf("apps/web/app/(auth)/[id]/+x@2.ts"), "apps/web/app/[(]auth[)]/[[]id[]]/[+]x[@]2.ts")
  T("isMutable keeps the files that the instrumenter parses and drops a JSON module", ["a.ts", "a.tsx", "a.mjs", "a.cjs"].every(isMutable) && !isMutable("en.json") && !isMutable("a.css"))
  same("mutateEntries writes one line range for each range", mutateEntries(new Map([["a/(b).ts", [{ start: 1, end: 3 }, { start: 7, end: 7 }]]])), ["a/[(]b[)].ts:1-3", "a/[(]b[)].ts:7-7"])
  const report = { files: { "a.ts": { mutants: [{ id: "1", status: "Killed", killedBy: ["t1"], location: { start: { line: 1 }, end: { line: 1 } } }] } }, testFiles: { "a.test.ts": { tests: [{ id: "t1" }] } } }
  const throws = (value) => { try { readMutants(value); return false } catch { return true } }
  same("readMutants reads the mutants and the test file of each test id", [readMutants(report).mutants.map((m) => [m.file, m.id]), [...readMutants(report).owners]], [[["a.ts", "1"]], [["t1", "a.test.ts"]]])
  const at = (id, line, column) => ({ id, status: "Survived", location: { start: { line, column }, end: { line, column: column + 1 } } })
  // Stryker runs mutants side by side and lists them as they end, so a slow runner swaps them.
  same("readMutants lists the mutants by file, line and column, whatever the order of the report", readMutants({ files: { "b.ts": { mutants: [at("4", 1, 1)] }, "a.ts": { mutants: [at("3", 10, 1), at("2", 2, 9), at("1", 2, 4)] } } }).mutants.map((m) => m.id), ["1", "2", "3", "4"])
  const tie = (replacement) => ({ id: replacement, status: "Survived", mutatorName: "EqualityOperator", replacement, location: { start: { line: 3, column: 7 }, end: { line: 3, column: 12 } } })
  const tied = (...list) => readMutants({ files: { "a.ts": { mutants: list.map(tie) } } }).mutants.map((m) => m.replacement)
  same("readMutants lists the mutants that share a start in one order, whatever the order of the report", [tied("a <= b", "a >= b"), tied("a >= b", "a <= b")], [["a <= b", "a >= b"], ["a <= b", "a >= b"]])
  T("readMutants throws on a report with no files, no mutants or no tests, never reads it as no mutant", throws({}) && throws({ files: { "a.ts": {} } }) && throws({ files: {}, testFiles: { "a.test.ts": {} } }))
  const base = (extra) => ({ file: "a.ts", start: 2, end: 2, startColumn: 4, endColumn: 9, mutator: "ArithmeticOperator", replacement: "a + b", status: "Killed", tests: ["a.test.ts"], ...extra })
  const head = (status) => new Map([[mutantKey({ file: "a.ts", start: 5, end: 5, startColumn: 4, endColumn: 9, mutator: "ArithmeticOperator", replacement: "a + b" }), { status }]])
  const judge = (mutant, status, place = { file: "a.ts", start: 5, end: 5 }, retried = false) => judgeMutants({ killed: [mutant], placeOf: () => place, headByKey: status === undefined ? new Map() : head(status), retried })
  same("judgeMutants passes a killed mutant and fails a survived mutant and a mutant with no coverage", [judge(base(), "Killed").passed.length, judge(base(), "Survived").survived, judge(base(), "NoCoverage").survived.length], [1, [{ file: "a.ts", line: 5, mutator: "ArithmeticOperator", replacement: "a + b", tests: ["a.test.ts"] }], 1])
  same("judgeMutants passes a timeout on both runs and sends other results to review", [judge(base({ status: "Timeout" }), "Timeout").passed.length, judge(base(), "Timeout").review.length, judge(base(), undefined).review.map((entry) => entry.reason), judge(base(), "Ignored").review.length], [1, 0, ["no head mutant for the base mutant"], 1])
  same("judgeMutants holds a base kill that times out on head for a second run, then sends it to review as a timeout on head", [judge(base(), "Timeout").retry.length, judge(base(), "Timeout", undefined, true).retry.length, judge(base(), "Timeout", undefined, true).review.map((entry) => entry.reason), judge(base({ status: "Timeout" }), "Timeout", undefined, true).passed.length], [1, 0, ["timeout on head"], 1])
  const clock = { now: 0 }
  const budget = startBudget(100, { now: () => clock.now })
  clock.now = 99
  const before = budget.left()
  clock.now = 100
  same("the budget returns the time that remains and throws at the deadline", [before, (() => { try { budget.left(); return null } catch (error) { return error instanceof BudgetExceeded } })()], [1, true])
  clock.now = 0
  const settling = startBudget(100, { now: () => clock.now })
  clock.now = 100 - SETTLE_MS / 2
  same("the budget reads a run that ends within the settle margin of the deadline as over the budget", [settling.left(), (() => { try { settling.left(SETTLE_MS); return null } catch (error) { return error instanceof BudgetExceeded } })()], [SETTLE_MS / 2, true])
  const job = (startedAt) => startBudget(600_000, { startedAt, now: () => 0, wallNow: () => 1_000_000 })
  same("a budget with a job start in the past leaves the budget less the time gone and the job overhead", job(950_000).left(), 600_000 - 50_000 - JOB_OVERHEAD_MS)
  T("a budget with a job start that left only the job overhead is over", (() => { try { job(1_000_000 - 600_000 + JOB_OVERHEAD_MS).left(); return false } catch (error) { return error instanceof BudgetExceeded } })())
  same("the budget reason names the minutes", [budgetReason(600_000), budgetReason(600)], ["over the 10 minute budget", "over the 0.01 minute budget"])
  same("judgeMutants lists a mutant on a changed line as changed, never as survived", (({ changed, survived }) => [changed.length, survived.length])(judge(base(), "Survived", null)), [1, 0])
  const reported = { file: "a.ts", location: { start: { line: 5, column: 4 }, end: { line: 5, column: 9 } }, mutatorName: "ArithmeticOperator", replacement: "a + b" }
  same("reportKey matches the key of a base mutant at its head line", reportKey(reported), mutantKey(base({ start: 5, end: 5 })))
  const config = (project, force) => strykerConfig({ checkout: "/c", workspace: "apps/web", project, vitestConfig: "/c/apps/web/g.ts", mutate: new Map(), incrementalFile: "/w/i.json", reportFile: "/w/r.json", force })
  same("a base run counts every kill and ignores static mutants, a forced head run stops at one kill", [config("jsdom"), config("jsdom", true)].map(({ force, disableBail, ignoreStatic }) => [force, disableBail, ignoreStatic]), [[false, true, true], [true, false, false]])
  const scopeOf = (length) => new Map([["b.ts", new Set(Array.from({ length }, (_, index) => length - index))]])
  const full = scopeOf(MAX_MUTATED_LINES)
  T("sampleLines keeps a scope at the cap", sampleLines(full) === full)
  same("sampleLines takes lines at an even distance over every file above the cap", [...sampleLines(new Map([["a.ts", new Set([5, 1, 2, 4, 3])], ["b.ts", new Set([1, 2, 3, 4, 5])]]), 4)].map(([file, set]) => [file, [...set]]), [["a.ts", [1, 3]], ["b.ts", [1, 3]]])
  same("sampleLines takes exactly the cap one line above it", sampleLines(scopeOf(MAX_MUTATED_LINES + 1)).get("b.ts").size, MAX_MUTATED_LINES)
  T("a chromium run has concurrency 1 and a jsdom run keeps the default", config("chromium").concurrency === 1 && !("concurrency" in config("jsdom")))
  same("every run is in place with the forks pool, the generated config and the workspace folder", [config("jsdom").inPlace, config("chromium").inPlace, config("jsdom").vitest, config("jsdom").incremental, config("jsdom").incrementalFile], [true, true, { configFile: "/c/apps/web/g.ts", dir: "/c/apps/web", pool: "forks" }, true, "/w/i.json"])
  const sample = { lost: [{ test: "t.test.ts", file: "a.ts", start: 3, end: 5 }], survived: [{ file: "b.ts", line: 7, mutator: "ArithmeticOperator", replacement: "a + b", tests: ["t.test.ts"] }], review: [{ test: "t.test.ts", reason: CHANGED, file: "a.ts", start: 1, end: 1 }, { test: "t.test.ts", reason: CHANGED, file: "a.ts", start: 9, end: 10 }, { test: "c.test.ts", reason: CHROMIUM }], killed: [] }
  const text = renderSummary(sample)
  T("the summary lists the survivors, the lost lines and the review items, each with its file and line", text.includes("`b.ts:7`") && text.includes("`a.ts:3-5`") && text.includes("`a.ts:1`, `a.ts:9-10`") && text.includes("(2 items)") && text.includes("`c.test.ts`: layout assertions") && text.includes("Verdict: **fail**"), text)
  same("verdictOf is fail for a survivor or a lost line, review for review items alone, else pass", [verdictOf(sample), verdictOf({ lost: [], survived: [], review: [{ test: "x", reason: "y" }] }), verdictOf({ lost: [], survived: [], review: [] })], ["fail", "review", "pass"])
  same("groupReview joins the items of one test and reason", groupReview(sample.review).map((group) => [group.test, group.count, group.places]), [["t.test.ts", 2, ["a.ts:1", "a.ts:9-10"]], ["c.test.ts", 1, []]])
  // Every review item keeps its place: a cap on the places of a group would hide lines that the review must confirm.
  const many = { lost: [], survived: [], killed: [], review: [1, 5, 9, 14, 20].map((line) => ({ test: "apps/web/__tests__/a.test.ts", reason: CHANGED, file: "apps/web/lib/a.ts", start: line, end: line })) }
  const manyPlaces = [1, 5, 9, 14, 20].map((line) => `apps/web/lib/a.ts:${line}`)
  same("groupReview, the summary and the comment keep the place of every item of a group", [groupReview(many.review)[0].places, manyPlaces.every((text) => renderSummary(many).includes(`\`${text}\``)), manyPlaces.every((text) => renderComment(many, "f".repeat(40)).includes(`\`${text}\``))], [manyPlaces, true, true])
  same("renderComment starts with the marker and is empty with no review item", [renderComment(sample, "f".repeat(40)).startsWith(guardMarker("f".repeat(40)) + "\n"), renderComment({ ...sample, review: [] }, "f".repeat(40))], [true, ""])
  T("isTestFile matches only web, mobile and shared test files", isTestFile("apps/web/__tests__/a/b.test.tsx") && isTestFile("apps/web/e2e/layout/x.spec.ts") && isTestFile("apps/mobile/__tests__/a.test.ts") && isTestFile("packages/shared/src/__tests__/x.test.ts") && !isTestFile("apps/web/lib/a.ts") && !isTestFile("apps/desktop/__tests__/config.test.ts") && !isTestFile("tools/__tests__/ci-minutes.test.mjs") && !isTestFile(".github/scripts/check-pr-metadata.test.mjs"))
  same("workspaceOf names web and mobile and returns null for shared", [workspaceOf("apps/web/__tests__/a.test.ts"), workspaceOf("apps/mobile/__tests__/a.test.ts"), workspaceOf("packages/shared/src/__tests__/a.test.ts")], ["apps/web", "apps/mobile", null])
}

const caseRewriteCases = async () => {
  const text = [
    "import { sum } from '../lib/sum'",
    "describe('outer', () => {",
    "  beforeEach(() => {",
    "    reset()",
    "  })",
    "  it.each([1, 2])('adds %s', (n) => {",
    "    expect(sum(n)).toBe(n)",
    "  })",
    "  describe('inner', () => {",
    "    test('one', () => {})",
    "    it.skipIf(false)('two', () => {})",
    "  })",
    "})",
    "it('alone', () => {})",
  ].join("\n")
  const skipped = async (lines) => (await onlyCases(text, lines, "sum.test.ts")).split("\n").flatMap((line, index) => /\b(it|test)\.skip\b/.test(line) ? [index + 1] : [])
  const none = (await onlyCases(text, [], "sum.test.ts")).split("\n")
  same("onlyCases with no line skips every case, puts .skip after the first name and moves no line", [await skipped([]), none.length, none[5], none[10]], [[6, 10, 11, 14], 14, "  it.skip.each([1, 2])('adds %s', (n) => {", "    it.skip.skipIf(false)('two', () => {})"])
  same("onlyCases keeps the case that holds a lost line, also an it.each case and a case in a nested describe", [await skipped([7]), await skipped([10]), await skipped([7, 14])], [[10, 11, 14], [6, 11, 14], [10, 11]])
  same("onlyCases keeps every case of the smallest describe around a lost line in a hook, and of the file for a line outside every describe", [await skipped([4]), await skipped([12]), await skipped([1])], [[14], [6, 14], []])
}

const repoCases = (repository) => {
  const cli = (...args) => spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), ...args], { cwd: repository, encoding: "utf8" })
  const badCommit = (...args) => { const run = cli(...args); return run.status === 2 && run.stderr.includes("--base and --head must name commits") }
  T("--help exits 0 and invalid arguments exit 2", cli("--help").status === 0 && cli("-h").status === 0 && cli("-h").stdout.startsWith("usage: deleted-test-guard.mjs") && badCommit() && badCommit("--base", "") && badCommit("--plan", "--base=--stat") && badCommit("--base", "main", "--head", "") && badCommit("--plan", "--base", "main", "--head=--stat") && cli("--base", "main", "--nope").status === 2 && cli("--base", "no-such-ref").status === 2 && ["0", "-1", "abc", ""].every((value) => cli("--base", "main", "--budget-minutes", value).status === 2) && ["", "abc", "-1", "1765649833"].every((value) => cli("--base", "main", `--started-at=${value}`).status === 2))

  branch(repository, "real-git-diff", {
    "apps/web/lib/sub.ts": null, "apps/web/lib/subtract.ts": BASE_FILES["apps/web/lib/sub.ts"], "apps/web/lib/space name.ts": "const flag = true\n++ new note\n",
    "apps/web/public/icon.png": Buffer.from([0, 9, 9, 9]), "apps/web/public/old.png": null, "apps/web/public/new.png": Buffer.from([0, 7, 7]),
  })
  const withRenames = parseDiff(git(repository, "diff", "-U0", "main", "HEAD"))
  same("parseDiff handles real git diff -U0 output with a rename, binaries and a space path", withRenames.map((f) => [f.oldPath, f.newPath, f.status, f.binary]), [
    ["apps/web/lib/space name.ts", "apps/web/lib/space name.ts", "modified", false], ["apps/web/lib/sub.ts", "apps/web/lib/subtract.ts", "renamed", false],
    ["apps/web/public/icon.png", "apps/web/public/icon.png", "modified", true], [null, "apps/web/public/new.png", "added", true], ["apps/web/public/old.png", null, "deleted", true],
  ])
  same("parseDiff keeps --- and +++ lines inside hunks as content", [withRenames[0].removed, withRenames[0].added], [[{ line: 2, text: "-- old note" }], [{ line: 2, text: "++ new note" }]])

  branch(repository, "no-lost-tests", {
    "apps/web/__tests__/sub.test.ts": `${BASE_FILES["apps/web/__tests__/sub.test.ts"]}it('zero', () => { expect(sub(2, 2)).toBe(0) })\n`,
    "apps/mobile/__tests__/math.test.tsx": BASE_FILES["apps/mobile/__tests__/math.test.tsx"].replace("// header comment\n\n", ""),
    "packages/shared/src/__tests__/clamp.test.ts": "it('clamps', () => {\n  expect(Math.max(0, -1)).toBe(0)\n  expect(Math.min(5, 3)).toBe(3)\n})\n",
    "apps/web/lib/add.ts": "export const add = (a: number, b: number) => a + b\n", "apps/web/lib/sub.ts": null, "apps/desktop/__tests__/config.test.ts": null,
  })
  const noSha = (...extra) => { const run = cli("--base", "main", ...extra); return run.status === 2 && run.stderr.includes("--comment-file needs a 40 character --comment-sha") && run.stderr.includes("usage: deleted-test-guard.mjs") }
  T("--comment-file without a 40 character --comment-sha exits 2 with the usage", noSha("--comment-file", "c.md") && noSha("--comment-file", "c.md", "--comment-sha", "abc") && noSha("--comment-file", "c.md", "--comment-sha", "A".repeat(40)) && noSha("--comment-file", "c.md", "--comment-sha", `${"a".repeat(39)}z`))
  const planFalse = cli("--plan", "--repo", repository, "--base", "main", "--head", "HEAD")
  T("--plan prints false when test files only gain lines, reorder lines or lose comments and source files change", planFalse.status === 0 && planFalse.stdout.trim() === "deleted-test-guard=false", planFalse.stdout)
  const empty = cli("--repo", repository, "--base", "main")
  same("JSON mode prints no lost and no review lines when no guarded test file loses lines", [empty.status, JSON.parse(empty.stdout)], [0, { lost: [], review: [], killed: [], survived: [] }])

  branch(repository, "lost-tests", {
    "apps/web/__tests__/sub.test.ts": null, "apps/mobile/__tests__/math.test.tsx": BASE_FILES["apps/mobile/__tests__/math.test.tsx"].replace("  it('doubles', () => { expect(add(2, 2)).toBe(4) })\n", ""),
    "packages/shared/src/__tests__/clamp.test.ts": "it('clamps', () => {\n  expect(Math.min(5, 3)).toBe(3)\n})\n",
    "apps/web/__tests__/extra.test.ts": BASE_FILES["apps/web/__tests__/sub.test.ts"], "apps/web/lib/sub.ts": null,
  })
  const planTrue = cli("--plan", "--repo", repository, "--base", "main")
  T("--plan prints true when a test file loses lines", planTrue.status === 0 && planTrue.stdout.trim() === "deleted-test-guard=true", planTrue.stdout)
  const listed = planLostTests(repository, "main")
  same("deleted and narrowed test files are listed while gaining tests and source files are not", listed.map((i) => [i.file, i.deleted, i.workspace, i.lostLines.length]), [
    ["apps/mobile/__tests__/math.test.tsx", false, "apps/mobile", 1], ["apps/web/__tests__/sub.test.ts", true, "apps/web", 2], ["packages/shared/src/__tests__/clamp.test.ts", false, null, 1],
  ])
  same("findLostTests returns nothing on an empty diff", findLostTests(""), [])
}

const coverageCases = async (repository) => {
  const check = () => checkCoverage({ repo: repository, base: "main" })
  const subTest = "it('subtracts', () => {\n  expect(sub(5, 2)).toBe(3)\n})\n"
  const originals = await projectsOf({ checkout: repository, workspace: "apps/web", config: "apps/web/vitest.config.ts", timeoutMs: 60_000 })
  writeGeneratedConfig({ checkout: repository, workspace: "apps/web", project: "layout", include: ["__tests__/other.test.ts"], coverageDirectory: join(root, "guard-coverage") })
  const generated = await projectsOf({ checkout: repository, workspace: "apps/web", config: "apps/web/.stryker-guard.vitest.config.ts", timeoutMs: 60_000 })
  const layout = originals.find((project) => project.name === "layout")
  same("the generated config holds one project with its own setupFiles and globalSetup and only a new include", generated.map((project) => [project.name, project.setupFiles, project.globalSetup, project.include]), [["layout", layout.setupFiles, layout.globalSetup, ["__tests__/other.test.ts"]]])
  T("the generated config loads no setup file twice", new Set(generated[0].setupFiles).size === generated[0].setupFiles.length, JSON.stringify(generated[0].setupFiles))
  writeGeneratedConfig({ checkout: repository, workspace: "apps/web", project: "nope", include: [], coverageDirectory: join(root, "guard-coverage") })
  T("the generated config refuses a project that the workspace lacks", await projectsOf({ checkout: repository, workspace: "apps/web", config: "apps/web/.stryker-guard.vitest.config.ts", timeoutMs: 60_000 }).then(() => false, (error) => error.message.includes("has no project named nope")))
  same("a function that ran covers its signature line", coveredLines(parseLcov("SF:a.ts\nFN:1,f\nFNDA:2,f\nDA:2,1\nDA:3,0\nend_of_record\n", "/r").get("/r/a.ts")), [1, 2])
  const called = parseLcov("SF:a.ts\nFN:1,f\nFNDA:1,f\nDA:1,1\nDA:2,1\nend_of_record\n", "/r").get("/r/a.ts")
  same("a call adds a hit to a line that the module load also runs, so hitsOfCases keeps only that line", coveredLines(hitsOfCases(called, new Map([[1, 1], [2, 1]]))), [1])

  const reached = await relatedTests({ checkout: repository, workspace: "apps/web", project: "unit", files: ["apps/web/lib/dbl.ts", "apps/web/lib/sub.ts"], timeoutMs: 60_000 })
  same("relatedTests returns each selected test with the source files that it reaches", [...reached], [
    ["apps/web/__tests__/dbl-a.test.ts", ["apps/web/lib/dbl.ts"]], ["apps/web/__tests__/dbl-b.test.ts", ["apps/web/lib/dbl.ts"]], ["apps/web/__tests__/sub.test.ts", ["apps/web/lib/sub.ts"]],
  ])
  // A Stryker run leaves its setup files in the checkout, and a check refuses a checkout with a local change.
  const again = (options) => { git(repository, "clean", "-fdq", "-e", "node_modules"); return checkCoverage({ repo: repository, base: "main", ...options }) }
  const emptied = (result) => [result.lost, result.survived, result.review.map((entry) => entry.reason)]

  // The deleted case of dbl-a: the unchanged dbl-b test still runs and kills each mutant, but it is no changed test file.
  branch(repository, "guard-others", { "apps/web/__tests__/dbl-a.test.ts": null })
  same("a deleted case that another unchanged test still kills passes with the other test run for the mutants", emptied(await check()), [[], [], []])
  const capped = await again({ maxOtherTests: 0 })
  same("a file that has more other head tests than the cap keeps its alive mutants in review, with the count", [capped.lost, capped.survived, capped.review.map((entry) => [entry.test, entry.file, entry.start, entry.reason])], [[], [], [1, 2].map((line) => ["apps/web/__tests__/dbl-a.test.ts", "apps/web/lib/dbl.ts", line, "a mutant is alive after the changed tests, and 1 other head tests reach the file, too many to run in the time budget"])])

  // One head test reaches dbl: a cap of 0 sends the file to review, and no cap runs the test.
  const shared = await again({ maxReach: 0 })
  same("a source file that more head tests reach than the cap goes to review with the count, with no mutant for it", [shared.lost, shared.survived, shared.killed, shared.review.map((entry) => [entry.file, entry.reason])], [[], [], [], [["apps/web/lib/dbl.ts", reachReason(1)]]])
  const wide = await again({ maxReach: Infinity })
  T("with no cap on the reach, the same pull request runs its mutants and sends nothing to review", wide.killed.length > 0 && wide.review.length === 0 && wide.survived.length === 0, JSON.stringify(wide))
  branch(repository, "guard-others-lost", { "apps/web/__tests__/dbl-a.test.ts": null, "apps/web/__tests__/dbl-b.test.ts": "import { dbl } from '../lib/dbl'\n\nit('calls dbl', () => {\n  dbl(3)\n})\n" })
  const weak = await check()
  same("a deleted case whose function stays alive after the other tests run fails with the survivors listed", [weak.lost, [...new Set(weak.survived.map((entry) => entry.file))], weak.review], [[], ["apps/web/lib/dbl.ts"], []])

  branch(repository, "guard-narrow", { "apps/web/__tests__/narrow.test.ts": NARROW_TEST.replace("it('narrows', () => {\n  expect(narrow(1)).toBe(2)\n})\n\n", "") })
  const narrowWork = join(root, "guard-narrow-work")
  const narrow = await checkCoverage({ repo: repository, base: "main", workDirectory: narrowWork })
  const scopeFile = join(narrowWork, "base-web-unit.stryker.json")
  // The module load runs line 1 of narrow.ts, and only the kept case runs wide.ts.
  same("the base run mutates only the lines that the lost case runs, not the other lines of the test file", [existsSync(scopeFile) && JSON.parse(readFileSync(scopeFile, "utf8")).mutate, [...new Set([...narrow.lost, ...narrow.survived].map((entry) => entry.file))]], [["apps/web/lib/narrow.ts:3-6"], ["apps/web/lib/narrow.ts"]])

  branch(repository, "guard-plain", { "apps/web/__tests__/narrow.test.ts": NARROW_TEST.slice(0, NARROW_TEST.lastIndexOf("\nit(")) })
  same("a lost case that runs no source line goes to review with its own reason", await check(), { lost: [], review: [{ test: "apps/web/__tests__/narrow.test.ts", reason: NO_CASE_LINE }], killed: [], survived: [] })

  // The case that the helper registers is not in the text of the test file.
  branch(repository, "guard-helper-case", { "apps/web/__tests__/helped.test.ts": "import { kept } from '../lib/helped'\n\nit('keeps one', () => {\n  expect(kept(2)).toBe(1)\n})\n" })
  const helped = await check()
  same("a deleted call of a helper that registers a case lists the lost lines and the survivors", [helped.lost, [...new Set(helped.survived.map((entry) => `${entry.file}:${entry.line}`))].sort(), helped.review], [[{ test: "apps/web/__tests__/helped.test.ts", file: "apps/web/lib/helped.ts", start: 5, end: 6 }], ["apps/web/lib/helped.ts:5", "apps/web/lib/helped.ts:6"], []])

  branch(repository, "guard-moved", { "apps/web/__tests__/sub.test.ts": null, "apps/web/__tests__/other.test.ts": `import { sub } from '../lib/sub'\n\n${GUARD_FILES["apps/web/__tests__/other.test.ts"]}${subTest}` })
  const moved = await check()
  same("a test case moved to another file keeps its lines covered and its mutants killed", [moved.lost, moved.review, moved.survived], [[], [], []])

  branch(repository, "guard-mutants", { "apps/web/__tests__/limit.test.ts": null, "apps/web/__tests__/helpers.test.ts": null })
  const work = join(root, "guard-mutants-work")
  const mutants = await checkCoverage({ repo: repository, base: "main", workDirectory: work })
  const killers = (file) => [...new Set(mutants.killed.filter((mutant) => mutant.file === file).flatMap((mutant) => mutant.tests))]
  same("the base run kills the mutants of each function of a deleted test, in the workspace, the shared folder and a route folder", [killers("apps/web/lib/limit.ts"), killers("packages/shared/src/clamp.ts"), killers("apps/web/app/(auth)/login/helpers.ts")], [["apps/web/__tests__/limit.test.ts"], ["apps/web/__tests__/limit.test.ts"], ["apps/web/__tests__/helpers.test.ts"]])
  same("the base run of a route folder with parentheses and a covered JSON module ends with no parser error", mutants.review.filter((entry) => entry.reason.includes("mutant")), [])
  T("the base run writes its incremental report outside the checkout", existsSync(join(work, "base-web-unit-incremental.json")))

  // A run that SIGKILL ends cannot put the instrumented source back, so the next run of the checkout must find the original.
  branch(repository, "guard-hang", { "apps/web/__tests__/hang.test.ts": "import { sub } from '../lib/sub'\n\nit('never ends', () => {\n  for (;;) { sub(1, 1) }\n})\n" })
  const hung = await runStryker({ checkout: repository, workspace: "apps/web", project: "unit", tests: ["apps/web/__tests__/hang.test.ts"], mutate: new Map([["apps/web/lib/sub.ts", [{ start: 1, end: 3 }]]]), workDirectory: root, name: "hang", incrementalFile: join(root, "hang-incremental.json"), timeoutMs: 40_000 })
  same("a Stryker run that the timeout kills leaves the tracked sources as they were", [hung.status, git(repository, "status", "--porcelain", "--", "apps/web/lib/sub.ts")], ["timeout", ""])

  branch(repository, "guard-lost", { "apps/web/__tests__/limit.test.ts": null })
  const lost = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main"], { encoding: "utf8" })
  const lostFiles = lost.status === 1 ? [...new Set(JSON.parse(lost.stdout).lost.map((entry) => entry.file))].sort() : lost.stderr
  const survivors = lost.status === 1 ? [...new Set(JSON.parse(lost.stdout).survived.map((entry) => `${entry.file}|${entry.tests}`))].sort() : lost.stderr
  same("a deleted test of a function that stays lists the surviving mutants with their file and their lost test", survivors, ["apps/web/lib/limit.ts|apps/web/__tests__/limit.test.ts", "packages/shared/src/clamp.ts|apps/web/__tests__/limit.test.ts"])
  same("a deleted test of a function that stays gives lost lines in the workspace and the shared folder, and exit 1", lostFiles, ["apps/web/lib/limit.ts", "packages/shared/src/clamp.ts"])

  // A budget that ends in the middle of a run kills the process group of the run, so no test worker stays alive.
  branch(repository, "guard-stall", { "apps/web/__tests__/stall.test.ts": null })
  const pidFile = join(root, "stall.pid")
  process.env.GUARD_STALL_PID_FILE = pidFile
  const stallBudgetMs = 25_000
  const stalled = await checkCoverage({ repo: repository, base: "main", budgetMs: stallBudgetMs })
  delete process.env.GUARD_STALL_PID_FILE
  const alive = (pid) => { try { process.kill(pid, 0); return true } catch { return false } }
  const workerPid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0
  for (let wait = 0; wait < 40 && alive(workerPid); wait++) await new Promise((done) => setTimeout(done, 100))
  same("a budget that ends in the middle of a run kills the test worker and lists the lost test file for review", [workerPid > 0, alive(workerPid), stalled.lost, stalled.survived, stalled.review], [true, false, [], [], [{ test: "apps/web/__tests__/stall.test.ts", reason: budgetReason(stallBudgetMs) }]])
  const tiny = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main", "--budget-minutes", "0.01"], { encoding: "utf8", env: { ...process.env, GUARD_STALL_PID_FILE: pidFile } })
  same("--budget-minutes 0.01 stops the runs and lists every lost test file for review", [tiny.status, JSON.parse(tiny.stdout || "null")], [0, { lost: [], review: [{ test: "apps/web/__tests__/stall.test.ts", reason: "over the 0.01 minute budget" }], killed: [], survived: [] }])

  const late = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main", "--started-at", String(Date.now() - 600_000)], { encoding: "utf8", env: { ...process.env, GUARD_STALL_PID_FILE: pidFile }, timeout: 60_000 })
  same("--started-at 10 minutes ago leaves no budget and lists every lost test file for review", [late.status, JSON.parse(late.stdout || "null")], [0, { lost: [], review: [{ test: "apps/web/__tests__/stall.test.ts", reason: budgetReason(600_000) }], killed: [], survived: [] }])

  const runCli = () => {
    const run = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main"], { encoding: "utf8" })
    return { status: run.status, ...JSON.parse(run.stdout || '{"lost":[],"review":[],"killed":[],"survived":[]}') }
  }
  // One test of a kept file: the same lines stay covered, so only the mutants can tell.
  const keptFile = (name, changes) => {
    branch(repository, name, changes)
    const result = runCli()
    return { status: result.status, lost: result.lost, files: [...new Set(result.survived.map((entry) => entry.file))], tests: [...new Set(result.survived.flatMap((entry) => entry.tests))], review: result.review, statuses: result.killed.map((mutant) => mutant.status) }
  }
  const pick = keptFile("guard-expect", { "apps/web/__tests__/pick.test.ts": dropSecond(GUARD_FILES["apps/web/__tests__/pick.test.ts"]) + "\n" })
  same("a removed expect in a kept file with the same coverage leaves a survived mutant and exits 1", [pick.status, pick.lost, pick.files, pick.tests, pick.review], [1, [], ["apps/web/lib/pick.ts"], ["apps/web/__tests__/pick.test.ts"], []])
  const beforeEach = keptFile("guard-before-each", { "apps/web/__tests__/scale.test.ts": dropFirst(SCALE_TEST).replace("  factor = 3\n", "  factor = 1\n") })
  same("an edit of a beforeEach in the kept file is caught by the forced run", [beforeEach.status, beforeEach.lost, beforeEach.files, beforeEach.tests], [1, [], ["apps/web/lib/scale.ts"], ["apps/web/__tests__/scale.test.ts"]])
  const helper = keptFile("guard-helper", { "apps/web/__tests__/shift.test.ts": dropSecond(SHIFT_TEST), "apps/web/__tests__/support/by.ts": "export const by = () => 0\n" })
  same("a change to a helper that a killing test imports forces its mutants", [helper.status, helper.lost, helper.files, helper.tests], [1, [], ["apps/web/lib/shift.ts"], ["apps/web/__tests__/shift.test.ts"]])
  // A kept head test loads the file and runs no line of the function, so a reused base result would read as killed.
  branch(repository, "guard-gate", { "apps/web/__tests__/gate.test.ts": null })
  const gate = runCli()
  same("a deleted test of a function whose file a kept test imports lists its survivors and exits 1", [gate.status, [...new Set(gate.survived.map((entry) => `${entry.file}:${entry.line}|${entry.tests}`))].sort()], [1, [1, 2, 3].map((line) => `apps/web/lib/gate.ts:${line}|apps/web/__tests__/gate.test.ts`)])
  const timeouts = keptFile("guard-timeout", { "apps/web/__tests__/count.test.ts": dropSecond(COUNT_TEST) })
  const spin = keptFile("guard-spin", { "apps/web/__tests__/spin.test.ts": null })
  same("a deleted test whose only detection is a timeout leaves a survived mutant when another test only loads the line", [spin.status, spin.lost, spin.files, spin.tests, spin.statuses.includes("Timeout")], [1, [], ["apps/web/lib/spin.ts"], ["apps/web/__tests__/spin.test.ts"], true])
  same("a mutant that times out on the base commit and on the head commit passes and exits 0", [timeouts.status, timeouts.lost, timeouts.files, timeouts.review, timeouts.statuses.includes("Timeout")], [0, [], [], [], true])

  branch(repository, "guard-changed", { "apps/web/__tests__/sub.test.ts": null, "apps/web/lib/sub.ts": GUARD_FILES["apps/web/lib/sub.ts"].replace("a - b", "a - b - 0") })
  const changed = runCli()
  same("a covered line that the pull request changed goes to review", changed.review, [{ test: "apps/web/__tests__/sub.test.ts", file: "apps/web/lib/sub.ts", start: 2, end: 2, reason: CHANGED }])
  T("the unchanged covered lines of the changed source are lost and exit 1 with no survived mutant", changed.status === 1 && changed.survived.length === 0 && changed.lost.length > 0 && changed.lost.every((entry) => entry.file === "apps/web/lib/sub.ts"), JSON.stringify(changed))

  branch(repository, "guard-deleted-source", { "apps/web/__tests__/sub.test.ts": null, "apps/web/lib/sub.ts": null })
  same("a source file that the pull request deletes is skipped", await check(), { lost: [], review: [], killed: [], survived: [] })

  branch(repository, "guard-test-support", { "apps/web/__tests__/half.test.ts": null, "apps/web/lib/half.ts": null })
  const support = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main"], { encoding: "utf8" })
  same("a shared test-support builder never counts as a lost source line", [support.status, JSON.parse(support.stdout || "null")], [0, { lost: [], review: [], killed: [], survived: [] }])

  git(repository, "config", "diff.renameLimit", "1")
  branch(repository, "guard-renamed", { "apps/web/__tests__/sub.test.ts": null, "apps/web/lib/sub.ts": null, "apps/web/lib/subtract.ts": `${GUARD_FILES["apps/web/lib/sub.ts"]}export const one = 1\n` })
  const renamed = await check()
  same("a renamed source stays in the check under its new name, past the rename limit", [[...new Set(renamed.lost.map((entry) => entry.file))], renamed.review], [["apps/web/lib/subtract.ts"], []])

  branch(repository, "guard-skipped", { "apps/web/__tests__/broken.test.ts": null, "apps/web/scripts/stray.test.ts": null, "packages/shared/src/__tests__/solo.test.ts": null })
  same("a lost test that the check cannot run goes to review", (await check()).review.map((entry) => [entry.test, entry.reason.split(":")[0]]), [
    ["apps/web/__tests__/broken.test.ts", "the base coverage run failed"], ["apps/web/scripts/stray.test.ts", "no Vitest project runs the test file at the base commit"], ["packages/shared/src/__tests__/solo.test.ts", "no workspace runs the test file"],
  ])

  branch(repository, "guard-chromium", { "apps/web/__tests__/frame.test.ts": null })
  const summaryFile = join(root, "chromium-summary.md")
  const commentFile = join(root, "chromium-comment.md")
  const headSha = git(repository, "rev-parse", "HEAD").trim()
  const chromium = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main", "--summary-file", summaryFile, "--comment-file", commentFile, "--comment-sha", headSha], { encoding: "utf8" })
  same("a deleted test file of the chromium project goes to review with the layout reason", JSON.parse(chromium.stdout || "{}").review?.filter((entry) => entry.reason === CHROMIUM), [{ test: "apps/web/__tests__/frame.test.ts", reason: CHROMIUM }])
  const comment = existsSync(commentFile) ? readFileSync(commentFile, "utf8") : ""
  T("the comment starts with the marker and the given head sha, and lists the chromium file", comment.startsWith(`<!-- deleted-test-guard:${headSha} -->\n`) && comment.includes("### For the AI review") && comment.includes("apps/web/__tests__/frame.test.ts"), comment)
  T("the summary file lists the chromium file under the review", existsSync(summaryFile) && readFileSync(summaryFile, "utf8").includes("`apps/web/__tests__/frame.test.ts`: layout assertions"))
  rmSync(commentFile, { force: true })
  branch(repository, "guard-empty-review", { "apps/web/__tests__/sub.test.ts": null, "apps/web/lib/sub.ts": null })
  const quiet = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main", "--summary-file", summaryFile, "--comment-file", commentFile, "--comment-sha", git(repository, "rev-parse", "HEAD").trim()], { encoding: "utf8" })
  same("an empty review writes no comment file and the summary says pass", [quiet.status, existsSync(commentFile), readFileSync(summaryFile, "utf8").includes("Verdict: **pass**")], [0, false, true])

  branch(repository, "guard-head-failed", { "apps/web/__tests__/sub.test.ts": null, "apps/web/__tests__/bad.test.ts": "import { sub } from '../lib/sub'\nit('fails', () => { expect(sub(1, 1)).toBe(9) })\n" })
  same("a failed head run sends the lost test to review", (await check()).review.map((entry) => [entry.test, entry.reason.split(":")[0]]), [["apps/web/__tests__/sub.test.ts", "the head coverage run failed"]])
  writeFileSync(join(repository, "apps/web/lib/local.ts"), "export {}\n")
  T("a head checkout with a local change is refused", await check().then(() => false, (error) => error.message.includes("no local change")))
  git(repository, "checkout", "-q", "-f", "main")
  git(repository, "clean", "-fdq", "-e", "node_modules")
  const other = spawnSync(process.execPath, [toolPath("deleted-test-guard.mjs"), "--repo", repository, "--base", "main", "--head", "guard-lost"], { encoding: "utf8" })
  T("a --head that is not the checked out commit exits 2", other.status === 2 && other.stderr.includes("checked out commit"), `${other.status} ${other.stderr}`)
  same("the check leaves no worktree", git(repository, "worktree", "list").trim().split("\n").length, 1)
}

const baseCases = async () => {
  const shared = "packages/shared/src/big.ts"
  const run = async (length) => {
    let mutated = 0
    const stryker = async ({ mutate }) => {
      mutated = mutate.get(shared).reduce((total, { start, end }) => total + end - start + 1, 0)
      return { report: { files: {} }, status: 0, output: "" }
    }
    const scope = new Map([[`apps/web/__tests__/big.test.ts|${shared}`, new Set(Array.from({ length }, (_, index) => index + 1))]])
    const { review } = await baseMutants({ checkout: "/none", workspace: "apps/web", project: "unit", scope, workDirectory: root, name: "cap", incrementalFile: join(root, "cap-incremental.json"), timeoutMs: 1, run: stryker })
    return [mutated, review.map((entry) => entry.reason)]
  }
  same("a base run at the cap mutates every line and reviews a shared range with no mutant", await run(MAX_MUTATED_LINES), [MAX_MUTATED_LINES, [NO_SHARED_MUTANT]])
  same("a base run above the cap mutates the cap and reviews no shared range", await run(MAX_MUTATED_LINES + 1), [MAX_MUTATED_LINES, []])
}

const headCases = async () => {
  const killed = [{ file: "a.ts", start: 2, end: 2, startColumn: 4, endColumn: 9, mutator: "ArithmeticOperator", replacement: "a + b", status: "Killed", tests: ["a.test.ts"] }]
  const run = (changed) => headMutants({ checkout: "/none", workspace: "apps/web", project: "unit", killed, changed, lostTests: ["a.test.ts"], headTests: [], baseIncrementalFile: "/none", workDirectory: "/none", name: "x", remaining: () => 1 })
  const shifted = await run(new Map([["a.ts", { newPath: "b.ts", hunks: [{ oldStart: 1, oldCount: 0, newStart: 1, newCount: 3 }] }]]))
  same("headMutants with no head test lists each base kill as survived at its head line, with no Stryker run", shifted.survived.map((entry) => [entry.file, entry.line, entry.tests]), [["b.ts", 5, ["a.test.ts"]]])
  const touched = await run(new Map([["a.ts", { newPath: "a.ts", hunks: [{ oldStart: 2, oldCount: 1, newStart: 2, newCount: 1 }] }]]))
  same("headMutants lists a kill on a changed line as changed and never as survived", [touched.survived, touched.changed], [[], [{ test: "a.test.ts", file: "a.ts", start: 2, end: 2 }]])
  writeFileSync(join(root, "base-incremental.json"), "{}")
  const mutantOf = (start, tests) => ({ ...killed[0], start, end: start, tests })
  const reportOf = (status, line) => ({ files: { "a.ts": { mutants: [{ status, location: { start: { line, column: 4 }, end: { line, column: 9 } }, mutatorName: "ArithmeticOperator", replacement: "a + b" }] } } })
  // `results` is one result for every run, or a list with one result for each run. `calls` records the runs.
  const calls = []
  const withRun = (killedMutants, changed, results) => headMutants({
    checkout: "/none", workspace: "apps/web", project: "unit", killed: killedMutants, changed, lostTests: ["k.test.ts", "d.test.ts"], headTests: ["x.test.ts"],
    baseIncrementalFile: join(root, "base-incremental.json"), workDirectory: root, name: "stub", remaining: () => 1,
    run: async (options) => { calls.push({ mutate: options.mutate, force: options.force, name: options.name }); return Array.isArray(results) ? results[calls.length - 1] : results },
  })
  const hunk = new Map([["a.ts", { newPath: "a.ts", hunks: [{ oldStart: 8, oldCount: 1, newStart: 8, newCount: 1 }] }]])
  const failed = await withRun([mutantOf(2, ["k.test.ts"]), mutantOf(8, ["d.test.ts"])], hunk, { report: null, output: "boom" })
  same("a failed head run lists the tests of its mutants for review and keeps the changed lines", [failed.survived, failed.review, failed.changed], [[], [{ test: "k.test.ts", reason: "the head mutant run failed: boom" }], [{ test: "d.test.ts", file: "a.ts", start: 8, end: 8 }]])
  calls.length = 0
  const headReview = await withRun([mutantOf(2, ["k.test.ts"]), { ...mutantOf(5, []), status: "Timeout" }], new Map(), { report: { files: { "a.ts": { mutants: [...reportOf("Timeout", 2).files["a.ts"].mutants, ...reportOf("Ignored", 5).files["a.ts"].mutants] } } } })
  same("headMutants sends a base kill that times out twice on head and an unattributed base timeout with another status to review", headReview.review, [
    { test: "k.test.ts", file: "a.ts", start: 2, end: 2, reason: "timeout on head" },
    { test: "k.test.ts", file: "a.ts", start: 5, end: 5, reason: "the mutant is Ignored on the head commit" },
    { test: "d.test.ts", file: "a.ts", start: 5, end: 5, reason: "the mutant is Ignored on the head commit" },
  ])
  const runs = (mutants) => ({ files: { "a.ts": { mutants } } })
  const mutantReport = (status, line) => reportOf(status, line).files["a.ts"].mutants
  same("a timeout on head runs again, forced, on only the lines of the timed out mutant", [calls.length, calls.map((call) => call.force), [...calls[1].mutate], calls.map((call) => call.name)], [2, [true, true], [["a.ts", [{ start: 2, end: 2 }]]], ["stub", "stub-retry"]])
  calls.length = 0
  const again = await withRun([mutantOf(2, ["k.test.ts"])], new Map(), [{ report: reportOf("Timeout", 2) }, { report: reportOf("Killed", 2) }])
  same("a mutant that times out once and is killed on the second run passes", [calls.length, again.survived, again.review, again.changed], [2, [], [], []])
  calls.length = 0
  const twice = await withRun([mutantOf(2, ["k.test.ts"])], new Map(), [{ report: reportOf("Timeout", 2) }, { report: reportOf("Timeout", 2) }])
  same("a mutant that times out twice on head goes to review and not to survived", [calls.length, twice.survived, twice.review], [2, [], [{ test: "k.test.ts", file: "a.ts", start: 2, end: 2, reason: "timeout on head" }]])
  calls.length = 0
  const mixed = await withRun([mutantOf(2, ["k.test.ts"]), mutantOf(3, ["k.test.ts"])], new Map(), [{ report: runs([...mutantReport("Timeout", 2), ...mutantReport("Killed", 3)]) }, { report: runs([...mutantReport("Killed", 2), ...mutantReport("Survived", 3)]) }])
  same("the second run changes only the verdict of a timed out mutant", [calls.length, mixed.survived, mixed.review], [2, [], []])
  calls.length = 0
  await withRun([{ ...mutantOf(2, ["k.test.ts"]), status: "Timeout" }], new Map(), { report: reportOf("Timeout", 2) })
  same("a base timeout that times out on head runs once", calls.length, 1)
  calls.length = 0
  let stopped = null
  try { await headMutants({ checkout: "/none", workspace: "apps/web", project: "unit", killed: [mutantOf(2, ["k.test.ts"])], changed: new Map(), lostTests: ["k.test.ts"], headTests: ["x.test.ts"], baseIncrementalFile: join(root, "base-incremental.json"), workDirectory: root, name: "late", remaining: () => { throw new BudgetExceeded("over") }, run: async () => { throw new Error("no run after the budget") } }) } catch (error) { stopped = error }
  T("headMutants starts no run when the budget has ended", stopped instanceof BudgetExceeded, String(stopped))
  same("headMutants skips a kill in a file that the pull request deletes", (await run(new Map([["a.ts", { newPath: null, hunks: [] }]]))).survived, [])
}

export const cases = async () => { pureCases(); await caseRewriteCases(); await baseCases(); await headCases(); repoCases(stageRepository()); await coverageCases(stageRepository("deleted-test-guard-fixture", GUARD_FILES)) }
