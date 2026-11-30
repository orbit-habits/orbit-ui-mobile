import { ownerClock, stopNoticeLines } from "../drive.mjs"

import { same } from "./_harness.mjs"

// 2026-11-30 02:32 UTC is 2026-11-29 23:32 in Brasília.
const UNTIL = Date.UTC(2026, 10, 30, 2, 32)

export const cases = () => {
  same("stop notice: the time shows Brasília first, with UTC in parentheses", ownerClock(UNTIL), "29/11 23:32 BRT (02:32 UTC)")
  same("stop notice: one stopped account names the accounts that still work, in Portuguese", stopNoticeLines({ name: "agy-claude", until: UNTIL, source: "a worker hit a usage limit", others: ["main", "agy-gemini"] }), [
    "⏸️ A conta agy-claude para até 29/11 23:32 BRT (02:32 UTC): uma IA bateu o limite de uso.",
    "✅ Seguem trabalhando: main, agy-gemini.",
  ])
  same("stop notice: with no other free account, the notice says so", stopNoticeLines({ name: "main", until: UNTIL, source: "Pullfrog hit a usage limit", others: [] })[1], "⚠️ Nenhuma outra conta está livre agora.")
  same("stop notice: an unknown cause stays as it is", stopNoticeLines({ name: "main", until: UNTIL, source: "something new", others: ["contact"] })[0], "⏸️ A conta main para até 29/11 23:32 BRT (02:32 UTC): something new.")
}
