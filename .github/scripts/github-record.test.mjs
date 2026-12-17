import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import yaml from "js-yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const release = yaml.load(readFileSync(join(root, ".github/workflows/release.yml"), "utf8"))
const sha = "a".repeat(40)
const digest = `sha256:${"b".repeat(64)}`
const runUrl = "https://github.com/fixture/repository/actions/runs/123"

/** A `gh api` that keeps what it saves. `saved` saves each write and answers with an error, as GitHub did in run 50086860053. */
const GH = `#!${process.execPath}
const { readFileSync, writeFileSync } = require("node:fs")
const args = process.argv.slice(2)
const state = JSON.parse(readFileSync(process.env.STATE_FILE, "utf8"))
const post = args.includes("--method")
const path = args[post ? 3 : 1]
const list = path.includes("/commits/") || path.includes("/statuses/") ? state.commit : path.includes("/statuses") ? state.statuses : state.deployments
if (!post) { process.stdout.write(JSON.stringify(list)); process.exit(0) }
state.writes += 1
const mode = process.env.MODE
const refused = mode === "refused" || (mode === "refused-once" && state.writes === 1)
const record = { id: 90 + state.writes, ...JSON.parse(readFileSync(0, "utf8")) }
if (!refused) list.unshift(record)
writeFileSync(process.env.STATE_FILE, JSON.stringify(state))
if (refused || mode === "saved") { process.stderr.write("unexpected end of JSON input"); process.exit(1) }
process.stdout.write(JSON.stringify(record))
`

const run = (job, name, mode, deployments = []) => {
  const step = release.jobs[job].steps.find((candidate) => candidate.name === name)
  assert.ok(step, `missing workflow step: ${name}`)
  const directory = mkdtempSync(join(tmpdir(), "github-record-"))
  try {
    const stateFile = join(directory, "state.json")
    writeFileSync(stateFile, JSON.stringify({ writes: 0, deployments, statuses: [], commit: [] }))
    writeFileSync(join(directory, "gh"), GH)
    chmodSync(join(directory, "gh"), 0o755)
    const result = spawnSync("bash", ["-e", "-c", `sleep() { :; }\n${step.run}`], { cwd: directory, encoding: "utf8", env: {
      ...process.env, PATH: `${directory}:${process.env.PATH}`, GITHUB_WORKSPACE: root, STATE_FILE: stateFile, MODE: mode,
      GITHUB_REPOSITORY: "fixture/repository", GITHUB_SERVER_URL: "https://github.com", GITHUB_RUN_ID: "123",
      SOURCE_SHA: sha, SOURCE_REF: "main", DIGEST: digest, DEPLOYMENT_URL: "https://app.example.invalid", RELEASE_ENVIRONMENT: job,
    } })
    return { ...result, state: JSON.parse(readFileSync(stateFile, "utf8")) }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

for (const job of ["production", "staging"]) {
  for (const [mode, writes] of [["normal", 2], ["saved", 2], ["refused-once", 3]]) {
    test(`the ${job} web record holds one successful deployment when the writes are ${mode}`, () => {
      const result = run(job, "Record GitHub deployment", mode)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.state.writes, writes)
      assert.equal(result.state.deployments.length, 1)
      assert.deepEqual(result.state.deployments[0].payload, { source_ref: "main", sha, digest, url: "https://app.example.invalid", run_id: "123" })
      assert.equal(result.state.deployments[0].production_environment, job === "production")
      assert.deepEqual(result.state.statuses.map((status) => status.state), ["success"])
    })
  }
}

test("a refused web record fails the step after three writes", () => {
  const result = run("production", "Record GitHub deployment", "refused")
  assert.notEqual(result.status, 0)
  assert.equal(result.state.writes, 3)
  assert.match(result.stderr, /GitHub saved no record after 3 writes/)
})

test("the record of an earlier run of the same digest does not stand for this run", () => {
  const earlier = { id: 7, payload: { digest, run_id: "100" } }
  const result = run("production", "Record GitHub deployment", "refused-once", [earlier])
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(result.state.deployments.map((deployment) => deployment.payload.run_id), ["123", "100"])
})

for (const [name, state] of [["Mark staging smoke pending", "pending"], ["Record staging smoke pass", "success"]]) {
  for (const [mode, writes] of [["saved", 1], ["refused-once", 2]]) {
    test(`${name} sets one commit status when the writes are ${mode}`, () => {
      const result = run("staging", name, mode)
      assert.equal(result.status, 0, result.stderr)
      assert.equal(result.state.writes, writes)
      assert.deepEqual(result.state.commit.map(({ id, ...status }) => status), [{ state, context: "web-staging-smoke", target_url: runUrl }])
    })
  }
}
