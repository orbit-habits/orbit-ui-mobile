import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"
import { test } from "node:test"
import { parse } from "yaml"

// Ticket 3080: orbit-api #1561 added a check of the recorded Terraform provider schema against the live one. It fails in CI
// unless terraform is on the PATH and `infra` is initialized, and the Unit Tests job of test.yml did neither, so main went red.
// This test runs the steps of that job that touch Terraform and the infra scripts, in a fresh clone of the API checkout, as CI does.
const api = resolve(process.env.ORBIT_API ?? join(import.meta.dirname, "..", "..", "api"))
const INFRA_STEP = "Test infra scripts with coverage"
const SETUP_TERRAFORM = "hashicorp/setup-terraform@"

const workflow = (root, name) => parse(readFileSync(join(root, ".github", "workflows", name), "utf8"))
const terraformVersion = () => /Terraform v(\S+)/.exec(spawnSync("terraform", ["version"], { encoding: "utf8" }).stdout ?? "")?.[1]

const missing = !existsSync(join(api, "infra", "plan-fixtures.test.mjs"))
  ? "the API checkout with infra/plan-fixtures.test.mjs is not next to this one"
  : !terraformVersion()
    ? "terraform is not installed"
    : false

const git = (cwd, ...args) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" })
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`)
  return result.stdout.trim()
}

/**
 * Runs the steps of the Unit Tests job up to the infra scripts step. A setup-terraform step puts the installed terraform on the
 * PATH, so before it a `terraform` that is not found stands first on the PATH, as on a runner with no Terraform. A run step runs
 * when it names terraform or the infra scripts and does not need .NET.
 */
function runInfraSteps(root) {
  const steps = workflow(root, "test.yml").jobs["unit-tests"].steps
  const last = steps.findIndex((step) => step.name === INFRA_STEP)
  assert.notEqual(last, -1, `test.yml has no "${INFRA_STEP}" step`)
  const noTerraform = join(root, "..", "no-terraform")
  mkdirSync(noTerraform)
  writeFileSync(join(noTerraform, "terraform"), "#!/bin/sh\necho 'terraform: command not found' >&2\nexit 127\n")
  chmodSync(join(noTerraform, "terraform"), 0o755)
  let terraform = false
  const outputs = []
  for (const step of steps.slice(0, last + 1)) {
    if (step.uses?.startsWith(SETUP_TERRAFORM)) {
      assert.equal(String(step.with?.terraform_version), terraformVersion(), "test.yml pins the terraform version that this machine runs")
      terraform = true
    }
    if (!step.run || /\bdotnet\b/.test(step.run) || !/terraform|infra\//.test(step.run)) continue
    const env = { ...process.env, CI: "true", PATH: terraform ? process.env.PATH : `${noTerraform}${delimiter}${process.env.PATH}` }
    delete env.NODE_TEST_CONTEXT
    const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", step.run], { cwd: root, env, encoding: "utf8", maxBuffer: 1 << 28, timeout: 600_000 })
    outputs.push(`${step.name}:\n${result.stdout}\n${result.stderr}`)
    if (result.status !== 0) return { ok: false, output: outputs.join("\n") }
  }
  return { ok: true, output: outputs.join("\n") }
}

test("the Unit Tests job of test.yml runs the infra scripts green, the live provider schema check included", { skip: missing, timeout: 900_000 }, () => {
  const scratch = mkdtempSync(join(tmpdir(), "api-infra-tests-ci-"))
  try {
    const root = join(scratch, "api")
    git(scratch, "clone", "-q", "--no-checkout", api, root)
    git(root, "checkout", "-q", "--detach", git(api, "rev-parse", "HEAD"))
    const guards = workflow(root, "guards.yml").jobs
    const pinned = Object.values(guards).flatMap((job) => job.steps ?? []).find((step) => step.uses?.startsWith(SETUP_TERRAFORM))?.with?.terraform_version
    assert.equal(String(pinned), terraformVersion(), "guards.yml and this machine run the same terraform")
    const { ok, output } = runInfraSteps(root)
    assert.ok(ok, output.slice(-6000))
    assert.match(output, /✔ the record equals the live schema of the pinned providers/, "the live schema check did not pass")
    assert.doesNotMatch(output, /﹣ the record equals the live schema/, "the live schema check was skipped")
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
})
