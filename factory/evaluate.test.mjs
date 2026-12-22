import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { background, slotOf, until } from "./app.mjs"
import { credentialsOf, evaluationEnvironment, holdSlot } from "./evaluate.mjs"

const ports = slotOf(9)
const settings = evaluationEnvironment(ports, { commit: "c".repeat(40), key: "key", certificate: { file: "a.pem", key: "a.key" }, ids: ["one", "two"] })
const reset = readFileSync(new URL("../evals/astra/fixtures/reset.mjs", import.meta.url), "utf8")

test("the API of an evaluation has each setting that the staging checks refuse to start without", () => {
  const stripe = ["MonthlyPriceIdUsd", "YearlyPriceIdUsd", "MonthlyPriceIdBrl", "YearlyPriceIdBrl"].map((name) => `Stripe__${name}`)
  const play = ["PackageName", "ServiceAccountJson", "ProductId", "MonthlyBasePlanId", "YearlyBasePlanId", "ReferralOfferId", "RtdnAudience", "RtdnServiceAccountEmail"].map((name) => `GooglePlay__${name}`)
  for (const name of [...stripe, ...play]) assert.ok(settings[name], name)
  assert.equal(settings.ASPNETCORE_ENVIRONMENT, "Staging")
  assert.equal(settings.StagingEval__AccountIds, "one,two")
})

test("the API of an evaluation talks to the real model, not to the stand-in model of a slot", () => {
  assert.equal(settings.AI__BaseUrl, undefined)
  assert.equal(settings.AI__EvalApiKey, "key")
})

test("the fixture reset accepts the server and each account of an evaluation", () => {
  const origins = /disposableEvalOrigins = \[(.*)\]/.exec(reset)[1]
  assert.ok(origins.includes(`'${settings.ASPNETCORE_URLS}'`), origins)
  const accepted = new RegExp(/!\/(\^.*orbit-eval.*\$)\/\.test\(profile\.email\)/.exec(reset)[1])
  const emails = settings.TEST_ACCOUNTS.split(",").map((account) => account.split(":")[0])
  assert.equal(new Set(emails).size, 8)
  for (const email of emails) assert.match(email, accepted)
})

test("the wait for a program that dies at its start ends at once, and a newer program of the same log counts alone", async () => {
  const state = mkdtempSync(join(tmpdir(), "wait-"))
  const dead = background({ state }, "api", "node", ["-e", "console.log('no price'); process.exit(1)"], {})
  const started = Date.now()
  await assert.rejects(until("The API", () => false, 60, dead), /The API stopped at its start\.\nno price/)
  assert.ok(Date.now() - started < 20_000)
  const alive = background({ state }, "api", "node", ["-e", "setTimeout(() => {}, 3000)"], {})
  await until("The API", () => true, 5, alive)
  rmSync(state, { recursive: true })
})

test("the wait checks once more when a blocked event loop held it past its end", async () => {
  let checks = 0
  setTimeout(() => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500), 200)
  await until("The local Sentry", () => ++checks > 1, 1)
  assert.equal(checks, 2)
})

test("each account of an evaluation can sign in again when a refresh fails", () => {
  const credentials = credentialsOf(Array.from({ length: 8 }, (_, index) => ({ refreshToken: `refresh-${index}` })))
  const emails = settings.TEST_ACCOUNTS.split(",").map((account) => account.split(":")[0])
  assert.equal(Object.keys(credentials).length, 8)
  for (const [index, account] of Object.values(credentials).entries()) {
    assert.equal(account.email, emails[index])
    assert.equal(account.refreshToken, `refresh-${index}`)
    for (const field of ["email", "code", "smokeBypass"]) assert.ok(typeof account[field] === "string" && account[field].trim(), field)
  }
})

test("a second evaluation waits for the first, and takes the lock of a process that ended", async () => {
  const state = mkdtempSync(join(tmpdir(), "evaluate-lock-"))
  try {
    const lock = join(state, "evaluation.lock")
    const release = await holdSlot(state, 10)
    assert.equal(readFileSync(lock, "utf8"), String(process.pid))
    let second = null
    const waiting = holdSlot(state, 10).then((give) => (second = give))
    await new Promise((done) => setTimeout(done, 50))
    assert.equal(second, null)
    release()
    ;(await waiting)()
    assert.equal(existsSync(lock), false)
    writeFileSync(lock, "999999")
    ;(await holdSlot(state, 10))()
    assert.equal(existsSync(lock), false)
  } finally {
    rmSync(state, { recursive: true, force: true })
  }
})
