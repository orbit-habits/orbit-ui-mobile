import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { scriptTestsOf } from "./proof.mjs"

const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
const textOf = (name) => readFileSync(join(ui, ".github", "workflows", name), "utf8")
const jobsOf = (name) => parse(textOf(name)).jobs
const SUITES = "./.github/workflows/suites.yml"
const testsIn = (folder) => readdirSync(join(ui, folder)).filter((file) => file.endsWith(".test.mjs")).map((file) => `${folder}/${file}`)

test("a pull request runs the complete suites and the product rules, and the required check waits for every job", () => {
  const { ci, ...jobs } = jobsOf("ci.yml")
  assert.equal(jobs.suites.uses, SUITES)
  assert.equal(jobs.guards.uses, "./.github/workflows/guards.yml")
  assert.deepEqual(ci.needs.toSorted(), Object.keys(jobs).filter((name) => name !== "api").toSorted())
  for (const name of ci.needs) assert.ok(ci.steps[0].run.includes(`needs.${name}.result`), name)
})

test("no part of the suites stops at a number of failures, and no machine stops another one", () => {
  const { jobs } = parse(textOf("suites.yml"))
  assert.doesNotMatch(textOf("suites.yml"), /max-failures|--bail/)
  for (const [name, job] of Object.entries(jobs)) if (job.strategy) assert.equal(job.strategy["fail-fast"], false, name)
})

test("the suites hold each kind of test one time", () => {
  const { web, layout, mobile, tools } = jobsOf("suites.yml")
  const { project, shard, total, include } = web.strategy.matrix
  const machines = [...project.flatMap((name) => shard.map((part) => ({ project: name, shard: part, total: total[0] }))), ...include]
  assert.deepEqual([...new Set(machines.map((machine) => machine.project))].toSorted(), ["chromium", "cross-app", "jsdom"])
  for (const kind of ["chromium", "cross-app", "jsdom"]) {
    const own = machines.filter((machine) => machine.project === kind)
    assert.deepEqual(own.map((machine) => machine.shard), own.map((_, index) => index + 1), kind)
    for (const machine of own) assert.equal(machine.total, own.length, kind)
  }
  assert.ok(mobile.steps.some(({ run }) => run?.includes(`/${mobile.strategy.matrix.shard.length}`)))
  assert.ok(layout.steps.some(({ run }) => run?.includes("${{ strategy.job-total }}")))
  const steps = tools.steps.map((step) => step.uses ?? step.run.trim())
  const chromium = steps.indexOf("./.github/actions/install-playwright-chromium")
  assert.ok(chromium >= 0 && chromium < steps.indexOf('node --test "tools/*.test.mjs"'))
})

test("each caller gives the suites the name that a job waits for, and the permission to read the build", () => {
  const { build, ...others } = jobsOf("suites.yml")
  const waits = Object.values(others).flatMap(({ steps }) => steps.filter(({ uses }) => uses?.endsWith("wait-for-build")))
  assert.ok(waits.length > 0)
  for (const caller of [jobsOf("ci.yml").suites, jobsOf("test.yml").suites]) {
    assert.equal(caller.uses, SUITES)
    assert.equal(caller.permissions.actions, "read")
    for (const step of waits) assert.equal(step.with.job, `${caller.name} / ${build.name}`)
  }
})

test("the proof accepts the tests of tools/ and of .github/scripts/ as flows", () => {
  for (const folder of ["tools", ".github/scripts"]) {
    assert.ok(testsIn(folder).length > 0, folder)
    assert.deepEqual(scriptTestsOf(testsIn(folder)), testsIn(folder))
  }
})

/** Runs the step of `main` that looks for a green pull request, with a `gh` that answers from `answers`. It returns the run that the step names. */
function provedBy(answers) {
  const folder = mkdtempSync(join(tmpdir(), "proved-"))
  try {
    const gh = join(folder, "gh")
    writeFileSync(gh, `#!${process.execPath}
const { spawnSync } = require("node:child_process")
const [, path, , filter] = process.argv.slice(2)
const answer = Object.entries(${JSON.stringify(answers)}).find(([part]) => path.includes(part))
if (!answer) { console.error("no answer for " + path); process.exit(1) }
const { status, stdout, stderr } = spawnSync("jq", ["-r", filter], { input: JSON.stringify(answer[1]), encoding: "utf8" })
process.stdout.write(stdout); process.stderr.write(stderr); process.exit(status)
`)
    chmodSync(gh, 0o755)
    const output = join(folder, "output")
    writeFileSync(output, "")
    const { run } = jobsOf("test.yml").proved.steps[0]
    const env = { ...process.env, PATH: `${folder}:${process.env.PATH}`, GITHUB_REPOSITORY: "orbit/ui", GITHUB_SHA: "merged", GITHUB_OUTPUT: output }
    const { status, stderr } = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", run], { env, encoding: "utf8" })
    assert.equal(status, 0, stderr)
    return readFileSync(output, "utf8").trim()
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

const tree = (sha) => ({ tree: { sha } })
const pulls = [{ merge_commit_sha: "other", head: { sha: "elsewhere" } }, { merge_commit_sha: "merged", head: { sha: "head" } }]
const green = { workflow_runs: [{ html_url: "https://github.com/orbit/ui/actions/runs/7" }] }

test("main takes the result of a green pull request with the same files", () => {
  assert.equal(provedBy({ "commits/merged/pulls": pulls, "git/commits/merged": tree("same"), "git/commits/head": tree("same"), "head_sha=head&status=success": green }), "run=https://github.com/orbit/ui/actions/runs/7")
})

test("main runs the suites when it moved under the pull request, when CI was not green, and after a direct push", () => {
  assert.equal(provedBy({ "commits/merged/pulls": pulls, "git/commits/merged": tree("new"), "git/commits/head": tree("old"), "head_sha=head&status=success": green }), "")
  assert.equal(provedBy({ "commits/merged/pulls": pulls, "git/commits/merged": tree("same"), "git/commits/head": tree("same"), "head_sha=head&status=success": { workflow_runs: [] } }), "")
  assert.equal(provedBy({ "commits/merged/pulls": [], "git/commits/merged": tree("same") }), "")
})

// Ticket 3097: one run names every failure. Turbo stops at the first failed task unless it gets --continue, so the job "Types and lint" named one
// failed package and hid the others. This runs each Turbo step of suites.yml, with the real Turbo, on packages that all fail.
const TURBO = join(ui, "node_modules", ".bin", "turbo")
const turboSteps = Object.entries(jobsOf("suites.yml")).flatMap(([name, job]) => job.steps.filter(({ run }) => run?.includes("turbo run")).map(({ run }) => ({ name, run: run.trim() })))

function failedTasks(command) {
  const folder = mkdtempSync(join(tmpdir(), "suites-turbo-"))
  try {
    const words = command.split(/\s+/)
    const tasks = words.slice(words.indexOf("run") + 1).filter((word, index, rest) => !word.startsWith("-") && rest.slice(0, index).every((before) => !before.startsWith("-")))
    const packages = [...command.matchAll(/--filter=(\S+)/g)].map(([, name]) => name)
    const names = packages.length > 0 ? packages : ["@orbit/web", "@orbit/mobile"]
    const write = (path, value) => {
      mkdirSync(dirname(join(folder, path)), { recursive: true })
      writeFileSync(join(folder, path), JSON.stringify(value))
    }
    write("package.json", { name: "scratch", private: true, packageManager: "npm@10.9.0", workspaces: ["packages/*"] })
    write("package-lock.json", { name: "scratch", lockfileVersion: 3, requires: true, packages: { "": { name: "scratch", workspaces: ["packages/*"] } } })
    write("turbo.json", { tasks: Object.fromEntries(tasks.map((task) => [task, {}])) })
    names.forEach((name, index) => {
      // The first package fails at once, and the others a moment later, as a big package does after a small one.
      const scripts = Object.fromEntries(tasks.map((task) => [task, `node -e "setTimeout(() => process.exit(1), ${index * 1500})"`]))
      write(`packages/${index}/package.json`, { name, version: "0.0.0", scripts })
    })
    spawnSync("git", ["init", "-q"], { cwd: folder })
    const { stdout, stderr } = spawnSync("bash", ["-c", command.replace(/^npx turbo/, TURBO)], { cwd: folder, encoding: "utf8", env: { ...process.env, TURBO_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1" } })
    const failed = /Failed:\s+(.+)/.exec(stdout + stderr)?.[1].split(",").map((task) => task.trim()) ?? []
    return { expected: names.flatMap((name) => tasks.map((task) => `${name}#${task}`)).toSorted(), failed: failed.toSorted(), output: stdout + stderr }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

test("each Turbo step of the suites names every failed package in one run", { timeout: 120_000 }, () => {
  assert.ok(turboSteps.length >= 2)
  for (const { name, run } of turboSteps) {
    const { expected, failed, output } = failedTasks(run)
    assert.deepEqual(failed, expected, `${name}: ${run}\n${output.slice(-2000)}`)
  }
})

// Ticket 3097: the merge commit of #3895 had the files of its green pull request, and its test.yml ended after 5.5 minutes: 5 of them in the
// queue behind the full run of the commit before it. Only a run of the suites waits for another one, so a merge commit that takes the result
// of its pull request ends in seconds.
test("a merge commit with the files of a green pull request waits for no other run of main", () => {
  const workflow = parse(textOf("test.yml"))
  assert.equal(workflow.concurrency, undefined, "no group of the whole workflow holds the merge commit in a queue")
  const { proved, suites } = workflow.jobs
  assert.equal(proved.concurrency, undefined)
  assert.equal(suites.if, "needs.proved.outputs.run == ''")
  assert.deepEqual(suites.concurrency, { group: "main-suites-${{ github.ref }}", "cancel-in-progress": false }, "the full runs of main still run one at a time")
})
