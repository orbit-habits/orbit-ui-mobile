/**
 * The hold record of an eval run. A run against the shared target writes `eval-hold.json` in the driver state directory
 * when it starts and removes it when it ends. While the record is live, the release train releases no API commit, because a
 * release in the middle of a run would mix two builds in one run. The run renews the record on a timer, so a run that dies
 * without a clean exit stops holding after `HOLD_TTL_MS`.
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { join } from "node:path"

export const HOLD_FILE = "eval-hold.json"
export const HOLD_TTL_MS = 30 * 60 * 1000
export const HOLD_RENEW_MS = 5 * 60 * 1000

/** The `orbit-drive` directory in the git common directory of a checkout. Every worktree of the repository shares it, so the train and a run in another worktree read the same file. */
export const driveStateDir = (checkout) => {
  const result = spawnSync("git", ["-C", checkout, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git could not name the common directory of ${checkout}: ${result.stderr.trim()}`)
  return join(result.stdout.trim(), "orbit-drive")
}

export const CLAUDE_ROWS_FILE = "claude-rows.json"
/** The driver writes its rows on each tick. An older file no longer says which row has room. */
export const CLAUDE_ROWS_TTL_MS = 30 * 60 * 1000

/** Writes the Claude rows that have room, the first one to use first. A run outside the driver reads it with `rowWithRoom`. */
export const writeClaudeRows = (stateDir, rows, now) => writeFileSync(join(stateDir, CLAUDE_ROWS_FILE), `${JSON.stringify({ writtenAt: now, rows })}\n`)

/** The first listed row (`{ name, configDirectory }`, null for the default config), or null when the list is empty, too old or unreadable. */
export const rowWithRoom = (stateDir, now = Date.now()) => {
  try {
    const saved = JSON.parse(readFileSync(join(stateDir, CLAUDE_ROWS_FILE), "utf8"))
    return now - saved.writtenAt <= CLAUDE_ROWS_TTL_MS ? saved.rows[0] ?? null : null
  } catch {
    return null
  }
}

const holdFile = (stateDir) => join(stateDir, HOLD_FILE)

/** The record of a live hold, or null when there is none, it expired, or the file is unreadable. */
export const liveHold = (stateDir, now) => {
  try {
    const record = JSON.parse(readFileSync(holdFile(stateDir), "utf8"))
    return record?.target === "staging" && Date.parse(record.expiresAt) > now ? record : null
  } catch {
    return null
  }
}

/** The record of the live staging proof of the driver (`proof.json`), or null. It is live until it has an end or passes its `until`. */
export const liveProof = (stateDir, now) => {
  try {
    const record = JSON.parse(readFileSync(join(stateDir, "proof.json"), "utf8"))
    return record.endedAt === null && Date.parse(record.until) > now ? record : null
  } catch {
    return null
  }
}

/** The text that the train gives as the reason of a held step. */
export const holdReason = (record) => `an eval run against ${record.target} holds the API release: run ${record.run} at ${String(record.commit).slice(0, 9)} since ${record.startedAt} until ${record.expiresAt}`

/** Writes the hold of one run and renews it on a timer. `stop()` removes the file when it still names this run. Call it once at the start of the run. */
export const startEvalHold = ({ stateDir, run, commit, now = Date.now }) => {
  mkdirSync(stateDir, { recursive: true })
  const startedAt = new Date(now()).toISOString()
  const write = () => writeFileSync(holdFile(stateDir), `${JSON.stringify({ startedAt, expiresAt: new Date(now() + HOLD_TTL_MS).toISOString(), target: "staging", commit, run })}\n`)
  write()
  const timer = setInterval(() => { try { write() } catch { /* the next renewal tries again */ } }, HOLD_RENEW_MS)
  timer.unref()
  let stopped = false
  const stop = () => {
    if (stopped) return
    stopped = true
    clearInterval(timer)
    try {
      if (JSON.parse(readFileSync(holdFile(stateDir), "utf8")).run === run) rmSync(holdFile(stateDir), { force: true })
    } catch { /* no record, or a record of another run: nothing to remove */ }
  }
  process.once("exit", stop)
  // A signal with no other listener ends the process without an exit event, so stop first and raise the signal again.
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { stop(); process.kill(process.pid, signal) })
  return { stop }
}

export const GATE_FILE = "eval-gate.json"

const gateRecords = (stateDir) => {
  try { return JSON.parse(readFileSync(join(stateDir, GATE_FILE), "utf8")) ?? {} } catch { return {} }
}

/** Records the verdict of a merged report of the Orbit AI core gate for the API commit that it gates: the last build that it measured. */
export const recordGate = (stateDir, summary) => {
  mkdirSync(stateDir, { recursive: true })
  const commit = summary.laterApiCommits?.at(-1) ?? summary.apiCommit
  writeFileSync(join(stateDir, GATE_FILE), `${JSON.stringify({ ...gateRecords(stateDir), [commit]: summary.status })}\n`)
}

/** True when the newest merged report of the core gate for this API commit passed. */
export const gatePassed = (stateDir, commit) => gateRecords(stateDir)[commit] === "pass"
