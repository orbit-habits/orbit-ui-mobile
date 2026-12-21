import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context, psql, TEST_CODE } from "./app.mjs"

// A failed AI turn of a named account becomes a case of the human-phrasing set (thomasluizon/orbit-tickets#2881), on the real API, database and admin read.
// web1 is the account that the setting names, web0 is the admin who reads, and neither of the other test accounts is named.
const here = dirname(fileURLToPath(import.meta.url))
const { ports, api: apiCheckout } = context()
const api = `http://localhost:${ports.api}/api`
const NAMED = "web1@orbit.test"
const OTHER = "web2@orbit.test"
const ADMIN = "web0@orbit.test"
const REFUSED = "Rename a habit that is gone"

const missing = !existsSync(join(apiCheckout, "src", "Orbit.Api")) ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error || spawnSync("docker", ["--version"]).error ? "dotnet or docker is not installed, so the API cannot start" : false

const factory = (...args) => {
  const run = spawnSync("node", [join(here, "app.mjs"), ...args], { encoding: "utf8" })
  assert.equal(run.status, 0, run.stdout + run.stderr)
}

/** The API that was stopped goes on to answer for a moment, and a start in that moment finds it healthy and launches nothing. */
const stopped = async () => {
  for (let attempt = 0; attempt < 60 && await fetch(`http://localhost:${ports.api}/health`).then(() => true, () => false); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 500))
}

const call = async (method, path, token, body) => {
  const response = await fetch(`${api}/${path}`, {
    method,
    headers: { ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  }).catch((error) => { throw new Error(`${method} ${path}: ${error.cause?.message ?? error.message}`) })
  const text = await response.text()
  return { status: response.status, text, json: () => JSON.parse(text) }
}

const signIn = async (email) => {
  assert.equal((await call("POST", "auth/send-code", null, { email, language: "en" })).status, 200)
  const verified = await call("POST", "auth/verify-code", null, { email, code: TEST_CODE, language: "en" })
  assert.equal(verified.status, 200, verified.text)
  return verified.json().token
}

const idOf = (email) => psql(`SELECT "Id" FROM "Users" WHERE "Email" = '${email}'`, ports.database)

async function startingWith(email) {
  const token = await signIn(email)
  assert.equal((await call("POST", "profile/reset", token)).status, 200)
  for (const path of ["onboarding", "tour", "import-prompt/dismiss"]) await call("PUT", `profile/${path}`, token)
  assert.equal((await call("POST", "habits", token, { title: "Walk", frequencyUnit: "Day", frequencyQuantity: 1 })).status, 201)
  return token
}

async function say(token, message) {
  const form = new FormData()
  form.set("message", message)
  const turn = await call("POST", "chat/stream", token, form)
  assert.equal(turn.status, 200, turn.text)
  return turn.text
}

const failedTurns = async (admin, after = "2000-01-01T00:00:00Z") => {
  const read = await call("GET", `admin/failed-turns?after=${encodeURIComponent(after)}`, admin)
  assert.equal(read.status, 200, read.text)
  return read.json().items
}


const tool = join(here, "..", "evals", "astra", "failed-turns.mjs")
const corpus = join(here, "..", "evals", "astra", "core", "human-phrasings.yaml")

let admin
let scratch
before(async () => {
  if (missing) return
  const up = spawnSync("node", [join(here, "app.mjs"), "up", "web"], { encoding: "utf8" })
  assert.equal(up.status, 0, up.stdout + up.stderr)
  for (const email of [NAMED, ADMIN]) await signIn(email)
  psql(`UPDATE "Users" SET "IsAdmin" = (("Email") = '${ADMIN}') WHERE "Email" IN ('${NAMED}', '${ADMIN}')`, ports.database)
  factory("stop", "api")
  await stopped()
  const named = spawnSync("node", [join(here, "app.mjs"), "up", "web"], { encoding: "utf8", env: { ...process.env, FailedTurnCapture__AccountIds: idOf(NAMED) } })
  assert.equal(named.status, 0, named.stdout + named.stderr)
  admin = await signIn(ADMIN)
  scratch = mkdtempSync(join(tmpdir(), "failed-turn-cases-"))
})

after(async () => {
  if (scratch) rmSync(scratch, { recursive: true, force: true })
  if (missing) return
  factory("stop", "api")
  await stopped()
  factory("up", "web")
})

const readTool = (file) => spawnSync("node", [tool], { encoding: "utf8",
  env: { ...process.env, ORBIT_ADMIN_TOKEN: admin, ORBIT_EVAL_BASE_URL: `http://localhost:${ports.api}`, ORBIT_FAILED_TURNS_FILE: file } })

test("a refused turn of a named account is one case with its habits after the tool runs, and a second run adds nothing", { skip: missing }, async () => {
  const file = join(scratch, "human-phrasings.yaml")
  copyFileSync(corpus, file)
  const original = readFileSync(file, "utf8")

  // The reset of the account removes the records that an earlier run left in this database.
  const named = await startingWith(NAMED)
  const empty = readTool(file)
  assert.equal(empty.status, 0, empty.stdout + empty.stderr)
  assert.match(empty.stdout, /0 case\(s\) added/)
  assert.equal(readFileSync(file, "utf8"), original, "the tool does nothing while the API returns no record")

  assert.match(await say(named, REFUSED), /I could not prepare that change yet/)

  const first = readTool(file)
  assert.equal(first.status, 0, first.stdout + first.stderr)
  assert.match(first.stdout, /1 failed turn\(s\) read, 1 case\(s\) added/)
  const written = readFileSync(file, "utf8")
  assert.match(written, /fixture: recorded/)
  assert.match(written, /expected: \{ held: true \}/)
  assert.match(written, /"title": "Walk"/)
  assert.ok(written.includes(JSON.stringify(REFUSED)), "the message is the phrasing")
  assert.equal(written.match(/failedTurn: /g).length, 1)

  const second = readTool(file)
  assert.equal(second.status, 0, second.stdout + second.stderr)
  assert.match(second.stdout, /0 case\(s\) added/)
  assert.equal(readFileSync(file, "utf8"), written, "a record that was taken is never taken again")
})
