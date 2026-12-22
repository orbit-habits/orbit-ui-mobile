import { spawnSync } from "node:child_process"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { stripVTControlCharacters } from "node:util"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
export const web = join(root, "apps", "web")
const vitest = join(root, "node_modules", ".bin", "vitest")

/**
 * The time that all the Vitest runs of one guard test share. It only stops a run that hangs: a machine that runs other
 * suites at once makes a healthy run take minutes, and a tighter limit failed the guard there (orbit-tickets#3069).
 * It stays under the 10 minute job of `guards.yml`, so a hang fails with the output of the run, not as a cancelled job.
 */
export const HANG_GUARD_MS = 8 * 60_000

/** Gives a function that runs Vitest in `apps/web` with the part of the hang guard that the earlier runs left. */
export function webVitest(hangGuardMs = HANG_GUARD_MS) {
  const end = performance.now() + hangGuardMs
  return (args, env) => {
    const left = Math.max(1, Math.ceil(end - performance.now()))
    const result = spawnSync(vitest, args, { cwd: web, encoding: "utf8", timeout: left, maxBuffer: 1 << 28, env })
    const output = stripVTControlCharacters(`${result.stdout}\n${result.stderr}`)
    const hung = result.error?.code === "ETIMEDOUT"
    return {
      status: result.status,
      hung,
      output: hung ? `vitest ${args.join(" ")} hung: it did not end within its hang guard of ${Math.round(hangGuardMs / 1000)} s.\n${output}` : output,
    }
  }
}
