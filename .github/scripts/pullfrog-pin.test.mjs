import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import yaml from "js-yaml"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const PINNED = /^pullfrog\/pullfrog\/pinned@[0-9a-f]{40}$/
const SHA = "21fb78036565ad10b0bab8cfece5d95e9bcf704a"

// The root action reads ^<version> at run time and installs the newest npm release in that range. Only the pinned action
// sets PULLFROG_EXACT_VERSION, so only it runs the release that package.json holds at the pinned commit. Every `uses` of
// pullfrog/pullfrog in a workflow must be the pinned form with a full commit SHA.
export function pullfrogUses(document) {
  const jobs = Object.values(document?.jobs ?? {})
  return jobs.flatMap((job) => [job.uses, ...(job.steps ?? []).map((step) => step.uses)]).filter((use) => typeof use === "string" && /^pullfrog\/pullfrog(\/|@|$)/i.test(use))
}

export function pullfrogPinGuard(workflows) {
  for (const [file, text] of Object.entries(workflows)) {
    for (const use of pullfrogUses(yaml.load(text))) {
      assert.match(use, PINNED, `${file}: ${use} must be pullfrog/pullfrog/pinned@<40 character lower case SHA>`)
    }
  }
}

const directory = join(root, ".github/workflows")
const current = Object.fromEntries(
  readdirSync(directory)
    .filter((file) => /\.ya?ml$/.test(file))
    .map((file) => [file, readFileSync(join(directory, file), "utf8")]),
)
const workflowWith = (uses) => `name: Pullfrog\non: workflow_dispatch\njobs:\n  pullfrog:\n    runs-on: ubuntu-latest\n    steps:\n      - name: Run agent\n        uses: ${uses}\n`

test("each pullfrog/pullfrog use in a workflow is the pinned action at a full commit SHA", () => {
  assert.ok(pullfrogUses(yaml.load(current["pullfrog.yml"])).length > 0, "pullfrog.yml holds the Run agent step")
  pullfrogPinGuard(current)
})

test("the Run agent step of pullfrog.yml matches the pinned form", () => {
  const steps = yaml.load(current["pullfrog.yml"]).jobs.pullfrog.steps
  const step = steps.find((candidate) => candidate.name === "Run agent")
  assert.match(step.uses, /^pullfrog\/pullfrog\/pinned@[0-9a-f]{40}$/)
})

test("the guard passes on the pinned form", () => {
  pullfrogPinGuard({ "pullfrog.yml": workflowWith(`pullfrog/pullfrog/pinned@${SHA}`) })
})

test("the guard fails on a root action pin, a moving ref and a short SHA", () => {
  for (const uses of [
    `pullfrog/pullfrog@${SHA}`,
    "pullfrog/pullfrog/pinned@v0",
    `pullfrog/pullfrog/pinned@${SHA.slice(0, 39)}`,
    `pullfrog/pullfrog/pinned@${SHA}0`,
    `pullfrog/pullfrog/pinned@${SHA.toUpperCase()}`,
    "pullfrog/pullfrog/pinned",
    "pullfrog/pullfrog@v0",
    `Pullfrog/Pullfrog@${SHA}`,
  ]) {
    assert.throws(() => pullfrogPinGuard({ "pullfrog.yml": workflowWith(uses) }), assert.AssertionError, uses)
  }
})

test("the guard fails on a second workflow that uses the root action", () => {
  assert.throws(() => pullfrogPinGuard({ ...current, "other.yml": workflowWith(`pullfrog/pullfrog@${SHA}`) }), assert.AssertionError)
})

test("the guard fails on a reusable workflow job that names the root action", () => {
  const text = `name: Reuse\non: workflow_dispatch\njobs:\n  call:\n    uses: pullfrog/pullfrog@${SHA}\n`
  assert.throws(() => pullfrogPinGuard({ "reuse.yml": text }), assert.AssertionError)
})

test("the Test workflow runs this test", () => {
  const steps = Object.values(yaml.load(readFileSync(join(root, ".github/workflows/test.yml"), "utf8")).jobs).flatMap((job) => job.steps ?? [])
  assert.ok(steps.some((step) => (step.run ?? "").includes(".github/scripts/pullfrog-pin.test.mjs")))
})
