import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { join, resolve } from "node:path"
import { createECDH, randomBytes } from "node:crypto"
import { before, test } from "node:test"
import { API } from "../packages/shared/src/api/endpoints.ts"
import { EARLIER_USER_COLUMNS } from "../packages/shared/src/chat/server-value-aliases.ts"
import { TEST_ACCOUNTS, TEST_CODE, context, psql } from "./app.mjs"
import { sleep } from "./shared.mjs"

const target = context()
const api = `http://localhost:${target.ports.api}`
const database = target.ports.database
const sql = (statement) => psql(statement, database)

const PORTUGUESE = "Que hábito você quer manter? Conte para o Orbit e ele organiza os dias."
const ENGLISH = "What is one thing you want to keep up? Tell Orbit and it sets the days."

/**
 * It drives the real API with its Postgres and Hangfire, so it needs the API checkout beside `ui`, which only the factory has.
 */
const ui = resolve(new URL("..", import.meta.url).pathname)
const missing = existsSync(join(resolve(process.env.ORBIT_API ?? join(ui, "..", "api")), "src", "Orbit.Api")) ? false : "the API checkout is not next to this one"

before(() => {
  if (missing) return
  const up = spawnSync("node", ["factory/app.mjs", "up", "web"], { cwd: ui, encoding: "utf8", env: process.env })
  assert.equal(up.status, 0, `the app does not start:\n${up.stdout}\n${up.stderr}`)
}, { timeout: 600_000 })

/** The offset that puts the local clock of an Etc zone at the given hour right now. */
const zoneAt = (localHour) => {
  const offset = ((((localHour - new Date().getUTCHours() + 12) % 24) + 24) % 24) - 12
  return offset === 0 ? "Etc/GMT" : offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`
}

const post = async (path, body, token) => {
  const response = await fetch(`${api}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  assert.ok(response.ok, `${path} answered ${response.status}: ${text}`)
  return text.startsWith("{") ? JSON.parse(text) : null
}

const put = async (path, body, token) => {
  const response = await fetch(`${api}${path}`, {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  assert.ok(response.ok, `${path} answered ${response.status}: ${await response.text()}`)
}

/**
 * A person who signs up for the first time: the account row of an earlier run goes away first.
 * The web flows sign in as web0 and web1 while this file runs beside them, so these tests use only web2 and web3.
 */
async function signUp(email, language = "en") {
  sql(`DELETE FROM "Users" WHERE "Email" = '${email}'`)
  await post("/api/auth/send-code", { email })
  const { token, userId } = await post("/api/auth/verify-code", { email, code: TEST_CODE, language })
  return { token, userId }
}

/** A browser device with keys made now: the API checks their shape, and no key sits in the repository. */
function addDevice(token, name) {
  const keys = createECDH("prime256v1")
  return post("/api/notifications/subscribe", {
    endpoint: `https://fcm.googleapis.com/fcm/send/${name}`,
    p256dh: keys.generateKeys().toString("base64url"),
    auth: randomBytes(16).toString("base64url"),
  }, token)
}

const nudgeJob = (userId) =>
  sql(`SELECT id FROM hangfire.job WHERE statename = 'Scheduled' AND arguments = '["\\"${userId}\\""]' ORDER BY id DESC LIMIT 1`)
const scheduledAt = (jobId) => Number(sql(`SELECT score FROM hangfire.set WHERE key = 'schedule' AND value = '${jobId}'`))
const sentAt = (userId) => sql(`SELECT "FirstHabitNudgeSentAtUtc" FROM "Users" WHERE "Id" = '${userId}'`)
const messages = (userId) => sql(`SELECT "Title" || '|' || "Body" || '|' || "Url" FROM "Notifications" WHERE "UserId" = '${userId}' AND "Body" = '${ENGLISH}'`)
const finished = (jobId) => sql(`SELECT statename FROM hangfire.job WHERE id = ${jobId}`)

async function within(seconds, check) {
  for (let spent = 0; spent < seconds; spent += 2) {
    const value = check()
    if (value) return value
    await sleep(2000)
  }
  return check()
}

/** Moves the day-later job to now, as the clock of Hangfire would after 24 hours. */
const bringForward = (jobId) => sql(`UPDATE hangfire.set SET score = extract(epoch from now()) WHERE key = 'schedule' AND value = '${jobId}'`)

test("signup schedules the job 24 hours later", { skip: missing }, async () => {
  const { userId } = await signUp(TEST_ACCOUNTS.web3.email)
  const jobId = await within(20, () => nudgeJob(userId))
  assert.ok(jobId, "no job waits for the new account")
  const hours = (scheduledAt(jobId) - Date.now() / 1000) / 3600
  assert.ok(hours > 23.9 && hours < 24.1, `the job waits ${hours} hours`)
})

test("an account with no habit and a device gets one message in English, and a repeat gets none", { skip: missing }, async () => {
  const { token, userId } = await signUp(TEST_ACCOUNTS.web3.email)
  await addDevice(token, "first")
  sql(`UPDATE "Users" SET "TimeZone" = '${zoneAt(14)}' WHERE "Id" = '${userId}'`)
  const jobId = await within(20, () => nudgeJob(userId))
  bringForward(jobId)

  assert.ok(await within(90, () => sentAt(userId)), "the job sent nothing")
  assert.deepEqual(messages(userId).split("\n"), [`Orbit|${ENGLISH}|/`])

  // A retry of the job is the same job id in Hangfire. A second job for the same account must find the time saved.
  const again = sql(`INSERT INTO hangfire.job (statename, invocationdata, arguments, createdat) SELECT 'Scheduled', invocationdata, arguments, now() FROM hangfire.job WHERE id = ${jobId} RETURNING id`).split("\n")[0]
  sql(`INSERT INTO hangfire.set (key, value, score) VALUES ('schedule', '${again}', extract(epoch from now()))`)
  assert.equal(await within(90, () => finished(again) === "Succeeded" && "done"), "done", "the second job did not run")
  assert.deepEqual(messages(userId).split("\n"), [`Orbit|${ENGLISH}|/`])
})

test("a person who signed up in Portuguese gets the message in Portuguese", { skip: missing }, async () => {
  const { token, userId } = await signUp(TEST_ACCOUNTS.web2.proEmail, "pt-BR")
  await addDevice(token, "portuguese")
  sql(`UPDATE "Users" SET "TimeZone" = '${zoneAt(14)}' WHERE "Id" = '${userId}'`)
  bringForward(await within(20, () => nudgeJob(userId)))

  assert.ok(await within(90, () => sentAt(userId)), "the job sent nothing")
  assert.deepEqual(sql(`SELECT "Title" || '|' || "Body" || '|' || "Url" FROM "Notifications" WHERE "UserId" = '${userId}' AND "Body" = '${PORTUGUESE}'`).split("\n"), [`Orbit|${PORTUGUESE}|/`])
})

test("local time of 23:30 moves the message to 09:00 and sends nothing now", { skip: missing }, async () => {
  const { token, userId } = await signUp(TEST_ACCOUNTS.web2.email)
  await addDevice(token, "night")
  sql(`UPDATE "Users" SET "TimeZone" = '${zoneAt(23)}' WHERE "Id" = '${userId}'`)
  const jobId = await within(20, () => nudgeJob(userId))
  bringForward(jobId)

  const next = await within(90, () => sql(`SELECT id FROM hangfire.job WHERE statename = 'Scheduled' AND arguments = '["\\"${userId}\\""]' AND id <> ${jobId}`))
  assert.ok(next, "the job did not wait for the morning")
  const hours = (scheduledAt(next) - Date.now() / 1000) / 3600
  assert.ok(hours > 8.9 && hours < 10.1, `the message waits ${hours} hours, not until 09:00 local time`)
  assert.equal(sentAt(userId), "")
  assert.equal(messages(userId), "")
})

test("an account that made a habit gets nothing", { skip: missing }, async () => {
  const { token, userId } = await signUp(TEST_ACCOUNTS.web3.proEmail)
  await addDevice(token, "habit")
  await post("/api/habits", { title: "Read", frequencyUnit: "Day", frequencyQuantity: 1 }, token)
  sql(`UPDATE "Users" SET "TimeZone" = '${zoneAt(14)}' WHERE "Id" = '${userId}'`)
  const jobId = await within(20, () => nudgeJob(userId))
  bringForward(jobId)

  assert.equal(await within(90, () => finished(jobId) === "Succeeded" && "done"), "done", "the job did not run")
  assert.equal(sentAt(userId), "")
  assert.equal(messages(userId), "")
})

test("an account with no device, or with the switch off, gets nothing", { skip: missing }, async () => {
  for (const [email, prepare] of [
    [TEST_ACCOUNTS.web3.email, async () => {}],
    [TEST_ACCOUNTS.web3.proEmail, async ({ token, userId }) => {
      await put(API.profile.proactiveAi, { enabled: false }, token)
      assert.equal(sql(`SELECT "ProactiveAiEnabled" FROM "Users" WHERE "Id" = '${userId}'`), "f")
      assert.equal(sql(`SELECT "${EARLIER_USER_COLUMNS.proactiveAiEnabled}" FROM "Users" WHERE "Id" = '${userId}'`), "t", "the API writes only the new column")
    }],
  ]) {
    const person = await signUp(email)
    if (email !== TEST_ACCOUNTS.web3.email) await addDevice(person.token, "switched-off")
    await prepare(person)
    sql(`UPDATE "Users" SET "TimeZone" = '${zoneAt(14)}' WHERE "Id" = '${person.userId}'`)
    const jobId = await within(20, () => nudgeJob(person.userId))
    bringForward(jobId)

    assert.equal(await within(90, () => finished(jobId) === "Succeeded" && "done"), "done", `the job of ${email} did not run`)
    assert.equal(sentAt(person.userId), "", email)
    assert.equal(messages(person.userId), "", email)
  }
})
