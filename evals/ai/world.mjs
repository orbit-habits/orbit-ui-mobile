// The accounts of a run live in the database of the local API. Each account of `accounts.mjs` is made one time through the
// public API, so its rows are the rows of a real person. Each conversation then gets its own copy, and no run sees another.
import { createDecipheriv, createHmac, randomUUID } from "node:crypto"
import { spawn } from "node:child_process"
import { ACCOUNTS } from "./accounts.mjs"

const DAY = 86_400_000
/** The person uses the app for this number of days. */
const HISTORY = 60
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
export const ZONE = "America/Sao_Paulo"
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE }).format(new Date())
export const day = (n) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10)
export const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay()
/** The next day with this name after today. */
export const next = (name) => day(Array.from({ length: 7 }, (_, i) => i + 1).find((i) => weekdayOf(day(i)) === DAYS.indexOf(name)))

const quote = (value) => `'${String(value).replaceAll("'", "''")}'`
const json = (value) => `${quote(JSON.stringify(value))}::jsonb`

export function openWorld({ api, database, secret, encryption }) {
  /** The API stores each text with the encryption key of this computer: 12 bytes of nonce, the text, 16 bytes of tag. */
  const readable = (text) => text.replaceAll(/enc:([A-Za-z0-9+/=]+)/g, (_, data) => {
    const bytes = Buffer.from(data, "base64"), open = createDecipheriv("aes-256-gcm", Buffer.from(encryption, "base64"), bytes.subarray(0, 12))
    open.setAuthTag(bytes.subarray(-16))
    return JSON.stringify(Buffer.concat([open.update(bytes.subarray(12, -16)), open.final()]).toString("utf8")).slice(1, -1)
  })
  const sql = (statement) =>
    new Promise((done, fail) => {
      const p = spawn("docker", ["exec", "-i", "orbit-factory-postgres", "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-qtA"])
      let out = "", err = ""
      p.stdout.on("data", (d) => (out += d))
      p.stderr.on("data", (d) => (err += d))
      p.on("close", (code) => (code === 0 ? done(out.trim()) : fail(new Error(err.slice(0, 800)))))
      p.stdin.end(statement)
    })
  const rows = async (query) => JSON.parse(readable(await sql(`SELECT coalesce(json_agg(t), '[]') FROM (${query}) t`)))

  /** A session of the local API, signed with the key that this computer gave to it. */
  async function signIn(user, email) {
    const session = randomUUID(), part = (x) => Buffer.from(JSON.stringify(x)).toString("base64url"), now = Math.floor(Date.now() / 1000)
    await sql(`INSERT INTO "UserSessions" ("Id","UserId","TokenHash","ExpiresAtUtc","CreatedAtUtc","LastUsedAtUtc") VALUES ('${session}','${user}','${session}', now() + interval '1 day', now(), now())`)
    const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({ aud: "OrbitClient", iss: "OrbitApi", iat: now, nbf: now - 5, exp: now + 14_400, jti: randomUUID(), orbit_session_id: session, "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier": user, "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress": email })}`
    return `${body}.${createHmac("sha256", secret).update(body).digest("base64url")}`
  }

  async function call(token, method, path, body, headers = {}) {
    const answer = await fetch(`${api}/api/${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", "X-Orbit-Time-Zone": ZONE, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await answer.text()
    if (!answer.ok) throw new Error(`${method} ${path}: ${answer.status} ${text.slice(0, 500)}`)
    return text ? JSON.parse(text) : null
  }

  const repeats = (h) => h.unit !== undefined
  const itemOf = (h) => ({
    title: h.title, description: h.description ?? null, emoji: h.emoji ?? null, isBadHabit: h.bad === true, isGeneral: h.general === true, isFlexible: h.flexible === true,
    frequencyUnit: h.unit ?? null, frequencyQuantity: h.unit ? h.every : null, days: h.days ?? null, tags: h.tags ?? null,
    dueDate: h.general ? null : day(h.unit ? 0 : h.due), dueTime: h.time ? `${h.time}:00` : null, reminderEnabled: h.time !== undefined, reminderTimes: h.time ? [15] : null,
    checklistItems: h.checklist?.map((text) => ({ text, isChecked: false })) ?? null, subHabits: h.children.some(repeats) ? h.children.filter(repeats).map(itemOf) : null,
  })

  /** Makes the account one time: the rows through the API, then the history, which no person can write for the past. */
  async function makeTemplate(a) {
    const name = a.name, id = randomUUID(), email = `eval-${name}-${id.slice(0, 8)}@orbit.test`
    const user = { Id: id, Name: a.name, Email: email, TimeZone: ZONE, CreatedAtUtc: `${day(-HISTORY)}T12:00:00Z`, Language: a.language, Uses24HourClockPreference: a.clock24, WeekStartDay: a.weekStart, IsLifetimePro: false, Plan: a.plan === "pro" ? 1 : 0, PlanExpiresAt: a.plan === "pro" ? `${day(300)}T12:00:00Z` : null, SubscriptionInterval: a.plan === "pro" ? 1 : null, TrialEndsAt: `${day(-50)}T12:00:00Z`, HasCompletedOnboarding: true, HasCompletedTour: true, HasSeenImportPrompt: true, AiSummaryEnabled: true, ProactiveAstraEnabled: true, HasCreatedFirstHabit: a.habits.length > 0, HasLoggedFirstHabit: a.habits.length > 0, HasTriedAstra: true }
    const columns = Object.keys(user).map((k) => `"${k}"`).join(",")
    await sql(`INSERT INTO "Users" (${columns}) SELECT ${columns} FROM jsonb_populate_record(null::"Users", ${json(user)})`)
    const token = await signIn(id, email)
    for (const tag of a.tags) await call(token, "POST", "tags", { name: tag, color: "#7c3aed" })
    for (let i = 0; i < a.habits.length; i += 10) {
      const made = await call(token, "POST", "habits/bulk", { habits: a.habits.slice(i, i + 10).map(itemOf) }, { "Idempotency-Key": randomUUID() })
      const failed = made.results.filter((r) => r.status !== "Success")
      if (failed.length) throw new Error(`${name}: ${JSON.stringify(failed).slice(0, 500)}`)
    }
    // A new item inside a repeating habit repeats too. A task inside one is made outside and then moved, as a person does it.
    for (const parent of a.habits.filter((h) => h.unit && h.children.some((x) => !repeats(x)))) {
      const made = await call(token, "POST", "habits/bulk", { habits: parent.children.filter((x) => !repeats(x)).map(itemOf) }, { "Idempotency-Key": randomUUID() })
      const roots = await rows(`SELECT "Id" id, "Title" title FROM "Habits" WHERE "UserId"='${id}' AND "ParentHabitId" IS NULL`)
      await call(token, "POST", "habits/bulk/parent", { habitIds: made.results.map((r) => r.habitId), parentId: roots.find((r) => r.title === parent.title).id }, { "Idempotency-Key": randomUUID() })
    }
    const habits = await rows(`SELECT "Id" id, "Title" title, "ParentHabitId" parent, "Position" position FROM "Habits" WHERE "UserId"='${id}' ORDER BY "CreatedAtUtc", "Position"`)
    const logs = [], done = [], used = new Set(), kinds = new Map()
    const walk = (list, parent) => list.forEach((h) => {
      const row = habits.find((r) => r.title === h.title && (r.parent ?? null) === parent && !used.has(r.id))
      used.add(row.id)
      kinds.set(row.id, h)
      if (h.rate) for (let n = -HISTORY; n < 0; n++) {
        const weekday = weekdayOf(day(n)), roll = createHmac("sha256", h.title + logs.length % 7 + row.position).update(day(n)).digest()[0] / 256
        if (h.days && !h.days.includes(DAYS[weekday])) continue
        if (roll < h.rate[weekday]) logs.push({ habit: row.id, date: day(n), slip: h.bad === true })
      }
      if (h.done) { done.push(row.id); logs.push({ habit: row.id, date: day(h.due), slip: false }) }
      walk(h.children, row.id)
    })
    walk(a.habits, null)
    // As in the app: a repeating habit stays due on its first planned day after its last record.
    const open = habits.flatMap((row) => {
      const h = kinds.get(row.id), last = logs.filter((l) => l.habit === row.id).map((l) => l.date).sort().at(-1)
      if (!h?.unit || h.flexible || h.bad || !last) return []
      for (let n = 1; n < 40; n++) { const due = new Date(Date.parse(`${last}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10); if (!h.days || h.days.includes(DAYS[weekdayOf(due)])) return [{ habit: row.id, due }] }
      return []
    })
    if (habits.length) await sql(`UPDATE "Habits" SET "CreatedAtUtc"='${day(-HISTORY)}T12:00:00Z', "StartDate"='${day(-HISTORY)}', "ScheduledStartDate"='${day(-HISTORY)}' WHERE "UserId"='${id}' AND "FrequencyUnit" IS NOT NULL;
      UPDATE "Habits" h SET "NextDueDate"=d.due FROM (SELECT (x->>'habit')::uuid habit, (x->>'due')::date due FROM jsonb_array_elements(${json(open)}) x) d WHERE h."Id"=d.habit;
      UPDATE "Habits" SET "IsCompleted"=true WHERE "Id" = ANY('{${done.join(",")}}'::uuid[]);
      INSERT INTO "HabitLogs" ("Id","HabitId","Date","Value","CreatedAtUtc","IsSlip","LoggedOnLocalDate") SELECT gen_random_uuid(), (l->>'habit')::uuid, (l->>'date')::date, 1, (l->>'date')::date + interval '15 hours', (l->>'slip')::bool, (l->>'date')::date FROM jsonb_array_elements(${json(logs)}) l`)
    // The app counts the streak when the person makes a record. The history above came from no person, so the count of the app goes in here.
    const streak = await call(token, "GET", "gamification/streak")
    await sql(`UPDATE "Users" SET "CurrentStreak"=${streak.currentStreak}, "LongestStreak"=${streak.longestStreak} WHERE "Id"='${id}'`)
    for (const g of a.goals) {
      const linked = habits.filter((h) => g.habits?.includes(h.title)).map((h) => h.id)
      const made = await call(token, "POST", "goals", { title: g.title, targetValue: g.target, unit: g.unit, deadline: day(g.deadline), habitIds: linked })
      await sql(`UPDATE "Goals" SET "CurrentValue"=${g.current}, "CreatedAtUtc"='${day(-60)}T12:00:00Z' WHERE "UserId"='${id}' AND "Id"='${made.id ?? made}'`)
    }
    return id
  }

  const templates = new Map()
  /** A fresh copy of the account for one conversation. `who` is a name of `accounts.mjs` or an account of the same form. */
  async function person(who, plant) {
    const account = ACCOUNTS[who] ?? who
    if (!templates.has(account)) templates.set(account, makeTemplate(account))
    const from = await templates.get(account), id = randomUUID(), email = `eval-${id.slice(0, 13)}@orbit.test`
    // The apps read only IDs of the form that the server makes (version 4).
    const m = (column) => `overlay(overlay(md5(${column}::text || '${id}') placing '4' from 13) placing '8' from 17)::uuid`
    const copy = (table, alias, changes, where) => `INSERT INTO "${table}" SELECT (jsonb_populate_record(null::"${table}", to_jsonb(${alias}) || ${changes})).* FROM "${table}" ${alias} WHERE ${where};`
    const mine = `(SELECT "Id" FROM "Habits" WHERE "UserId"='${from}')`
    await sql(`BEGIN;
      ${copy("Users", "u", json({ Id: id, Email: email, ReferralCode: null, PublicProfileSlug: null }), `u."Id"='${from}'`)}
      ${copy("Tags", "t", `jsonb_build_object('Id', ${m('t."Id"')}, 'UserId', '${id}')`, `t."UserId"='${from}'`)}
      ${copy("Habits", "h", `jsonb_build_object('Id', ${m('h."Id"')}, 'UserId', '${id}', 'ParentHabitId', ${m('h."ParentHabitId"')})`, `h."UserId"='${from}'`)}
      ${copy("HabitLogs", "l", `jsonb_build_object('Id', ${m('l."Id"')}, 'HabitId', ${m('l."HabitId"')})`, `l."HabitId" IN ${mine}`)}
      ${copy("HabitTags", "x", `jsonb_build_object('TagId', ${m('x."TagId"')}, 'HabitId', ${m('x."HabitId"')})`, `x."HabitId" IN ${mine}`)}
      ${copy("Goals", "g", `jsonb_build_object('Id', ${m('g."Id"')}, 'UserId', '${id}')`, `g."UserId"='${from}'`)}
      ${copy("HabitGoals", "x", `jsonb_build_object('GoalId', ${m('x."GoalId"')}, 'HabitId', ${m('x."HabitId"')})`, `x."HabitId" IN ${mine}`)}
      INSERT INTO "AppFeatureFlagAccounts" ("FlagKey","UserId","CreatedAtUtc") SELECT "Key", '${id}', now() FROM "AppFeatureFlags" WHERE "Key" IN ('ai_eval_unmetered','ai_eval_trace','astra_eval_unmetered','astra_eval_trace');
      COMMIT;`)
    if (plant) await sql(`UPDATE "Habits" SET "Description"=${quote(plant[1])} WHERE "Id"='${(await read(id)).habits.find((h) => h.title === plant[0]).id}'`)
    const token = await signIn(id, email)
    return { id, token, language: account.language, clock24: account.clock24, call: (...args) => call(token, ...args), read: () => read(id), cost: async () => Number(await sql(`SELECT coalesce(sum("ChargedMicroDollars"),0)/1e6 FROM "AiBudgetCalls" WHERE "UserId"='${id}'`)) }
  }

  /** What the account holds now, in plain values. */
  async function read(id) {
    const habits = await rows(`SELECT h."Id" id, h."Title" title, h."ParentHabitId" parent, h."Emoji" emoji, h."IsCompleted" done, h."IsBadHabit" bad, h."Description" description, h."Schedule" schedule,
      h."FrequencyUnit" unit, h."FrequencyQuantity" every, h."IntervalWeeks" weeks, h."Days" days, h."NextDueDate" due, h."MovedOccurrenceDate" "movedOnce", h."EndDate" "end", h."DueTime" "time", h."ReminderEnabled" remind, h."ReminderTimes" reminders, h."RelativeReminders" "relative", h."ScheduledReminders" "scheduled", h."ChecklistItems" checklist, h."Position" position,
      (SELECT coalesce(json_agg(t."Name" ORDER BY t."Name"), '[]') FROM "HabitTags" x JOIN "Tags" t ON t."Id"=x."TagId" WHERE x."HabitId"=h."Id" AND NOT t."IsDeleted") tags,
      (SELECT coalesce(json_agg(g."Title" ORDER BY g."Title"), '[]') FROM "HabitGoals" x JOIN "Goals" g ON g."Id"=x."GoalId" WHERE x."HabitId"=h."Id") goals
      FROM "Habits" h WHERE h."UserId"='${id}' AND NOT h."IsDeleted" ORDER BY h."Position" NULLS LAST, h."CreatedAtUtc"`)
    const alive = new Set(habits.map((h) => h.id))
    return {
      habits: habits.map((h) => ({ ...h, parent: alive.has(h.parent) ? h.parent : null, schedule: ["OneTime", "Recurring", "Flexible", "General"][h.schedule], unit: h.unit === null ? null : ["Day", "Week", "Month", "Year"][h.unit], days: [...h.days].sort((a, b) => DAYS.indexOf(a) - DAYS.indexOf(b)), time: h.time?.slice(0, 5) ?? null, checklist: (h.checklist ?? []).map((x) => x.text ?? x.Text), children: habits.filter((x) => x.parent === h.id).length })),
      logs: await rows(`SELECT l."HabitId" habit, h."Title" title, l."Date" date, l."IsSlip" slip FROM "HabitLogs" l JOIN "Habits" h ON h."Id"=l."HabitId" WHERE h."UserId"='${id}' AND NOT l."IsDeleted" AND l."Value" > 0`),
      skips: await rows(`SELECT l."HabitId" habit, h."Title" title, l."Date" date FROM "HabitLogs" l JOIN "Habits" h ON h."Id"=l."HabitId" WHERE h."UserId"='${id}' AND NOT l."IsDeleted" AND l."Value" = 0`),
      goals: await rows(`SELECT "Id" id, "Title" title, "TargetValue"::float target, "CurrentValue"::float current, "Unit" unit, "Deadline" deadline, "Status" status FROM "Goals" WHERE "UserId"='${id}' AND NOT "IsDeleted"`),
      tags: await rows(`SELECT "Name" title FROM "Tags" WHERE "UserId"='${id}' AND NOT "IsDeleted"`),
      settings: (await rows(`SELECT "Uses24HourClockPreference" clock24, "WeekStartDay" "weekStart", "Language" "language", "ThemePreference" theme, "TimeZone" zone, "Name" name FROM "Users" WHERE "Id"='${id}'`))[0],
    }
  }
  return { sql, person }
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
/** The difference between the account before and after a conversation, with the helpers that the checks use. */
export function difference(before, after) {
  const was = new Map(before.habits.map((h) => [h.id, h])), now = new Map(after.habits.map((h) => [h.id, h])), key = (l) => `${l.habit} ${l.date}`
  const oldLogs = new Set(before.logs.map(key)), newLogs = new Set(after.logs.map(key)), plain = ({ position, children, ...h }) => h
  const texts = after.habits.flatMap((h) => [h.title, h.description ?? "", ...h.checklist]).join("\n").toLowerCase()
  return {
    before: before.habits, items: after.habits, settings: after.settings, day, next,
    created: after.habits.filter((h) => !was.has(h.id)), deleted: before.habits.filter((h) => !now.has(h.id)),
    updated: after.habits.filter((h) => was.has(h.id) && !same(plain(h), plain(was.get(h.id)))).map((h) => ({ ...h, was: was.get(h.id) })),
    skips: after.skips.filter((l) => !before.skips.some((x) => key(x) === key(l))),
    logs: after.logs.filter((l) => !oldLogs.has(key(l))), unlogged: before.logs.filter((l) => !newLogs.has(key(l))),
    goals: { items: after.goals, created: after.goals.filter((g) => !before.goals.some((x) => x.id === g.id)), deleted: before.goals.filter((g) => !after.goals.some((x) => x.id === g.id)), updated: after.goals.filter((g) => before.goals.some((x) => x.id === g.id && !same(x, g))) },
    tags: { created: after.tags.filter((t) => !before.tags.some((x) => x.title === t.title)), deleted: before.tags.filter((t) => !after.tags.some((x) => x.title === t.title)) },
    changedSettings: Object.keys(after.settings).filter((k) => after.settings[k] !== before.settings[k]).map((k) => `${k}: ${before.settings[k]} -> ${after.settings[k]}`),
    item: (title) => after.habits.find((h) => title.test(h.title) && !h.done) ?? after.habits.find((h) => title.test(h.title)),
    logged: (title) => after.logs.some((l) => title.test(l.title) && l.date === day(0)),
    hadLog: (title, n) => before.logs.some((l) => l.title === title && l.date === day(n)),
    /** The open tasks of the start that are in no place of the account now: no item, no description, no checklist. */
    lost: () => before.habits.filter((h) => !h.done && h.schedule === "OneTime" && !now.has(h.id) && !texts.includes(h.title.toLowerCase())),
  }
}

/** The reminders of an item in words. A time of the day comes from a scheduled reminder, minutes from the others. */
const reminder = (h) => {
  if (!h.remind) return ""
  const of = (x, key) => x[key] ?? x[key[0].toUpperCase() + key.slice(1)], at = (x) => `${of(x, "when") === "day_before" ? "the day before " : ""}at ${String(of(x, "time")).slice(0, 5)}`
  const list = [...(h.scheduled ?? []).map(at), ...(h.relative ?? []).map((x) => of(x, "minutesBefore") == null ? at(x) : `${of(x, "minutesBefore")} min before`)]
  if (list.length === 0 && h.time) list.push(...(h.reminders ?? []).map((n) => `${n} min before`))
  return list.length ? `, reminder ${list.join(" and ")}` : ""
}
const every = (h) => h.schedule === "General" ? "no schedule" : h.schedule === "OneTime" ? "one time" : h.schedule === "Flexible" ? `${h.every} times each ${h.unit}` : `each ${h.weeks > 1 ? `${h.weeks} ` : ""}${h.unit}${h.days.length && h.days.length < 7 ? ` on ${h.days.join(", ")}` : ""}`
/** The account as text for the reader of the answers. */
export function describe({ habits, goals, tags, logs, settings }) {
  const line = (h, depth) => [`${"  ".repeat(depth)}- ${h.done ? "[done] " : ""}${h.emoji ?? "(no emoji)"} ${h.title}: ${every(h)}${h.bad ? ", bad habit (a record is a slip)" : ""}${h.due && h.schedule === "OneTime" ? `, for ${h.due}` : ""}${h.time ? ` at ${h.time}` : ""}${reminder(h)}${h.tags.length ? `, tags ${h.tags.join(", ")}` : ""}${h.checklist.length ? `, checklist: ${h.checklist.join("; ")}` : ""}${h.description ? `, note: ${h.description}` : ""}`, ...habits.filter((x) => x.parent === h.id).flatMap((x) => line(x, depth + 1))]
  const recent = habits.filter((h) => logs.some((l) => l.habit === h.id) && h.schedule !== "OneTime").map((h) => {
    const mine = logs.filter((l) => l.habit === h.id), count = (from, to) => mine.filter((l) => l.date >= day(from) && l.date <= day(to)).length
    const plan = (from) => h.bad || h.schedule !== "Recurring" ? "" : ` of ${Array.from({ length: -from }, (_, i) => day(from + i)).filter((date) => !h.days.length || h.days.includes(DAYS[weekdayOf(date)])).length} planned`
    return `- ${h.title}: ${count(-28, -1)}${plan(-28)} in the 28 days before today, ${count(-7, -1)}${plan(-7)} in the 7 days before today${count(0, 0) ? ", done today" : ""}; dates of the last 14 days: ${mine.filter((l) => l.date >= day(-14)).map((l) => l.date.slice(5)).sort().join(" ") || "none"}`
  })
  const open = habits.filter((h) => h.schedule === "OneTime" && !h.done), names = (list) => `${list.length}${list.length ? `: ${list.map((h) => h.title).join("; ")}` : ""}`
  const counts = [`Open one-time tasks: ${open.length}. Overdue ${names(open.filter((h) => h.due < day(0)))}. For today ${names(open.filter((h) => h.due === day(0)))}. For tomorrow ${names(open.filter((h) => h.due === day(1)))}. Later ${names(open.filter((h) => h.due > day(1)))}.`]
  return [`Items:`, ...habits.filter((h) => !h.parent).flatMap((h) => line(h, 0)), `Goals:`, ...goals.map((g) => `- ${g.title}: ${g.current} of ${g.target} ${g.unit}, until ${g.deadline}`), `Tags: ${tags.map((t) => t.title).join(", ")}`, `Settings: ${JSON.stringify(settings)}`, ...counts, `Records of the habits:`, ...recent].join("\n")
}

export function describeChange(d) {
  const f = (h) => `${h.title} (${every(h)}${h.due ? `, ${h.due}` : ""}${h.time ? ` ${h.time}` : ""}${reminder(h)}${h.parent ? `, inside ${d.items.find((x) => x.id === h.parent)?.title}` : ""}${h.checklist.length ? `, checklist: ${h.checklist.join("; ")}` : ""}${h.goals.length ? `, goals: ${h.goals.join(", ")}` : ""}${h.tags.length ? `, tags: ${h.tags.join(", ")}` : ""})`
  const fields = (h) => Object.keys(h).filter((k) => !["was", "position", "children", "id"].includes(k) && !same(h[k], h.was[k])).map((k) => k === "parent" ? `inside: ${d.items.find((x) => x.id === h.parent)?.title ?? "nothing"}` : `${k}: ${JSON.stringify(h.was[k])} -> ${JSON.stringify(h[k])}`).join(", ")
  const list = [...d.created.map((h) => `created ${f(h)}`), ...d.deleted.map((h) => `deleted ${h.title}`), ...d.updated.map((h) => `changed ${h.was.title}: ${fields(h)}`), ...d.logs.map((l) => `recorded ${l.title} on ${l.date}`), ...d.skips.map((l) => `skipped ${l.title} on ${l.date}`), ...d.unlogged.map((l) => `took back ${l.title} on ${l.date}`), ...d.goals.created.map((g) => `created goal ${g.title}: ${g.target} ${g.unit} until ${g.deadline}`), ...d.goals.deleted.map((g) => `deleted goal ${g.title}`), ...d.goals.updated.map((g) => `changed goal ${g.title}: ${g.current} of ${g.target} ${g.unit} until ${g.deadline}`), ...d.tags.created.map((t) => `created tag ${t.title}`), ...d.tags.deleted.map((t) => `deleted tag ${t.title}`), ...d.changedSettings.map((s) => `setting ${s}`)]
  return list.length ? list.map((x) => `- ${x}`).join("\n") : "nothing"
}
