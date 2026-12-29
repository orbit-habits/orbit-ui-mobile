import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"

// The pool reads the saved weeks of the factory, so the test gets its own factory folder and never the weeks of this machine.
const root = mkdtempSync(join(tmpdir(), "agy-quotas-"))
mkdirSync(join(root, "state"))
process.env.ORBIT_FACTORY_ROOT = root
const weeksFile = join(root, "state", "weeks.json")
const { agyQuota, commandOf, home } = await import("./agent.mjs")
const { modelsOf, poolOf } = await import("./run.mjs")

const config = {
  accounts: [
    { name: "agy-gemini", engine: "agy", agents: 2 },
    { name: "agy-claude", engine: "agy", agents: 2 },
    { name: "secondary", engine: "claude", agents: 2, home: join(root, "secondary") },
  ],
  models: {
    "agy-gemini": [{ model: "gemini-4-carbon-medium" }],
    "agy-claude": Array(2).fill({ model: "claude-opus-5-5-high" }),
    claude: Array(2).fill({ model: "claude-opus-5-5" }),
  },
}
test("the active pool uses the weekly line for each Codex level", async () => {
  const { config: load } = await import("./shared.mjs")
  const active = load(root)
  const pool = poolOf(() => active, () => {})
  assert.deepEqual(active.accounts.map(account => account.engine), ["codex"])
  for (const level of [0, 1]) {
    const account = await pool.take(undefined, level)
    assert.equal(account.dayLine, true)
    assert.ok(modelsOf(active, account)[level].model)
    pool.give(account)
  }
  const budget = join(root, "codex-budget.json")
  writeFileSync(budget, JSON.stringify({ conserveUntil: Date.now() + 60_000 }))
  assert.equal(load(root).models.codex[0].model, active.economyModel)
  assert.deepEqual(load(root).models.codex[1], active.models.codex[1])
  const choice = join(root, "ai-provider.json")
  writeFileSync(choice, JSON.stringify({ provider: "claude" }))
  assert.deepEqual(load(root).accounts, active.claudeAccounts)
  assert.deepEqual(load(root).models, active.models)
  writeFileSync(choice, JSON.stringify({ provider: "codex" }))
  writeFileSync(budget, JSON.stringify({ conserveUntil: Date.now() - 1 }))
  assert.deepEqual(load(root), active)
})

test("the staging pass picks Codex when its saved session used Claude before the provider switch", async () => {
  const { config: load } = await import("./shared.mjs")
  const state = join(root, "staging")
  mkdirSync(state)
  const choice = join(state, "ai-provider.json")
  writeFileSync(choice, JSON.stringify({ provider: "claude" }))
  const [previous] = load(state).accounts
  assert.equal(previous.engine, "claude")
  const pool = poolOf(() => load(state), () => {})

  writeFileSync(choice, JSON.stringify({ provider: "codex" }))
  const current = load(state)
  const level = 1
  assert.ok(current.accounts.some((account) => modelsOf(current, account)[level]?.model))
  const account = await pool.take(previous.name, level)
  pool.give(account)
  const command = commandOf({ ...account, ...modelsOf(current, account)[level], cwd: state })
  assert.equal(command.program, "codex")
})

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

test("after a restart, an agy quota whose saved week is full rests until its reset, and its work starts on the next account at once", async () => {
  const day = 86_400_000
  const before = poolOf(() => config, () => {})
  before.read(agyAccounts[0], { used: 1, resetsAt: Date.now() + 4 * day })
  before.read(agyAccounts[1], { used: 1, resetsAt: Date.now() + 6 * day })

  const said = []
  const restarted = poolOf(() => config, (text) => said.push(text))
  const firstClaude = config.accounts.find(({ engine }) => engine === "claude")
  assert.equal((await restarted.take(undefined, 0)).name, firstClaude.name)
  assert.equal((await restarted.take(undefined, 1)).name, firstClaude.name)
  assert.match(said.join("\n"), /^agy-gemini used 100% of its week, so it rests until /m)
  assert.match(said.join("\n"), /^agy-claude used 100% of its week, so it rests until /m)

  // A week that has reset, or that still has room, gives the agy quota its work again.
  writeFileSync(weeksFile, JSON.stringify({ "agy-gemini": { used: 1, resetsAt: Date.now() - 1000 }, "agy-claude": { used: 0.8, resetsAt: Date.now() + day } }))
  const fresh = poolOf(() => config, () => {})
  assert.equal((await fresh.take(undefined, 0)).name, "agy-gemini")
  assert.equal((await fresh.take(undefined, 1)).name, "agy-claude")
  writeFileSync(weeksFile, "{}")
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

const live = JSON.parse(readFileSync(new URL("./config.json", import.meta.url), "utf8"))
const installed = live.accounts.filter(account => account.engine === "agy")
test("the installed agy knows each configured model and its weekly quota", { skip: !installed.length || !hasAgy }, () => {
  const known = run(["models"])
  const usage = run(["usage", "--json"])
  for (const account of installed) {
    for (const { model } of modelsOf(live, account)) {
      assert.match(known, new RegExp(`^${model}\\t`, "m"), `${account.name} runs ${model}, which agy does not list`)
      const quota = agyQuota(usage, model)
      assert.ok(quota.week, `agy gives no weekly reading for ${account.name}`)
      assert.ok(quota.week.used >= 0 && quota.week.used <= 1)
      assert.ok(quota.week.resetsAt > Date.now())
    }
  }
})
