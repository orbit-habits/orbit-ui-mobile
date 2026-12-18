/** Replays of GitHub writes that lose their response, through the real record steps of release.yml. */

import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import yaml from "js-yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const workflow = yaml.load(readFileSync(join(root, ".github/workflows/release.yml"), "utf8"))
const sha = "a".repeat(40)
const runUrl = "https://github.com/fixture/repository/actions/runs/123"
const step = (job, name) => workflow.jobs[job].steps.find((candidate) => candidate.name === name).run

/** A `gh` that holds its writes. WRITES gives one answer per write: `ok`, `lost` (applied, no response) or `down` (not applied). */
const GH = `#!${process.execPath}
const { readFileSync, writeFileSync } = require("node:fs")
const args = process.argv.slice(2)
const state = JSON.parse(readFileSync(process.env.STATE, "utf8"))
const post = args.includes("--method")
const path = args[post ? 3 : 1].split("?")[0]
const list = /\\/commits\\/|\\/statuses\\/[a-f0-9]+$/.test(path) ? "commit" : path.endsWith("/deployments") ? "deployments" : "statuses"
if (!post) { process.stdout.write(JSON.stringify(state[list])); process.exit(0) }
const answer = (process.env.WRITES ? process.env.WRITES.split(",") : [])[state.writes++] ?? "ok"
const fields = Object.fromEntries(args.flatMap((value, index) => args[index - 1] === "-f" ? [value.split(/=(.*)/s).slice(0, 2)] : []))
const record = { id: 100 + state.writes, ...(args.includes("--input") ? JSON.parse(readFileSync(0, "utf8")) : fields) }
if (answer !== "down") state[list].unshift(record)
writeFileSync(process.env.STATE, JSON.stringify(state))
if (answer !== "ok") { process.stderr.write("unexpected end of JSON input"); process.exit(1) }
process.stdout.write(JSON.stringify(record))
`

const run = (script, writes = "", seed = {}) => {
  const directory = mkdtempSync(join(tmpdir(), "github-record-"))
  try {
    writeFileSync(join(directory, "gh"), GH)
    chmodSync(join(directory, "gh"), 0o755)
    const file = join(directory, "state.json")
    writeFileSync(file, JSON.stringify({ deployments: [], statuses: [], commit: [], writes: 0, ...seed }))
    const result = spawnSync("bash", ["-e", "-c", `sleep() { :; }\n${script}`], { encoding: "utf8", env: {
      ...process.env, PATH: `${directory}:${process.env.PATH}`, STATE: file, WRITES: writes,
      GITHUB_WORKSPACE: root, GITHUB_REPOSITORY: "fixture/repository", GITHUB_SERVER_URL: "https://github.com",
      GITHUB_RUN_ID: "123", GITHUB_RUN_ATTEMPT: "2", SOURCE_SHA: sha, SOURCE_REF: "main", DIGEST: "sha256:fixture",
      DEPLOYMENT_URL: "https://web.example", RELEASE_ENVIRONMENT: "production",
    } })
    return { status: result.status, output: result.stdout + result.stderr, ...JSON.parse(readFileSync(file, "utf8")) }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

for (const job of ["production", "staging"]) {
  test(`the ${job} web deployment record reads an applied write back and never writes it twice`, () => {
    for (const writes of ["", "lost,lost", "lost,down,lost", "down,down,down,down"]) {
      const result = run(step(job, "Record GitHub deployment"), writes)
      const recorded = !writes.startsWith("down")
      assert.equal(result.status === 0, recorded, `${writes}: ${result.output}`)
      assert.equal(result.deployments.length, recorded ? 1 : 0, writes)
      assert.equal(result.statuses.length, recorded ? 1 : 0, writes)
      if (!recorded) continue
      assert.deepEqual(result.deployments[0].payload, { source_ref: "main", sha, digest: "sha256:fixture", url: "https://web.example", run_id: "123", run_attempt: "2" })
      assert.equal(result.deployments[0].ref, sha)
      assert.equal(result.deployments[0].production_environment, true)
      const { id: _stubId, ...status } = result.statuses[0]
      assert.deepEqual(status, { state: "success", environment: "production", environment_url: "https://web.example" })
    }
  })
}

test("the record of an earlier release attempt of the same commit does not count", () => {
  const earlier = { id: 1, payload: { run_id: "123", run_attempt: "1" } }
  const result = run(step("production", "Record GitHub deployment"), "", { deployments: [earlier] })
  assert.equal(result.status, 0, result.output)
  assert.equal(result.deployments.length, 2)
})

for (const [name, state] of [["Mark staging smoke pending", "pending"], ["Record staging smoke pass", "success"]]) {
  test(`the ${state} web-staging-smoke status reads an applied write back and never writes it twice`, () => {
    for (const writes of ["", "lost", "down,down,lost", "down,down,down"]) {
      const result = run(step("staging", name), writes)
      const recorded = writes !== "down,down,down"
      assert.equal(result.status === 0, recorded, `${writes}: ${result.output}`)
      assert.deepEqual(result.commit.map(({ context, state: written, target_url }) => [context, written, target_url]),
        recorded ? [["web-staging-smoke", state, runUrl]] : [], writes)
    }
  })
}

test("a rerun writes pending again over the success of its earlier attempt", () => {
  const status = (state) => ({ context: "web-staging-smoke", state, target_url: runUrl })
  const result = run(step("staging", "Mark staging smoke pending"), "", { commit: [status("success"), status("pending")] })
  assert.equal(result.status, 0, result.output)
  assert.deepEqual(result.commit.map((entry) => entry.state), ["pending", "success", "pending"])
})
