import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const script = join(dirname(fileURLToPath(import.meta.url)), "merge-lcov.mjs")
const report = (...sources) => sources.map((source) => `TN:\nSF:${source}\nDA:1,4\nLF:1\nLH:1\nend_of_record\n`).join("")

// A Vitest report names each source relative to its workspace, so the web report reaches the desktop and shared
// workspaces through parent paths.
test("each report gets repository paths, in order, and a report of another workspace stays out", () => {
  const directory = mkdtempSync(join(tmpdir(), "merge-lcov-"))
  const write = (workspace, content) => {
    mkdirSync(join(directory, workspace, "coverage"), { recursive: true })
    writeFileSync(join(directory, workspace, "coverage/lcov.info"), content)
  }
  const merge = () => {
    const result = spawnSync(process.execPath, [script], { cwd: directory, encoding: "utf8" })
    assert.equal(result.status, 0, result.stderr)
    return readFileSync(join(directory, "coverage/lcov.info"), "utf8")
  }
  try {
    write("apps/web", report("../desktop/src-tauri/src/launch.js", "__tests__/components/habits/flow-steps/tag-step-harness.tsx", "../../packages/shared/src/stores/ui-store.ts"))
    write("apps/mobile", report("app/+native-intent.tsx"))
    write("packages/shared", report("scripts/contract-source.mjs"))
    write("eslint-rules", report("index.js"))
    const expected = [
      report("apps/desktop/src-tauri/src/launch.js", "apps/web/__tests__/components/habits/flow-steps/tag-step-harness.tsx", "packages/shared/src/stores/ui-store.ts"),
      report("apps/mobile/app/+native-intent.tsx"),
      report("packages/shared/scripts/contract-source.mjs"),
    ]
    assert.equal(merge(), expected.join("\n"), "a missing desktop report is skipped")

    write("apps/desktop", report("__fixtures__/channel-staging.json").replaceAll("\n", "\r\n"))
    expected.splice(2, 0, report("apps/desktop/__fixtures__/channel-staging.json"))
    assert.equal(merge(), expected.join("\n"), "the desktop report comes before the shared report, with LF line ends")
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
