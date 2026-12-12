import { createDecipheriv } from "node:crypto"

import { getDemoAccounts } from "../lib/store-demo-accounts.mjs"
import { conversationSql, historySql, httpApi, parseArgs, proactiveSql, profileSql, run, seedAccount } from "../store-demo-seed.mjs"
import { T, check, same } from "./_harness.mjs"

const TODAY = "2026-12-12"
const KEY = Buffer.alloc(32, 9)

const decrypt = (value) => {
  const bytes = Buffer.from(value.slice("enc:".length), "base64")
  const decipher = createDecipheriv("aes-256-gcm", KEY, bytes.subarray(0, 12))
  decipher.setAuthTag(bytes.subarray(bytes.length - 16))
  return Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString("utf8")
}

/** The API under capture, as a recorder: habits get ids habit-0, habit-1, ..., the latest conversation holds `turns` turns, and the proactive row exists only after GET /api/ai/proactive/current. */
const fakeRun = (turns) => {
  const calls = []
  const sql = []
  let habitCount = 0
  let proactiveRow = false
  const api = async (method, path, token, body) => {
    calls.push({ method, path, token, body })
    if (path === "/api/auth/verify-code") return { token: "tok", userId: `user-${body.email}` }
    if (path === "/api/habits") return { id: `habit-${habitCount++}` }
    if (path === "/api/ai/proactive/current") proactiveRow = true
    if (path.startsWith("/api/chat/conversations/latest")) return { turns: Array.from({ length: turns }, (_, i) => ({ turnOrder: i + 1 })) }
    return null
  }
  const psql = (text) => {
    if (text.includes(`UPDATE "ProactiveItems"`) && !proactiveRow) throw new Error("the banner UPDATE ran before GET /api/ai/proactive/current created the row")
    sql.push(text)
  }
  return { calls, sql, api, psql }
}


export const cases = async () => {
  const [en, pt] = getDemoAccounts()

  const ok = fakeRun(2)
  const userId = await seedAccount(en, { psql: ok.psql, api: ok.api, key: KEY, today: TODAY, timeZone: "America/Sao_Paulo" })
  same("store-demo-seed: the seed returns the user id of verify-code", userId, "user-demo-en@useorbit.org")
  same("store-demo-seed: the seed signs in with the code of the account and its language", ok.calls.slice(0, 2).map((c) => [c.method, c.path, c.body]), [
    ["POST", "/api/auth/send-code", { email: "demo-en@useorbit.org", language: "en" }],
    ["POST", "/api/auth/verify-code", { email: "demo-en@useorbit.org", code: "111111", language: "en" }],
  ])
  const habitCalls = ok.calls.filter((c) => c.path === "/api/habits")
  same("store-demo-seed: 12 habits go through the API with the bearer token", [habitCalls.length, habitCalls.every((c) => c.token === "tok")], [12, true])
  same("store-demo-seed: the first habit starts 32 days back and is due today", [habitCalls[0].body.startDate, habitCalls[0].body.dueDate], ["2026-11-10", TODAY])
  same("store-demo-seed: the weekly habit keeps its week frequency", habitCalls[10].body.frequencyUnit, "Week")
  const goalCalls = ok.calls.filter((c) => c.path === "/api/goals")
  same("store-demo-seed: two goals carry a deadline after today and their habit ids", goalCalls.map((c) => [c.body.deadline, c.body.habitIds]), [["2026-12-31", ["habit-4"]], ["2026-12-24", ["habit-1"]]])
  same("store-demo-seed: the seed ends by reading the conversation back", ok.calls.at(-1).path, "/api/chat/conversations/latest?pageSize=40")
  T("store-demo-seed: the first SQL deletes the old user of the email", ok.sql[0].includes(`DELETE FROM "Users" WHERE "Email" = 'demo-en@useorbit.org'`), ok.sql[0])

  let refused = ""
  try {
    await seedAccount(pt, { ...fakeRun(1), key: KEY, today: TODAY, timeZone: "America/Sao_Paulo" })
  } catch (error) {
    refused = error.message
  }
  T("store-demo-seed: a conversation read back with 1 turn fails the seed", refused.includes("at least 2 conversation turns") && refused.includes("demo-pt@useorbit.org"), refused)

  const profile = profileSql(pt, "user-1", TODAY, "America/Sao_Paulo")
  T("store-demo-seed: the pt-BR profile uses the 24 hour clock, the language and the zone", profile.includes(`"Uses24HourClockPreference" = true`) && profile.includes(`"Language" = 'pt-BR'`) && profile.includes(`"TimeZone" = 'America/Sao_Paulo'`))
  T("store-demo-seed: the en-US profile uses the 12 hour clock", profileSql(en, "user-1", TODAY, "UTC").includes(`"Uses24HourClockPreference" = false`))

  const habits = en.habits.map((habit, index) => ({ ...habit, id: `habit-${index}` }))
  const history = historySql(habits, "user-1", TODAY)
  const logs = history.match(/INSERT INTO "HabitLogs"/g).length
  const xpDays = history.match(/INSERT INTO "XpDailyTotals"/g).length
  same("store-demo-seed: 28 days of XP, the freeze day left out", xpDays, 28)
  T("store-demo-seed: the freeze day has no log and a freeze row", !history.includes(`'2026-12-07', 1`) && history.includes(`"UsedOnDate"`) && history.includes(`'2026-12-07'`))
  T("store-demo-seed: today holds exactly the 2 completed habits", (history.match(new RegExp(`'${TODAY}', 1, NOW\\(\\)`, "g")) ?? []).length === 2)
  T("store-demo-seed: the history holds more logs than days", logs > 28 * 6, String(logs))
  T("store-demo-seed: the cumulative XP ends at 260 plus 65 a day", history.includes(`'2026-12-11', 65, ${260 + 65 * 28}`))

  const proactive = proactiveSql("user-1", TODAY, en.proactive)
  T("store-demo-seed: the proactive banner clears the notifications and sets the text", proactive.includes(`DELETE FROM "Notifications"`) && proactive.includes(en.proactive.actionLabel))

  const ids = { conversationId: "conv-1", turnId: "turn-1", op1Id: "op-1", op2Id: "op-2", expiresAtUtc: "2026-12-13T00:00:00.000Z" }
  const conversation = conversationSql(en, habits, "user-1", TODAY, KEY, ids)
  const sealed = [...conversation.matchAll(/'(enc:[A-Za-z0-9+/=]+)'/g)].map((m) => decrypt(m[1]))
  T("store-demo-seed: the user turn seals the prompt of the account", sealed[0] === en.chat.userPrompt, sealed[0])
  T("store-demo-seed: the assistant turn seals its text and a response with the 2 pending operations", sealed.includes(en.chat.assistantText) && sealed.some((text) => text.startsWith("{") && JSON.parse(text).pendingOperations?.length === 2))
  T("store-demo-seed: no plain prompt reaches the SQL", !conversation.includes(en.chat.userPrompt))

  const withKey = { STORE_SEED_ENCRYPTION_KEY: KEY.toString("base64") }
  same("store-demo-seed: an IANA zone is accepted", parseArgs(["--time-zone", "America/Sao_Paulo"], withKey).options?.timeZone, "America/Sao_Paulo")
  T("store-demo-seed: the defaults read a loopback API and a 32 byte key", parseArgs([], withKey).options?.api === "http://127.0.0.1:5055" && parseArgs([], withKey).key.length === 32)
  for (const [name, args, env] of [
    ["a remote API", ["--api", "https://api.useorbit.org"], withKey],
    ["a bad date", ["--today", "12/12/2026"], withKey],
    ["an unknown time zone", ["--time-zone", "Mars/Base"], withKey],
    ["a time zone with a date", ["--today", "2026-12-12", "--time-zone", "Mars/Base"], withKey],
    ["an unknown locale", ["--locale", "fr-FR"], withKey],
    ["an unknown flag", ["--force"], withKey],
    ["a flag without value", ["--api"], withKey],
    ["no key", [], {}],
    ["a short key", [], { STORE_SEED_ENCRYPTION_KEY: "AAAA" }],
  ]) T(`store-demo-seed: ${name} is refused`, typeof parseArgs(args, env).error === "string", JSON.stringify(parseArgs(args, env)))

  // The command: the seams are the recorder above, the exit codes are the contract.
  const lines = { out: [], err: [] }
  const io = { out: (line) => lines.out.push(line), err: (line) => lines.err.push(line) }
  const both = fakeRun(2)
  const code = await run(["--today", TODAY, "--time-zone", "America/Sao_Paulo"], withKey, { psql: both.psql, api: both.api, ...io })
  same("store-demo-seed: the command exits 0 and prints the user id of each locale as JSON", [code, JSON.parse(lines.out[0])], [0, { "en-US": "user-demo-en@useorbit.org", "pt-BR": "user-demo-pt@useorbit.org" }])
  same("store-demo-seed: the command seeds both accounts", both.calls.filter((c) => c.path === "/api/auth/send-code").map((c) => c.body.email).sort(), ["demo-en@useorbit.org", "demo-pt@useorbit.org"])

  const one = fakeRun(2)
  await run(["--today", TODAY, "--locale", "pt-BR"], withKey, { psql: one.psql, api: one.api, out: () => {}, err: () => {} })
  same("store-demo-seed: --locale seeds one account", one.calls.filter((c) => c.path === "/api/auth/send-code").map((c) => c.body.email), ["demo-pt@useorbit.org"])

  const short = fakeRun(1)
  lines.err.length = 0
  same("store-demo-seed: a read back with 1 turn exits 1", await run(["--today", TODAY], withKey, { psql: short.psql, api: short.api, ...io }), 1)
  T("store-demo-seed: the failure names the account on stderr", lines.err.some((line) => line.includes("at least 2 conversation turns") && line.includes("demo-en@useorbit.org")), lines.err.join("\n"))

  lines.err.length = 0
  same("store-demo-seed: a remote API exits 2 before any call", await run(["--api", "https://api.useorbit.org"], withKey, { psql: both.psql, api: both.api, ...io }), 2)
  const helped = []
  same("store-demo-seed: --help exits 0 with the usage", [await run(["--help"], {}, { out: (line) => helped.push(line) }), /usage: store-demo-seed\.mjs/.test(helped[0])], [0, true])

  const sent = []
  const reply = (status, body) => async (url, init) => (sent.push({ url, init }), { ok: status < 300, status, text: async () => body })
  same("store-demo-seed: the HTTP seam sends the bearer token and the JSON body, and parses the reply", await httpApi("http://127.0.0.1:5055", reply(200, '{"id":"h1"}'))("POST", "/api/habits", "tok", { title: "x" }), { id: "h1" })
  same("store-demo-seed: the HTTP seam request", [sent[0].url, sent[0].init.method, sent[0].init.headers, sent[0].init.body], ["http://127.0.0.1:5055/api/habits", "POST", { Authorization: "Bearer tok", "Content-Type": "application/json" }, '{"title":"x"}'])
  same("store-demo-seed: the HTTP seam reads an empty reply as null", await httpApi("http://127.0.0.1:5055", reply(204, ""))("GET", "/x", null), null)
  let failure = ""
  try {
    await httpApi("http://127.0.0.1:5055", reply(500, "boom"))("GET", "/x", null)
  } catch (error) {
    failure = error.message
  }
  same("store-demo-seed: the HTTP seam throws the status and the body", failure, "GET /x failed (500): boom")

  check("store-demo-seed.mjs", "prints usage on --help", ["--help"], { status: 0, stdout: /usage: store-demo-seed\.mjs/ })
  check("store-demo-seed.mjs", "refuses a remote API with exit 2", ["--api", "https://api.useorbit.org"], { status: 2, stderr: /loopback/ })
}
