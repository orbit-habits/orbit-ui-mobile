/**
 * The one list of gate commands. The size hook allows these commands at the hard cap, and the gate hook of the `Stop` event
 * runs them. A command that one hook runs and the other denies would trap a worker at the cap, so both import this list.
 * The module also names the gate record that the hook writes and the driver reads.
 */

import { readFileSync, statSync } from "node:fs"
import { join, resolve } from "node:path"

/** The `npm run` scripts of a workspace gate. */
export const GATE_SCRIPTS = Object.freeze(["type-check", "lint"])
/** The programs that `npx` runs for a gate. */
export const GATE_PROGRAMS = Object.freeze(["tsc", "eslint", "vitest"])
/** The tool scripts of a gate: a `check-*` script, `lint-changed.mjs` and the test runner of `tools/`. */
export const CHECK_SCRIPT = /^(?:\.\/)?tools\/(?:check-[^/\s]+|lint-changed|test-tools)\.mjs$/

/** The time that the `Stop` hook of a Claude or a Gemini worker may take, in seconds: one gate run of every touched workspace. */
export const GATE_TIMEOUT_SECONDS = 1500

/** The gate record of a worktree sits in its git directory. */
export const recordFile = (gitDir) => join(gitDir, "orbit-gate.json")

/**
 * The gate record `{ run, head, green, failures, blocks, earlierMs, startedAt, endedAt, at }` of a git directory, or null when there
 * is none. `endedAt` and `at` are null while the gate runs. `earlierMs` is the time of the earlier gates of the same run.
 */
export const readGate = (gitDir) => {
  try {
    return JSON.parse(readFileSync(recordFile(gitDir), "utf8"))
  } catch {
    return null
  }
}

/** The time that the gates of `run` took up to `now`, from its record. One gate counts for at most its own limit, so a gate that the limit stopped before it wrote its end holds no ceiling open. */
export const gateTimeMs = (record, run, now) => {
  if (record?.run !== run || !record?.startedAt) return 0
  const took = (record.endedAt === null ? now : Date.parse(record.endedAt)) - Date.parse(record.startedAt)
  return record.earlierMs + Math.min(took, GATE_TIMEOUT_SECONDS * 1000)
}

/** The `gateTimeMs` of the run in `worktree`. A linked worktree names its git directory in a `.git` file. A worktree that cannot be read has no gate. */
export const worktreeGateMs = (worktree, run, now) => {
  try {
    const path = join(worktree, ".git")
    const gitDir = statSync(path).isDirectory() ? path : resolve(worktree, readFileSync(path, "utf8").replace("gitdir: ", "").trim())
    return gateTimeMs(readGate(gitDir), run, now)
  } catch {
    return 0
  }
}
