/** StrykerJS runs of the guard: in place, from the repository root of a checkout, with the generated Vitest config. */

import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"
import { runBounded } from "../bounded-process.mjs"
import { toRanges } from "./diff.mjs"
import { writeGeneratedConfig } from "./vitest.mjs"

export const NO_SHARED_MUTANT = "no mutant for a shared range"
/**
 * The most scope lines that one base run mutates. A larger scope gives a sample. Google also bounds the work: at most one mutant in a
 * line, and a limit on the mutants that one change reports: https://arxiv.org/abs/2102.11378
 */
export const MAX_MUTATED_LINES = 240
const DETECTED = new Set(["Killed", "Timeout"])
/**
 * The files that the Stryker instrumenter parses (`getFormat` of `@stryker-mutator/instrumenter`). V8 coverage also reports an imported
 * JSON module, and a JSON file in `mutate` stops the whole run with "No parser registered for .json".
 */
export const isMutable = (path) => /\.[cm]?[jt]sx?$/.test(path)

/**
 * A path as a Stryker `mutate` glob that matches only this path. Stryker reads each entry with minimatch, so each glob character of
 * a route folder (`(auth)`, `[id]`, `+not-found`) becomes a class of one character. A backslash is no escape: Stryker turns it into a slash.
 */
export const globOf = (path) => path.replace(/[*?[\]()+@]/g, (char) => `[${char}]`)

/** `mutate`: `Map<file from the repository root, { start, end }[]>`. Returns the `mutate` entries `<glob>:<start>-<end>`. */
export const mutateEntries = (mutate) => [...mutate].flatMap(([file, ranges]) => ranges.map(({ start, end }) => `${globOf(file)}:${start}-${end}`))

/** The Stryker options of one run. A `chromium` run uses one browser at a time. */
export const strykerConfig = ({ checkout, workspace, project, vitestConfig, mutate, incrementalFile, reportFile, force = false }) => ({
  testRunner: "vitest",
  // `forks`: a test that sets process.env.TZ at run time behaves as in CI.
  vitest: { configFile: vitestConfig, dir: join(checkout, workspace), pool: "forks" },
  // The guard runs only on a throwaway checkout, and the tests keep the paths that they read.
  inPlace: true,
  incremental: true,
  incrementalFile,
  force,
  // The base run has no `force`. There each test that kills a mutant counts. On a forced head run one kill is enough.
  disableBail: !force,
  // A static mutant runs every test with a reload of its modules. The base scope holds only the lines that a lost case runs.
  ignoreStatic: !force,
  mutate: mutateEntries(mutate),
  reporters: ["json"],
  jsonReporter: { fileName: reportFile },
  tempDirName: ".stryker-guard-tmp",
  ...(project === "chromium" ? { concurrency: 1 } : {}),
})

/** `Map<file, Set<line>>` with at most `limit` lines: the map itself, or `limit` lines at an even distance in file and line order. */
export const sampleLines = (lines, limit = MAX_MUTATED_LINES) => {
  const all = [...lines].flatMap(([file, set]) => [...set].sort((first, second) => first - second).map((line) => [file, line]))
  if (all.length <= limit) return lines
  const sample = new Map()
  for (let index = 0; index < limit; index++) {
    const [file, line] = all[Math.floor((index * all.length) / limit)]
    sample.set(file, (sample.get(file) ?? new Set()).add(line))
  }
  return sample
}

/** One Stryker run of `tests` (paths from the repository root) in one project. Returns `{ report, status, output }`. */
export const runStryker = async ({ checkout, workspace, project, tests, mutate, workDirectory, name, incrementalFile, force, timeoutMs }) => {
  const vitestConfig = writeGeneratedConfig({ checkout, workspace, project, include: tests.map((file) => relative(workspace, file)), coverageDirectory: join(workDirectory, `${name}-coverage`) })
  const reportFile = join(workDirectory, `${name}-report.json`)
  const configFile = join(workDirectory, `${name}.stryker.json`)
  writeFileSync(configFile, JSON.stringify(strykerConfig({ checkout, workspace, project, vitestConfig, mutate, incrementalFile, reportFile, force })))
  const bin = join(checkout, "node_modules", "@stryker-mutator", "core", "bin", "stryker.js")
  const result = await runBounded(process.execPath, [bin, "run", configFile], { cwd: checkout, env: process.env, timeoutMs })
  // A kill (timeout, output overflow) stops Stryker before it puts the original files back, and the next run of this checkout would read instrumented sources.
  if (result.status === null) execFileSync("git", ["checkout", "--", "."], { cwd: checkout, stdio: "ignore" })
  const report = result.status === 0 && existsSync(reportFile) ? JSON.parse(readFileSync(reportFile, "utf8")) : null
  return { report, status: result.timedOut ? "timeout" : result.status, output: `${result.stdout}${result.stderr}`.slice(-3000) }
}

const byText = (left, right) => (left === right ? 0 : left < right ? -1 : 1)
const byPlace = (left, right) => byText(left.file, right.file)
  || left.location.start.line - right.location.start.line || left.location.start.column - right.location.start.column
  || left.location.end.line - right.location.end.line || left.location.end.column - right.location.end.column
  || byText(left.mutatorName, right.mutatorName) || byText(left.replacement ?? "", right.replacement ?? "")

/**
 * The mutants of a Stryker report, sorted by the fields of `mutantKey` (file, start, end, mutator, replacement), and the test file of each test id. Stryker lists the mutants as they end,
 * so the order of a report changes between two runs. The mutation testing report schema requires `files`, `mutants` and `tests`,
 * so a report without one of them throws and the guard exits 2. `testFiles` and `killedBy` are optional in the schema.
 */
export const readMutants = (report) => {
  const owners = new Map()
  for (const [file, entry] of Object.entries(report.testFiles ?? {})) for (const test of entry.tests) owners.set(test.id, file)
  const mutants = Object.entries(report.files).flatMap(([file, entry]) => entry.mutants.map((mutant) => ({ ...mutant, file }))).sort(byPlace)
  return { mutants, owners }
}

/**
 * The base run: the lost tests of one project against the source lines that they cover. `scope` is `Map<"test|file", Set<base line>>`.
 * Returns `{ killed, review }`. `killed` holds each mutant that a lost test killed or timed out on, with the test files that did it.
 * The incremental report goes to `incrementalFile`, outside the checkout. A scope above `MAX_MUTATED_LINES` gives a sample of its lines.
 */
export const baseMutants = async ({ checkout, workspace, project, scope: covered, workDirectory, name, incrementalFile, timeoutMs, log = () => {}, run: stryker = runStryker }) => {
  const scope = new Map([...covered].filter(([key]) => isMutable(key.split("|")[1])))
  if (scope.size === 0) return { killed: [], review: [] }
  const lines = new Map()
  for (const [key, set] of scope) {
    const file = key.split("|")[1]
    lines.set(file, new Set([...(lines.get(file) ?? []), ...set]))
  }
  const tests = [...new Set([...scope.keys()].map((key) => key.split("|")[0]))]
  const sample = sampleLines(lines)
  const count = (map) => [...map.values()].reduce((total, set) => total + set.size, 0)
  const sampled = count(sample) < count(lines)
  const mutate = new Map([...sample].map(([file, set]) => [file, toRanges([...set])]))
  log(`base run ${workspace}|${project}: mutates ${count(sample)} of ${count(lines)} scope line(s)`)
  const started = performance.now()
  const run = await stryker({ checkout, workspace, project, tests, mutate, workDirectory, name, incrementalFile, timeoutMs })
  if (run.report === null) return { killed: [], review: tests.map((test) => ({ test, reason: `the base mutant run failed: ${run.output}` })) }
  const { mutants, owners } = readMutants(run.report)
  const ignored = mutants.filter((mutant) => mutant.status === "Ignored").length
  log(`base run ${workspace}|${project}: ${mutants.length - ignored} mutant(s), ${ignored} ignored, ${Math.round((performance.now() - started) / 1000)} s in Stryker`)
  const killed = mutants.filter((mutant) => DETECTED.has(mutant.status)).map((mutant) => ({
    file: mutant.file, start: mutant.location.start.line, end: mutant.location.end.line, startColumn: mutant.location.start.column, endColumn: mutant.location.end.column, mutator: mutant.mutatorName, replacement: mutant.replacement, status: mutant.status,
    tests: [...new Set((mutant.killedBy ?? []).map((id) => owners.get(id)).filter((file) => file !== undefined))].sort(),
  }))
  // A shared range with no mutant at all means that Stryker did not instrument the file, so only the review can judge it.
  // A sample leaves ranges with no mutant by design.
  const review = sampled ? [] : [...scope].filter(([key]) => key.split("|")[1].startsWith("packages/shared/")).flatMap(([key, set]) => {
    const [test, file] = key.split("|")
    return toRanges([...set])
      .filter(({ start, end }) => !mutants.some((mutant) => mutant.file === file && mutant.location.start.line >= start && mutant.location.start.line <= end))
      .map(({ start, end }) => ({ test, file, start, end, reason: NO_SHARED_MUTANT }))
  })
  return { killed, review }
}
