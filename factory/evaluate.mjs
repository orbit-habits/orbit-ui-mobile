#!/usr/bin/env node
/**
 * Runs the evaluation of the Orbit AI: people talk to the API of this checkout, with the real model and a real database.
 *
 *   node factory/evaluate.mjs                       the gate: each conversation 3 times, and 20 new conversations
 *   node factory/evaluate.mjs --only <id>,<id>      some conversations, for the work on a ticket
 *   node factory/evaluate.mjs --failed <record>     the bad ones of an earlier run
 *
 * It passes each option to `evals/ai/run.mjs`. Only the gate writes the result that a production release reads, and only when
 * the API checkout has no change that is not committed.
 */
import { spawn } from "node:child_process"
import { readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { apiEnvironment, background, context, must, stop, until, upServices } from "./app.mjs"
import { recordGate, stateDirectory } from "./gate.mjs"

const SLOT = 9
export const EVALUATION_KEY = "/orbit/staging/api/AI__EvalApiKey"
export const GATE = ["--times", "3", "--fresh", "20"]

/** The settings of the API of an evaluation: the local settings and the real model, never the stand-in model of a slot. */
export function evaluationEnvironment(ports, { commit, key }) {
  const { AI__BaseUrl: _, ...settings } = apiEnvironment(ports)
  return { ...settings, RENDER_GIT_COMMIT: commit, AI__ApiKey: key, AI__EvalApiKey: key }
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
 * One evaluation at a time: each run uses the API and the database of slot 9. A run waits while the process named in the
 * lock file lives, and it takes the lock of a process that ended. The returned function gives the lock back.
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

async function evaluate(target, options) {
  const { ports, api, ui } = target
  const commit = must("git", ["-C", api, "rev-parse", "HEAD"])
  const clean = must("git", ["-C", api, "status", "--porcelain"]) === ""
  // An agent has no AWS login: the factory gives it the key in ORBIT_EVAL_KEY.
  const key = process.env.ORBIT_EVAL_KEY || must("aws", ["ssm", "get-parameter", "--with-decryption", "--name", EVALUATION_KEY, "--query", "Parameter.Value", "--output", "text"])
  const answers = () => fetch(`http://localhost:${ports.api}/health`).then((answer) => answer.ok, () => false)
  await upServices(target)
  stop(target, "api")
  await until("The end of the old API", async () => !(await answers()), 30)
  // An incremental build can keep a stale output, and the API then answers 500 to a request that the source accepts.
  must("dotnet", ["build", "src/Orbit.Api", "-v", "q", "--nologo", "--no-incremental"], { cwd: api })
  const log = background(target, "api", "dotnet", ["run", "--no-build", "--no-launch-profile", "--project", "src/Orbit.Api"], { cwd: api, env: { ...process.env, ...evaluationEnvironment(ports, { commit, key }) } })
  try {
    await until("The API", answers, 120, log)
    const code = await new Promise((done) => {
      spawn("node", [join(ui, "evals", "ai", "run.mjs"), "--slot", String(SLOT), ...(options.length > 0 ? options : GATE)], { stdio: "inherit" }).on("exit", done)
    })
    if (options.length === 0 && clean) recordGate(stateDirectory(), commit, code === 0)
    if (options.length === 0) console.log(clean ? `The result is on ${commit.slice(0, 10)}.` : "The API checkout has changes that are not committed, so this result opens no release.")
    return code
  } finally {
    stop(target, "api")
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = context(SLOT)
  const release = await holdSlot(target.state)
  try {
    process.exitCode = await evaluate(target, process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  } finally {
    release()
  }
}
