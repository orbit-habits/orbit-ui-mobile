// The root pullfrog action installs the newest npm release in its range at run time, even from a SHA pin. Only the
// `pinned` action at a full commit SHA installs the one release of that commit, and the step holds the Claude token.
import assert from "node:assert/strict"
import test from "node:test"
import { readTree } from "./cache-inventory.mjs"

const PINNED = /^pullfrog\/pullfrog\/pinned@[0-9a-f]{40}$/

// GitHub reads an owner and a repository name without regard to case.
const pullfrogUses = ({ workflows, actions }) => [
  ...workflows.flatMap(({ jobs }) => Object.values(jobs).flatMap((job) => [job.uses, ...(job.steps ?? []).map((step) => step.uses)])),
  ...actions.flatMap(({ steps }) => steps.map((step) => step.uses)),
].filter((uses) => /^pullfrog\/pullfrog[/@]/i.test(uses ?? ""))

const guard = (tree) => {
  const uses = pullfrogUses(tree)
  assert.ok(uses.length > 0, "the guard found no pullfrog step to check")
  for (const value of uses) assert.match(value, PINNED, `${value}: use pullfrog/pullfrog/pinned@<40 character SHA>`)
}

const withStep = (uses) => readTree({
  ".github/workflows/extra.yml": `on: workflow_dispatch\njobs:\n  review:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: ${uses}\n`,
})

test("every pullfrog step runs the pinned action at a full commit SHA", () => {
  guard(readTree())
})

test("the guard rejects every other form of a pullfrog step", () => {
  const sha = "0123456789abcdef0123456789abcdef01234567"
  for (const uses of [
    `pullfrog/pullfrog@${sha}`,
    `Pullfrog/Pullfrog@${sha}`,
    "pullfrog/pullfrog/pinned@v0",
    `pullfrog/pullfrog/pinned@${sha.slice(1)}`,
    `pullfrog/pullfrog/pinned@${sha}0`,
  ]) {
    assert.throws(() => guard(withStep(uses)), /use pullfrog\/pullfrog\/pinned/, uses)
  }
})
