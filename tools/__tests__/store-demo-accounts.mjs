import { createDecipheriv } from "node:crypto"
import { isDeepStrictEqual } from "node:util"

import { addDays, buildChat, encryptField, getDemoAccounts, habitDates, sqlLit } from "../lib/store-demo-accounts.mjs"
import { EM_DASH, T, same } from "./_harness.mjs"

const EN_DASH = String.fromCharCode(0x2013)
const TODAY = "2026-12-12"

const decrypt = (key, value) => {
  const bytes = Buffer.from(value.slice("enc:".length), "base64")
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12))
  decipher.setAuthTag(bytes.subarray(bytes.length - 16))
  return Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString("utf8")
}

export const cases = () => {
  same("store-demo-accounts: addDays crosses a month and a year", [addDays("2026-12-31", 1), addDays("2026-03-01", -1)], ["2027-01-01", "2026-02-28"])
  same("store-demo-accounts: sqlLit doubles a quote and writes NULL", [sqlLit("Beber um copo d'água"), sqlLit(null), sqlLit(undefined)], ["'Beber um copo d''água'", "NULL", "NULL"])

  const key = Buffer.alloc(32, 7)
  const sealed = encryptField(key, "Registrei sua caminhada", Buffer.alloc(12, 1))
  T("store-demo-accounts: a sealed field is enc: plus base64 and reads back", sealed.startsWith("enc:") && decrypt(key, sealed) === "Registrei sua caminhada", sealed)
  let refused = false
  try {
    decrypt(Buffer.alloc(32, 8), sealed)
  } catch {
    refused = true
  }
  T("store-demo-accounts: another key cannot read a sealed field", refused)

  const [en, pt] = getDemoAccounts()
  same("store-demo-accounts: the two accounts are en-US and pt-BR", [en.locale, pt.locale], ["en-US", "pt-BR"])
  same("store-demo-accounts: both accounts hold 12 habits", [en.habits.length, pt.habits.length], [12, 12])
  same("store-demo-accounts: the two locales list the same emoji and due time in the same order", pt.habits.map((h) => [h.emoji, h.dueTime]), en.habits.map((h) => [h.emoji, h.dueTime]))
  const text = JSON.stringify(getDemoAccounts())
  T("store-demo-accounts: no dash of the ban in any demo text", !text.includes(EM_DASH) && !text.includes(EN_DASH))
  for (const account of [en, pt]) {
    const { walkIndex, readIndex, journalIndex } = account.chat
    same(`store-demo-accounts: ${account.locale} chat points at the walk, the reading and the journal`, [account.habits[walkIndex].emoji, account.habits[readIndex].emoji, account.habits[journalIndex].emoji], ["🚶", "📖", "📓"])
    T(`store-demo-accounts: ${account.locale} goals point at habits that exist`, account.goals.every((g) => g.habitIndices.every((i) => account.habits[i]) && g.deadlineDays > 0))
  }

  same("store-demo-accounts: a daily, a recent and a weekly habit start where the seed needs them", [habitDates(en.habits[0], TODAY), habitDates(en.habits[6], TODAY), habitDates(en.habits[10], TODAY)], [
    { startDate: "2026-11-10", dueDate: TODAY },
    { startDate: "2026-12-10", dueDate: TODAY },
    { startDate: "2026-12-02", dueDate: "2026-12-16" },
  ])

  const habits = en.habits.map((habit, index) => ({ ...habit, id: `habit-${index}` }))
  const ids = { conversationId: "conv", op1Id: "op-1", op2Id: "op-2" }
  const { response, outcomes } = buildChat(en, habits, TODAY, ids, "2026-12-13T00:00:00.000Z")
  const [log, move] = response.pendingOperations
  same("store-demo-accounts: the log targets the walk and the move targets reading then journal", [log.changes[0].entityId, move.changes.map((c) => c.entityId)], ["habit-1", ["habit-4", "habit-5"]])
  same("store-demo-accounts: the move changes the due times 21:00 to 21:30 and 21:45 to 22:00", move.changes.map((c) => [c.oldValue, c.newValue]), [["21:00", "21:30"], ["21:45", "22:00"]])
  same("store-demo-accounts: each pending operation counts its targets and keeps its id", [log.changeTargetCount, move.changeTargetCount, log.id, move.id, response.conversationId], [1, 2, "op-1", "op-2", "conv"])
  same("store-demo-accounts: the log is approved and the move is pending", outcomes.map((o) => [o.PendingOperationId, o.Outcome]), [["op-1", "approved"], ["op-2", "pending"]])
  T("store-demo-accounts: the log outcome names the walk", outcomes[0].Execution.targetId === "habit-1" && outcomes[0].Execution.summary === en.chat.logSummary)
  T("store-demo-accounts: the response is plain JSON", isDeepStrictEqual(JSON.parse(JSON.stringify(response)), response))
}
