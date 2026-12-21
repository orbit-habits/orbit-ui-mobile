import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context, psql, TEST_CODE } from "./app.mjs"

// A failed AI turn of a named account is kept for review (thomasluizon/orbit-tickets#2880), on the real API, database and admin read.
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

let admin
before(async () => {
  if (missing) return
  const up = spawnSync("node", [join(here, "app.mjs"), "up", "web"], { encoding: "utf8" })
  assert.equal(up.status, 0, up.stdout + up.stderr)
  for (const email of [NAMED, OTHER, ADMIN]) await signIn(email)
  psql(`UPDATE "Users" SET "IsAdmin" = (("Email") = '${ADMIN}') WHERE "Email" IN ('${NAMED}', '${OTHER}', '${ADMIN}')`, ports.database)
  // The setting is read at the start of the API, so it starts again with the one account that it names.
  factory("stop", "api")
  await stopped()
  const named = spawnSync("node", [join(here, "app.mjs"), "up", "web"], { encoding: "utf8", env: { ...process.env, FailedTurnCapture__AccountIds: idOf(NAMED) } })
  assert.equal(named.status, 0, named.stdout + named.stderr)
  admin = await signIn(ADMIN)
})

after(async () => {
  if (missing) return
  factory("stop", "api")
  await stopped()
  factory("up", "web")
})

test("a refused change of a named account keeps its message and habits, and the same turn of another account keeps nothing", { skip: missing }, async () => {
  const named = await startingWith(NAMED)
  const other = await startingWith(OTHER)
  const before = new Date(Date.now() - 1000).toISOString()

  assert.match(await say(named, REFUSED), /I could not prepare that change yet\. Which habit should I change/)
  assert.match(await say(other, REFUSED), /I could not prepare that change yet\. Which habit should I change/)

  const kept = await failedTurns(admin, before)
  assert.equal(kept.length, 1, "one record for the named account and none for the other one")
  const [record] = kept
  assert.equal(record.message, REFUSED)
  assert.equal(record.locale, "en")
  assert.ok(record.errorCodes.some((code) => code.startsWith("unknown_reference")), record.errorCodes.join())
  assert.ok(record.requestId)
  assert.deepEqual(record.habits.map((habit) => habit.title), ["Walk"], "the habits of the named account only")
  assert.match(psql(`SELECT "Message" FROM "FailedAiTurns" WHERE "Id" = '${record.id}'`, ports.database), /^enc:/, "the words of a person are encrypted in the database")
})

test("a turn that leaves an earlier preview waiting keeps its record too", { skip: missing }, async () => {
  const named = await startingWith(NAMED)
  const before = new Date(Date.now() - 1000).toISOString()
  assert.match(await say(named, "Change Walk to Tuesdays and Thursdays"), /pendingOperations":\[\{/)

  assert.match(await say(named, REFUSED), /Your earlier changes are still waiting/)

  const kept = await failedTurns(admin, before)
  assert.deepEqual(kept.map((record) => record.message), [REFUSED])
})

test("the admin read answers only an admin, and a reset of the account removes its records", { skip: missing }, async () => {
  const named = await startingWith(NAMED)
  await say(named, REFUSED)
  assert.equal((await call("GET", "admin/failed-turns?after=2000-01-01T00:00:00Z", named)).status, 403)
  assert.ok((await failedTurns(admin)).length > 0)

  assert.equal((await call("POST", "profile/reset", named)).status, 200)

  assert.equal((await failedTurns(admin)).length, 0)
})
