import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { request } from "node:https"
import { join } from "node:path"
import { after, before, test } from "node:test"
import { background, context, must, stop, TEST_CODE, until, upServices } from "./app.mjs"
import { evaluationEnvironment, holdSlot } from "./evaluate.mjs"

// The ticket: after a `dotnet test` of Orbit.Application.Tests, the incremental build of the evaluation API made
// POST habits/{id}/sub-habits answer 500 ("No property found that maps to constructor parameter 'TagIds'"). This runs
// the same steps with the real programs: the test, the build that evaluate.mjs runs, the API in Staging, the request.
const target = context(9)
const { ports, api: apiCheckout, state } = target
const origin = `https://localhost:${ports.api}`
const EMAIL = "thomaslrgregorio+orbit-eval-1@gmail.com"

// CI runs every factory test with only the ui checkout. The proof of the ticket runs this file where the API checkout and .NET are.
const missing = !existsSync(join(apiCheckout, "src", "Orbit.Api")) ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error || spawnSync("docker", ["--version"]).error ? "dotnet or docker is not installed, so the API cannot start" : false

const certificate = { file: join(state, "sub-habit-localhost.pem"), key: join(state, "sub-habit-localhost.key") }
let release = () => {}

const call = (method, path, body, token) =>
  new Promise((done, fail) => {
    const payload = body === undefined ? undefined : JSON.stringify(body)
    const headers = { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }
    const outgoing = request(origin + path, { method, headers, ca: [existsSync(certificate.file) ? readFileSync(certificate.file, "utf8") : ""] }, (answer) => {
      let text = ""
      answer.on("data", (chunk) => (text += chunk))
      answer.on("end", () => done({ status: answer.statusCode, text }))
    })
    outgoing.on("error", fail)
    outgoing.end(payload)
  })

before(async () => {
  if (missing) return
  release = await holdSlot(state)
  await upServices(target)
  if (!existsSync(certificate.file)) {
    must("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", certificate.key, "-out", certificate.file])
  }
  must("dotnet", ["build", "src/Orbit.Api", "-v", "q", "--nologo"], { cwd: apiCheckout })
  must("dotnet", ["test", "tests/Orbit.Application.Tests", "--filter", "FullyQualifiedName~CreateSubHabit", "--nologo", "-v", "q"], { cwd: apiCheckout })
  must("dotnet", ["build", "src/Orbit.Api", "-v", "q", "--nologo"], { cwd: apiCheckout })
  stop(target, "api")
  const environment = evaluationEnvironment(ports, { commit: "test", key: "local", certificate })
  const log = background(target, "api", "dotnet", ["run", "--no-build", "--no-launch-profile", "--project", "src/Orbit.Api"], {
    cwd: apiCheckout,
    env: { ...process.env, ...environment },
  })
  const healthy = async () => (await call("GET", "/health").catch(() => ({ status: 0 }))).status === 200
  await until("The API", healthy, 180, log)
})

after(() => {
  if (missing) return
  stop(target, "api")
  release()
})

test("a sub-habit is created through the evaluation API after a test run and an incremental build", { skip: missing, timeout: 900_000 }, async () => {
  assert.equal((await call("POST", "/api/auth/send-code", { email: EMAIL, language: "en" })).status, 200)
  const verified = await call("POST", "/api/auth/verify-code", { email: EMAIL, code: TEST_CODE, language: "en" })
  assert.equal(verified.status, 200, verified.text)
  const token = JSON.parse(verified.text).token

  const parent = await call("POST", "/api/habits", { title: "Parent" }, token)
  assert.equal(parent.status, 201, parent.text)
  const parentId = JSON.parse(parent.text).id

  for (const body of [{ title: "Plain" }, { title: "Empty tags", tagIds: [] }]) {
    const child = await call("POST", `/api/habits/${parentId}/sub-habits`, body, token)
    assert.equal(child.status, 201, `${JSON.stringify(body)}: ${child.text}`)
  }

  const tag = await call("POST", "/api/tags", { name: `Guard ${Date.now()}`, color: "#112233" }, token)
  assert.equal(tag.status, 201, tag.text)
  const tagged = await call("POST", `/api/habits/${parentId}/sub-habits`, { title: "Tagged", tagIds: [JSON.parse(tag.text).id] }, token)
  assert.equal(tagged.status, 201, tagged.text)
})
