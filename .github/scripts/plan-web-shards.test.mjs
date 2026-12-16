import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import { changedShards, fullMatrix } from "./plan-web-shards.mjs"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const script = join(root, ".github/scripts/plan-web-shards.mjs")

function run(list, durationMsByFile) {
  const directory = mkdtempSync(join(tmpdir(), "plan-web-shards-"))
  try {
    writeFileSync(join(directory, "list.txt"), list)
    writeFileSync(join(directory, "timings.json"), JSON.stringify({ durationMsByFile }))
    return spawnSync(process.execPath, [script, "--list", join(directory, "list.txt"), "--timings", join(directory, "timings.json")], { encoding: "utf8" })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

// The reach of a leaf component, components/chat/prompt-library.tsx, in the line format of "vitest list --filesOnly".
const promptLibraryReach = [
  ["jsdom", [
    "startup-barrel-imports.test.ts", "app/chat-page-desktop-handoff.test.tsx", "app/destination-intent-prefetch.test.ts", "app/onboarding-once.test.tsx",
    "app/today-create-during-load.test.tsx", "hooks/use-chat-composer.test.tsx", "pages/about-public.test.tsx", "pages/about-session-writes.test.tsx",
    "pages/about-session.test.tsx", "pages/smoke-adapters.test.tsx", "components/chat/chat-empty-state.test.tsx", "components/chat/conversation-account-scope.test.tsx",
    "components/chat/conversation-card-operations.test.tsx", "components/chat/conversation-header.test.tsx", "components/chat/conversation-history.test.tsx",
    "components/chat/prompt-library-load.test.tsx", "components/chat/prompt-library.test.tsx", "components/shell/astra-shell-navigation.test.tsx",
  ]],
  ["chromium", [
    "app/import-prompts-dismissal.test.tsx", "components/chat/chat-empty-state-geometry.test.tsx", "components/chat/conversation-follow-ups-geometry.test.tsx",
    "components/chat/conversation-pending-geometry.test.tsx", "components/chat/message-block-layout.test.tsx", "components/chat/prompt-library-geometry.test.tsx",
    "components/shell/full-screen-header-safe-area-geometry.test.tsx",
  ]],
].flatMap(([project, names]) => names.map((name) => `[${project}] __tests__/${name}`))

test("the real reach of one leaf component starts at most 3 shards", () => {
  const { durationMsByFile } = JSON.parse(readFileSync(join(root, "apps/web/vitest/shard-timings.json"), "utf8"))
  const { count, files } = changedShards(promptLibraryReach.join("\n"), durationMsByFile)
  assert.equal(files, 25)
  assert.ok(count >= 1 && count <= 3, `${count} shards`)
})

test("each 300 s of recorded reach adds one shard, from 1 to 16", () => {
  for (const [milliseconds, expected] of [[1, 1], [300_000, 1], [300_001, 2], [900_000, 3], [900_001, 4], [5_976_000, 16]]) {
    const result = run("[chromium] a.test.tsx\n", { chromium: { "a.test.tsx": milliseconds } })
    assert.equal(result.status, 0, result.stderr)
    const legs = Array.from({ length: expected }, (_, index) => ({ project: "changed", shard: index + 1, total: expected }))
    assert.equal(result.stdout, `matrix=${JSON.stringify({ include: legs })}\ncount=${expected}\n`, `${milliseconds} ms`)
  }
})

test("a list with no jsdom or chromium test file starts no shard", () => {
  for (const list of ["", "a Vite warning\n", "[cross-app] __tests__/parity.test.ts\n"]) {
    const result = run(list, { chromium: { "a.test.tsx": 1000 } })
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout, 'matrix={"include":[]}\ncount=0\n', JSON.stringify(list))
  }
})

test("a file without a recorded duration counts as the median of its project", () => {
  const durations = { jsdom: { "a.ts": 1000, "b.ts": 5000, "c.ts": 9000 }, chromium: { "d.ts": 70_000 } }
  assert.equal(changedShards("[jsdom] new.test.ts\n", durations).milliseconds, 5000)
  assert.equal(changedShards("[jsdom] new.test.ts\n[chromium] new.test.ts\n", durations).milliseconds, 75_000)
})

test("--full prints the whole suite, and an unreadable list or no mode fails", () => {
  const full = spawnSync(process.execPath, [script, "--full"], { encoding: "utf8" })
  assert.equal(full.status, 0, full.stderr)
  assert.equal(full.stdout, `matrix=${JSON.stringify(fullMatrix())}\n`)
  assert.equal(fullMatrix().include.length, 19)
  assert.equal(spawnSync(process.execPath, [script, "--list", join(root, "no-such-list.txt")]).status, 1)
  assert.equal(spawnSync(process.execPath, [script]).status, 2)
})
