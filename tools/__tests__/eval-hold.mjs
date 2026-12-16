/** Table tests of the eval hold record: written at the start of a run, removed at its end, never removed for another run, and read only while live. */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

import { HOLD_FILE, HOLD_TTL_MS, liveHold, startEvalHold } from "../lib/eval-hold.mjs"
import { root, same } from "./_harness.mjs"

const COMMIT = "1".repeat(40)

export const cases = () => {
  const stateDir = join(root, "eval-hold-state")
  const file = join(stateDir, HOLD_FILE)
  const now = Date.parse("2026-12-12T13:34:00Z")

  const first = startEvalHold({ stateDir, run: "run-a", commit: COMMIT, now: () => now })
  const record = JSON.parse(readFileSync(file, "utf8"))
  same("eval-hold: a run writes a staging record with its start, expiry, commit and run", record, { startedAt: new Date(now).toISOString(), expiresAt: new Date(now + HOLD_TTL_MS).toISOString(), target: "staging", commit: COMMIT, run: "run-a" })
  same("eval-hold: the record is live before its expiry and not after", [liveHold(stateDir, now + HOLD_TTL_MS - 1)?.run ?? null, liveHold(stateDir, now + HOLD_TTL_MS)], ["run-a", null])

  const second = startEvalHold({ stateDir, run: "run-b", commit: COMMIT, now: () => now })
  first.stop()
  same("eval-hold: a run that ends never removes the record of another run", JSON.parse(readFileSync(file, "utf8")).run, "run-b")
  second.stop()
  second.stop()
  same("eval-hold: the end of a run removes its record, and a second stop does nothing", existsSync(file), false)
  same("eval-hold: no record reads as no hold", liveHold(stateDir, now), null)
}
