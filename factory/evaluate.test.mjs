import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import { passes } from "../evals/ai/run.mjs"
import { background, slotOf, until } from "./app.mjs"
import { evaluationEnvironment, holdSlot } from "./evaluate.mjs"
import { passedCommits, recordGate } from "./gate.mjs"

const ports = slotOf(9)

test("the API of an evaluation talks to the real model, not to the stand-in model of a slot", () => {
  const settings = evaluationEnvironment(ports, { commit: "c".repeat(40), key: "key" })
  assert.equal(settings.AI__BaseUrl, undefined)
  assert.equal(settings.AI__ApiKey, "key")
  assert.equal(settings.RENDER_GIT_COMMIT, "c".repeat(40))
})

test("the gate passes at 97% good, and one wrong change in an account fails it", () => {
  const run = (good, bad, wrong = 0) => [...Array(good).fill({ good: true }), ...Array(bad).fill({ good: false, wrong: false }), ...Array(wrong).fill({ good: false, wrong: true })]
  assert.equal(passes(run(100, 0)), true)
  assert.equal(passes(run(97, 3)), true)
  assert.equal(passes(run(96, 4)), false)
  assert.equal(passes(run(99, 0, 1)), false)
  assert.equal(passes([]), false)
})

test("a commit opens a production release only after its evaluation passed", () => {
  const state = mkdtempSync(join(tmpdir(), "gate-"))
  try {
    assert.deepEqual(passedCommits(state), [])
    recordGate(state, "one", false)
    recordGate(state, "two", true)
    assert.deepEqual(passedCommits(state), ["two"])
    recordGate(state, "one", true)
    recordGate(state, "two", false)
    assert.deepEqual(passedCommits(state), ["one"])
  } finally {
    rmSync(state, { recursive: true })
  }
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
