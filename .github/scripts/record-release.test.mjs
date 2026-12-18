import assert from "node:assert/strict"
import test from "node:test"

import { recordRelease } from "./record-release.mjs"

const env = {
  GITHUB_API_URL: "https://api.github.invalid", GITHUB_SERVER_URL: "https://github.invalid", GITHUB_REPOSITORY: "owner/repository",
  GITHUB_RUN_ID: "123", GH_TOKEN: "fixture", SOURCE_SHA: "a".repeat(40), SOURCE_REF: "main", DIGEST: "sha256:fixture",
  DEPLOYMENT_URL: "https://web.invalid", RELEASE_ENVIRONMENT: "production",
}
const run = "https://github.invalid/owner/repository/actions/runs/123"

/** A GitHub that keeps what it saves. `answer` for a write: `lost` saves and returns an empty 502, `down` returns it without a save. */
function fakeGitHub(answer = () => "ok", saved = { deployments: [], statuses: [], commitStatuses: [] }) {
  const writes = []
  const fetch = async (url, { method, body }) => {
    const { pathname } = new URL(url)
    const list = pathname.endsWith("/deployments") ? saved.deployments : /\/deployments\/\d+\/statuses$/.test(pathname) ? saved.statuses : saved.commitStatuses
    if (method === "GET") return new Response(JSON.stringify(list))
    const record = { id: 77, ...JSON.parse(body) }
    writes.push(pathname.replace("/repos/owner/repository/", ""))
    const result = answer(writes.length)
    if (result !== "down") list.unshift(record)
    return result === "ok" ? new Response(JSON.stringify(record), { status: 201 }) : new Response("", { status: 502 })
  }
  const pauses = []
  return { writes, pauses, saved, context: { env, fetch, sleep: async (milliseconds) => pauses.push(milliseconds) } }
}

const deploymentWrites = ["deployments", "deployments/77/statuses"]

for (const [name, answer] of [["every write answers", () => "ok"], ["GitHub saves each write and answers with an error", () => "lost"]]) {
  test(`records the web deployment with one write each when ${name}`, async () => {
    const github = fakeGitHub(answer)
    await recordRelease("deployment", github.context)
    assert.deepEqual(github.writes, deploymentWrites)
    assert.deepEqual(github.pauses, [])
    assert.deepEqual(github.saved.deployments[0].payload, { source_ref: "main", sha: env.SOURCE_SHA, digest: env.DIGEST, url: env.DEPLOYMENT_URL, run_id: "123" })
    assert.equal(github.saved.statuses[0].state, "success")
  })

  test(`records each staging smoke status with one write when ${name}`, async () => {
    const github = fakeGitHub(answer)
    await recordRelease("smoke-pending", github.context)
    await recordRelease("smoke-success", github.context)
    assert.deepEqual(github.writes, [`statuses/${env.SOURCE_SHA}`, `statuses/${env.SOURCE_SHA}`])
    assert.deepEqual(github.saved.commitStatuses.map((status) => [status.state, status.target_url]), [["success", run], ["pending", run]])
  })
}

test("writes again when GitHub saved nothing", async () => {
  const github = fakeGitHub((write) => (write === 1 ? "down" : "ok"))
  await recordRelease("deployment", github.context)
  assert.deepEqual(github.writes, ["deployments", ...deploymentWrites])
  assert.deepEqual(github.pauses, [2000])
})

test("fails after three writes that GitHub did not save", async () => {
  const github = fakeGitHub(() => "down")
  await assert.rejects(recordRelease("smoke-success", github.context), /HTTP 502/)
  assert.equal(github.writes.length, 3)
  assert.deepEqual(github.pauses, [2000, 4000])
})

test("never takes the record of an earlier run as the record of this run", async () => {
  const earlier = { id: 5, payload: { digest: env.DIGEST, run_id: "9" } }
  const smoke = { context: "web-staging-smoke", state: "success", target_url: "https://github.invalid/owner/repository/actions/runs/9" }
  for (const command of ["deployment", "smoke-success"]) {
    const github = fakeGitHub(() => "down", { deployments: [earlier], statuses: [{ state: "success" }], commitStatuses: [smoke] })
    await assert.rejects(recordRelease(command, github.context), /HTTP 502/)
  }
})

test("never takes the pending status of this run as its success", async () => {
  const github = fakeGitHub(() => "down", { deployments: [], statuses: [], commitStatuses: [{ context: "web-staging-smoke", state: "pending", target_url: run }] })
  await assert.rejects(recordRelease("smoke-success", github.context), /HTTP 502/)
})

test("refuses an unknown command before any request", async () => {
  await assert.rejects(recordRelease("publish", {}), /Usage/)
})
