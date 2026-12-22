import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const web = join(root, "apps", "web")
const vitest = join(root, "node_modules", "vitest", "vitest.mjs")
const BUDGET_TESTS = [
  "__tests__/perf/today-dependencies-bundle.test.ts",
  "__tests__/perf/motion-bundle.test.ts",
  "__tests__/hook-extraction-footprint.test.ts",
]

test("each Today script allocation test passes", () => {
  const result = spawnSync(process.execPath, [vitest, "run", ...BUDGET_TESTS], {
    cwd: web,
    encoding: "utf8",
    env: { ...process.env, CI: "1", FORCE_COLOR: "0" },
  })
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`)
})

test("no Today script allocation test depends on host zlib", () => {
  for (const file of BUDGET_TESTS) {
    const source = readFileSync(join(web, file), "utf8")
    assert.equal(/\bnode:zlib\b|\b(?:gzip|deflate|brotliCompress)Sync\b/.test(source), false, `${file} depends on host zlib`)
  }
})
