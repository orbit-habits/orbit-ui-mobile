import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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
