import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { TEST_ACCOUNTS, TEST_CODE, context, forgetSignIns, psql } from "./app.mjs"

/**
 * Ticket 3038: the phone seed scripts in `.maestro/flows/parts/` run before the app signs in, when a new account has no
 * time zone yet. They must put daily habits, sub-habits and other-weekday habits on the local calendar day of the phone
 * rather than on the UTC calendar day when local time and UTC sit on different dates (such as after 21:00 in Brazil).
 */
const here = dirname(fileURLToPath(import.meta.url))
const ui = join(here, "..")
const parts = join(ui, ".maestro", "flows", "parts")
const target = context()
const api = `http://localhost:${target.ports.api}`
const missing = !existsSync(join(target.api, "src", "Orbit.Api")) ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error ? "dotnet is not installed, so the API cannot start" : false

before(() => {
  if (missing) return
  const up = spawnSync("node", [join(here, "app.mjs"), "up", "web"], { cwd: ui, encoding: "utf8", env: process.env })
  assert.equal(up.status, 0, `the app does not start:\n${up.stdout}\n${up.stderr}`)
}, { timeout: 600_000 })

/**
 * Picks an IANA Etc/GMT zone whose local calendar date differs from the current UTC calendar date at every hour of the day,
 * with at least one full hour before and after both midnights. From 00:00 to 10:59 UTC the local clock is 22:xx on the
 * evening before UTC (the late-evening case in Brazil); from 11:00 to 23:59 UTC the local clock is 01:xx or 02:xx on the
 * day after UTC.
 */
const zoneOffUtcDay = (now = new Date()) => {
  const utcHour = now.getUTCHours()
  return utcHour < 11 ? `Etc/GMT+${Math.min(12, utcHour + 2)}` : `Etc/GMT-${Math.min(14, 26 - utcHour)}`
}

const dayInZone = (zone, daysAhead = 0, now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(now.getTime() + daysAhead * 86_400_000))

const RUNNER = `
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import vm from "node:vm"

const request = (method) => (url, options = {}) => {
  const headerArgs = Object.entries(options.headers ?? {}).flatMap(([name, value]) => ["-H", name + ": " + value])
  const bodyArgs = options.body === undefined ? [] : ["--data-raw", String(options.body)]
  const out = spawnSync("curl", ["-sS", "-X", method, "-w", "\\n%{http_code}", ...headerArgs, ...bodyArgs, url], { encoding: "utf8" })
  if (out.status !== 0) throw new Error(out.stderr || "curl failed")
  const cut = out.stdout.lastIndexOf("\\n")
  return { status: Number(out.stdout.slice(cut + 1)), body: out.stdout.slice(0, cut) }
}
globalThis.http = { get: request("GET"), post: request("POST"), put: request("PUT") }
globalThis.json = (text) => JSON.parse(text)
Object.assign(globalThis, JSON.parse(process.env.SEED_VARS))
vm.runInThisContext(readFileSync(process.env.SEED_SCRIPT, "utf8"), { filename: process.env.SEED_SCRIPT })
`

/** Deletes the account so it starts with no saved time zone, then runs the real Maestro seed script in `zone`. */
function runSeed(scriptName, zone, vars) {
  forgetSignIns(target.ports)
  psql(`DELETE FROM "Users" WHERE "Email" = '${vars.EMAIL}'`, target.ports.database)
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", RUNNER],
    {
      cwd: ui,
      encoding: "utf8",
      env: {
        ...process.env,
        TZ: zone,
        SEED_SCRIPT: join(parts, scriptName),
        SEED_VARS: JSON.stringify({ API: api, CODE: TEST_CODE, ...vars }),
      },
    },
  )
  assert.equal(result.status, 0, `${scriptName} failed in ${zone}:\n${result.stdout}\n${result.stderr}`)
}

async function signInAndRead(email, dates) {
  forgetSignIns(target.ports)
  const call = async (method, path, body, token) => {
    const response = await fetch(`${api}/api/${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    })
    const text = await response.text()
    assert.ok(response.ok, `${method} ${path} answered ${response.status}: ${text}`)
    return text ? JSON.parse(text) : null
  }
  await call("POST", "auth/send-code", { email, language: "en" })
  const { token } = await call("POST", "auth/verify-code", { email, code: TEST_CODE, language: "en" })
  const profile = await call("GET", "profile", undefined, token)
  const byDate = {}
  for (const date of dates) {
    const page = await call("GET", `habits?dateFrom=${date}&dateTo=${date}&includeOverdue=false`, undefined, token)
    byDate[date] = page.items
  }
  return { profile, byDate }
}

test("seed-habits.js sets the local time zone and puts daily habits on local Today when UTC is on another date", { skip: missing }, async () => {
  const now = new Date()
  const zone = zoneOffUtcDay(now)
  const localToday = dayInZone(zone, 0, now)
  const utcToday = dayInZone("UTC", 0, now)
  assert.notEqual(localToday, utcToday)

  runSeed("seed-habits.js", zone, { EMAIL: TEST_ACCOUNTS.android.email, COUNT: "2" })

  const { profile, byDate } = await signInAndRead(TEST_ACCOUNTS.android.email, [localToday])
  assert.equal(profile.timeZone, zone)
  assert.deepEqual(
    byDate[localToday].map((item) => ({ title: item.title, dueDate: item.dueDate })),
    [
      { title: "Habit 1", dueDate: localToday },
      { title: "Habit 2", dueDate: localToday },
    ],
  )
})

test("seed-habits.js with OTHER_DAY keeps local Today empty and schedules on local tomorrow's weekdays", { skip: missing }, async () => {
  const now = new Date()
  const zone = zoneOffUtcDay(now)
  const localToday = dayInZone(zone, 0, now)
  const localTomorrow = dayInZone(zone, 1, now)
  const localThreeDays = dayInZone(zone, 3, now)
  const utcToday = dayInZone("UTC", 0, now)
  assert.notEqual(localToday, utcToday)

  runSeed("seed-habits.js", zone, { EMAIL: TEST_ACCOUNTS.android.proEmail, COUNT: "1", OTHER_DAY: "2", LANGUAGE: "pt-BR" })

  const { profile, byDate } = await signInAndRead(TEST_ACCOUNTS.android.proEmail, [localToday, localTomorrow, localThreeDays])
  assert.equal(profile.timeZone, zone)
  assert.equal(profile.language, "pt-BR")
  assert.deepEqual(byDate[localToday], [])
  assert.deepEqual(byDate[localTomorrow].map((item) => item.title), ["Habit 1"])
  assert.deepEqual(byDate[localThreeDays].map((item) => item.title), ["Habit 1"])
})

test("seed-parent-habit.js puts the parent habit, sub-habit and plain habit on local Today when UTC is on another date", { skip: missing }, async () => {
  const now = new Date()
  const zone = zoneOffUtcDay(now)
  const localToday = dayInZone(zone, 0, now)
  const utcToday = dayInZone("UTC", 0, now)
  assert.notEqual(localToday, utcToday)

  runSeed("seed-parent-habit.js", zone, {
    EMAIL: TEST_ACCOUNTS.android.email,
    PARENT: "Beber 2 litros de agua",
    CHILD: "Manha",
    PLAIN: "Beber 2 litros de cha",
  })

  const { byDate } = await signInAndRead(TEST_ACCOUNTS.android.email, [localToday, utcToday])
  assert.deepEqual(
    byDate[localToday].map((item) => ({
      title: item.title,
      dueDate: item.dueDate,
      children: (item.children ?? []).map((child) => ({ title: child.title, dueDate: child.dueDate })),
    })),
    [
      { title: "Beber 2 litros de agua", dueDate: localToday, children: [{ title: "Manha", dueDate: localToday }] },
      { title: "Beber 2 litros de cha", dueDate: localToday, children: [] },
    ],
  )
  const parentOnUtcDay = byDate[utcToday].find((item) => item.title === "Beber 2 litros de agua")
  assert.deepEqual(parentOnUtcDay?.children ?? [], [])
})
