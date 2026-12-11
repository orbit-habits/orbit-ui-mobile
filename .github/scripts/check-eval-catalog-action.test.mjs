import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import test from "node:test"
import yaml from "js-yaml"

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const steps = yaml.load(readFileSync(join(root, ".github/actions/check-eval-catalog/action.yml"), "utf8")).runs.steps
const paths = steps.find((step) => step.id === "paths")
const exporter = steps.find((step) => step.run?.includes("generate-catalog.mjs --check"))
const git = (directory, ...arguments_) => execFileSync("git", arguments_, { cwd: directory, stdio: ["ignore", "pipe", "pipe"] })

// Runs the path filter as the runner runs a `shell: bash` step (bash --noprofile --norc -eo pipefail {0}) on a pull
// request merge commit whose change edits `edited` and adds `extra` files that sort after every input.
function gate({ edited, extra, event = "pull_request" }) {
  const directory = mkdtempSync(join(tmpdir(), "eval-catalog-gate-"))
  try {
    mkdirSync(join(directory, "evals/astra"), { recursive: true })
    mkdirSync(join(directory, "zz-bulk"), { recursive: true })
    git(directory, "init", "-q")
    git(directory, "config", "user.email", "test@example.invalid")
    git(directory, "config", "user.name", "Test")
    writeFileSync(join(directory, "evals/astra/catalog.yaml"), "apiCommit: a\n")
    writeFileSync(join(directory, "README.md"), "base\n")
    git(directory, "add", ".")
    git(directory, "commit", "-qm", "base")
    if (edited) writeFileSync(join(directory, edited), "changed\n")
    for (let index = 0; index < extra; index += 1) {
      writeFileSync(join(directory, "zz-bulk", `a-long-name-of-a-file-that-a-format-pass-touches-${String(index).padStart(5, "0")}-${"x".repeat(60)}.txt`), "bulk\n")
    }
    git(directory, "add", "-A")
    git(directory, "commit", "-qm", "change", "--allow-empty")
    const output = join(directory, "github-output.txt")
    writeFileSync(output, "")
    const run = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", paths.run], {
      cwd: directory, encoding: "utf8", env: { ...process.env, EVENT_NAME: event, GITHUB_OUTPUT: output },
    })
    assert.equal(run.status, 0, run.stderr)
    return readFileSync(output, "utf8").trim()
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test("the exporter check runs only when the filter finds a change of the catalog or of an input", () => {
  assert.equal(exporter.if, "steps.paths.outputs.changed == 'true'")
  assert.equal(gate({ edited: "evals/astra/catalog.yaml", extra: 0 }), "changed=true")
  assert.equal(gate({ edited: "README.md", extra: 0 }), "changed=false")
  assert.equal(gate({ extra: 0, event: "workflow_dispatch" }), "changed=true")
})

// grep -q exits at the first match, and git diff then dies of SIGPIPE. Under pipefail that fails the pipeline, so the
// gate took the else branch and skipped the check although the catalog changed. Above the 64 KiB pipe buffer it did so every time.
test("a change of the catalog still runs the check when the diff lists more than the 64 KiB pipe buffer", () => {
  assert.equal(gate({ edited: "evals/astra/catalog.yaml", extra: 1100 }), "changed=true")
})

test("a large change that touches no input still skips the check", () => {
  assert.equal(gate({ extra: 1100 }), "changed=false")
})
