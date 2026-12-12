#!/usr/bin/env node

import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { addDays, buildChat, encryptField, getDemoAccounts, habitDates, sqlLit } from "./lib/store-demo-accounts.mjs"

const STORE_DB = "orbit_store_capture"

const USAGE = `usage: store-demo-seed.mjs [--api <url>] [--today <YYYY-MM-DD>] [--time-zone <zone>] [--locale <locale>]

  Seeds the two disposable demo accounts of the store images (en-US and pt-BR) into the isolated
  ${STORE_DB} database. Habits and goals go through the real API. The history (logs, XP, a streak
  freeze), the profile counters, the proactive banner and the conversation are written with psql
  into the docker container orbit-postgres, then the conversation is read back from the API
  (at least two turns). It prints one JSON line: {"today": ..., "userIds": {<locale>: <id>}}.

  --api <url>        loopback URL of the API under capture (defaults to http://127.0.0.1:5055)
  --today <date>     seed date (defaults to today in the time zone)
  --time-zone <z>    IANA zone of the accounts (defaults to the zone of this Mac)
  --locale <loc>     seed one account: en-US or pt-BR (defaults to both)
  --help, -h         print this usage and exit 0

  The environment variable STORE_SEED_ENCRYPTION_KEY holds the base64 Encryption__Key that the API
  under capture runs with. The key stays out of the arguments.

exit codes: 0 every account seeded and read back, 1 seed failed, 2 usage error`

/** The profile of a demo user: onboarding done, a Pro trial, a 24 day streak, level 6, a signup 34 days ago. */
export const profileSql = (account, userId, today, timeZone) => `
  UPDATE "Users"
  SET "Name" = ${sqlLit(account.name)},
      "Language" = ${sqlLit(account.apiLang)},
      "TimeZone" = ${sqlLit(timeZone)},
      "ThemePreference" = 'dark',
      "Uses24HourClockPreference" = ${account.apiLang === "pt-BR" ? "true" : "false"},
      "HasCompletedOnboarding" = true,
      "HasCompletedOnboardingChecklist" = true,
      "HasCompletedTour" = true,
      "HasCreatedFirstHabit" = true,
      "HasLoggedFirstHabit" = true,
      "HasTriedAstra" = true,
      "HasSeenImportPrompt" = true,
      "HasImportedCalendar" = true,
      "MarketingEmailConsent" = false,
      "MarketingConsentUpdatedAtUtc" = NOW() - INTERVAL '30 days',
      "MascotMotionEnabled" = true,
      "ProactiveAstraEnabled" = true,
      "AiSummaryEnabled" = false,
      "Plan" = 1,
      "TrialEndsAt" = NOW() + INTERVAL '7 days',
      "CurrentStreak" = 24,
      "LongestStreak" = 28,
      "LastActiveDate" = ${sqlLit(today)},
      "StreakFreezesAccumulated" = 2,
      "LastFreezeAwardStreak" = 21,
      "Level" = 6,
      "TotalXp" = 2140,
      "CreatedAtUtc" = NOW() - INTERVAL '34 days',
      "SignupCompletedAtUtc" = NOW() - INTERVAL '34 days',
      "SignupWelcomeCompletedAtUtc" = NOW() - INTERVAL '34 days',
      "SignupAnalyticsCompletedAtUtc" = NOW() - INTERVAL '34 days',
      "SignupReferralCompletedAtUtc" = NOW() - INTERVAL '34 days'
  WHERE "Id" = ${sqlLit(userId)};
`

const logInsert = (habitId, date, createdAt) =>
  `INSERT INTO "HabitLogs" ("Id", "HabitId", "Date", "Value", "CreatedAtUtc", "UpdatedAtUtc", "IsDeleted", "IsSlip", "CompletionOrdinal", "LoggedOnLocalDate") VALUES ('${randomUUID()}', '${habitId}', '${date}', 1, ${createdAt}, ${createdAt}, false, false, 0, '${date}');\n`

/**
 * One streak freeze 5 days ago, 29 days of logs and XP before today with a few gaps, and the logs of today.
 * `habits` are the created habits with their ids.
 */
export const historySql = (habits, userId, today) => {
  const freezeDate = addDays(today, -5)
  let sql = `INSERT INTO "StreakFreezes" ("Id", "UserId", "UsedOnDate", "CreatedAtUtc", "Origin") VALUES ('${randomUUID()}', ${sqlLit(userId)}, ${sqlLit(freezeDate)}, NOW() - INTERVAL '5 days', 'manual');\n`
  let cumulativeXp = 260
  for (let delta = -29; delta <= -1; delta++) {
    const date = addDays(today, delta)
    if (date === freezeDate) continue
    habits.forEach((habit, index) => {
      if (!habit.historyHabit && !(habit.recentStartOffset && delta >= habit.recentStartOffset)) return
      if ((delta === -9 || delta === -16 || delta === -23) && index >= 4) return
      if ((delta === -12 || delta === -20) && index === 5) return
      sql += logInsert(habit.id, date, `'${date}T15:00:00Z'`)
    })
    cumulativeXp += 65
    sql += `INSERT INTO "XpDailyTotals" ("Id", "UserId", "Date", "DailyXp", "CumulativeXp") VALUES ('${randomUUID()}', ${sqlLit(userId)}, '${date}', 65, ${cumulativeXp}) ON CONFLICT DO NOTHING;\n`
  }
  for (const habit of habits) if (habit.completedToday) sql += logInsert(habit.id, today, "NOW() - INTERVAL '1 hour'")
  return sql
}

/** The banner text of the day, written over the row that GET /api/ai/proactive/current created. */
export const proactiveSql = (userId, today, proactive) => `
  DELETE FROM "Notifications" WHERE "UserId" = ${sqlLit(userId)};
  UPDATE "ProactiveItems"
  SET "Text" = ${sqlLit(proactive.text)},
      "ActionLabel" = ${sqlLit(proactive.actionLabel)},
      "ActionPrompt" = ${sqlLit(proactive.actionPrompt)},
      "OpenedAtUtc" = NULL,
      "EndedAtUtc" = NULL
  WHERE "UserId" = ${sqlLit(userId)} AND "LocalDate" = ${sqlLit(today)};
`

/** The user turn and the assistant turn of the conversation, with the sealed columns of the API. */
export const conversationSql = (account, habits, userId, today, key, ids) => {
  const { response, outcomes } = buildChat(account, habits, today, ids, ids.expiresAtUtc)
  const seal = (text) => sqlLit(encryptField(key, text))
  const columns = `("Id", "UserId", "TurnId", "Role", "CreatedAtUtc", "Model", "Content", "ToolCallsJson", "ResponseJson", "ConversationId", "TurnOrder", "ToolResultsJson", "PreviewOutcomesJson")`
  const common = `${sqlLit(userId)}, '${ids.turnId}'`
  return `
  INSERT INTO "ConversationTurns" ${columns} VALUES
    ('${randomUUID()}', ${common}, 'user', NOW() - INTERVAL '4 minutes', NULL, ${seal(account.chat.userPrompt)}, ${seal("[]")}, NULL, '${ids.conversationId}', 1, ${seal("[]")}, ${seal("[]")}),
    ('${randomUUID()}', ${common}, 'assistant', NOW() - INTERVAL '4 minutes', 'gpt-6-luna', ${seal(account.chat.assistantText)}, ${seal("[]")}, ${seal(JSON.stringify(response))}, '${ids.conversationId}', 2, ${seal("[]")}, ${seal(JSON.stringify(outcomes))});
`
}

/**
 * Seeds one account. `psql(sql)` and `api(method, path, token, body)` are the two seams: the real ones talk to the
 * docker container and to the API under capture. Returns the user id after the conversation reads back with 2 turns or more.
 */
export const seedAccount = async (account, { psql, api, key, today, timeZone }) => {
  psql(`DELETE FROM "Users" WHERE "Email" = ${sqlLit(account.email)};`)
  await api("POST", "/api/auth/send-code", null, { email: account.email, language: account.apiLang })
  const { token, userId } = await api("POST", "/api/auth/verify-code", null, { email: account.email, code: account.code, language: account.apiLang })
  psql(profileSql(account, userId, today, timeZone))

  const habits = []
  for (const habit of account.habits) {
    const { startDate, dueDate } = habitDates(habit, today)
    const created = await api("POST", "/api/habits", token, {
      title: habit.title,
      description: habit.description ?? null,
      frequencyUnit: habit.frequencyUnit ?? "Day",
      frequencyQuantity: 1,
      emoji: habit.emoji,
      dueTime: habit.dueTime,
      reminderEnabled: true,
      reminderTimes: [15],
      checklistItems: habit.checklistItems ?? null,
      startDate,
      dueDate,
    })
    habits.push({ ...habit, id: created.id })
  }
  psql(historySql(habits, userId, today))

  for (const goal of account.goals) {
    await api("POST", "/api/goals", token, {
      title: goal.title,
      description: goal.description,
      targetValue: goal.targetValue,
      unit: goal.unit,
      deadline: addDays(today, goal.deadlineDays),
      habitIds: goal.habitIndices.map((index) => habits[index].id),
    })
  }

  await api("GET", "/api/ai/proactive/current", token)
  psql(proactiveSql(userId, today, account.proactive))

  const ids = { conversationId: randomUUID(), turnId: randomUUID(), op1Id: randomUUID(), op2Id: randomUUID(), expiresAtUtc: new Date(Date.now() + 24 * 3600 * 1000).toISOString() }
  psql(conversationSql(account, habits, userId, today, key, ids))

  const latest = await api("GET", "/api/chat/conversations/latest?pageSize=40", token)
  if (!latest || !Array.isArray(latest.turns) || latest.turns.length < 2) throw new Error(`expected at least 2 conversation turns for ${account.email}, got ${JSON.stringify(latest)}`)
  return userId
}

const dockerPsql = (sql) =>
  execFileSync("docker", ["exec", "-i", "orbit-postgres", "psql", "-U", "postgres", "-d", STORE_DB, "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] })

const httpApi = (base) => async (method, path, token, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`${method} ${path} failed (${response.status}): ${text}`)
  return text ? JSON.parse(text) : null
}

const usageError = (message) => {
  console.error(`store-demo-seed: ${message}\n\n${USAGE}`)
  return 2
}

/** Reads the arguments. The API must be a loopback URL, so a run can never seed a real backend. */
export const parseArgs = (argv, env = {}) => {
  const options = { api: "http://127.0.0.1:5055", today: null, timeZone: null, locale: null }
  const flags = { "--api": "api", "--today": "today", "--time-zone": "timeZone", "--locale": "locale" }
  for (let i = 0; i < argv.length; i++) {
    const key = flags[argv[i]]
    if (!key) return { error: `unknown argument ${argv[i]}` }
    if (argv[i + 1] === undefined) return { error: `${argv[i]} needs a value` }
    options[key] = argv[++i]
  }
  let host
  try {
    host = new URL(options.api).hostname
  } catch {
    return { error: `--api is not a URL: ${options.api}` }
  }
  if (host !== "127.0.0.1" && host !== "localhost") return { error: `--api must be a loopback URL, got ${options.api}` }
  if (options.today !== null && !/^\d{4}-\d{2}-\d{2}$/.test(options.today)) return { error: `--today must be YYYY-MM-DD, got ${options.today}` }
  if (options.locale !== null && !getDemoAccounts().some((a) => a.locale === options.locale)) return { error: `--locale must be en-US or pt-BR, got ${options.locale}` }
  const key = Buffer.from(env.STORE_SEED_ENCRYPTION_KEY ?? "", "base64")
  if (key.length !== 32) return { error: "STORE_SEED_ENCRYPTION_KEY must hold a base64 key of 32 bytes" }
  return { options, key }
}

const main = async () => {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) {
    console.log(USAGE)
    return 0
  }
  const parsed = parseArgs(args, process.env)
  if (parsed.error) return usageError(parsed.error)
  const { options, key } = parsed
  const timeZone = options.timeZone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Sao_Paulo")
  const today = options.today ?? new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date())
  const userIds = {}
  try {
    for (const account of getDemoAccounts()) {
      if (options.locale && account.locale !== options.locale) continue
      userIds[account.locale] = await seedAccount(account, { psql: dockerPsql, api: httpApi(options.api), key, today, timeZone })
    }
  } catch (error) {
    console.error(`store-demo-seed: ${error.message}`)
    return 1
  }
  console.log(JSON.stringify({ today, userIds }))
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(await main())
