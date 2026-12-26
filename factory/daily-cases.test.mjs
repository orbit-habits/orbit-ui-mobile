import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context, psql, TEST_CODE } from "./app.mjs"

// The factory keeps the failed AI turns of production as conversations of the evaluation once a day (orbit-habits/orbit-tickets#3023,
// #3070), here on the real API and database of a slot. web1 is the account that the setting names, web0 is the admin, and web2 is no admin.
const here = dirname(fileURLToPath(import.meta.url))
const { ports, api: apiCheckout } = context()
const origin = `http://localhost:${ports.api}`
const NAMED = "web1@orbit.test"
const ADMIN = "web0@orbit.test"
const OTHER = "web2@orbit.test"
// The model calls a change that the server refuses, so the server records the turn as failed.
const FAILED = "Rename a habit that is gone"
const DAY = 86_400_000

const missing = !existsSync(join(apiCheckout, "src", "Orbit.Api")) ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error || spawnSync("docker", ["--version"]).error ? "dotnet or docker is not installed, so the API cannot start" : false

const scratch = mkdtempSync(join(tmpdir(), "daily-cases-"))
const root = join(scratch, "factory")
process.env.ORBIT_FACTORY_ROOT = root
const { dailyCases } = await import("./daily-cases.mjs")
const { failedConversations } = await import("../evals/ai/failed-turns.mjs")

const must = (program, args, options = {}) => {
  const run = spawnSync(program, args, { encoding: "utf8", ...options })
  assert.equal(run.status, 0, `${program} ${args.join(" ")}\n${run.stdout}${run.stderr}`)
  return run.stdout.trim()
}
const factory = (...args) => must("node", [join(here, "app.mjs"), ...args])

const stopped = async () => {
  for (let attempt = 0; attempt < 60 && await fetch(`${origin}/health`).then(() => true, () => false); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 500))
}

const call = async (method, path, token, body) => {
  const response = await fetch(`${origin}/api/${path}`, {
    method,
    headers: { ...(body && !(body instanceof FormData) ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  })
  const text = await response.text()
  return { status: response.status, text, json: () => JSON.parse(text) }
}

const signIn = async (email) => {
  assert.equal((await call("POST", "auth/send-code", null, { email, language: "en" })).status, 200)
  const verified = await call("POST", "auth/verify-code", null, { email, code: TEST_CODE, language: "en" })
  assert.equal(verified.status, 200, verified.text)
  return verified.json()
}

const idOf = (email) => psql(`SELECT "Id" FROM "Users" WHERE "Email" = '${email}'`, ports.database)

const logLines = () => (existsSync(join(root, "logs", "factory.log")) ? readFileSync(join(root, "logs", "factory.log"), "utf8").trim().split("\n").filter(Boolean) : [])

let admin
let other
before(async () => {
  if (missing) return
  factory("up", "web")
  for (const email of [NAMED, ADMIN, OTHER]) await signIn(email)
  psql(`UPDATE "Users" SET "IsAdmin" = (("Email") = '${ADMIN}') WHERE "Email" IN ('${NAMED}', '${ADMIN}', '${OTHER}')`, ports.database)
  factory("stop", "api")
  await stopped()
  must("node", [join(here, "app.mjs"), "up", "web"], { env: { ...process.env, FailedTurnCapture__AccountIds: idOf(NAMED) } })
  admin = await signIn(ADMIN)
  other = await signIn(OTHER)
})

after(async () => {
  rmSync(scratch, { recursive: true, force: true })
  if (missing) return
  factory("stop", "api")
  await stopped()
  factory("up", "web")
})

test("one failed turn becomes one conversation of the evaluation, and a second run on the same record adds nothing", { skip: missing }, async () => {
  const run = (now) => dailyCases({ now, origin, readParameter: () => admin.refreshToken })
  const start = Date.now()

  // The reset of the account removes the records that an earlier run left in this database.
  const named = (await signIn(NAMED)).token
  assert.equal((await call("POST", "profile/reset", named)).status, 200)
  for (const path of ["onboarding", "tour", "import-prompt/dismiss"]) await call("PUT", `profile/${path}`, named)
  assert.equal((await call("POST", "habits", named, { title: "Walk", frequencyUnit: "Day", frequencyQuantity: 1 })).status, 201)

  assert.equal(await run(start), "failed turn cases: 0 new.")
  const saved = JSON.parse(readFileSync(join(root, "state", "admin-session.json"), "utf8")).refreshToken
  assert.ok(saved && saved !== admin.refreshToken, "the factory keeps the refresh token that replaced the given one")

  const form = new FormData()
  form.set("message", FAILED)
  assert.equal((await call("POST", "chat/stream", named, form)).status, 200)

  assert.equal(await run(start + DAY / 2), null, "the step runs once a day")
  assert.equal(await run(start + DAY), "failed turn cases: 1 new.")
  const [kept] = failedConversations()
  assert.deepEqual(kept.say, [FAILED], "the message of the person is the message of the conversation")
  assert.deepEqual(kept.who.habits.map(({ title, unit, every }) => ({ title, unit, every })), [{ title: "Walk", unit: "Day", every: 1 }], "the account of the conversation holds the habits of the person")
  assert.equal(await run(start + 2 * DAY), "failed turn cases: 0 new.", "a record is never taken twice")
  assert.equal(failedConversations().length, 1)

  const log = logLines()
  assert.equal(log.length, 3, "each run writes one line")
  const tokens = [admin.refreshToken, admin.token, JSON.parse(readFileSync(join(root, "state", "admin-session.json"), "utf8")).refreshToken]
  assert.ok(tokens.every((token) => !log.join("\n").includes(token)), "no token reaches the log")
  assert.ok(!log.join("\n").includes(FAILED), "no word of the person reaches the log")
})

test("a run with no access, or with an API that fails, writes one line to the log and throws nothing", { skip: missing }, async () => {
  const cases = [
    { name: "no access", options: { root: join(scratch, "none"), readParameter: () => null }, line: /failed turn cases stopped: no admin access: give the refresh token of an admin/ },
    { name: "a refused token", options: { root: join(scratch, "refused"), readParameter: () => "not-a-refresh-token" }, line: /failed turn cases stopped: no admin access/ },
    { name: "an API that is down", options: { root: join(scratch, "down"), origin: "http://localhost:9", readParameter: () => other.refreshToken }, line: /failed turn cases stopped: the admin session refresh did not reach the API/ },
    { name: "an account that is no admin", options: { root: join(scratch, "forbidden"), readParameter: () => other.refreshToken }, line: /failed turn cases stopped: The read of the failed turns answered 403\./ },
  ]
  for (const { name, options, line } of cases) {
    mkdirSync(options.root, { recursive: true })
    const before = logLines().length
    assert.match(await dailyCases({ origin, ...options }), line, name)
    assert.equal(logLines().length, before + 1, `${name} writes one line`)
    assert.match(logLines().at(-1), line, name)
  }
})
