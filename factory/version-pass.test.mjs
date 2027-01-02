import assert from "node:assert/strict"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"

/** `run.mjs` reads its root once, so each pass of this file has its own folder under one root. */
const root = mkdtempSync(join(tmpdir(), "version-pass-"))
process.env.ORBIT_FACTORY_ROOT = root
after(() => rmSync(root, { recursive: true, force: true }))

const event = (value) => `'${JSON.stringify(value)}'`
const RESULT = { status: "done", summary: "used every screen", found: [] }
const WRITE_RESULT = `printf '%s' '${JSON.stringify(RESULT)}' > result.json`

/**
 * Runs the whole-app pass of `run.mjs` with a `codex` program whose first run does `first` and whose next run in the same
 * session writes the result. It returns the result of the pass, the arguments of each run and the prompt of each run.
 */
async function passWith(name, first) {
  const place = join(root, name)
  const bin = join(place, "bin")
  const folder = join(place, "runs", "version")
  mkdirSync(bin, { recursive: true })
  mkdirSync(folder, { recursive: true })
  writeFileSync(
    join(bin, "codex"),
    `#!/bin/sh
echo "$*" >> "${join(place, "calls.txt")}"
cat >> "${join(place, "prompts.txt")}"
echo "---" >> "${join(place, "prompts.txt")}"
echo ${event({ type: "thread.started", thread_id: "pass" })}
case "$*" in
  *"exec resume "*" pass -"*)
    ${WRITE_RESULT}
    echo ${event({ type: "turn.completed" })}
    ;;
  *) ${first} ;;
esac
`,
  )
  // The factory reads the key of the AI evaluation with its AWS login. The pass here needs none.
  writeFileSync(join(bin, "aws"), "#!/bin/sh\nexit 1\n")
  for (const program of ["codex", "aws"]) chmodSync(join(bin, program), 0o755)
  const path = process.env.PATH
  process.env.PATH = `${bin}:${path}`
  try {
    const { poolOf, useWholeApp } = await import("./run.mjs")
    const settings = {
      accounts: [{ name: "codex", engine: "codex", home: join(place, "home"), agents: 1 }],
      models: { codex: [{ model: "m", effort: "high" }, { model: "m", effort: "high" }] },
    }
    const pool = poolOf(() => settings, () => {}, async () => Promise.reject(new Error("no account")))
    const result = await useWholeApp({ folder, slot: 0, pool, begun: null, minutes: 0.03 })
    return {
      result,
      calls: readFileSync(join(place, "calls.txt"), "utf8").trim().split("\n"),
      prompts: readFileSync(join(place, "prompts.txt"), "utf8").split("---\n"),
      work: JSON.parse(readFileSync(join(folder, "work.json"), "utf8")),
    }
  } finally {
    process.env.PATH = path
  }
}

/**
 * The whole-app pass before staging outlived the time of one agent run, so the factory threw its work away and staging got
 * no release (orbit-habits/orbit-tickets#3074). Here the first run is still busy when its time ends.
 */
test("a whole-app pass that its time stops goes on in the same session and ends with its result", async () => {
  const { result, calls, prompts, work } = await passWith("late", "sleep 60")
  assert.deepEqual(result, RESULT)
  assert.equal(calls.length, 2)
  assert.ok(!calls[0].includes("resume"))
  assert.match(calls[1], /exec resume .* pass -$/)
  assert.ok(prompts[0].includes("Use the whole app before a version"))
  assert.ok(prompts[1].includes("go on to the end"))
  assert.deepEqual(work.session, { id: "pass", account: "codex" })
})

/**
 * On 2026-12-28 the agent of the pass gave the phones to a helper agent and ended its turn to wait for it. The end of the turn
 * stopped the helper, the agent wrote no `result.json`, and staging got no release (orbit-habits/orbit-tickets#3229).
 * Here the first run ends its turn with no result, as that run did.
 */
test("a whole-app pass that ends its turn with no result goes on in the same session and ends with its result", async () => {
  const waits = "The phones are busy with the helper agent's flows, so I'll wait for its report."
  const { result, calls, prompts } = await passWith("ended", `echo ${event({ type: "item.completed", item: { type: "agent_message", text: waits } })}; echo ${event({ type: "turn.completed" })}`)
  assert.deepEqual(result, RESULT)
  assert.equal(calls.length, 2)
  assert.match(calls[1], /exec resume .* pass -$/)
  assert.ok(prompts[1].includes("`result.json`"))
  assert.ok(prompts[1].includes("helper agent"))
})
