import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const SHA = "21fb78036565ad10b0bab8cfece5d95e9bcf704a"
// The root action installs the newest npm release in its range. Only the pinned action installs the release of its SHA.
const PINNED = /^pullfrog\/pullfrog\/pinned@[0-9a-f]{40}$/
const PULLFROG = /^pullfrog\/pullfrog(?:[/@]|$)/i

// Each `uses:` value of a workflow or a local action, with the quotes and the trailing comment removed.
const usesValues = (text) => [...text.matchAll(/^[ \t]*(?:-[ \t]+)?["']?uses["']?[ \t]*:[ \t]*(?:"([^"]*)"|'([^']*)'|([^\s#]+))/gm)]
  .map((match) => (match[1] ?? match[2] ?? match[3]).trim())
// The refs of pullfrog/pullfrog that are not the pinned form with a 40 character SHA.
const unpinned = (text) => usesValues(text).filter((value) => PULLFROG.test(value) && !PINNED.test(value))

const files = [
  ...readdirSync(join(root, ".github/workflows")).filter((name) => /\.ya?ml$/.test(name)).map((name) => `.github/workflows/${name}`),
  ...readdirSync(join(root, ".github/actions"), { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .flatMap((entry) => readdirSync(join(root, ".github/actions", entry.name)).filter((name) => /^action\.ya?ml$/.test(name)).map((name) => `.github/actions/${entry.name}/${name}`)),
]
const read = (path) => readFileSync(join(root, path), "utf8")

test("every uses of pullfrog/pullfrog in a workflow or a local action is the pinned form with a 40 character SHA", () => {
  for (const file of files) assert.deepEqual(unpinned(read(file)), [], file)
})

test("the Run agent step of pullfrog.yml uses the pinned action", () => {
  const text = read(".github/workflows/pullfrog.yml")
  assert.deepEqual(usesValues(text).filter((value) => PULLFROG.test(value)), [`pullfrog/pullfrog/pinned@${SHA}`])
  assert.doesNotMatch(text, /pullfrog\/pullfrog@/)
})

test("the guard fails on the root action, a tag, a branch and a short SHA", () => {
  const line = (ref) => `    steps:\n      - name: Run agent\n        uses: ${ref}\n`
  for (const ref of [
    `pullfrog/pullfrog@${SHA}`,
    "pullfrog/pullfrog/pinned@v0",
    "pullfrog/pullfrog/pinned@main",
    `pullfrog/pullfrog/pinned@${SHA.slice(0, 39)}`,
    `pullfrog/pullfrog/pinned@${SHA}0`,
    `pullfrog/pullfrog/pinned@${SHA.toUpperCase()}`,
    "pullfrog/pullfrog/pinned",
    "pullfrog/pullfrog",
    `Pullfrog/Pullfrog@${SHA}`,
    `"pullfrog/pullfrog@${SHA}"`,
  ]) assert.equal(unpinned(line(ref)).length, 1, ref)
  assert.deepEqual(unpinned(line(`pullfrog/pullfrog/pinned@${SHA} # release 0.1.175`)), [])
  assert.deepEqual(unpinned(line("actions/checkout@v7")), [])
})

test("the Checks job of test.yml runs the pin test", () => {
  assert.ok(read(".github/workflows/test.yml").includes(".github/scripts/pullfrog-pin.test.mjs"))
})
