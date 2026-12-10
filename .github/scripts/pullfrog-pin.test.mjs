import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import yaml from "js-yaml"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const PINNED = /^pullfrog\/pullfrog\/pinned@[0-9a-f]{40}$/
const isPullfrog = (uses) => typeof uses === "string" && /^pullfrog\/pullfrog(\/|@|$)/i.test(uses)

// The root action installs the newest npm release in ^<version> at run time, also on a SHA pin.
// The `pinned` action sets PULLFROG_EXACT_VERSION, so it installs the version of its own package.json.
export const badPullfrogUses = (workflow) => Object.entries(workflow.jobs ?? {}).flatMap(([job, { steps = [] }]) =>
  steps.filter((step) => isPullfrog(step.uses) && !PINNED.test(step.uses)).map((step) => `${job}: ${step.uses}`))

const workflowFiles = readdirSync(join(root, ".github/workflows")).filter((name) => /\.ya?ml$/.test(name))
const read = (name) => yaml.load(readFileSync(join(root, ".github/workflows", name), "utf8"))

test("every pullfrog/pullfrog step of a workflow is the pinned action at a 40 character SHA", () => {
  const found = workflowFiles.flatMap((name) => {
    const workflow = read(name)
    return Object.values(workflow.jobs ?? {}).flatMap(({ steps = [] }) => steps.filter((step) => isPullfrog(step.uses)).map(() => name))
  })
  assert.deepEqual(found, ["pullfrog.yml"], "the Pullfrog workflow is the only caller")
  for (const name of workflowFiles) assert.deepEqual(badPullfrogUses(read(name)), [], name)
})

test("the guard fails on each unfrozen form", () => {
  const sha = "b11d5d102880961dfd3efc685383784cf8d14b09"
  const workflowWith = (uses) => ({ jobs: { pullfrog: { steps: [{ name: "Run agent", uses }] } } })
  assert.deepEqual(badPullfrogUses(workflowWith(`pullfrog/pullfrog/pinned@${sha}`)), [])
  for (const uses of [
    `pullfrog/pullfrog@${sha}`,
    "pullfrog/pullfrog/pinned@v0",
    `pullfrog/pullfrog/pinned@${sha.slice(1)}`,
    `pullfrog/pullfrog/pinned@${sha}0`,
    `pullfrog/pullfrog/pinned@${sha.toUpperCase()}`,
    `Pullfrog/Pullfrog@${sha}`,
    "pullfrog/pullfrog@v0",
  ]) assert.deepEqual(badPullfrogUses(workflowWith(uses)), [`pullfrog: ${uses}`], uses)
})
