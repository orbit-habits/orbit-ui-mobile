import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
const web = join(ui, "apps", "web")

const projectsOf = (files, env = {}) => {
  const result = spawnSync(join(ui, "node_modules", ".bin", "playwright"), ["test", "-c", "playwright.flows.config.ts", "--list", "--reporter=json", ...files], {
    cwd: web,
    env: { ...process.env, FLOW_BASE_URL: "http://localhost:3100", ...env },
    encoding: "utf8",
  })
  assert.equal(result.status, 0, result.stderr)
  const projects = new Map()
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) for (const { projectName } of spec.tests) projects.set(spec.file, projectName)
    for (const child of suite.suites ?? []) walk(child)
  }
  for (const suite of JSON.parse(result.stdout).suites) walk(suite)
  return projects
}

// The spec turns a flag of the shared database off, so no other flow may run next to it, whichever files a run names.
test("the summary card flow runs alone after the others when several flows are named", () => {
  const projects = projectsOf(["e2e/flows/summary-card-height.spec.ts", "e2e/flows/log-habit.spec.ts", "e2e/flows/create-habit.spec.ts"], { FLOW_EVERY: "0" })
  assert.equal(projects.get("summary-card-height.spec.ts"), "global-flag")
  assert.equal(projects.get("log-habit.spec.ts"), "parallel")
  assert.equal(projects.get("create-habit.spec.ts"), "parallel")
})
