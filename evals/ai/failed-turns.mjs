// ORBIT_ADMIN_TOKEN=... node evals/ai/failed-turns.mjs [https://api.useorbit.org]
// Each message that failed for a person becomes a conversation of the evaluation, with the habits that the person had then.
// The API gives the records of the accounts that allow it, oldest first (AdminController.FailedTurns.cs in orbit-api).
// The records hold real words and habits, and this repository is public. So the file stays in the state folder of this computer.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { stateDirectory } from "../../factory/gate.mjs"

const DAY = 86_400_000
export const FILE = join(stateDirectory(), "ai-failed-turns.json")
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { after: "2000-01-01T00:00:00Z", turns: [] })
const days = (from, to) => Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY)

/** The account of the record, in the form of `accounts.mjs`. */
function accountOf({ language, at, habits }) {
  const item = (h) => ({
    title: h.title, description: h.description, emoji: h.emoji, bad: h.isBadHabit, general: h.isGeneral, unit: h.frequencyUnit ?? undefined, every: h.frequencyQuantity ?? 1,
    days: h.days?.length ? h.days : undefined, due: days(at, h.dueDate), checklist: h.checklistItems?.map((x) => x.text), children: habits.filter((x) => x.parentHabitId === h.id).map(item),
  })
  return { name: "Alex", language, plan: "pro", clock24: language === "pt-BR", weekStart: 1, tags: [], goals: [], habits: habits.filter((h) => !h.parentHabitId).map(item) }
}

/** The conversations of the file, each with its own account. */
export const failedConversations = (file = FILE) => read(file).turns.map((turn) => ({ id: `failed-${turn.id.slice(0, 8)}`, who: accountOf(turn), say: [turn.say], need: "Each thing that the message asks for, done or answered in full." }))

/** Takes the new records one time and gives their number. The same message is one conversation. */
export async function takeFailedTurns({ api, token, file = FILE }) {
  const kept = read(file)
  for (let more = true, added = 0; ; ) {
    if (!more) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(kept, null, 1), { mode: 0o600 })
      return added
    }
    const answer = await fetch(`${api}/api/admin/failed-turns?after=${encodeURIComponent(kept.after)}`, { headers: { authorization: `Bearer ${token}` }, redirect: "error" })
    if (!answer.ok) throw new Error(`The read of the failed turns answered ${answer.status}.`)
    const { items, hasMore } = await answer.json()
    for (const { id, message, locale, createdAtUtc, habits } of items) {
      kept.after = createdAtUtc
      if (!message?.trim() || kept.turns.some((turn) => turn.id === id || turn.say === message)) continue
      kept.turns.push({ id, at: createdAtUtc, language: locale?.toLowerCase().startsWith("pt") ? "pt-BR" : "en", say: message, habits: habits ?? [] })
      added++
    }
    more = hasMore && items.length > 0
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.ORBIT_ADMIN_TOKEN
  if (!token) throw new Error("ORBIT_ADMIN_TOKEN must hold the token of an admin.")
  console.log(`${await takeFailedTurns({ api: process.argv[2] ?? "https://api.useorbit.org", token })} new conversations in ${FILE}`)
}
