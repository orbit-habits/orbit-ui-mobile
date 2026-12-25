/**
 * The results of the AI evaluation, one for each API commit. `evaluate.mjs` writes a result, and `release.mjs` takes an AI
 * change to production only when its code has a pass. Each checkout of this computer reads the same file.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

export const stateDirectory = () => join(process.env.ORBIT_FACTORY_ROOT || join(homedir(), "Developer", "orbit-factory"), "state")
const file = (folder) => join(folder, "eval-gate.json")

const results = (folder) => {
  try {
    return JSON.parse(readFileSync(file(folder), "utf8")) ?? {}
  } catch {
    return {}
  }
}

export function recordGate(folder, commit, passed) {
  mkdirSync(folder, { recursive: true })
  writeFileSync(file(folder), `${JSON.stringify({ ...results(folder), [commit]: passed ? "pass" : "fail" })}\n`)
}

/** The API commits that passed. */
export const passedCommits = (folder) => Object.entries(results(folder)).filter(([, result]) => result === "pass").map(([commit]) => commit)
