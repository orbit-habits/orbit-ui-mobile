import assert from "node:assert/strict"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

/**
 * The whole-app pass before staging outlived the time of one agent run, so the factory threw its work away and staging got
 * no release (orbit-habits/orbit-tickets#3074). This runs the pass of `run.mjs` with a `claude` program that is still busy
 * when its time ends, and with the same session writes its result on the next run.
 */
test("a whole-app pass that its time stops goes on in the same session and ends with its result", async () => {
  const root = mkdtempSync(join(tmpdir(), "version-pass-"))
  const bin = join(root, "bin")
  const folder = join(root, "runs", "version")
  mkdirSync(bin, { recursive: true })
  mkdirSync(folder, { recursive: true })
  const event = (value) => `'${JSON.stringify(value)}'`
  writeFileSync(
    join(bin, "claude"),
    `#!/bin/sh
echo "$*" >> "${join(root, "calls.txt")}"
cat >> "${join(root, "prompts.txt")}"
echo "---" >> "${join(root, "prompts.txt")}"
echo ${event({ type: "system", subtype: "init", session_id: "pass" })}
case "$*" in
  *"--resume pass"*)
    printf '%s' '${JSON.stringify({ status: "done", summary: "used every screen", found: [] })}' > result.json
    echo ${event({ type: "result", session_id: "pass", is_error: false, result: "done" })}
    ;;
  *) sleep 60 ;;
esac
`,
  )
  // The factory reads the key of the AI evaluation with its AWS login. The pass here needs none.
  writeFileSync(join(bin, "aws"), "#!/bin/sh\nexit 1\n")
  for (const name of ["claude", "aws"]) chmodSync(join(bin, name), 0o755)
  const path = process.env.PATH
  process.env.PATH = `${bin}:${path}`
  process.env.ORBIT_FACTORY_ROOT = root
  try {
    const { poolOf, useWholeApp } = await import("./run.mjs")
    const settings = {
      accounts: [{ name: "claude-1", engine: "claude", home: join(root, "home"), agents: 1 }],
      models: { claude: [{ model: "m", effort: "high" }, { model: "m", effort: "high" }] },
    }
    const pool = poolOf(() => settings, () => {})
    const result = await useWholeApp({ folder, slot: 0, pool, begun: null, minutes: 0.03 })
    assert.deepEqual(result, { status: "done", summary: "used every screen", found: [] })
    const calls = readFileSync(join(root, "calls.txt"), "utf8").trim().split("\n")
    assert.equal(calls.length, 2)
    assert.ok(!calls[0].includes("--resume"))
    assert.ok(calls[1].includes("--resume pass"))
    const [first, second] = readFileSync(join(root, "prompts.txt"), "utf8").split("---\n")
    assert.ok(first.includes("Use the whole app before a version"))
    assert.ok(second.includes("go on to the end"))
    assert.deepEqual(JSON.parse(readFileSync(join(folder, "work.json"), "utf8")).session, { id: "pass", account: "claude-1" })
  } finally {
    process.env.PATH = path
    rmSync(root, { recursive: true, force: true })
  }
})
