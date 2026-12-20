/** Table tests of the staging proof: its item and records, the answer line of a run, its order, its invocation, and the read of the commit that staging serves. */

import { chmodSync, mkdirSync, writeFileSync } from "node:fs"
import { delimiter, join } from "node:path"

import { PROOF_ITEM, PROOF_LIMITS, PROOF_RECORDS, parseProofAnswer, proofOrder, stagingServes } from "../lib/staging-proof.mjs"
import { ACCOUNTS_PARAMETER, BYPASS_PARAMETER, EMAIL_PARAMETER, SSM_PARAMETERS, SSM_REGION, runStagingSmokeProbe, smokeAccountCode } from "../lib/staging-smoke-sign-in.mjs"
import { CODE_WORKER_DENY, WORKER_LIMITS, WORKER_MODEL, proofInvocation } from "../lib/worker.mjs"
import { T, realOrchestratorConfig, root, run as runTool, same, stage, stageRepo } from "./_harness.mjs"

const SHA = "a".repeat(40)
const SECRET_BYPASS = "bypass-secret-64-characters-value-0123456789abcdef0123456789abcd"
const SECRET_CODE = "482917"
const OTHER_CODE = "913746"
const SECRET_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJzbW9rZS11c2VyIn0.signatureValue123"
const SECRET_REFRESH = "refresh-token-secret-value-987654321"
const SMOKE_EMAIL = "smoke-staging@example.test"
const SECRETS = [SECRET_BYPASS, SECRET_CODE, OTHER_CODE, SECRET_TOKEN, SECRET_REFRESH]
const holdsNoSecret = (text) => SECRETS.every((secret) => !text.includes(secret))
const ssmPayload = (overrides = {}) => {
  const map = { [BYPASS_PARAMETER]: SECRET_BYPASS, [EMAIL_PARAMETER]: SMOKE_EMAIL, [ACCOUNTS_PARAMETER]: `other@example.test:${OTHER_CODE},${SMOKE_EMAIL}:${SECRET_CODE}:pro`, ...overrides }
  return JSON.stringify({ Parameters: Object.entries(map).filter(([, v]) => v !== null).map(([Name, Value]) => ({ Name, Type: "SecureString", Value })), InvalidParameters: [] })
}

export const cases = async () => {
  same("staging-proof: only a proof item with a text is one", ["proof: bulk-80", "Proof:owner-water", "proof:", "owner-work: emulator", "add a proof: here"].map((item) => PROOF_ITEM.test(item)), [true, true, false, false, false])
  same("staging-proof: only the passed record is an owner-work-done comment", Object.values(PROOF_RECORDS).map((record) => [record.kind, record.line(9)]), [["owner-work-done", "Proof passed for #9"], ["proof-failed", "Proof failed for #9"], ["proof-blocked", "Proof blocked for #9"]])
  same("staging-proof: a proof run gets longer clocks than a worker", [PROOF_LIMITS.hardCeilingMs > WORKER_LIMITS.hardCeilingMs, PROOF_LIMITS.noProgressMs > WORKER_LIMITS.noProgressMs], [true, true])
  const home = join(root, "staging-proof-home")
  mkdirSync(join(home, ".claude", "skills"), { recursive: true })
  const { command } = proofInvocation({ home, parentEnvironment: {}, token: "t" })
  const settings = JSON.parse(command.args[command.args.indexOf("--settings") + 1])
  same("staging-proof: a proof run uses the worker model, the limits of a code worker and no Stop gate", [command.args[command.args.indexOf("--model") + 1], CODE_WORKER_DENY.every((rule) => settings.permissions.deny.includes(rule)), Object.keys(settings.hooks).sort()], [WORKER_MODEL, true, ["PostToolUse", "PreToolUse"]])
  same("staging-proof: a Measured line with on <where> passes", parseProofAnswer("log\nMeasured: 12/12 on staging"), { outcome: "passed", text: "Measured: 12/12 on staging" })
  same("staging-proof: a Measured line with no place is blocked", parseProofAnswer("Measured: 12/12").outcome, "blocked")
  same("staging-proof: the last answer line decides", parseProofAnswer("Measured: 1 on staging\nFailed: 3 of 12 missed").outcome, "failed")
  same("staging-proof: no answer line is blocked", parseProofAnswer("done").outcome, "blocked")
  const order = proofOrder({ ticket: { number: 7, title: "T", repoKey: "api" }, pull: { number: 9, mergeCommit: { oid: SHA } }, items: ["proof: bulk-80 at 80/80"], measure: "none" })
  same("staging-proof: the order names the merge and the item without its prefix", [order.includes(SHA), order.includes("- bulk-80 at 80/80")], [true, true])
  const env = (commit, files = [], status = "behind") => ({ fetchJson: async (url, { headers }) => ({ body: { commit, headers } }), gh: async () => status, slugOf: () => "o/r", releasePorts: { changedFiles: async () => files } })
  same("staging-proof: staging serves its own merge commit", await stagingServes(env(SHA), "api", SHA), true)
  same("staging-proof: an API that serves an older commit does not serve the merge", await stagingServes(env("b".repeat(40)), "api", SHA), false)
  same("staging-proof: a web merge that changes no web file needs no release", await stagingServes(env("b".repeat(40), ["tools/drive.mjs"]), "ui", SHA), true)
  same("staging-proof: a landing merge waits for no staging", await stagingServes(env(null), "landing", SHA), true)
  same("staging-proof: a served commit that holds the merge serves it", await stagingServes(env("b".repeat(40), [], "ahead"), "api", SHA), true)
  same("staging-proof: a web merge with a web change, or with too many files to read, needs a release", [await stagingServes(env("b".repeat(40), ["apps/web/app/page.tsx"]), "ui", SHA), await stagingServes(env("b".repeat(40), null), "ui", SHA)], [false, false])
  same("staging-proof: a health answer with no commit is an error", await stagingServes(env(null), "api", SHA).catch((error) => error.message), "the api staging health answer names no commit")
  T("staging-proof: proofOrder names the staging smoke sign-in script", order.includes("node tools/lib/staging-smoke-sign-in.mjs"))
  same("staging-proof: smokeAccountCode matches email case-insensitively with optional :pro and requires 6 ASCII digits", [
    smokeAccountCode("  SMOKE-STAGING@example.test ", `a@b.test:12,smoke-staging@example.test:bad,smoke-staging@example.test:${SECRET_CODE}:pro`),
    smokeAccountCode(SMOKE_EMAIL, `${SMOKE_EMAIL}:12345`),
    smokeAccountCode(SMOKE_EMAIL, `${SMOKE_EMAIL}:1234567`),
    smokeAccountCode("", `${SMOKE_EMAIL}:${SECRET_CODE}`),
  ], [SECRET_CODE, null, null, null])

  const probeScript = stage("staging-proof/fake-probe.mjs", 'console.log("ok")')
  const okRun = (probeStdout = '{"stage":"schedule","correct":50}\n') => {
    const calls = []
    const run = async (file, args, options) => {
      calls.push({ file, args, env: options?.env })
      return file === "aws" ? { status: 0, stdout: ssmPayload(), stderr: "", timedOut: false, error: null } : { status: 0, stdout: probeStdout, stderr: "", timedOut: false, error: null }
    }
    return { calls, run }
  }
  const okFetch = () => {
    const requests = []
    const fetcher = async (url, options) => {
      requests.push({ url: String(url), method: options.method, headers: options.headers, redirect: options.redirect, body: JSON.parse(options.body) })
      return String(url).endsWith("/send-code") ? Response.json({ message: "Verification code sent" }) : Response.json({ token: SECRET_TOKEN, refreshToken: SECRET_REFRESH })
    }
    return { requests, fetcher }
  }

  const goodProc = okRun(`leak ${SECRET_TOKEN} ${SECRET_REFRESH} ${SECRET_BYPASS} ${SECRET_CODE}\n{"stage":"schedule","correct":50}\n`)
  const goodHttp = okFetch()
  let out = ""
  let err = ""
  const beforeToken = process.env.ORBIT_TOKEN
  const goodResult = await runStagingSmokeProbe(["--stage", "schedule"], { probePath: probeScript, environment: { PATH: "/usr/bin" }, run: goodProc.run, fetcher: goodHttp.fetcher, writeStdout: (t) => { out += t }, writeStderr: (t) => { err += t } })
  same("staging-proof: SSM read queries us-east-2 with decryption for the three staging smoke parameters", [goodProc.calls[0].file, goodProc.calls[0].args], ["aws", ["ssm", "get-parameters", "--region", SSM_REGION, "--with-decryption", "--output", "json", "--names", ...SSM_PARAMETERS]])
  same("staging-proof: sign-in posts send-code then verify-code to staging with X-Orbit-Smoke-Bypass", goodHttp.requests, [
    { url: "https://api-staging.useorbit.org/api/auth/send-code", method: "POST", headers: { "Content-Type": "application/json", "X-Orbit-Smoke-Bypass": SECRET_BYPASS }, redirect: "error", body: { email: SMOKE_EMAIL, language: "en" } },
    { url: "https://api-staging.useorbit.org/api/auth/verify-code", method: "POST", headers: { "Content-Type": "application/json", "X-Orbit-Smoke-Bypass": SECRET_BYPASS }, redirect: "error", body: { email: SMOKE_EMAIL, code: SECRET_CODE, language: "en" } },
  ])
  same("staging-proof: probe child receives ORBIT_TOKEN and forwarded stage flags without mutating process.env", [goodResult.status, goodProc.calls[1].args, goodProc.calls[1].env.ORBIT_TOKEN, process.env.ORBIT_TOKEN], [0, [probeScript, "--stage", "schedule"], SECRET_TOKEN, beforeToken])
  T("staging-proof: probe output keeps the summary and scrubs every secret", out.includes('{"stage":"schedule","correct":50}') && holdsNoSecret(out + err), out + err)

  for (const [label, run, fetcher] of [
    ["SSM exit failure", async () => ({ status: 254, stdout: ssmPayload(), stderr: `AccessDenied ${SECRET_BYPASS} ${SECRET_CODE}`, timedOut: false, error: null }), okFetch().fetcher],
    ["SSM timeout", async () => ({ status: null, stdout: "", stderr: SECRET_BYPASS, timedOut: true, error: null }), okFetch().fetcher],
    ["SSM invalid JSON", async () => ({ status: 0, stdout: `bad ${SECRET_BYPASS}`, stderr: "", timedOut: false, error: null }), okFetch().fetcher],
    ["missing SSM bypass", async () => ({ status: 0, stdout: ssmPayload({ [BYPASS_PARAMETER]: null }), stderr: "", timedOut: false, error: null }), okFetch().fetcher],
    ["missing account code", async () => ({ status: 0, stdout: ssmPayload({ [ACCOUNTS_PARAMETER]: `other@example.test:${OTHER_CODE}` }), stderr: "", timedOut: false, error: null }), okFetch().fetcher],
    ["send-code HTTP 400", okRun().run, async () => new Response(`bad ${SECRET_BYPASS} ${SECRET_CODE}`, { status: 400 })],
    ["send-code transport", okRun().run, async () => { throw new Error(`hang ${SECRET_BYPASS}`) }],
    ["verify-code HTTP 401", okRun().run, async (u) => String(u).endsWith("/send-code") ? Response.json({}) : new Response(`bad ${SECRET_CODE} ${SECRET_BYPASS}`, { status: 401 })],
    ["verify-code invalid JSON", okRun().run, async (u) => String(u).endsWith("/send-code") ? Response.json({}) : new Response(`bad ${SECRET_TOKEN} ${SECRET_REFRESH}`, { status: 200 })],
    ["verify-code empty token", okRun().run, async (u) => String(u).endsWith("/send-code") ? Response.json({}) : Response.json({ token: " ", refreshToken: SECRET_REFRESH })],
  ]) {
    let stdout = ""
    let stderr = ""
    let probeRan = false
    const result = await runStagingSmokeProbe([], {
      probePath: probeScript,
      run: async (file, args, options) => { if (file !== "aws") probeRan = true; return run(file, args, options) },
      fetcher,
      writeStdout: (t) => { stdout += t },
      writeStderr: (t) => { stderr += t },
    })
    same(`staging-proof: failed sign-in (${label}) exits 1 without starting the probe and ends Blocked`, [result.status, probeRan, parseProofAnswer(stdout + stderr).outcome, holdsNoSecret(stdout + stderr)], [1, false, "blocked", true])
  }

  const binDir = join(root, "staging-proof-cli", "bin")
  mkdirSync(binDir, { recursive: true })
  const awsStub = join(binDir, "aws")
  writeFileSync(awsStub, `#!/usr/bin/env node\nif (process.env.FAKE_AWS_MODE === "fail") { process.stderr.write(${JSON.stringify(`denied ${SECRET_BYPASS} ${SECRET_CODE}\n`)}); process.exit(255) }\nprocess.stdout.write(${JSON.stringify(ssmPayload())})\n`)
  chmodSync(awsStub, 0o755)
  const failedCli = runTool("lib/staging-smoke-sign-in.mjs", [], { env: { PATH: `${binDir}${delimiter}${process.env.PATH}`, FAKE_AWS_MODE: "fail" } })
  same("staging-proof: CLI failed sign-in exits 1 with Blocked: and leaks no secret", [failedCli.status, failedCli.stdout, parseProofAnswer(failedCli.stderr).outcome, holdsNoSecret(failedCli.stdout + failedCli.stderr)], [1, "", "blocked", true])

  const uiRepo = stageRepo("staging-proof-ui")
  const apiRepo = stageRepo("staging-proof-api")
  mkdirSync(join(apiRepo.path, "bench", "SuggestSetupProbe"), { recursive: true })
  writeFileSync(join(apiRepo.path, "bench", "SuggestSetupProbe", "titles.json"), JSON.stringify([{ language: "en", title: "Drink water", expect: ["daily"] }]))
  writeFileSync(join(apiRepo.path, "bench", "SuggestSetupProbe", "measure.mjs"), 'import { readFileSync } from "node:fs"\nconst titles = JSON.parse(readFileSync(new URL("titles.json", import.meta.url), "utf8"))\nif (!process.env.ORBIT_TOKEN) throw new Error("missing ORBIT_TOKEN")\nconsole.log(JSON.stringify({ titles: titles.length, hasToken: process.env.ORBIT_TOKEN.length > 10, stage: process.argv[2] ?? "full" }))\n')
  apiRepo.git(["add", "bench/SuggestSetupProbe/titles.json", "bench/SuggestSetupProbe/measure.mjs"])
  apiRepo.git(["commit", "-q", "-m", "add probe"])
  apiRepo.git(["push", "-q", "origin", "main"])
  apiRepo.git(["checkout", "-q", "--detach", "HEAD~1"])
  mkdirSync(join(uiRepo.path, ".claude"), { recursive: true })
  writeFileSync(join(uiRepo.path, ".claude", "orchestrator.json"), JSON.stringify({ ...realOrchestratorConfig(), repos: { ui: ".", api: apiRepo.path, landing: apiRepo.path } }))
  const fetchShim = stage("staging-proof-cli/fetch-shim.cjs", `globalThis.fetch = async (url, options) => {\n  if (options?.headers?.["X-Orbit-Smoke-Bypass"] !== ${JSON.stringify(SECRET_BYPASS)}) return new Response("forbidden", { status: 403 })\n  if (String(url).endsWith("/api/auth/send-code")) return new Response("{}", { status: 200 })\n  if (String(url).endsWith("/api/auth/verify-code") && JSON.parse(options.body).code === ${JSON.stringify(SECRET_CODE)}) return new Response(JSON.stringify({ token: ${JSON.stringify(SECRET_TOKEN)}, refreshToken: ${JSON.stringify(SECRET_REFRESH)} }), { status: 200 })\n  return new Response("unauthorized", { status: 401 })\n}\n`)
  const okCli = runTool("lib/staging-smoke-sign-in.mjs", ["--stage=split"], { cwd: uiRepo.path, env: { PATH: `${binDir}${delimiter}${process.env.PATH}`, NODE_OPTIONS: `--require "${fetchShim.replaceAll("\\", "/")}"` } })
  same("staging-proof: CLI runs origin/main probe with ORBIT_TOKEN from a detached api checkout and prints no secret", [okCli.status, okCli.stderr, JSON.parse(okCli.stdout.trim()), holdsNoSecret(okCli.stdout + okCli.stderr)], [0, "", { titles: 1, hasToken: true, stage: "--stage=split" }, true])
}
