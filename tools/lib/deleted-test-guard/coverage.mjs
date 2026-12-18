/** The coverage check of the guard: the head must still cover each source line that a lost test case ran on the base commit. */

import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join, relative } from "node:path"
import { findProjectTests } from "../../../apps/web/vitest/project-tests.mjs"
import { mapLine, parseDiff, toRanges } from "./diff.mjs"
import { coveredLines, hitsOfCases, mutationScope, parseLcov } from "./lcov.mjs"
import { onlyCases } from "./lost-cases.mjs"
import { findLostTests, gitDiff, isTestFile } from "./lost-tests.mjs"
import { BudgetExceeded, budgetReason, DEFAULT_BUDGET_MINUTES, SETTLE_MS, startBudget } from "./budget.mjs"
import { headMutants } from "./head-mutants.mjs"
import { baseMutants } from "./stryker.mjs"
import { projectOf, relatedTests, runCoverage } from "./vitest.mjs"

export const CHANGED = "changed by the pull request"
export const CHROMIUM = "layout assertions: the review confirms each one is dead with its code or ported"
export const NO_CASE_LINE = "no source line runs inside a lost test case: the review reads what it asserts"
/** A source file that more head tests reach is a shared module: the guard cannot run that many tests in its budget, so the file gets no mutant and goes to the review. */
export const MAX_REACH = 100
/** The most head tests, besides the changed test files, that judge the mutants that stay alive. Stryker starts with one serial run of them. */
export const MAX_OTHER_TESTS = 20
export const reachReason = (count) => `${count} head tests reach the file, too many to run in the time budget`
/** A test name pattern that matches no name. Vitest then loads each module and skips every registered case. */
const NO_TEST = "^\\b$"
const isSource = (path) => !path.startsWith("..") && !isTestFile(path) && !path.includes("node_modules/") && !path.endsWith(".d.ts") && !path.includes("/__tests__/") && !path.includes("/test-support/")
const git = (cwd, ...args) => execFileSync("git", ["-c", "core.quotepath=false", ...args], { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 })
const add = (map, key, line) => map.set(key, (map.get(key) ?? new Set()).add(line))
/** `{ test, file, start, end }` runs from `Map<"test|file", Set<line>>`. */
const entries = (map, extra = {}) => [...map].flatMap(([key, lines]) => {
  const [test, file] = key.split("|")
  return toRanges([...lines]).map(({ start, end }) => ({ test, file, start, end, ...extra }))
})

/** A worktree of the base commit. It links the dependency folders of the head checkout. */
const prepareBase = (repo, base, directory) => {
  execFileSync("git", ["worktree", "add", "--detach", directory, base], { cwd: repo, stdio: "ignore" })
  const folders = ["node_modules", ...["apps", "packages"].filter((parent) => existsSync(join(repo, parent))).flatMap((parent) => readdirSync(join(repo, parent)).map((name) => `${parent}/${name}/node_modules`))]
  for (const path of folders) if (existsSync(join(repo, path)) && !existsSync(join(directory, path))) symlinkSync(join(repo, path), join(directory, path))
}

/**
 * Runs the check in the head checkout `repo`. Returns `{ lost, review, killed, survived }`: `lost` holds the head lines that no head test covers,
 * `review` the lines that the pull request changed, the lost tests that the check cannot run and every lost test file of the web `chromium` project (its layout assertions need the review), `killed` the base mutants that the
 * lost tests killed, `survived` the base kills that the head does not kill. A given `workDirectory` keeps the incremental reports of the base runs after the check.
 *
 * A source file that more than `maxReach` head tests reach goes to `review`, and the other head tests of a file that stay alive after the changed tests number at most `maxOtherTests`. The defaults are `MAX_REACH` and `MAX_OTHER_TESTS`.
 *
 * The budget counts from `startedAt` (the start of the job in epoch milliseconds), or with none from the start of the check. Each run gets the time that remains and the guard checks the budget before each run. A run over the budget ends
 * (the kill reaches its process group), and each lost test file goes to `review` with the reason `over the 10 minute budget`. The results that the guard found before that stay.
 */
export const checkCoverage = async ({ repo: given, base, head = "HEAD", log = () => {}, budgetMs = DEFAULT_BUDGET_MINUTES * 60 * 1000, workDirectory, startedAt, maxReach = MAX_REACH, maxOtherTests = MAX_OTHER_TESTS }) => {
  const budget = startBudget(budgetMs, { startedAt })
  /** Runs `run(timeoutMs)` with the time that remains. A run that the budget ended throws `BudgetExceeded`, whatever its own error. */
  const within = async (run) => {
    let value
    try { value = await run(budget.left()) } catch (error) { budget.left(SETTLE_MS); throw error }
    budget.left(SETTLE_MS)
    return value
  }
  const repo = realpathSync(given)
  const diffText = gitDiff(repo, base, head)
  const result = { lost: [], review: [], killed: [], survived: [] }
  const lostTests = findLostTests(diffText)
  if (lostTests.length === 0) return result
  // The head side runs on the checkout, so the checkout must hold the head commit and nothing else.
  if (git(repo, "rev-parse", `${head}^{commit}`) !== git(repo, "rev-parse", "HEAD") || git(repo, "status", "--porcelain") !== "") throw new Error("--head must be the checked out commit with no local change")
  // This diff detects renames, with no limit (`-l0`): a moved source stays in the check under its new name.
  const diff = parseDiff(git(repo, "diff", "-U0", "--no-color", "--no-ext-diff", "-M", "-l0", base, head))
  const changed = new Map(diff.filter((file) => file.oldPath !== null).map((file) => [file.oldPath, file]))
  const changedTests = new Set(diff.map((file) => file.newPath).filter((path) => path !== null && isTestFile(path)))
  const headPath = (file) => changed.get(file)?.newPath ?? file
  if (workDirectory !== undefined) mkdirSync(workDirectory, { recursive: true })
  // A real path: Vitest and Stryker compare the paths of the files that they read.
  const work = workDirectory === undefined ? mkdtempSync(join(realpathSync(tmpdir()), "orbit-deleted-test-guard-")) : realpathSync(workDirectory)
  const baseCheckout = join(work, "base")
  let runs = 0
  const coverage = async (checkout, workspace, project, tests, testNamePattern) => {
    const run = await within((timeoutMs) => runCoverage({ checkout, workspace, project, tests, testNamePattern, coverageDirectory: join(work, `coverage-${runs++}`), timeoutMs }))
    const lines = new Map([...parseLcov(run.lcov, join(checkout, workspace))].map(([path, hits]) => [relative(checkout, path), hits]))
    return { ...run, lines }
  }
  try {
    prepareBase(repo, base, baseCheckout)
    // The coverage and the mutants cannot see the CSS that a chromium test asserts, so the review reads each lost file of the project.
    const webRoot = join(baseCheckout, "apps/web")
    const chromium = lostTests.some((test) => test.workspace === "apps/web") && existsSync(join(webRoot, "__tests__")) ? new Set(findProjectTests(webRoot).chromiumTests.map((file) => `apps/web/${file}`)) : new Set()
    for (const test of lostTests) if (chromium.has(test.file)) result.review.push({ test: test.file, reason: CHROMIUM })
    // `Map<"workspace|project", Map<"test|source", Set<base line>>>`.
    const groups = new Map()
    // The Stryker scope of each group: the covered lines and the lines with no code up to the next line with code.
    const scopes = new Map()
    for (const test of lostTests) {
      const skip = (reason) => result.review.push({ test: test.file, reason })
      if (test.workspace === null) { skip("no workspace runs the test file"); continue }
      const project = await within((timeoutMs) => projectOf({ checkout: baseCheckout, workspace: test.workspace, file: test.file, timeoutMs }))
      if (project === null) { skip("no Vitest project runs the test file at the base commit"); continue }
      const path = join(baseCheckout, test.file)
      const text = readFileSync(path, "utf8")
      // A rewrite cannot skip a case that an imported helper registers, so the runner skips the cases of the idle run.
      const idle = await coverage(baseCheckout, test.workspace, project, [test.file], NO_TEST)
      // The base checkout keeps this text, so the Stryker run skips the same cases.
      writeFileSync(path, await onlyCases(text, test.lostLines.map(({ line }) => line), test.file))
      const run = await coverage(baseCheckout, test.workspace, project, [test.file])
      const failed = [run, idle].find((one) => one.lcov === "")
      if (failed !== undefined) { skip(`the base coverage run failed: ${failed.output}`); continue }
      const group = groups.get(`${test.workspace}|${project}`) ?? new Map()
      groups.set(`${test.workspace}|${project}`, group)
      const scope = scopes.get(`${test.workspace}|${project}`) ?? new Map()
      scopes.set(`${test.workspace}|${project}`, scope)
      const own = [...run.lines].filter(([file]) => isSource(file)).map(([file, hits]) => [file, hitsOfCases(hits, idle.lines.get(file))]).filter(([, hits]) => coveredLines(hits).length > 0)
      // A chromium file is in the review already.
      if (own.length === 0 && !chromium.has(test.file)) skip(NO_CASE_LINE)
      // A source file that the pull request deletes leaves the check.
      for (const [file, hits] of own.filter(([file]) => changed.get(file)?.newPath !== null)) {
        for (const line of coveredLines(hits)) add(group, `${test.file}|${file}`, line)
        const lineCount = readFileSync(join(baseCheckout, file), "utf8").split("\n").length
        for (const line of mutationScope(hits, lineCount)) add(scope, `${test.file}|${file}`, line)
      }
      const ran = own.reduce((total, [, hits]) => total + coveredLines(hits).length, 0)
      log(`base coverage ${test.file} (${project}): the lost cases run ${ran} line(s) of ${own.length} file(s)`)
    }
    for (const [key, group] of groups) {
      const [workspace, project] = key.split("|")
      const label = `base-${basename(workspace)}-${project}`
      const fileOf = (name) => name.split("|")[1]
      const lostFiles = [...new Set([...group.keys()].map((name) => name.split("|")[0]))]
      const headFiles = [...new Set([...group.keys()].map((name) => headPath(fileOf(name))))]
      // `Map<head test, head source files that it reaches>`, from the import graph of Vitest.
      const reach = await within((timeoutMs) => relatedTests({ checkout: repo, workspace, project, files: headFiles, timeoutMs }))
      const testsOf = (files) => [...reach].filter(([, reached]) => files.some((file) => reached.includes(file))).map(([test]) => test)
      const sharedFiles = new Set(headFiles.filter((file) => testsOf([file]).length > maxReach))
      // A shared file leaves the scope: its mutants would need a run of every test that reaches it.
      const scope = new Map([...scopes.get(key)].filter(([name]) => !sharedFiles.has(headPath(fileOf(name)))))
      const mutants = await within((timeoutMs) => baseMutants({ checkout: baseCheckout, workspace, project, scope, workDirectory: work, name: label, incrementalFile: join(work, `${label}-incremental.json`), timeoutMs, log }))
      result.killed.push(...mutants.killed)
      result.review.push(...mutants.review)
      log(`base mutants ${key}: ${mutants.killed.length} killed`)
      const mapped = new Map()
      const changedLines = new Map()
      const sharedLines = new Map()
      for (const [name, lines] of group) for (const line of lines) {
        const [test, file] = name.split("|")
        const headLine = mapLine(changed.get(file)?.hunks ?? [], line)
        if (sharedFiles.has(headPath(file))) add(sharedLines, name, line)
        else if (headLine === null) add(changedLines, name, line)
        else add(mapped, `${test}|${headPath(file)}`, headLine)
      }
      result.review.push(...entries(changedLines, { reason: CHANGED }))
      for (const [name, lines] of sharedLines) result.review.push(...entries(new Map([[name, lines]]), { reason: reachReason(testsOf([headPath(fileOf(name))]).length) }))
      // The changed test files run first: a moved or edited case is there. The other tests run only for the lines that are still missing.
      const mappedFiles = [...new Set([...mapped.keys()].map(fileOf))]
      const changedHead = testsOf(mappedFiles).filter((test) => changedTests.has(test))
      const othersOf = (files) => testsOf(files).filter((test) => !changedTests.has(test))
      let missing = mapped
      let failure = null
      const cover = async (tests) => {
        if (tests.length === 0 || missing.size === 0 || failure !== null) return
        const run = await coverage(repo, workspace, project, tests)
        if (run.lcov === "") { failure = run.output; return }
        log(`head coverage ${key}: ${tests.length} test file(s)`)
        missing = new Map([...missing].map(([name, lines]) => [name, new Set([...lines].filter((line) => !(run.lines.get(fileOf(name))?.get(line) > 0)))]).filter(([, lines]) => lines.size > 0))
      }
      await cover(changedHead)
      await cover(othersOf([...new Set([...missing.keys()].map(fileOf))]))
      if (failure !== null) { result.review.push(...lostFiles.map((test) => ({ test, reason: `the head coverage run failed: ${failure}` }))); continue }
      result.lost.push(...entries(missing))
      if (mutants.killed.length === 0) continue
      const runHead = (killed, headTests, suffix) => headMutants({
        checkout: repo, workspace, project, killed, changed, lostTests: lostFiles, headTests, baseIncrementalFile: join(work, `${label}-incremental.json`),
        workDirectory: work, name: `head-${basename(workspace)}-${project}${suffix}`, remaining: budget.left,
      })
      const first = await runHead(mutants.killed, changedHead, "")
      // The mutants that the changed tests leave alive get at most `MAX_OTHER_TESTS` other tests, in one run. A file past that number waits for the review.
      const others = new Set()
      const judged = new Set()
      for (const file of new Set(first.survived.map((entry) => entry.file))) {
        const union = new Set([...others, ...othersOf([file])])
        if (union.size > maxOtherTests) continue
        for (const test of union) others.add(test)
        judged.add(file)
      }
      const second = others.size === 0 ? null : await runHead(first.alive.filter((mutant) => judged.has(headPath(mutant.file))), [...others], "-others")
      // A mutant on a line that no head test covers is alive, whatever the number of tests that reach its file.
      const uncovered = ({ file, line }) => [...missing].some(([name, lines]) => fileOf(name) === file && lines.has(line))
      const open = first.survived.filter((entry) => !judged.has(entry.file))
      const openLines = [...new Map(open.filter((entry) => !uncovered(entry)).flatMap(({ file, line, tests }) => tests.map((test) => [`${test}|${file}|${line}`, { test, file, line }]))).values()]
      const survived = [...(second === null ? first.survived.filter((entry) => judged.has(entry.file)) : second.survived), ...open.filter(uncovered)]
      result.survived.push(...survived)
      result.review.push(...openLines.map(({ test, file, line }) => ({ test, file, start: line, end: line, reason: `a mutant is alive after the changed tests, and ${othersOf([file]).length} other head tests reach the file, too many to run in the time budget` })))
      // A mutant on a line that the pull request changed is listed once for each test, unless the coverage check listed the line.
      const listed = (entry) => result.review.some((old) => old.reason === CHANGED && old.test === entry.test && old.file === entry.file && old.start <= entry.end && entry.start <= old.end)
      result.review.push(...first.review, ...(second?.review ?? []), ...first.changed.filter((entry) => !listed(entry)).map((entry) => ({ ...entry, reason: CHANGED })))
      log(`head mutants ${key}: ${survived.length} survived`)
    }
  } catch (error) {
    if (!(error instanceof BudgetExceeded)) throw error
    log(`the budget of ${budgetMs} ms ended the run`)
    result.review.push(...lostTests.map((test) => ({ test: test.file, reason: budgetReason(budgetMs) })))
  } finally {
    try { execFileSync("git", ["worktree", "remove", "--force", baseCheckout], { cwd: repo, stdio: "ignore" }) } catch { /* The rmSync below removes the folder. */ }
    if (workDirectory === undefined) rmSync(work, { recursive: true, force: true })
  }
  return result
}
