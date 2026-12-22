#!/usr/bin/env node
/**
 * Runs the evaluation of the Orbit AI against an API of this computer. The API has the commit, the model and the settings of
 * a release, and no limit of a small server, so a slow server never fails a case.
 * node factory/evaluate.mjs <block-first|change-plan> [must-pass|other [promptfoo option]...]
 */
import { spawn } from "node:child_process"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { get } from "node:https"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { apiEnvironment, background, context, must, psql, setFlags, stop, TEST_CODE, until, upServices } from "./app.mjs"

const SLOT = 9
export const EVALUATION_KEY = "/orbit/staging/api/AI__EvalApiKey"
const ACCOUNTS = ["ORBIT_EVAL_TOKEN", ...Array.from({ length: 7 }, (_, index) => `ORBIT_EVAL_TOKEN_${index + 2}`)]
/**
 * The attempts that run at once. An attempt makes about two chat calls, and each call asks the provider for about 25,000
 * tokens. The provider takes 2,000,000 tokens per minute. Six attempts at once end about 40 attempts per minute, which
 * reaches that limit, and the API answers each throttled turn with AI_UNAVAILABLE, which fails the attempt. Four attempts at
 * once stay under it. They take turns on all the accounts, because the API allows each account 15 approvals and resets per
 * minute.
 */
const PARALLEL = 4
const PAYMENT_SETTINGS = [
  ...["MonthlyPriceIdUsd", "YearlyPriceIdUsd", "MonthlyPriceIdBrl", "YearlyPriceIdBrl"].map((name) => `Stripe__${name}`),
  ...["PackageName", "ServiceAccountJson", "ProductId", "MonthlyBasePlanId", "YearlyBasePlanId", "ReferralOfferId", "RtdnAudience", "RtdnServiceAccountEmail"].map((name) => `GooglePlay__${name}`),
]
/** The reset of a fixture accepts only the names of evaluation accounts. No mail leaves a local API. */
const emailOf = (key) => `thomaslrgregorio+orbit-eval-${ACCOUNTS.indexOf(key) + 1}@gmail.com`

/**
 * The settings of the API of an evaluation: the local settings, the checks of staging, a daily limit that holds a full round and the runs of the agents, and the key of the evaluation.
 * An evaluation measures the real model, so the API keeps its own model address and never talks to the stand-in model of a slot.
 */
export const evaluationEnvironment = (ports, { commit, key, certificate, ids = [] }) => ({
  ...Object.fromEntries(Object.entries(apiEnvironment(ports)).filter(([name]) => name !== "AI__BaseUrl")),
  ASPNETCORE_ENVIRONMENT: "Staging",
  ASPNETCORE_URLS: `https://localhost:${ports.api}`,
  Kestrel__Certificates__Default__Path: certificate.file,
  Kestrel__Certificates__Default__KeyPath: certificate.key,
  RENDER_GIT_COMMIT: commit,
  // The checks of staging ask for a value of each payment setting. No payment runs here.
  ...Object.fromEntries(PAYMENT_SETTINGS.map((name) => [name, "local"])),
  AI__EvalApiKey: key,
  AI__EvalDailyBudgetUsd: "8.00",
  StagingEval__AccountIds: ids.join(","),
  TEST_ACCOUNTS: ACCOUNTS.map((name) => `${emailOf(name)}:${TEST_CODE}:pro`).join(","),
})

/** The evaluation talks only HTTPS. Only the programs of this run trust this certificate. */
function certificateOf(state) {
  const certificate = { file: join(state, "localhost.pem"), key: join(state, "localhost.key") }
  if (!existsSync(certificate.file)) {
    must("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost", "-keyout", certificate.key, "-out", certificate.file])
  }
  return certificate
}

const healthy = (origin, certificate) =>
  new Promise((done) => {
    get(`${origin}/health`, { ca: readFileSync(certificate.file), timeout: 5000 }, (answer) => done(answer.resume().statusCode === 200)).on("error", () => done(false))
  })

async function start(target, origin, certificate, settings) {
  stop(target, "api")
  await until("The end of the old API", async () => !(await healthy(origin, certificate)), 30)
  const log = background(target, "api", "dotnet", ["run", "--no-build", "--no-launch-profile", "--project", "src/Orbit.Api"], {
    cwd: target.api,
    env: { ...process.env, ...settings },
  })
  await until("The API", () => healthy(origin, certificate), 120, log)
}

const SIGN_IN = `
  const [origin, code, ...emails] = process.argv.slice(1)
  const call = async (path, body) => {
    const response = await fetch(origin + "/api/auth/" + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
    if (!response.ok) throw new Error(path + ": " + response.status)
    return response
  }
  const sessions = []
  for (const email of emails) {
    await call("send-code", { email, language: "en" })
    const { userId, refreshToken } = await (await call("verify-code", { email, code, language: "en" })).json()
    sessions.push({ userId, refreshToken })
  }
  console.log(JSON.stringify(sessions))`

/** Signs each account in once. A child process does it, because Node reads an extra certificate only at its start. */
const signIn = (origin, certificate) =>
  JSON.parse(
    must("node", ["--input-type=module", "-e", SIGN_IN, origin, TEST_CODE, ...ACCOUNTS.map(emailOf)], {
      env: { ...process.env, NODE_EXTRA_CA_CERTS: certificate.file },
    }),
  )

/**
 * The credentials file of a run. Each account also holds its address and its fixed code, so the run signs the account in
 * again when a refresh fails (`evals/astra/credentials.mjs`). Without them one lost refresh answer marks the file, and
 * every later refresh of every account fails. The local API needs no smoke bypass, but the file asks for a value.
 */
export const credentialsOf = (sessions) =>
  Object.fromEntries(ACCOUNTS.map((name, index) => [name, { email: emailOf(name), code: TEST_CODE, smokeBypass: "local", refreshToken: sessions[index].refreshToken }]))

/**
 * Gives each account the flags of an evaluation, and the path of this run to every account. A run that was stopped leaves its
 * open chat turns behind, and the API then refuses those accounts for 5 minutes, so this also ends them.
 */
function prepareAccounts({ database }, ids, path) {
  psql(`DELETE FROM "DistributedRateLimitBuckets" WHERE "PolicyName" = 'chat-in-flight'`, database)
  for (const flag of ["ai_eval_trace", "astra_eval_trace", "ai_eval_unmetered", "astra_eval_unmetered"]) {
    psql(`INSERT INTO "AppFeatureFlagAccounts" ("FlagKey", "UserId", "CreatedAtUtc") SELECT "Key", unnest('{${ids.join(",")}}'::uuid[]), now() FROM "AppFeatureFlags" WHERE "Key" = '${flag}' ON CONFLICT DO NOTHING`, database)
  }
  setFlags({ database }, path === "change-plan" ? [] : ["ai_change_plan"])
}

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === "EPERM"
  }
}

/**
 * One evaluation at a time: each run uses the API, the database and the accounts of slot 9. A run waits while the process
 * named in the lock file lives, and it takes the lock of a process that ended. The returned function gives the lock back.
 */
export async function holdSlot(state, wait = 2_000) {
  const lock = join(state, "evaluation.lock")
  let told = false
  for (;;) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx" })
      return () => rmSync(lock, { force: true })
    } catch (error) {
      if (error.code !== "EEXIST") throw error
    }
    const holder = Number(readFileSync(lock, "utf8"))
    if (!alive(holder)) {
      rmSync(lock, { force: true })
      continue
    }
    if (!told) console.log(`The evaluation of process ${holder} uses slot ${SLOT}. This run starts when it ends.`)
    told = true
    await new Promise((done) => setTimeout(done, wait))
  }
}

/** What the evaluations of this computer cost today, in USD. The API counts it against its daily limit. */
const spentToday = ({ database }) =>
  Number(psql(`SELECT coalesce(sum("ChargedMicroDollars"), 0) / 1000000.0 FROM "AiBudgetCalls" WHERE "EvalDateUtc" = (now() AT TIME ZONE 'utc')::date`, database))

async function main([path, run, ...options]) {
  if (!["block-first", "change-plan"].includes(path) || !["must-pass", "other"].includes(run ?? "must-pass")) {
    throw new Error("usage: evaluate.mjs <block-first|change-plan> [must-pass|other [promptfoo option]...]")
  }
  const target = context(SLOT)
  const release = await holdSlot(target.state)
  try {
    await evaluate(target, path, run, options)
  } finally {
    release()
  }
}

async function evaluate(target, path, run, options) {
  const { ports, api, ui, state } = target
  const astra = join(ui, "evals", "astra")
  const origin = `https://localhost:${ports.api}`
  const certificate = certificateOf(state)
  const commit = must("git", ["-C", api, "rev-parse", "HEAD"])
  // An agent has no AWS login: the factory gives it the key in ORBIT_EVAL_KEY.
  const key = process.env.ORBIT_EVAL_KEY || must("aws", ["ssm", "get-parameter", "--with-decryption", "--name", EVALUATION_KEY, "--query", "Parameter.Value", "--output", "text"])
  await upServices(target)
  // An incremental build can keep a stale output, and the API then answers 500 to a request that the source accepts.
  must("dotnet", ["build", "src/Orbit.Api", "-v", "q", "--nologo", "--no-incremental"], { cwd: api })
  if (!existsSync(join(astra, "node_modules"))) must("npm", ["ci", "--no-audit", "--no-fund"], { cwd: astra })
  must("node", [join(astra, "generate-catalog.mjs"), api], { cwd: ui })

  await start(target, origin, certificate, evaluationEnvironment(ports, { commit, key, certificate }))
  const sessions = signIn(origin, certificate)
  const ids = sessions.map(({ userId }) => userId)
  prepareAccounts(ports, ids, path)
  await start(target, origin, certificate, evaluationEnvironment(ports, { commit, key, certificate, ids }))

  const accounts = join(state, "accounts.json")
  for (const file of [accounts, `${accounts}.lock`, `${accounts}.refresh-failed`]) rmSync(file, { force: true })
  writeFileSync(accounts, JSON.stringify(credentialsOf(sessions)), { mode: 0o600 })

  const environment = {
    ...process.env,
    NODE_EXTRA_CA_CERTS: certificate.file,
    ORBIT_EVAL_BASE_URL: origin,
    ORBIT_EVAL_CREDENTIALS_FILE: accounts,
    ORBIT_EVAL_GRADER: `file://${join(astra, "claude-grader.mjs")}`,
    ORBIT_EVAL_ASTRA_PATH: path,
    ORBIT_EVAL_POOL_SIZE: String(ACCOUNTS.length),
  }
  const before = spentToday(ports)
  const failed = []
  for (const name of run ? [run] : ["must-pass", "other"]) {
    const args = ["promptfoo", "eval", "--config", `core/${name}.promptfooconfig.yaml`, "--max-concurrency", String(PARALLEL), ...options]
    const code = await new Promise((done) => {
      spawn("npx", args, { cwd: astra, env: environment, stdio: "inherit" }).on("exit", done)
    })
    if (code !== 0) failed.push(name)
  }
  stop(target, "api")
  const today = spentToday(ports)
  const cost = today - before
  console.log(`This run cost ${cost.toFixed(4)} USD. Today: ${today.toFixed(4)} USD.`)
  if (failed.length > 0) throw new Error(`not every case passed: ${failed.join(", ")}`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
