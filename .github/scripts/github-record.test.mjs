import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import yaml from "js-yaml"

const root = new URL("../../", import.meta.url)
const workflow = (name) => readFileSync(new URL(`.github/workflows/${name}.yml`, root), "utf8")
const stepNamed = (name, job, step) => yaml.load(workflow(name)).jobs[job].steps.find((candidate) => candidate.name === step)
const sha = "a".repeat(40)

// One in-memory GitHub behind both clients. A `lost` write is stored and answers with an error, a `dropped` one is not stored.
const stub = `#!${process.execPath}
const fs = require("node:fs")
const args = process.argv.slice(2)
const curl = process.argv[1].endsWith("curl")
const value = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined)
const method = value(curl ? "--request" : "--method") ?? "GET"
const target = curl ? args.at(-1).slice(args.at(-1).indexOf("repos/")) : args.find((argument) => argument.startsWith("repos/"))
const key = target.split("?")[0].replace("repos/owner/repository/", "").replace(/^commits\\/(\\w+)\\/statuses$/, "statuses/$1")
const state = JSON.parse(fs.readFileSync(process.env.STUB_STATE, "utf8"))
const answer = (body, code) => {
  if (!curl) return process.stdout.write(body)
  fs.writeFileSync(value("--output"), body)
  process.stdout.write(String(code))
}
if (method === "GET") answer(JSON.stringify(state.records[key] ?? []), 200)
else {
  const payload = JSON.parse(curl ? value("--data-binary") : fs.readFileSync(0, "utf8"))
  const fault = key.endsWith("statuses") || key.startsWith("statuses/") ? process.env.STATUS_FAULT : process.env.CREATE_FAULT
  const id = ++state.sends
  if (fault !== "dropped") (state.records[key] ??= []).unshift({ id, ...payload })
  fs.writeFileSync(process.env.STUB_STATE, JSON.stringify(state))
  if (!fault) answer(JSON.stringify({ id }), 201)
  else {
    answer("", 500)
    if (!curl) { console.error("unexpected end of JSON input"); process.exit(1) }
  }
}
`

const run = (step, { records = {}, faults = {} } = {}) => {
  const directory = mkdtempSync(join(tmpdir(), "github-record-"))
  try {
    for (const name of ["gh", "curl"]) writeFileSync(join(directory, name), stub, { mode: 0o755 })
    writeFileSync(join(directory, "sleep"), "#!/bin/sh\n", { mode: 0o755 })
    const state = join(directory, "state.json")
    writeFileSync(state, JSON.stringify({ sends: 0, records }))
    const result = spawnSync("/bin/bash", ["-eo", "pipefail", "-c", step.run], {
      encoding: "utf8", timeout: 20_000, cwd: directory,
      env: {
        PATH: `${directory}:${process.env.PATH}`, STUB_STATE: state, ...faults,
        GITHUB_WORKSPACE: fileURLToPath(root), GITHUB_REPOSITORY: "owner/repository", GITHUB_RUN_ID: "1", GITHUB_RUN_ATTEMPT: "1",
        GITHUB_SERVER_URL: "https://github.com", GITHUB_API_URL: "https://api.github.com", GITHUB_STEP_SUMMARY: join(directory, "summary"),
        GH_TOKEN: "token", SOURCE_SHA: sha, SOURCE_REF: "main", DIGEST: "sha256:abc", DEPLOYMENT_URL: "https://example.invalid",
        RELEASE_ENVIRONMENT: "staging", DEPLOYMENT_ENVIRONMENT: "production", APP_VERSION: "1.3.202",
        ANDROID_VERSION_CODE: "302", RELEASE_TRACK: "open", BUILD_API_BASE: "https://example.invalid",
      },
    })
    return { ...result, ...JSON.parse(readFileSync(state, "utf8")) }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

const deploymentSteps = {
  "web production": stepNamed("release", "production", "Record GitHub deployment"),
  "web staging": stepNamed("release", "staging", "Record GitHub deployment"),
  Android: stepNamed("android-release", "release-android", "Record Android deployment"),
}

for (const [name, step] of Object.entries(deploymentSteps)) {
  test(`the ${name} record passes when GitHub stores each write and answers with an error`, () => {
    const result = run(step, { faults: { CREATE_FAULT: "lost", STATUS_FAULT: "lost" } })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.records.deployments.length, 1)
    const statuses = result.records[`deployments/${result.records.deployments[0].id}/statuses`]
    assert.ok(statuses.length >= 1 && statuses.every((status) => status.state === "success"))
  })

  for (const fault of ["CREATE_FAULT", "STATUS_FAULT"]) {
    test(`the ${name} record fails when GitHub stores nothing (${fault})`, () => {
      const result = run(step, { faults: { [fault]: "dropped" } })
      assert.notEqual(result.status, 0)
      assert.match(result.stderr, /did not store|HTTP 500/)
    })
  }
}

const smokeSteps = {
  pending: stepNamed("release", "staging", "Mark staging smoke pending"),
  success: stepNamed("release", "staging", "Record staging smoke pass"),
}
const smokeStatus = (state) => ({ id: 9, state, context: "web-staging-smoke", target_url: "https://github.com/owner/repository/actions/runs/1" })

for (const [state, step] of Object.entries(smokeSteps)) {
  test(`the staging smoke ${state} status passes when GitHub stores it and answers with an error`, () => {
    const result = run(step, { faults: { STATUS_FAULT: "lost" } })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.sends, 1)
    assert.equal(result.records[`statuses/${sha}`][0].state, state)
  })
}

test("an older staging smoke status of the same run does not stand in for a newer one that GitHub did not store", () => {
  const records = { [`statuses/${sha}`]: [smokeStatus("success"), smokeStatus("pending")] }
  const result = run(smokeSteps.pending, { records, faults: { STATUS_FAULT: "dropped" } })
  assert.notEqual(result.status, 0)
  assert.equal(result.sends, 3)
})

test("the web release sends every GitHub record through github-record.sh", () => {
  assert.doesNotMatch(workflow("release"), /gh api --method POST|-X POST "https:\/\/api\.github\.com/)
})
