import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { parse } from "yaml"
import { commandsOf, partOf } from "./check.mjs"
import { scriptTestsOf } from "./proof.mjs"

const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
const workflow = (name) => parse(readFileSync(join(ui, ".github", "workflows", name), "utf8"))
const CHROMIUM = "./.github/actions/install-playwright-chromium"
const TOOLS_RUN = 'node --test "tools/*.test.mjs"'
const toolsTests = readdirSync(join(ui, "tools")).filter((file) => file.endsWith(".test.mjs")).map((file) => `tools/${file}`)

test("the proof accepts the guard tests of tools/ as flows", () => {
  assert.ok(toolsTests.length > 0)
  assert.deepEqual(scriptTestsOf(toolsTests), toolsTests)
})

test("the main suites run the guard tests of tools/ in a job that has Chromium", () => {
  const jobs = Object.entries({ ...workflow("test.yml").jobs, ...workflow("guards.yml").jobs })
  const running = jobs.filter(([, job]) => job.steps.some((step) => step.run?.trim() === TOOLS_RUN))
  assert.equal(running.length, 1, `one job of test.yml or guards.yml runs ${TOOLS_RUN}`)
  const [, job] = running[0]
  const steps = job.steps.map((step) => step.uses ?? step.run?.trim())
  assert.ok(steps.indexOf(CHROMIUM) >= 0 && steps.indexOf(CHROMIUM) < steps.indexOf(TOOLS_RUN), "Chromium is installed before the guard tests of tools/")
})

test("a pull request that changes tools/ runs its guard tests on the check part that has Chromium", () => {
  const roots = { ui: "/ui", api: "/api", landing: "/landing" }
  const commands = commandsOf({ ui: ["tools/check-empty-catch.mjs"] }, roots)
  const tools = commands.find(({ program, args }) => program === "node" && args.join(" ") === "--test tools/*.test.mjs")
  assert.ok(tools, "check.mjs runs the guard tests of tools/ for a change of tools/")
  assert.equal(commandsOf({ ui: ["README.md"] }, roots).some(({ name }) => name === tools.name), false)

  const check = workflow("ci.yml").jobs.check
  const chromium = check.steps.find((step) => step.uses === CHROMIUM)
  const part = /^matrix\.part == '([^']+)'$/.exec(chromium?.if ?? "")?.[1]
  assert.ok(part, "one check part installs Chromium")
  const selecting = check.strategy.matrix.include.filter(({ only }) => partOf(commands, { only }).some(({ name }) => name === tools.name))
  assert.deepEqual(selecting.map(({ part: name }) => name), [part])
})
