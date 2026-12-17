import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import yaml from "js-yaml"

const { recordCommitStatus, recordDeployment } = createRequire(import.meta.url)("./record-github.cjs")
const root = fileURLToPath(new URL("../../", import.meta.url))
const release = yaml.load(readFileSync(join(root, ".github/workflows/release.yml"), "utf8"))
const sha = "a".repeat(40)

// A `gh` that stores each write and answers it as run 50086860053 saw GitHub answer: with an error.
const stub = `#!${process.execPath}
const { existsSync, readFileSync, writeFileSync } = require("node:fs")
const args = process.argv.slice(2)
const path = args.find((argument) => argument.startsWith("repos/"))
const stored = existsSync(process.env.STORE) ? JSON.parse(readFileSync(process.env.STORE, "utf8")) : []
if (args.includes("POST")) {
  stored.unshift({ id: stored.length + 1, path, ...JSON.parse(readFileSync(0, "utf8")) })
  writeFileSync(process.env.STORE, JSON.stringify(stored))
  process.stderr.write("unexpected end of JSON input")
  process.exit(1)
}
const written = path.split("?")[0].replace(/commits\\/([a-f0-9]+)\\/statuses$/, "statuses/$1")
process.stdout.write(JSON.stringify(stored.filter((record) => record.path === written)))
`

const runStep = (step) => {
  const directory = mkdtempSync(join(tmpdir(), "record-github-"))
  try {
    writeFileSync(join(directory, "gh"), stub)
    chmodSync(join(directory, "gh"), 0o755)
    const store = join(directory, "store.json")
    const result = spawnSync("bash", ["-e", "-c", step.run], { cwd: root, encoding: "utf8", env: {
      ...process.env, PATH: `${directory}:${process.env.PATH}`, STORE: store, GITHUB_REPOSITORY: "fixture/repository",
      GITHUB_SERVER_URL: "https://github.com", GITHUB_RUN_ID: "123", SOURCE_SHA: sha, SOURCE_REF: "main",
      DIGEST: "sha256:fixture", DEPLOYMENT_URL: "https://app.example.invalid", RELEASE_ENVIRONMENT: "staging",
    } })
    return { ...result, writes: existsSync(store) ? JSON.parse(readFileSync(store, "utf8")).reverse() : [] }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

const stepsNamed = (name) => Object.values(release.jobs).flatMap((job) => job.steps ?? []).filter((step) => step.name === name)

test("each web deployment record passes when GitHub stores every write and answers it with an error", () => {
  const steps = stepsNamed("Record GitHub deployment")
  assert.equal(steps.length, 2)
  for (const step of steps) {
    const result = runStep(step)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.equal(result.writes.length, 2)
    const [deployment, status] = result.writes
    assert.equal(deployment.ref, sha)
    assert.equal(deployment.task, "deploy")
    assert.deepEqual(deployment.payload, { source_ref: "main", sha, url: "https://app.example.invalid", digest: "sha256:fixture", run_id: "123" })
    assert.equal(status.path, "repos/fixture/repository/deployments/1/statuses")
    assert.equal(status.state, "success")
    assert.equal(status.environment_url, "https://app.example.invalid")
  }
})

test("each web staging smoke status passes when GitHub stores it and answers with an error", () => {
  for (const [name, state] of [["Mark staging smoke pending", "pending"], ["Record staging smoke pass", "success"]]) {
    const result = runStep(stepsNamed(name)[0])
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.deepEqual(result.writes.map((write) => [write.state, write.context]), [[state, "web-staging-smoke"]])
    assert.equal(result.writes[0].target_url, "https://github.com/fixture/repository/actions/runs/123")
  }
})

const refusing = (statuses) => {
  const writes = []
  return {
    writes,
    read: (path) => (path.includes("/statuses?") ? statuses : [{ id: 7, payload: { digest: "d" } }]),
    write: (path) => { writes.push(path); throw new Error("gh: Bad Gateway (HTTP 502)") },
  }
}

test("a status that GitHub did not store fails after three attempts", () => {
  const github = refusing([{ state: "pending" }])
  assert.throws(() => recordDeployment({ repository: "o/r", sha, task: "deploy", environment: "staging",
    identity: { digest: "d" }, create: {}, status: { state: "success" }, github, pause: () => {} }), /HTTP 502/)
  assert.equal(github.writes.length, 3)
})

test("an older status of the same context does not stand in for a commit status that GitHub did not store", () => {
  const target = "https://example.invalid/run"
  const github = refusing([
    { context: "web-staging-smoke", state: "pending", target_url: target },
    { context: "web-staging-smoke", state: "success", target_url: target },
  ])
  assert.throws(() => recordCommitStatus({ repository: "o/r", sha, state: "success", context: "web-staging-smoke",
    targetUrl: target, github, pause: () => {} }), /HTTP 502/)
  assert.equal(github.writes.length, 3)
})
