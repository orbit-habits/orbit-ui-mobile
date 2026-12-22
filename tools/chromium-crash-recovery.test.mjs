import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import test from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"

const repository = join(dirname(fileURLToPath(import.meta.url)), "..")
const web = join(repository, "apps", "web")
const vitest = join(repository, "node_modules", ".bin", "vitest")

const PRELOAD_SOURCE = `
import { existsSync, writeFileSync } from "node:fs"
import { createRequire, syncBuiltinESMExports } from "node:module"

const marker = process.env.ORBIT_CHROME_CRASH_MARKER
if (process.send && marker) {
  const childProcess = createRequire(import.meta.url)("node:child_process")
  const originalSpawn = childProcess.spawn
  childProcess.spawn = function patchedSpawn(command, args, options) {
    const spawned = originalSpawn.call(this, command, args, options)
    if (!existsSync(marker) && Array.isArray(options?.stdio) && options.stdio.length === 5 && spawned.stdio[3]) {
      const pipe = spawned.stdio[3]
      const originalWrite = pipe.write.bind(pipe)
      pipe.write = function patchedWrite(chunk, ...rest) {
        if (!existsSync(marker) && String(chunk).includes('"Page.createIsolatedWorld"')) {
          writeFileSync(marker, String(spawned.pid))
          try {
            process.kill(-spawned.pid, "SIGKILL")
          } catch {
            // WHY: falls back to the direct PID when the child has no separate process group. https://github.com/orbit-habits/orbit-tickets/issues/3050
            process.kill(spawned.pid, "SIGKILL")
          }
        }
        return originalWrite(chunk, ...rest)
      }
    }
    return spawned
  }
  syncBuiltinESMExports()
}
`

test("a Chromium suite recovers when Chrome closes mid-case during page.setContent", () => {
  const scratch = mkdtempSync(join(tmpdir(), "orbit-chromium-crash-"))
  try {
    const preload = join(scratch, "crash-first-set-content.mjs")
    const marker = join(scratch, "crashed.pid")
    writeFileSync(preload, PRELOAD_SOURCE)
    const nodeOptions = [process.env.NODE_OPTIONS, `--import=${pathToFileURL(preload).href}`].filter(Boolean).join(" ")
    const result = spawnSync(
      vitest,
      ["run", "--project=chromium", "__tests__/components/chat/breakdown-parent-geometry.test.tsx"],
      {
        cwd: web,
        encoding: "utf8",
        timeout: 120_000,
        env: { ...process.env, NODE_OPTIONS: nodeOptions, ORBIT_CHROME_CRASH_MARKER: marker },
      },
    )
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})
