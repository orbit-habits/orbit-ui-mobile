import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"
import { agyQuota, commandOf, home } from "./agent.mjs"
import { modelsOf, poolOf } from "./run.mjs"

const config = JSON.parse(readFileSync(new URL("./config.json", import.meta.url), "utf8"))
const agyAccounts = config.accounts.filter((account) => account.engine === "agy")
const run = (args) => execFileSync("agy", args, { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "ignore"] })
const hasAgy = (() => {
  try {
    run(["--help"])
    return true
  } catch {
    return false
  }
})()

test("the factory gives work to the Gemini quota of agy first, then to its Claude quota, and to the Claude accounts only after both", async () => {
  assert.deepEqual(
    agyAccounts.map(({ name }) => name),
    ["agy-gemini", "agy-claude"],
  )
  const firstClaude = config.accounts.findIndex(({ engine }) => engine === "claude")
  assert.ok(config.accounts.indexOf(agyAccounts[1]) < firstClaude)

  const pool = poolOf(() => config, () => {})
  const taken = []
  const places = agyAccounts.reduce((sum, account) => sum + account.agents, 0)
  for (let index = 0; index <= places; index += 1) taken.push((await pool.take(undefined, 0)).name)
  assert.deepEqual(taken, [
    ...Array(agyAccounts[0].agents).fill("agy-gemini"),
    ...Array(agyAccounts[1].agents).fill("agy-claude"),
    config.accounts[firstClaude].name,
  ])

  // An empty Gemini quota hands its work to the Claude quota of the same login.
  const resting = poolOf(() => config, () => {})
  const gemini = await resting.take(undefined, 0)
  resting.give(gemini, Date.now() + 60 * 60_000)
  assert.equal((await resting.take(undefined, 0)).name, "agy-claude")
  // The Claude quota also takes a second attempt and a review.
  assert.equal((await resting.take(undefined, 1)).name, "agy-claude")
})

test("each quota of agy runs its own models, and no factory account uses the primary Claude login of the owner", () => {
  const [gemini, claude] = agyAccounts.map((account) => modelsOf(config, account))
  assert.ok(gemini.length > 0 && gemini.every(({ model }) => model.startsWith("gemini")))
  assert.ok(claude.length > 0 && claude.every(({ model }) => model.startsWith("claude")))
  for (const { model } of [...gemini, ...claude]) {
    const command = commandOf({ engine: "agy", model, cwd: "/w" })
    assert.equal(command.program, "agy")
    assert.equal(command.args[command.args.indexOf("--model") + 1], model)
  }
  const homes = config.accounts.filter(({ home: folder }) => folder).map(({ home: folder }) => home(folder))
  assert.ok(!homes.includes(home("~/.claude")))
})

test("the installed agy knows each model of the factory, and its usage gives a week for each of the two quotas", { skip: !hasAgy && "agy is not installed on this machine" }, () => {
  const known = run(["models"])
  const usage = run(["usage", "--json"])
  for (const account of agyAccounts) {
    for (const { model } of modelsOf(config, account)) {
      assert.match(known, new RegExp(`^${model}\\t`, "m"), `${account.name} runs ${model}, which agy does not list`)
      const quota = agyQuota(usage, model)
      assert.ok(quota.week, `agy gives no weekly reading for ${account.name}`)
      assert.ok(quota.week.used >= 0 && quota.week.used <= 1)
      assert.ok(quota.week.resetsAt > Date.now())
    }
  }
})
