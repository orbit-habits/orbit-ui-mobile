/**
 * The gate hook of a code worker, on the `Stop` event. It runs the gate on the worktree, writes `<git dir>/orbit-gate.json`
 * (the record of `readGate`, once at the start and once at the end) and, for a red gate, returns `decision: "block"` so the worker fixes it.
 * It blocks at most `MAX_BLOCKS` times in one run. The next stop ends the run with `green: false`.
 * The gate commands come from `gate-commands.mjs`, the list that the size hook allows at the hard cap.
 */

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

import { escapeRegex } from "./escape-regex.mjs"
import { GATE_SCRIPTS, GATE_TIMEOUT_SECONDS, gateTimeMs, readGate, recordFile } from "./gate-commands.mjs"
import { CLEAN_STATUS_ARGUMENTS } from "./git-worktrees.mjs"
import { argumentOf, measure } from "./worker-size-hook.mjs"

export const MAX_BLOCKS = 3
export const TAIL_LINES = 40
const COMMAND_TIMEOUT_MS = 10 * 60 * 1000
const OUTPUT_LIMIT_BYTES = 64 * 1024 * 1024
const WORKSPACE = /^((?:apps|packages)\/[^/]+|eslint-rules)\//
const SOURCE = /\.[cm]?[jt]sx?$/
const GLOBAL_LINT_CONFIG = /^eslint-rules\/|^eslint\.config\.[^/]+$|^eslint-suppressions\.json$/
const WORKSPACE_LINT_CONFIG = /(?:^|\/)(?:eslint\.config\.[^/]+|eslint-suppressions\.json)$/
const TOOLS_SOURCE = /^(?:tools|\.claude)\//
const TOOLS_TESTS = "tools/__tests__"
const WEB = "apps/web"
const WEB_TIMINGS = "vitest/shard-timings.json"
const MOBILE = "apps/mobile"
/** The most mobile test files of one gate command. Mobile has no recorded test times, so this budget is a count. Measured 2026-12-12 on an 18-core Mac at the local `maxWorkers: "25%"` with a load average of 10 to 26: one `--shard` of 236 of 707 listed files took 128 to 190 s, inside `SHARD_BUDGET_MS`. */
export const MOBILE_COMMAND_FILES = 240
/** The most recorded `chromium` test time that the gate runs. That project runs one file at a time, so the budget is half a command limit. CI records test time only, so a command inside the budget can still reach its limit. */
const CHROMIUM_BUDGET_MS = COMMAND_TIMEOUT_MS / 2
/** The most recorded test time of the other web projects in one command. A larger set runs as more `--shard` commands, each with its own limit. */
const SHARD_BUDGET_MS = COMMAND_TIMEOUT_MS / 2
/** The time of one gate run that the commands before and around the web tests may take: `type-check` 87 s, `lint` 322 s and the related test list 263 s measured on `apps/web`, with room for a second workspace and a loaded machine. */
export const GATE_RESERVE_MS = 900 * 1000
/** The most recorded web test time that the plan of one gate run holds, so the run ends inside the `Stop` hook limit. CI runs every test that the plan leaves out. */
export const VITEST_BUDGET_MS = GATE_TIMEOUT_SECONDS * 1000 - GATE_RESERVE_MS
/** The time that the gate keeps to write its record after the last command. */
const RECORD_MARGIN_MS = 30 * 1000

const git = (cwd, args) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr || result.error?.message || "").trim()}`)
  return result.stdout.trim()
}

const scriptsOf = (directory) => {
  try {
    return JSON.parse(readFileSync(join(directory, "package.json"), "utf8")).scripts ?? {}
  } catch {
    return {}
  }
}

/** The text of a command for the block reason and the record. */
const textOf = ({ program, args, directory }) => `${directory === "" ? "" : `(in ${directory}) `}${[program, ...args].join(" ")}`

/**
 * The `test-tools.mjs` arguments for the changed paths of `tools/` and `.claude/`: one `--only <module>` for each module of
 * `tools/__tests__` that has the name of a changed file or names its base name with its extension. A changed path that no module
 * covers (a file that only another file of `tools/` reaches, a deleted test) gives the whole suite, so no path gates green untested.
 * A repository with no `tools/test-tools.mjs` (orbit-api, orbit-landing-page) gets no tool tests.
 */
export const toolTests = (top, paths) => {
  const changed = paths.filter((path) => TOOLS_SOURCE.test(path))
  if (changed.length === 0 || !existsSync(join(top, "tools", "test-tools.mjs"))) return []
  const folder = join(top, TOOLS_TESTS)
  const modules = existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith(".mjs") && !file.startsWith("_") && !file.endsWith(".test.mjs")).map((file) => file.slice(0, -".mjs".length)) : []
  const sources = new Map(modules.map((name) => [name, readFileSync(join(folder, `${name}.mjs`), "utf8")]))
  const selected = new Set()
  for (const path of changed) {
    const base = path.slice(path.lastIndexOf("/") + 1)
    const reference = new RegExp(`[/"']${escapeRegex(base)}["']`)
    const covering = [...sources].filter(([module, text]) => module === base.replace(/\.[^.]*$/, "") || reference.test(text)).map(([module]) => module)
    if (covering.length === 0) return [[]]
    for (const module of covering) selected.add(module)
  }
  return [...selected].sort().map((module) => ["--only", module])
}

/**
 * The test files that `vitest related` selects, by project name, from one helper call and so from one related graph, or null when
 * the list failed. A failed list is no empty list: it stays null so the caller runs one command for the other projects and skips the
 * `chromium` command, CI runs it, and the error goes to stderr. The helper starts from the worktree under check (`top`), where
 * `node_modules/vitest` exists.
 * The helper path stays an inline `join` of quoted segments, so the lock graph and its check see the started script.
 */
const relatedTests = (top, directory, files, spawn) => {
  const result = spawn(process.execPath, [join(top, "tools", "lib", "deleted-test-guard", "vitest-helper.mjs"), "related-by-project", ...files], { cwd: directory, encoding: "utf8", windowsHide: true, timeout: COMMAND_TIMEOUT_MS, maxBuffer: OUTPUT_LIMIT_BYTES })
  const match = /@@RESULT@@(.*)$/m.exec(result.stdout ?? "")
  if (result.status !== 0 || result.error || match === null) {
    const reason = result.error?.message ?? tailOf(String(result.stderr || result.stdout || `exit ${result.status}`))
    console.error(`The gate hook could not list the related tests, so CI runs what the gate leaves out. ${reason}`)
    return null
  }
  const inWorkspace = (path) => relative(realpathSync(directory), path).split(sep).join("/")
  return Object.fromEntries(Object.entries(JSON.parse(match[1])).map(([project, paths]) => [project, paths.map(inWorkspace)]))
}

/** The recorded CI time of the files. A file with no record counts as the median of the project, and an empty record as 0. */
const recordedMs = (recorded = {}, files) => {
  const ordered = Object.values(recorded).sort((left, right) => left - right)
  const median = ordered[Math.floor(ordered.length / 2)] ?? 0
  return files.reduce((sum, file) => sum + (recorded[file] ?? median), 0)
}

/** The `chromium` command. CI runs every `chromium` test as a required check, so its time limit is no failure here. */
const isBrowserCommand = ({ args }) => args.includes("--project=chromium")

/** The one `vitest related` command on the changed files. */
const relatedRun = (files, ...options) => ["related", "--run", "--passWithNoTests", ...options, ...files]

/** The first shards of `count` that fit `VITEST_BUDGET_MS` together, each a `vitest run` of the listed test files. CI runs the others. */
const shardRuns = (count, tests, ...options) => Array.from({ length: Math.min(count, Math.floor(VITEST_BUDGET_MS / SHARD_BUDGET_MS)) }, (_, index) => ["run", "--passWithNoTests", ...options, `--shard=${index + 1}/${count}`, ...tests])

/**
 * The mobile runs: one command for a related list of at most `MOBILE_COMMAND_FILES`, else shards of that list. A change to a setup
 * file relates every mobile test. A failed list keeps the one command.
 */
const mobileRuns = (top, files, spawn) => {
  const tests = Object.values(relatedTests(top, join(top, MOBILE), files, spawn) ?? {}).flat()
  const shards = Math.ceil(tests.length / MOBILE_COMMAND_FILES)
  return shards > 1 ? shardRuns(shards, tests) : [relatedRun(files)]
}

/**
 * The `vitest` arguments of a workspace before its changed files, one command for each. The web `chromium` tests run only when the
 * durations that CI records for them fit the budget. CI runs every `chromium` test. Their command stops at the first failed test
 * (`--bail=1`), so a failure exits red before the time limit can hide it. The other web projects run as one command up to
 * `SHARD_BUDGET_MS`. Past it they run as `vitest run` of their listed files, split by the `--shard` of the web `TimedSequencer`, so no
 * command passes its limit and no shard builds the related graph again. The run keeps the first shards that fit `VITEST_BUDGET_MS`
 * together, and CI runs the others, so the whole gate ends inside the `Stop` hook limit. A failed list keeps one command for the
 * other projects and skips the `chromium` command.
 */
const vitestRuns = (top, workspace, files, spawn) => {
  const directory = join(top, workspace)
  if (workspace === MOBILE) return mobileRuns(top, files, spawn)
  if (workspace !== WEB || !existsSync(join(directory, WEB_TIMINGS))) return [relatedRun(files)]
  const { chromium, jsdom } = JSON.parse(readFileSync(join(directory, WEB_TIMINGS), "utf8")).durationMsByFile
  const listed = relatedTests(top, directory, files, spawn)
  if (listed === null) return [relatedRun(files, "--project=!chromium")]
  const { chromium: browserTests = [], ...otherProjects } = listed
  const others = Object.values(otherProjects).flat()
  const otherMs = recordedMs(jsdom, others)
  const shards = Math.ceil(otherMs / SHARD_BUDGET_MS)
  const rest = shards <= 1 ? [relatedRun(files, "--project=!chromium")] : shardRuns(shards, others, "--project=!chromium")
  const chromiumMs = recordedMs(chromium, browserTests)
  const browser = chromiumMs <= CHROMIUM_BUDGET_MS && Math.min(otherMs, rest.length * SHARD_BUDGET_MS) + chromiumMs <= VITEST_BUDGET_MS ? [relatedRun(files, "--project=chromium", "--bail=1")] : []
  return [...rest, ...browser]
}

/** True when a changed lint config, rule or suppressions file requires the full `npm run lint` of `workspace`. */
const fullLintOf = (workspace, paths) =>
  paths.some((path) => GLOBAL_LINT_CONFIG.test(path) || (path.startsWith(`${workspace}/`) && WORKSPACE_LINT_CONFIG.test(path)))

/**
 * The gate commands for the changed paths: for each touched workspace its type check, its lint (`eslint` on the changed source
 * files and `tools/lint-changed.mjs`, or the full `npm run lint` when a lint config, rule or suppressions file changed) and
 * `vitest related` on its changed source files; for a diff in `tools/` or `.claude/` the tool tests of each changed module, or
 * the whole suite for a path that no module covers; and the dash check of every changed file.
 * `paths` holds the paths of the diff, and `exists` tells which of them are still files. A deleted file is no input to a command.
 * A command runs only when the repository holds its script or its workspace manifest, so a sibling repository gets no command it cannot pass.
 * The `chromium` command comes last, so a run up to its limit takes no time from another command.
 */
export const gateCommands = (top, paths, exists = (path) => existsSync(join(top, path)), spawn = spawnSync) => {
  const present = paths.filter(exists)
  const commands = []
  const workspaces = [...new Set(paths.map((path) => WORKSPACE.exec(path)?.[1]).filter(Boolean))].filter((workspace) => existsSync(join(top, workspace, "package.json"))).sort()
  for (const workspace of workspaces) {
    const scripts = scriptsOf(join(top, workspace))
    const related = present.filter((path) => path.startsWith(`${workspace}/`) && SOURCE.test(path)).map((path) => path.slice(workspace.length + 1))
    for (const script of GATE_SCRIPTS) {
      if (!(script in scripts)) continue
      if (script !== "lint" || fullLintOf(workspace, paths)) {
        commands.push({ program: "npm", args: ["run", script, "-w", workspace], directory: "" })
        continue
      }
      if (related.length > 0) commands.push({ program: "npx", args: ["eslint", "--no-warn-ignored", ...related], directory: workspace })
      if (existsSync(join(top, "tools", "lint-changed.mjs"))) commands.push({ program: "node", args: ["tools/lint-changed.mjs", "--workspace", workspace], directory: "" })
    }
    // `--passWithNoTests` keeps a change that no test reaches from turning the gate red.
    const runs = related.length > 0 ? vitestRuns(top, workspace, related, spawn) : []
    for (const args of runs) commands.push({ program: "npx", args: ["vitest", ...args], directory: workspace })
  }
  for (const args of toolTests(top, paths)) commands.push({ program: "node", args: ["tools/test-tools.mjs", ...args], directory: "" })
  if (present.length > 0 && existsSync(join(top, "tools", "check-dashes.mjs"))) commands.push({ program: "node", args: ["tools/check-dashes.mjs", "--files", ...present], directory: "" })
  return [...commands.filter((command) => !isBrowserCommand(command)), ...commands.filter(isBrowserCommand)]
}

/** The last `TAIL_LINES` lines of the output of a command. */
export const tailOf = (text) => text.replace(/\n+$/, "").split("\n").slice(-TAIL_LINES).join("\n")

/** Runs one command and returns `{ command, ok, timedOut, tail }`. A command that does not start or runs past its limit is not ok. */
const run = (top, entry, limitMs = COMMAND_TIMEOUT_MS) => {
  const result = spawnSync(entry.program, entry.args, { cwd: join(top, entry.directory), encoding: "utf8", windowsHide: true, timeout: limitMs, maxBuffer: OUTPUT_LIMIT_BYTES })
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`
  const note = result.error ? `${result.error.message}\n` : ""
  return { command: textOf(entry), ok: result.status === 0 && !result.error, timedOut: result.error?.code === "ETIMEDOUT", tail: tailOf(`${output}${note}`) }
}

/** The rename is atomic, so a reader never sees half a file. */
const writeGate = (gitDir, record) => {
  writeFileSync(`${recordFile(gitDir)}.${process.pid}`, JSON.stringify(record))
  renameSync(`${recordFile(gitDir)}.${process.pid}`, recordFile(gitDir))
}

/** The worktree status that the driver reads: it shows each change, also a file that only a global exclude file ignores. */
export const worktreeStatus = (top) => git(top, CLEAN_STATUS_ARGUMENTS)

/** True when the worktree holds no commit since the launch and no change. `baseline` is the head of the launch, or null. */
const untouched = (top, head, baseline, status) => (head === (baseline ?? git(top, ["merge-base", "origin/main", "HEAD"]))) && status === ""

/** The block reason: each failed command with the last lines of its output. */
export const blockReason = (failures) =>
  `The gate failed. Fix each failure, commit the fix and end the run. The driver pushes the commit.\n\n${failures.map(({ command, tail }) => `Failed command: ${command}\n${tail}`).join("\n\n")}`

/** The Stop output that blocks. `decision: "block"` and `reason` are the top-level fields of claude 2.1.332. */
export const blockOutput = (reason) => ({ decision: "block", reason })

/**
 * Runs the gate and writes the record. Returns the Stop output, or null when the run may end. `run` names the launch: a record
 * of another run starts the count of blocks again. `baseline` is the head at the launch. `execute` runs one gate command with the time
 * it may take. A command that starts after the time limit of the hook is red and does not run, so the record is written before the hook stops.
 * A `chromium` command that reaches its limit, or has no time left, is not red: stderr says that CI runs its tests.
 * The record of the start lets the driver keep the time of the gate out of the hard ceiling of the worker.
 */
export const gate = ({ cwd, run: runName = null, baseline = null, now = new Date(), execute = run, clock = Date.now }) => {
  const started = clock()
  const counted = measure(cwd)
  const head = git(counted.top, ["rev-parse", "HEAD"])
  const previous = readGate(counted.gitDir)
  const blocks = previous !== null && previous.run === runName ? previous.blocks : 0
  const times = { earlierMs: gateTimeMs(previous, runName, started), startedAt: new Date(started).toISOString() }
  const finish = (record) => writeGate(counted.gitDir, { run: runName, head, ...record, ...times, endedAt: new Date(clock()).toISOString(), at: now.toISOString() })
  writeGate(counted.gitDir, { run: runName, head, green: false, failures: [], blocks, ...times, endedAt: null, at: null })
  // The gate tests the files of the worktree and the record names a commit, so a file that no commit holds is a failure.
  const status = worktreeStatus(counted.top)
  if (untouched(counted.top, head, baseline, status)) {
    finish({ green: true, failures: [], blocks })
    return null
  }
  const dirty = status === "" ? [] : [{ command: `git ${CLEAN_STATUS_ARGUMENTS.join(" ")}`, tail: tailOf(status) }]
  const deadline = started + GATE_TIMEOUT_SECONDS * 1000 - RECORD_MARGIN_MS
  const results = gateCommands(counted.top, counted.paths).map((entry) => {
    const left = deadline - clock()
    const result = left <= 0 ? { command: textOf(entry), ok: false, timedOut: true, tail: "not run: the gate spent the time limit of the Stop hook" } : execute(counted.top, entry, Math.min(COMMAND_TIMEOUT_MS, left))
    if (!result.timedOut || !isBrowserCommand(entry)) return result
    console.error(`The gate hook reached the time limit of a command, so CI runs those tests as a required check: ${result.command}`)
    return { ...result, ok: true }
  })
  const failures = [...dirty, ...results.filter((result) => !result.ok).map(({ command, tail }) => ({ command, tail }))]
  if (failures.length === 0) {
    finish({ green: true, failures: [], blocks })
    return null
  }
  if (blocks >= MAX_BLOCKS) {
    finish({ green: false, failures, blocks })
    return null
  }
  finish({ green: false, failures, blocks: blocks + 1 })
  return blockOutput(blockReason(failures))
}

/**
 * Reads the hook input on stdin. A run key comes from `--run`, or from the session of the input. The hook exits 1 when it
 * cannot run the gate, which lets the worker end: the driver reads a missing record as a red gate.
 */
const main = () => {
  try {
    const args = process.argv.slice(2)
    const input = JSON.parse(readFileSync(0, "utf8"))
    const output = gate({ cwd: input.cwd, run: argumentOf(args, "--run") ?? input.session_id ?? null, baseline: argumentOf(args, "--head") })
    if (output !== null) process.stdout.write(`${JSON.stringify(output)}\n`)
    return
  } catch (error) {
    console.error(`The gate hook could not run the gate. ${error.message}`)
  }
  process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main()
