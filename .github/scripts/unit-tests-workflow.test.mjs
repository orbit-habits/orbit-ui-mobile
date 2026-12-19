import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import yaml from "js-yaml"
import { TimedSequencer } from "../../apps/web/vitest/timed-sequencer.mjs"
import { fullMatrix } from "./plan-web-shards.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const workflow = yaml.load(readFileSync(resolve(root, ".github/workflows/test.yml"), "utf8"))
const webLegs = fullMatrix().include
const jsdomShards = webLegs.filter(({ project }) => project === "jsdom")
const chromiumShards = webLegs.filter(({ project }) => project === "chromium")
const chromiumShardCount = chromiumShards.length
const mobileShardCount = workflow.jobs["mobile-tests"].strategy.matrix.total[0]
const workspaceDirectories = ["apps/desktop", "packages/shared", "eslint-rules"]
const unitSteps = workflow.jobs["unit-tests"].steps
const stepNamed = (steps, name) => steps.find((step) => step.name === name)
const shardSelection = "${{ matrix.project == 'changed' && '--changed HEAD^1 --project=jsdom --project=chromium' || format('--project={0}', matrix.project) }}"
const selectedCoverage = "${{ needs.web-select.result == 'success' && '--coverage.changed=HEAD^1' || '' }}"
const mobileLegs = Array.from({ length: mobileShardCount }, (_, index) => ({ shard: index + 1, total: mobileShardCount }))
const webReports = ({ project, shard }, label) => ({
  [`apps/web/.artifacts/unit-tests/blobs/${project}-${shard}.json`]: `${label} report`,
  [`apps/web/.artifacts/unit-tests/timings/${project}-${shard}.json`]: `${label} timing`,
})
const mobileReports = ({ shard }, label) => ({ [`apps/mobile/.artifacts/unit-tests/blobs/mobile-${shard}.json`]: `${label} report` })
const workspaceReports = (label) => Object.fromEntries(workspaceDirectories.map((path) => [`${path}/coverage/lcov.info`, `${path} ${label}`]))
const aggregateGroups = [
  ["Download web shard reports", "Select latest web report attempts", "Verify every web report arrived"],
  ["Download mobile shard reports", "Select latest mobile report attempts", "Verify every mobile report arrived"],
  ["Download workspace coverage", "Select latest workspace coverage attempt"],
]
const runIn = (directory, command, environment = {}) => spawnSync("bash", ["-e", "-c", command], { cwd: directory, env: { ...process.env, ...environment }, encoding: "utf8" })
const localTool = (command) => command.replaceAll("node tools/select-artifact-attempts.mjs", `node "${join(root, "tools/select-artifact-attempts.mjs")}"`)
const writeFiles = (directory, files) => {
  for (const [path, contents] of Object.entries(files)) {
    if (existsSync(join(directory, path))) assert.fail(`two artifacts write ${path}, and download-artifact downloads in parallel`)
    mkdirSync(dirname(join(directory, path)), { recursive: true })
    writeFileSync(join(directory, path), contents)
  }
}
const expandExpressions = (template, values) => template.replace(/\$\{\{ ([\w.-]+) \}\}/g, (expression, key) => {
  assert.ok(key in values, `the artifact model cannot resolve ${expression}`)
  return String(values[key])
})

// actions/upload-artifact v7.0.2 src/shared/search.ts roots a one-directory `path` at that directory.
// Runs the steps between the test run and the upload, then returns the artifact's name and files.
const uploadArtifact = (jobId, { attempt, matrix = {}, reports }) => {
  const job = workflow.jobs[jobId]
  const values = { "github.run_attempt": attempt, ...Object.fromEntries(Object.entries(matrix).map(([key, value]) => [`matrix.${key}`, value])) }
  const environment = Object.fromEntries(Object.entries(job.env ?? {}).map(([key, value]) => [key, expandExpressions(value, values)]))
  for (const [key, value] of Object.entries(environment)) values[`env.${key}`] = value
  const uploadIndex = job.steps.findIndex((step) => step.uses?.startsWith("actions/upload-artifact@"))
  const upload = job.steps[uploadIndex]
  assert.equal(upload.uses, "actions/upload-artifact@v7", "the artifact model reads upload-artifact v7")
  assert.doesNotMatch(upload.with.path, /[\n*?]/, "the artifact model covers a one-directory upload path")
  const runner = mkdtempSync(join(root, ".tmp-unit-runner-"))
  try {
    writeFiles(runner, reports)
    const testIndex = job.steps.findLastIndex((step, index) => index < uploadIndex && step.name?.startsWith("Run "))
    for (const step of job.steps.slice(testIndex + 1, uploadIndex)) {
      const result = runIn(runner, expandExpressions(step.run, values), environment)
      assert.equal(result.status, 0, `${step.name}: ${result.stderr}`)
    }
    const artifactRoot = join(runner, upload.with.path)
    const files = Object.fromEntries(readdirSync(artifactRoot, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [relative(artifactRoot, join(entry.parentPath, entry.name)), readFileSync(join(entry.parentPath, entry.name), "utf8")]))
    return { name: expandExpressions(upload.with.name, values), files }
  } finally {
    rmSync(runner, { recursive: true, force: true })
  }
}

// actions/download-artifact v8.0.2 src/download-artifact.ts extracts at `path` for a name download, for
// merge-multiple: true, or for exactly one match, and under `path/<artifact name>` only for several matches.
const downloadArtifacts = (directory, stepName, artifacts) => {
  const step = stepNamed(unitSteps, stepName)
  assert.equal(step.uses, "actions/download-artifact@v8", "the artifact model reads download-artifact v8")
  assert.match(step.with.pattern, /^[\w-]+\*$/, "the artifact model covers a prefix pattern")
  const matched = artifacts.filter(({ name }) => name.startsWith(step.with.pattern.slice(0, -1)))
  for (const { name, files } of matched) {
    const extractsAtPath = step.with["merge-multiple"] === true || matched.length === 1
    writeFiles(join(directory, step.with.path, extractsAtPath ? "" : name), files)
  }
}
const firstAttemptArtifacts = () => [
  ...webLegs.map((leg) => uploadArtifact("web-tests", { attempt: 1, matrix: leg, reports: webReports(leg, "first") })),
  ...mobileLegs.map((leg) => uploadArtifact("mobile-tests", { attempt: 1, matrix: leg, reports: mobileReports(leg, "first") })),
  uploadArtifact("checks", { attempt: 1, reports: workspaceReports("first") }),
]
const selectAndVerify = (directory, artifacts) => {
  for (const [download, select, verify] of aggregateGroups) {
    downloadArtifacts(directory, download, artifacts)
    const selected = runIn(directory, localTool(stepNamed(unitSteps, select).run))
    assert.equal(selected.status, 0, `${select}: ${selected.stderr}`)
    if (verify) assert.equal(runIn(directory, stepNamed(unitSteps, verify).run).status, 0, `${verify} must pass`)
  }
}

test("each configured Chromium shard holds its recorded time, growth and coverage under the step limit", async () => {
  const count = chromiumShardCount
  const limitMs = stepNamed(workflow.jobs["web-tests"].steps, "Run web shard with coverage")["timeout-minutes"] * 60_000
  const { durationMsByFile: { chromium: durationMsByFile } } = JSON.parse(readFileSync(join(root, "apps/web/vitest/shard-timings.json"), "utf8"))
  const webRoot = join(root, "apps/web")
  const files = Object.keys(durationMsByFile).map((name) => ({ moduleId: join(webRoot, name), project: { name: "chromium" } }))
  for (const { shard: index } of chromiumShards) {
    const shard = await new TimedSequencer({ config: { root: webRoot, shard: { index, count } } }).shard(files)
    const measured = shard.reduce((sum, file) => sum + durationMsByFile[file.moduleId.slice(webRoot.length + 1)], 0)
    // The JSON timings omit the setup and the coverage work. So the check adds four minutes and 25% test growth.
    const projected = measured * 1.25 + 240_000
    assert.ok(projected < limitMs, `Chromium ${index}/${count}: ${(measured / 1000).toFixed(3)}s measured, ${(projected / 1000).toFixed(3)}s with headroom exceeds the step limit`)
  }
})

test("every recorded web test duration names a test file that exists", () => {
  const { durationMsByFile } = JSON.parse(readFileSync(join(root, "apps/web/vitest/shard-timings.json"), "utf8"))
  const absentFiles = Object.entries(durationMsByFile).flatMap(([project, files]) =>
    Object.keys(files).filter((file) => !existsSync(join(root, "apps/web", file))).map((file) => `${project}: ${file}`))
  assert.deepEqual(absentFiles, [], "delete the recorded duration of a test file that was deleted or moved")
})

test("the two habit list scroll files hold measured durations, not a share of the file they were split from", () => {
  const { durationMsByFile: { chromium } } = JSON.parse(readFileSync(join(root, "apps/web/vitest/shard-timings.json"), "utf8"))
  const measuredBeforeSplit = 221_512
  const total = chromium["__tests__/components/habits/habit-list-scroll-geometry.test.tsx"] + chromium["__tests__/components/habits/habit-list-bulk-skip-geometry.test.tsx"]
  assert.notEqual(total, measuredBeforeSplit, "record the durations of the two files from a run, never split the old duration by case count")
})

test("an unrecorded file counts as the project median and equal durations still spread by count", async () => {
  const webRoot = join(root, "apps/web")
  const files = Array.from({ length: 12 }, (_, index) => ({ moduleId: join(webRoot, `__tests__/new-${index}.test.tsx`), project: { name: "unrecorded" } }))
  const shards = await Promise.all([1, 2, 3].map((index) => new TimedSequencer({ config: { root: webRoot, shard: { index, count: 3 } } }).shard(files)))
  assert.deepEqual(shards.map((shard) => shard.length), [4, 4, 4])
  assert.deepEqual(new Set(shards.flat()), new Set(files))
})

test("Unit Tests passes only when the plan, mobile and workspace tests passed and the web tests passed or the changed files reach none", () => {
  const gate = workflow.jobs["unit-tests"]
  assert.equal(gate.name, "Unit Tests")
  assert.equal(gate.if, "${{ !cancelled() }}")
  assert.deepEqual(gate.needs, ["plan", "checks", "web-select", "web-tests", "mobile-tests"])
  const step = stepNamed(gate.steps, "Require every test job or its cached result")
  assert.equal(gate.steps.indexOf(step), 0)
  assert.deepEqual(step.env, {
    PLAN_RESULT: "${{ needs.plan.result }}",
    WEB_RESULT: "${{ needs.web-tests.result }}",
    WEB_HIT: "${{ needs.web-select.result == 'success' && needs.web-select.outputs.count == '0' }}",
    MOBILE_RESULT: "${{ needs.mobile-tests.result }}",
    WORKSPACE_RESULT: "${{ needs.checks.outputs.workspace-unit-result }}",
  })
  const results = ["success", "failure", "cancelled", "skipped"]
  const passes = (result, hit) => result === "success" || (result === "skipped" && hit === "true")
  for (const plan of results) {
    for (const web of results) {
      for (const hit of ["true", "false", ""]) {
        for (const mobile of results) {
          for (const workspace of results) {
            const env = { PLAN_RESULT: plan, WEB_RESULT: web, WEB_HIT: hit, MOBILE_RESULT: mobile, WORKSPACE_RESULT: workspace }
            const result = spawnSync("bash", ["-e", "-c", step.run], { env: { ...process.env, ...env } })
            assert.equal(result.status === 0, plan === "success" && passes(web, hit) && mobile === "success" && workspace === "success", JSON.stringify(env))
          }
        }
      }
    }
  }
})

// https://docs.github.com/en/actions/reference/workflows-and-actions/expressions#operators: a comparison of two types
// casts both to a number, and null casts to 0. A skipped job has no outputs, so each output of it reads null.
const githubTruthy = (value) => ![false, 0, "", null].includes(value) && !Number.isNaN(value)
const evaluateGithubValue = (source, context) => {
  const tokens = source.replace(/^\$\{\{|\}\}$/g, "").match(/&&|\|\||==|!=|!|\(|\)|'[^']*'|[\w.-]+/g)
  const read = (path) => path.split(".").reduce((value, key) => value?.[key] ?? null, context)
  const number = (value) => (value === null ? 0 : typeof value === "boolean" ? Number(value) : value === "" ? 0 : Number(value))
  const equal = (left, right) => (typeof left === typeof right ? String(left).toLowerCase() === String(right).toLowerCase() : number(left) === number(right))
  const primary = () => {
    const token = tokens.shift()
    if (token === "!") return !githubTruthy(primary())
    if (token === "(") return [or(), tokens.shift()][0]
    return token.startsWith("'") ? token.slice(1, -1) : read(token)
  }
  const comparison = () => {
    const left = primary()
    if (tokens[0] !== "==" && tokens[0] !== "!=") return left
    return (tokens.shift() === "==") === equal(left, primary())
  }
  const and = () => { let value = comparison(); while (tokens[0] === "&&") { tokens.shift(); const next = comparison(); value = githubTruthy(value) ? next : value } return value }
  const or = () => { let value = and(); while (tokens[0] === "||") { tokens.shift(); const next = and(); value = githubTruthy(value) ? value : next } return value }
  return or()
}
const evaluateGithub = (source, context) => githubTruthy(evaluateGithubValue(source, context))

const evaluateConcurrency = (parsed, github) => ({
  group: String(parsed.concurrency.group).replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expression) => String(evaluateGithubValue(expression, { github }) ?? "")),
  cancelInProgress: typeof parsed.concurrency["cancel-in-progress"] === "boolean"
    ? parsed.concurrency["cancel-in-progress"]
    : evaluateGithub(String(parsed.concurrency["cancel-in-progress"]), { github }),
})

test("two pushes of main share one concurrency group without cancelling in-progress runs, while workflow_dispatch stays on the commit and pull_request cancels on its ref", () => {
  const workflowsDir = resolve(root, ".github/workflows")
  const mainPushWorkflows = readdirSync(workflowsDir)
    .filter((name) => /\.ya?ml$/.test(name))
    .sort()
    .map((file) => [file, file === "test.yml" ? workflow : yaml.load(readFileSync(join(workflowsDir, file), "utf8"))])
    .filter(([, parsed]) => Array.isArray(parsed.on) ? parsed.on.includes("push") : parsed.on && Object.hasOwn(parsed.on, "push"))
  assert.deepEqual(mainPushWorkflows.map(([file]) => file), [
    "desktop-acceptance-producers.yml",
    "desktop-acceptance.yml",
    "desktop-build.yml",
    "guards.yml",
    "ios-build.yml",
    "mobile-build.yml",
    "test.yml",
  ])
  for (const [file, parsed] of mainPushWorkflows) {
    assert.ok(parsed.concurrency?.group, `${file}: missing concurrency group`)
    const pushFirst = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "push", ref: "refs/heads/main", sha: "a".repeat(40), run_id: "1001" })
    const pushSecond = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "push", ref: "refs/heads/main", sha: "b".repeat(40), run_id: "1002" })
    assert.equal(pushFirst.group, pushSecond.group, `${file}: pushes to main must share one concurrency group`)
    assert.equal(pushFirst.cancelInProgress, false, `${file}: push runs on main must keep the run in progress`)
    assert.equal(pushSecond.cancelInProgress, false, `${file}: push runs on main must keep the run in progress`)
    if (Object.hasOwn(parsed.on, "workflow_dispatch")) {
      const dispatchFirst = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "workflow_dispatch", ref: "refs/heads/main", sha: "a".repeat(40), run_id: "2001" })
      const dispatchSameCommit = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "workflow_dispatch", ref: "refs/heads/main", sha: "a".repeat(40), run_id: "2002" })
      const dispatchOtherCommit = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "workflow_dispatch", ref: "refs/heads/main", sha: "b".repeat(40), run_id: "2003" })
      assert.notEqual(dispatchFirst.group, pushFirst.group, `${file}: workflow_dispatch must not share the main push group`)
      assert.equal(dispatchFirst.group, dispatchSameCommit.group, `${file}: workflow_dispatch must group by commit SHA`)
      assert.notEqual(dispatchFirst.group, dispatchOtherCommit.group, `${file}: workflow_dispatch on different commits must not share a group`)
      assert.equal(dispatchFirst.cancelInProgress, false, `${file}: workflow_dispatch must not cancel an in-progress run`)
    }
    if (Object.hasOwn(parsed.on, "pull_request")) {
      const prFirst = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "pull_request", ref: "refs/pull/42/merge", sha: "c".repeat(40), run_id: "3001" })
      const prSynchronize = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "pull_request", ref: "refs/pull/42/merge", sha: "d".repeat(40), run_id: "3002" })
      const prOther = evaluateConcurrency(parsed, { workflow: parsed.name, event_name: "pull_request", ref: "refs/pull/43/merge", sha: "e".repeat(40), run_id: "3003" })
      assert.equal(prFirst.group, prSynchronize.group, `${file}: pushes to the same pull request must share a group`)
      assert.notEqual(prFirst.group, prOther.group, `${file}: separate pull requests must not share a group`)
      assert.notEqual(prFirst.group, pushFirst.group, `${file}: pull_request must not share the main push group`)
      assert.ok(prFirst.group.endsWith("-refs/pull/42/merge"), `${file}: pull_request group must stay on github.ref`)
      assert.equal(prFirst.cancelInProgress, true, `${file}: pull_request runs must cancel in progress`)
    }
  }
})

test("an empty web reach passes the gate with no web report, and a failed or skipped Web select does not", () => {
  const hit = stepNamed(unitSteps, "Require every test job or its cached result").env.WEB_HIT
  const scenes = [
    { select: { result: "success", outputs: { count: "0" } }, passes: true },
    { select: { result: "success", outputs: { count: "1" } }, passes: false },
    { select: { result: "failure", outputs: {} }, passes: false },
    { select: { result: "skipped", outputs: {} }, passes: false },
  ]
  for (const { select, passes } of scenes) assert.equal(evaluateGithub(hit, { needs: { "web-select": select } }), passes, JSON.stringify(select))
})

test("every unit test job runs on each event that reaches it, and no step caches a unit result", () => {
  const plan = workflow.jobs.plan
  assert.deepEqual(workflow.jobs["web-tests"].needs, ["plan", "web-select"])
  assert.equal(workflow.jobs["web-tests"].if, "${{ !cancelled() && needs.plan.result == 'success' && (needs.web-select.result == 'skipped' || needs.web-select.result == 'success' && needs.web-select.outputs.count != '0') }}")
  assert.equal(workflow.jobs["mobile-tests"].needs, "plan")
  assert.equal(workflow.jobs["mobile-tests"].if, undefined)
  assert.equal(stepNamed(workflow.jobs.checks.steps, "Run workspaces with coverage thresholds").if, "${{ !cancelled() }}")
  const cacheSteps = Object.values(workflow.jobs).flatMap((job) => job.steps ?? []).filter((step) => step.uses?.startsWith("actions/cache"))
  const uncached = ["apps/web/.artifacts", ...["apps/web", "apps/mobile", ...workspaceDirectories].map((directory) => `${directory}/coverage`)]
  assert.deepEqual(cacheSteps.map((step) => String(step.with.path)).filter((path) => path.includes("env.") || uncached.some((directory) => path.includes(directory))), [], "no step caches a unit result")
  const planStep = plan.steps.find((step) => step.id === "plan")
  assert.match(planStep.run, /node \.github\/scripts\/plan-test-jobs\.mjs --event "\$EVENT_NAME"/)
  assert.match(planStep.run, /turbo" run build --dry=json/)
  assert.equal(plan.steps.find((step) => step.uses?.startsWith("actions/checkout@")).with["fetch-depth"], 2)
})

test("the Checks limit holds the longest measured lint with half as much again", () => {
  // WHY: Lint reads types, so its time grows with the changed files. A job of 908 files still ran ESLint at 315 s. The lint is a step of Checks. https://github.com/thomasluizon/orbit-tickets/issues/2294
  const unfinishedLintSeconds = 315
  assert.ok(workflow.jobs.checks["timeout-minutes"] * 60 >= unfinishedLintSeconds * 1.5,
    `Checks stops after ${workflow.jobs.checks["timeout-minutes"] * 60} s; a measured job needed more than ${unfinishedLintSeconds} s`)
})

test("each limit of a Checks or web shard job holds its longest measured time with half as much again", () => {
  // WHY: A slow runner makes every step longer, so a limit without room cancels a job that passes. Each row names the run that set the time.
  const measured = [
    { job: "checks", step: null, seconds: 936, run: "50249620172" },
    { job: "checks", step: "Run workspaces with coverage thresholds", seconds: 298, run: "50249518280" },
    { job: "web-tests", step: null, seconds: 973, run: "50231959728" },
    { job: "web-tests", step: "Run web shard with coverage", seconds: 884, run: "50231959728" },
  ]
  for (const { job, step, seconds, run } of measured) {
    const owner = step === null ? workflow.jobs[job] : stepNamed(workflow.jobs[job].steps, step)
    const limitSeconds = owner["timeout-minutes"] * 60
    assert.ok(limitSeconds >= seconds * 1.5, `${job}${step === null ? "" : ` / ${step}`} stops after ${limitSeconds} s; run ${run} needed ${seconds} s`)
  }
})

test("Unit Tests requires every jsdom and Chromium shard blob and timing report to be nonempty", () => {
  const step = stepNamed(unitSteps, "Verify every web report arrived")
  assert.equal(step.if, "needs.web-tests.result == 'success'")
  const directory = mkdtempSync(join(root, ".tmp-unit-reports-"))
  const reportRoot = join(directory, "apps/web/.artifacts/unit-tests")
  const names = [...jsdomShards.map(({ shard }) => `jsdom-${shard}.json`), ...Array.from({ length: chromiumShardCount }, (_, index) => `chromium-${index + 1}.json`)]
  const reports = ["blobs", "timings"].flatMap((kind) => names.map((name) => `${kind}/${name}`))
  const verify = () => spawnSync("bash", ["-e", "-c", step.run], { cwd: directory, encoding: "utf8" })
  try {
    mkdirSync(join(reportRoot, "blobs"), { recursive: true })
    mkdirSync(join(reportRoot, "timings"), { recursive: true })
    for (const report of reports) writeFileSync(join(reportRoot, report), "{}")
    const complete = verify()
    assert.equal(complete.status, 0, complete.stderr)
    for (const report of reports) {
      const path = join(reportRoot, report)
      const held = join(directory, "held.json")
      renameSync(path, held)
      assert.notEqual(verify().status, 0, `missing ${report} must fail verification`)
      writeFileSync(path, "")
      assert.notEqual(verify().status, 0, `empty ${report} must fail verification`)
      renameSync(held, path)
    }
    assert.equal(verify().status, 0)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("the mobile step limit holds the measured suite time split across the shards, times 1.5", () => {
  // Measured on the pull request of orbit-tickets#2510, run 48496424329: shard 1 took 661 s and hit the 660 s limit, shard 2 took 539 s.
  // The suite took 1200 s in all. The same split took 648 s and 418 s on main, run 48469810415.
  const measuredSuiteSeconds = 1200
  const run = stepNamed(workflow.jobs["mobile-tests"].steps, "Run mobile shard with coverage")
  const limitSeconds = run["timeout-minutes"] * 60
  const needed = Math.ceil((measuredSuiteSeconds / mobileShardCount) * 1.5)
  assert.ok(limitSeconds >= needed, `${mobileShardCount} mobile shards need a step limit of ${needed} s, and the step has ${limitSeconds} s`)
})

test("every test workspace runs in exactly one test job", () => {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  const directories = manifest.workspaces.flatMap((pattern) => pattern.endsWith("/*")
    ? readdirSync(join(root, pattern.slice(0, -2)), { withFileTypes: true })
      .filter((entry) => entry.isDirectory()).map((entry) => `${pattern.slice(0, -2)}/${entry.name}`)
    : [pattern])
  const tested = directories.filter((directory) => JSON.parse(readFileSync(join(root, directory, "package.json"), "utf8")).scripts?.test).sort()
  assert.deepEqual(tested, ["apps/web", "apps/mobile", ...workspaceDirectories].sort())
  const workspaces = workflow.jobs.checks
  assert.equal(workspaces.strategy, undefined)
  assert.equal(stepNamed(workspaces.steps, "Run workspaces with coverage thresholds").run,
    "./node_modules/.bin/turbo run test --filter=@orbit/desktop --filter=@orbit/shared --filter=@orbit/eslint-rules --concurrency=1 -- --coverage")
  assert.equal(workspaces.env.ARTIFACT_NAME, "workspace-unit-coverage-attempt-${{ github.run_attempt }}")
  const upload = workspaces.steps.find((step) => step.uses?.startsWith("actions/upload-artifact@"))
  assert.equal(upload.with.name, "${{ env.ARTIFACT_NAME }}")
  assert.equal(upload.with.path, ".artifacts/workspace-coverage")
  assert.equal(upload.with["include-hidden-files"], true)
  assert.equal(upload.with["if-no-files-found"], "error")
})

test("workspace coverage keeps its directory tree and the gate rejects missing reports", () => {
  const stage = stepNamed(workflow.jobs.checks.steps, "Stage workspace coverage").run
  const verify = stepNamed(unitSteps, "Verify coverage reports").run
  const directory = mkdtempSync(join(root, ".tmp-unit-reports-"))
  const artifactName = "workspace-unit-coverage-attempt-1"
  const run = (command) => spawnSync("bash", ["-e", "-c", command], { cwd: directory, env: { ...process.env, ARTIFACT_NAME: artifactName }, encoding: "utf8" })
  try {
    for (const workspace of ["apps/web", "apps/mobile"]) {
      mkdirSync(join(directory, workspace, "coverage"), { recursive: true })
      writeFileSync(join(directory, workspace, "coverage/lcov.info"), `${workspace} coverage`)
    }
    mkdirSync(join(directory, "apps/web/.artifacts"), { recursive: true })
    writeFileSync(join(directory, "apps/web/.artifacts/web-cross-app-passed"), "passed\n")
    for (const workspace of workspaceDirectories) mkdirSync(join(directory, workspace, "coverage"), { recursive: true })
    assert.notEqual(run(stage).status, 0, "missing workspace coverage must fail staging")
    for (const workspace of workspaceDirectories) writeFileSync(join(directory, workspace, "coverage/lcov.info"), "")
    assert.notEqual(run(stage).status, 0, "empty workspace coverage must fail staging")
    for (const workspace of workspaceDirectories) writeFileSync(join(directory, workspace, "coverage/lcov.info"), `${workspace} coverage`)
    const staged = run(stage)
    assert.equal(staged.status, 0, staged.stderr)
    for (const workspace of workspaceDirectories) {
      assert.equal(readFileSync(join(directory, ".artifacts/workspace-coverage", artifactName, workspace, "coverage/lcov.info"), "utf8"), `${workspace} coverage`)
    }
    assert.equal(run(verify).status, 0)
    const marker = join(directory, "apps/web/.artifacts/web-cross-app-passed")
    renameSync(marker, join(directory, "held-marker"))
    assert.notEqual(run(verify).status, 0, "a missing web cross-app pass marker must fail the gate")
    renameSync(join(directory, "held-marker"), marker)
    for (const workspace of ["apps/web", "apps/mobile", ...workspaceDirectories]) {
      const coverage = join(directory, workspace, "coverage/lcov.info")
      const held = join(directory, "held.info")
      renameSync(coverage, held)
      assert.notEqual(run(verify).status, 0, `missing ${workspace} coverage must fail the gate`)
      writeFileSync(coverage, "")
      assert.notEqual(run(verify).status, 0, `empty ${workspace} coverage must fail the gate`)
      renameSync(held, coverage)
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("Sonar coverage merge normalizes desktop scripts measured by the web workspace", () => {
  const step = stepNamed(unitSteps, "Merge Coverage Reports")
  const directory = mkdtempSync(join(root, ".tmp-unit-reports-"))
  const desktopPath = "apps/desktop/src-tauri/src/palette.js"
  const record = (source) => `TN:\nSF:${source}\nFNF:0\nFNH:0\nDA:1,4\nLF:1\nLH:1\nBRF:0\nBRH:0\nend_of_record\n`
  try {
    mkdirSync(join(directory, "apps/web/coverage"), { recursive: true })
    for (const source of ["../desktop/src-tauri/src/palette.js", "..\\desktop\\src-tauri\\src\\palette.js", "apps/web/../desktop/src-tauri/src/palette.js"]) {
      writeFileSync(join(directory, "apps/web/coverage/lcov.info"), record(source))
      const result = spawnSync("bash", ["-e", "-c", step.run.replace("node .github/scripts/merge-lcov.mjs", `node "${join(root, ".github/scripts/merge-lcov.mjs")}"`)], { cwd: directory, encoding: "utf8" })
      assert.equal(result.status, 0, result.stderr)
      assert.equal(readFileSync(join(directory, "coverage/lcov.info"), "utf8"), record(desktopPath))
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("a first attempt of every test job reaches the coverage gate through the pinned artifact actions", () => {
  const directory = mkdtempSync(join(root, ".tmp-unit-reports-"))
  try {
    selectAndVerify(directory, firstAttemptArtifacts())
    for (const path of workspaceDirectories) assert.equal(readFileSync(join(directory, path, "coverage/lcov.info"), "utf8"), `${path} first`)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("workflow selects partial reruns before the existing missing-report gate", () => {
  const directory = mkdtempSync(join(root, ".tmp-unit-reports-"))
  const rerunLeg = { project: "chromium", shard: 10, total: chromiumShardCount }
  const rerunLegName = uploadArtifact("web-tests", { attempt: 1, matrix: rerunLeg, reports: webReports(rerunLeg, "probe") }).name
  const isRerunLeg = (name) => name === rerunLegName
  try {
    const firstAttempt = firstAttemptArtifacts().map((artifact) => isRerunLeg(artifact.name)
      ? uploadArtifact("web-tests", { attempt: 1, matrix: rerunLeg, reports: { ...webReports(rerunLeg, "failed"), "apps/web/.artifacts/unit-tests/stale-only.json": "must not survive" } })
      : artifact)
    const rerun = [
      uploadArtifact("web-tests", { attempt: 2, matrix: rerunLeg, reports: webReports(rerunLeg, "passing") }),
      uploadArtifact("checks", { attempt: 2, reports: workspaceReports("second") }),
    ]
    selectAndVerify(directory, [...firstAttempt, ...rerun])
    const reports = join(directory, "apps/web/.artifacts/unit-tests")
    assert.equal(readFileSync(join(reports, "blobs/chromium-10.json"), "utf8"), "passing report")
    assert.equal(readFileSync(join(reports, "timings/chromium-10.json"), "utf8"), "passing timing")
    assert.equal(readdirSync(reports).includes("stale-only.json"), false)
    for (const path of workspaceDirectories) assert.equal(readFileSync(join(directory, path, "coverage/lcov.info"), "utf8"), `${path} second`)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
  const missing = mkdtempSync(join(root, ".tmp-unit-reports-"))
  try {
    downloadArtifacts(missing, "Download web shard reports", firstAttemptArtifacts().filter(({ name }) => !isRerunLeg(name)))
    assert.equal(runIn(missing, localTool(stepNamed(unitSteps, "Select latest web report attempts").run)).status, 0)
    assert.notEqual(runIn(missing, stepNamed(unitSteps, "Verify every web report arrived").run).status, 0, "a shard missing at every attempt must still fail")
  } finally {
    rmSync(missing, { recursive: true, force: true })
  }
})

test("every pattern download in every workflow extracts at one path whatever the match count", () => {
  const workflows = resolve(root, ".github/workflows")
  for (const file of readdirSync(workflows).filter((name) => /\.ya?ml$/.test(name))) {
    for (const [id, job] of Object.entries(yaml.load(readFileSync(join(workflows, file), "utf8")).jobs)) {
      for (const step of job.steps ?? []) {
        if (!step.uses?.startsWith("actions/download-artifact@") || step.with?.pattern === undefined) continue
        assert.equal(step.with["merge-multiple"], true, `${file} ${id} "${step.name ?? step.with.pattern}": without merge-multiple, one match extracts at the path and several matches each get a folder`)
      }
    }
  }
})

test("layout shard 1 runs the Lighthouse budget after the layout tests and every shard saves its pass last", () => {
  const shards = workflow.jobs["layout-shards"]
  assert.equal(shards["timeout-minutes"], "${{ matrix.shard == 1 && 25 || 23 }}")
  const names = shards.steps.map((step) => step.name)
  const gate = stepNamed(shards.steps, "Run median TBT and script budget gates")
  assert.equal(gate["timeout-minutes"], 8)
  assert.equal(gate.run, "node apps/web/perf/run-lighthouse.mjs")
  const lighthouse = ["Start mock orbit-api and wait for health", "Run median TBT and script budget gates", "Report authed Today LCP", "Stop mock orbit-api", "Upload Lighthouse reports"]
  for (const name of lighthouse) {
    assert.match(stepNamed(shards.steps, name).if, /matrix\.shard == 1/, `${name} runs in shard 1 only`)
    assert.ok(names.indexOf(name) > names.indexOf("Check upgrade layout"), `${name} runs after the layout tests`)
  }
  assert.deepEqual(names.slice(-3), ["Upload Lighthouse reports", "Record the pass for these app inputs", "Save the pass marker"])
  const marker = stepNamed(shards.steps, "Save the pass marker")
  assert.equal(marker.if, undefined, "the marker saves only when every earlier step passed")
  assert.equal(marker.with.key, "${{ needs.plan.outputs.layout-key }}-${{ matrix.shard }}")
  assert.equal(marker.with.path, ".ci-pass/layout")
})

test("the plan lists only the layout shards that have no pass marker", () => {
  const { jobs } = workflow
  const lookups = jobs.plan.steps.filter((step) => /^layout-\d+$/.test(step.id ?? ""))
  assert.deepEqual(lookups.map((step) => step.id), [1, 2, 3, 4, 5, 6, 7, 8].map((shard) => `layout-${shard}`))
  for (const [index, step] of lookups.entries()) {
    assert.equal(step.uses, "actions/cache/restore@v6")
    assert.deepEqual(step.with, { path: ".ci-pass/layout", key: `\${{ steps.plan.outputs.layout-key }}-${index + 1}`, "lookup-only": true })
  }
  assert.equal(jobs.plan.outputs["layout-pending"], "${{ steps.layout.outputs.pending }}")
  assert.equal(jobs.plan.outputs["layout-key"], "${{ steps.plan.outputs.layout-key }}")
  const choose = stepNamed(jobs.plan.steps, "List the layout shards without a pass")
  const run = (hits) => {
    const directory = mkdtempSync(join(tmpdir(), "layout-pending-"))
    try {
      const output = join(directory, "output.txt")
      const env = { ...process.env, GITHUB_OUTPUT: output }
      for (const shard of [1, 2, 3, 4, 5, 6, 7, 8]) env[`HIT_${shard}`] = hits[shard - 1] ?? ""
      const result = spawnSync("bash", ["-e", "-c", choose.run], { env, encoding: "utf8" })
      assert.equal(result.status, 0, result.stderr)
      return readFileSync(output, "utf8").trim()
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }
  for (const [shard, hit] of Object.entries(choose.env)) assert.equal(hit, `\${{ steps.layout-${shard.slice(4)}.outputs.cache-hit }}`)
  assert.equal(run(["true", "true", "true", "true", "true", "true", "true", "true"]), "pending=[]")
  assert.equal(run(["", "", "", "", "", "", "", ""]), "pending=[1,2,3,4,5,6,7,8]")
  assert.equal(run(["true", "false", "true", "", "true", "true", "true", "true"]), "pending=[2,4]")
})

// A layout pass marker is the only cache that a pull request run saves: its key is a hash of the inputs, so a later push of
// the same pull request that leaves those inputs equal skips the shard.
test("pull request runs save no cache that a push to main saves, except the layout pass markers", () => {
  for (const [id, job] of Object.entries(workflow.jobs)) {
    for (const step of job.steps ?? []) {
      if (step.uses?.startsWith("actions/cache@")) assert.fail(`${id}: use actions/cache/restore with a save step that pull requests skip`)
      if (!step.uses?.startsWith("actions/cache/save@")) continue
      if (id === "layout-shards") assert.equal(step.if, undefined, `${id}: ${step.name} saves on every run of the job`)
      else assert.match(step.if ?? "", /^github\.event_name != 'pull_request'/, `${id}: ${step.name}`)
    }
  }
})

test("real Vitest reports combine project coverage and reject incomplete coverage", { timeout: 120_000 }, () => {
  const shardStep = stepNamed(workflow.jobs["web-tests"].steps, "Run web shard with coverage")
  const mergeStep = stepNamed(unitSteps, "Merge web reports and enforce coverage thresholds")
  assert.equal(shardStep["working-directory"], mergeStep["working-directory"])
  // Each command runs the Vitest binary by a path relative to its working directory, so the scratch project takes the place of that directory.
  const directory = mkdtempSync(join(root, dirname(shardStep["working-directory"]), ".tmp-unit-reports-"))
  const shardCommand = shardStep.run
  const mergeCommand = mergeStep.run
  const run = (command, expected) => {
    const result = spawnSync("bash", ["-e", "-c", command], { cwd: directory, env: { ...process.env, CI: "true" }, encoding: "utf8", timeout: 30_000 })
    assert.equal(result.status, expected, `${result.stdout}\n${result.stderr}`)
    return result
  }
  try {
    writeFileSync(join(directory, "subject.mjs"), 'export function choose(value) {\n  if (value) {\n    return "chosen"\n  }\n  return "empty"\n}\n')
    for (const project of ["jsdom-1", "jsdom-2", "chromium"]) {
      const jsdom = project.startsWith("jsdom")
      writeFileSync(join(directory, `${project}.test.mjs`), `import { expect, test } from "vitest"\nimport { choose } from "./subject.mjs"\ntest("${project}", () => expect(choose(${jsdom})).toBe("${jsdom ? "chosen" : "empty"}"))\n`)
    }
    writeFileSync(join(directory, "vitest.config.mjs"), `export default ${JSON.stringify({ test: {
      environment: "node",
      maxWorkers: 1,
      coverage: { provider: "v8", include: ["subject.mjs"], reporter: ["lcov"], thresholds: { statements: 100, branches: 100, functions: 100, lines: 100 } },
      projects: ["jsdom", "chromium"].map((name) => ({ extends: true, test: { name, include: [`${name}*.test.mjs`] } })),
    } })}`)
    for (const { project, shard, total } of [{ project: "jsdom", shard: 1, total: 2 }, { project: "jsdom", shard: 2, total: 2 }, { project: "chromium", shard: 1, total: 1 }]) {
      run(shardCommand.replace(shardSelection, `--project=${project}`).replaceAll("${{ matrix.project }}", project).replaceAll("${{ matrix.shard }}", String(shard)).replaceAll("${{ matrix.total }}", String(total)), 0)
      for (const kind of ["blobs", "timings"]) {
        assert.ok(readFileSync(join(directory, `.artifacts/unit-tests/${kind}/${project}-${shard}.json`), "utf8").length > 0)
      }
    }
    const blob = join(directory, ".artifacts/unit-tests/blobs/chromium-1.json")
    const held = join(directory, "held.json")
    renameSync(blob, held)
    const incomplete = run(mergeCommand, 1)
    assert.match(incomplete.stderr, /does not meet global threshold/)
    renameSync(held, blob)
    run(mergeCommand, 0)
    assert.match(readFileSync(join(directory, "coverage/lcov.info"), "utf8"), /SF:subject\.mjs/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("Checks installs the dependency tree once and keeps every step of the four jobs that it replaces", () => {
  const checks = workflow.jobs.checks
  assert.equal(checks.name, "Checks")
  assert.equal(checks.needs, "plan")
  assert.equal(checks.strategy, undefined, "Checks keeps its literal check name when a condition skips a step")
  assert.equal(checks.steps.filter((step) => /^npm ci\b/.test(step.run ?? "")).length, 1)
  assert.equal(checks.outputs["workspace-unit-result"],
    "${{ steps.workspace-unit.outcome != 'success' && steps.workspace-unit.outcome || steps.workspace-upload.outcome == 'success' && 'success' || 'failure' }}")
  assert.equal(stepNamed(checks.steps, "Stage workspace coverage").id, "workspace-stage")
  assert.equal(stepNamed(checks.steps, "Stage workspace coverage").if, "${{ !cancelled() && steps.workspace-unit.outcome == 'success' }}")
  assert.equal(stepNamed(checks.steps, "Upload workspace coverage").if, "${{ !cancelled() && steps.workspace-stage.outcome == 'success' }}")
  const names = checks.steps.map((step) => step.name).filter(Boolean)
  for (const name of ["Require the plan", "Validate the dependency tree", "Resolve pull request changed paths", "Lint only files changed by this pull request",
    "Restore turbo", "Run the type check", "Save turbo", "Run workspaces with coverage thresholds", "Stage workspace coverage",
    "Upload workspace coverage", "Run the tools harness", "Test CI workflow behavior"]) assert.ok(names.includes(name), `Checks keeps the step ${name}`)
  const validate = checks.steps.findIndex((step) => step.name === "Validate the dependency tree")
  const turboCacheSteps = ["Remove the Turbo results that are older than 30 days", "Save turbo"]
  for (const step of checks.steps.slice(validate + 1)) {
    if (turboCacheSteps.includes(step.name)) continue
    assert.match(String(step.if ?? ""), /!cancelled\(\)/, `${step.name}: a step after the install runs when an earlier step failed`)
  }
  assert.equal(stepNamed(checks.steps, "Run the type check").if, "${{ !cancelled() && needs.plan.outputs.type-check == 'true' }}")
  assert.equal(stepNamed(checks.steps, "Resolve pull request changed paths").if,
    "${{ !cancelled() && github.event_name == 'pull_request' && needs.plan.outputs.lint == 'true' }}")
  assert.equal(stepNamed(checks.steps, "Run the tools harness").if, "${{ !cancelled() && needs.plan.outputs.tools == 'true' }}")
})

// Run GitHub's step rules on the Checks steps: a step whose condition has no status function runs only when no earlier step failed.
const statusFunction = /!cancelled\(\)|always\(\)|failure\(\)/
const evaluate = (expression, context) => {
  const source = String(expression).replace(/^\$\{\{\s*|\s*\}\}$/g, "")
    .replace(/!cancelled\(\)/g, "true")
    .replace(/steps\.([\w-]+)\.outcome/g, 'steps["$1"]')
    .replace(/needs\.plan\.outputs\.([\w-]+)/g, 'plan["$1"]')
    .replace(/github\.event_name/g, "event")
  return new Function("steps", "plan", "event", `return (${source})`)(context.steps, context.plan, context.event)
}
const simulateChecks = (failing, plan) => {
  const steps = {}
  let failed = false
  for (const step of workflow.jobs.checks.steps) {
    const condition = step.if === undefined ? "true" : step.if
    const runs = statusFunction.test(String(condition)) ? Boolean(evaluate(condition, { steps, plan, event: "pull_request" })) : !failed && Boolean(evaluate(condition, { steps, plan, event: "pull_request" }))
    const outcome = !runs ? "skipped" : failing === step ? "failure" : "success"
    if (outcome === "failure") failed = true
    if (step.id) steps[step.id] = outcome
  }
  return { result: evaluate(workflow.jobs.checks.outputs["workspace-unit-result"], { steps, plan, event: "pull_request" }), steps }
}

test("workspace-unit-result reports success only when the coverage artifact uploaded, whichever Checks step fails", () => {
  const plan = { lint: "true", "type-check": "true", tools: "true" }
  const steps = workflow.jobs.checks.steps
  const validate = steps.findIndex((step) => step.name === "Validate the dependency tree")
  const unrelated = new Set(["Resolve pull request changed paths", "Lint only files changed by this pull request", "Run the type check", "Run the tools harness", "Test CI workflow behavior", "Validate the dependency tree"])
  const ownSteps = new Set(["Run workspaces with coverage thresholds", "Stage workspace coverage", "Upload workspace coverage"])
  const clean = simulateChecks(undefined, plan)
  assert.equal(clean.result, "success")
  assert.equal(clean.steps["workspace-upload"], "success")
  for (const step of steps.slice(validate)) {
    if (!unrelated.has(step.name) && !ownSteps.has(step.name)) continue
    const { result, steps: outcomes } = simulateChecks(step, plan)
    assert.equal(result === "success", !ownSteps.has(step.name), `${step.name} fails: output ${result}`)
    if (result === "success") assert.equal(outcomes["workspace-upload"], "success", `${step.name} fails: the output says success and no artifact uploaded`)
  }
})

test("the web cross-app tests run in Unit Tests, join the web blobs and leave a pass marker", () => {
  const names = unitSteps.map((step) => step.name)
  const blobs = stepNamed(unitSteps, "Run web cross-app tests into the web blobs")
  assert.equal(blobs.if, "needs.web-tests.result == 'success'", "a run with web shards runs these tests, so the thresholds see the same tests as the whole suite")
  assert.equal(blobs["working-directory"], "apps/web")
  assert.match(blobs.run, /--project=cross-app/)
  assert.match(blobs.run, /--reporter=blob/)
  assert.match(blobs.run, /--outputFile\.blob=\.artifacts\/unit-tests\/blobs\/cross-app-1\.json/)
  assert.match(blobs.run, /--coverage\.thresholds\.lines=0/, "the merge step applies the thresholds")
  assert.ok(names.indexOf(blobs.name) < names.indexOf("Merge web reports and enforce coverage thresholds"))
  assert.ok(names.indexOf("Select latest web report attempts") < names.indexOf(blobs.name), "the selection copies reports and must not drop the blob")
  const alone = stepNamed(unitSteps, "Run web cross-app tests alone")
  assert.equal(alone.if, "needs.web-tests.result == 'skipped'")
  assert.equal(alone.run, "../../node_modules/.bin/vitest run --project=cross-app")
  const write = stepNamed(unitSteps, "Write the web cross-app pass marker")
  assert.equal(write.if, undefined, "each run that reaches this step ran the cross-app tests")
  const directory = mkdtempSync(join(root, ".tmp-unit-reports-"))
  try {
    const result = runIn(directory, write.run)
    assert.equal(result.status, 0, result.stderr)
    assert.ok(readFileSync(join(directory, "apps/web/.artifacts/web-cross-app-passed"), "utf8").length > 0)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("each web test that reads apps/mobile or apps/desktop runs in the cross-app project, and no other web project reads them", { timeout: 60_000 }, () => {
  const list = (project) => {
    const result = spawnSync(join(root, "node_modules/.bin/vitest"), ["list", `--project=${project}`, "--filesOnly"], { cwd: join(root, "apps/web"), encoding: "utf8", env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: "true" } })
    assert.equal(result.status, 0, result.stderr)
    return result.stdout.split("\n").flatMap((line) => line.startsWith(`[${project}] `) ? [line.slice(project.length + 3)] : [])
  }
  const crossApp = list("cross-app")
  assert.ok(crossApp.length > 0, "the cross-app project holds tests")
  const reads = /apps\/(mobile|desktop)\b|\.\.\/(mobile|desktop)\//
  for (const file of crossApp) assert.match(readFileSync(join(root, "apps/web", file), "utf8"), /apps\/(mobile|desktop)\b|\.\.\/(mobile|desktop)\/|\.\.\/\$\{platform\}\/|['"]apps['"],\s*platform\b/, `${file} reads neither app`)
  for (const project of ["jsdom", "chromium"]) {
    const files = list(project)
    assert.deepEqual(files.filter((file) => crossApp.includes(file)), [], `${project} must not run a cross-app test`)
    assert.deepEqual(files.filter((file) => reads.test(readFileSync(join(root, "apps/web", file), "utf8"))), [], `${project} runs a test that reads apps/mobile or apps/desktop, so its Turbo result goes stale`)
  }
})

test("a pull request lists the reached web tests, and Unit Tests expects one report for each selected shard", () => {
  const select = workflow.jobs["web-select"]
  assert.equal(select.if, "github.event_name == 'pull_request' && needs.plan.outputs.web-full != 'true'")
  assert.equal(workflow.jobs.plan.outputs["web-full"], "${{ steps.plan.outputs.web-full }}")
  assert.deepEqual(select.outputs, { matrix: "${{ steps.shards.outputs.matrix }}", count: "${{ steps.shards.outputs.count }}" })
  assert.match(stepNamed(select.steps, "List the web test files that the changed files reach").run, /vitest list --filesOnly --changed HEAD\^1[\s\S]*plan-web-shards\.mjs --list/)
  for (const job of [select, workflow.jobs["web-tests"]]) assert.equal(job.steps[0].with["fetch-depth"], 2, "HEAD^1 is the base of the merge commit")
  const verify = stepNamed(unitSteps, "Verify every web report arrived")
  assert.equal(verify.env.CHANGED_SHARDS, "${{ needs.web-select.outputs.count }}")
  const coverage = stepNamed(unitSteps, "Verify coverage reports")
  const directory = mkdtempSync(join(tmpdir(), "web-select-reports-"))
  try {
    writeFiles(directory, Object.assign({}, ...[1, 2].map((shard) => webReports({ project: "changed", shard }, "selected"))))
    assert.equal(runIn(directory, verify.run, { CHANGED_SHARDS: "2" }).status, 0, "every selected shard report arrived")
    assert.notEqual(runIn(directory, verify.run, { CHANGED_SHARDS: "3" }).status, 0, "a missing selected shard report fails")
    assert.notEqual(runIn(directory, verify.run, { CHANGED_SHARDS: "" }).status, 0, "the whole suite needs its 19 reports")
    writeFiles(directory, { "apps/web/.artifacts/web-cross-app-passed": "passed", "apps/mobile/coverage/lcov.info": "TN:", ...workspaceReports("lcov") })
    assert.equal(runIn(directory, coverage.run, { WEB_SELECT: "success" }).status, 0, "an empty reach writes no web coverage")
    assert.notEqual(runIn(directory, coverage.run, { WEB_SELECT: "skipped" }).status, 0, "the whole suite needs the web coverage")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("real Vitest holds a selected run to the thresholds of the changed files only", { timeout: 180_000 }, () => {
  const directory = mkdtempSync(join(tmpdir(), "web-select-coverage-"))
  const web = join(directory, "apps/web")
  const environment = Object.fromEntries(Object.entries({ ...process.env, CI: "true" }).filter(([name]) => !name.startsWith("GIT_")))
  const run = (command, cwd = web) => spawnSync("bash", ["-e", "-c", command], { cwd, env: environment, encoding: "utf8", timeout: 30_000 })
  const git = (command) => assert.equal(run(`git -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false ${command}`, directory).status, 0, command)
  const shard = stepNamed(workflow.jobs["web-tests"].steps, "Run web shard with coverage").run.replace(shardSelection, "--changed HEAD^1 --project=jsdom --project=chromium")
    .replaceAll("${{ matrix.project }}", "changed").replaceAll("${{ matrix.shard }}", "1").replaceAll("${{ matrix.total }}", "1")
  const crossApp = stepNamed(unitSteps, "Run web cross-app tests into the web blobs").run
  assert.ok(crossApp.includes(selectedCoverage))
  const merge = stepNamed(unitSteps, "Merge web reports and enforce coverage thresholds").run
  const gate = (crossAppFlag) => {
    rmSync(join(web, ".artifacts"), { recursive: true, force: true })
    for (const command of [shard, crossApp.replace(selectedCoverage, crossAppFlag)]) {
      const result = run(command)
      assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
    }
    return run(merge)
  }
  const source = "export function one() {\n  return 1\n}\nexport function two() {\n  return 2\n}\n"
  try {
    writeFiles(directory, {
      ".gitignore": "node_modules\ncoverage\n.artifacts\n",
      "apps/web/vitest.config.mjs": `export default ${JSON.stringify({ test: {
        coverage: { provider: "v8", include: ["src/**"], reporter: ["lcov"], thresholds: { statements: 80, branches: 71, functions: 75, lines: 82 } },
        projects: ["jsdom", "chromium", "cross-app"].map((name) => ({ extends: true, test: { name, include: [`${name}.test.mjs`] } })),
      } })}`,
      "apps/web/src/covered.mjs": source,
      "apps/web/src/half.mjs": source,
      "apps/web/jsdom.test.mjs": 'import { test } from "vitest"\nimport { one, two } from "./src/covered.mjs"\ntest("covered", () => { one(); two() })\n',
      "apps/web/chromium.test.mjs": 'import { test } from "vitest"\nimport { one } from "./src/half.mjs"\ntest("half", () => { one() })\n',
      "apps/web/cross-app.test.mjs": 'import { test } from "vitest"\ntest("cross", () => {})\n',
    })
    symlinkSync(join(root, "node_modules"), join(directory, "node_modules"))
    git("init -q")
    git("add -A")
    git("commit -qm base")
    appendFileSync(join(web, "src/covered.mjs"), "\n")
    git("commit -qam covered")
    const passed = gate("--coverage.changed=HEAD^1")
    assert.equal(passed.status, 0, passed.stderr)
    assert.deepEqual(readFileSync(join(web, "coverage/lcov.info"), "utf8").match(/^SF:.*$/gm), ["SF:src/covered.mjs"])
    assert.match(gate("").stderr, /does not meet global threshold/, "the merge keeps every file of an unfiltered blob")
    appendFileSync(join(web, "src/half.mjs"), "\n")
    git("commit -qam half")
    assert.match(gate("--coverage.changed=HEAD^1").stderr, /does not meet global threshold/, "a changed file under the thresholds fails")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
