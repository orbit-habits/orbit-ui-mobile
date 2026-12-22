import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { existsSync, rmSync } from "node:fs"
import { createConnection } from "node:net"
import { dirname, join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath } from "node:url"
import { context, forgetSignIns, TEST_ACCOUNTS, TEST_CODE } from "./app.mjs"

// Ticket 3039: an Orbit.Api left listening on the slot port with no api.pid must stop on `app.mjs stop api`
// and must not be reused by `app.mjs up` against a new empty database.
const here = dirname(fileURLToPath(import.meta.url))
const ui = join(here, "..")
const target = context()
const apiOrigin = `http://localhost:${target.ports.api}`
const pidFile = join(target.state, "api.pid")

const missing = !existsSync(join(target.api, "src", "Orbit.Api"))
  ? "the API checkout is not next to this one"
  : spawnSync("dotnet", ["--version"]).error || spawnSync("docker", ["--version"]).error
    ? "dotnet or docker is not installed, so the API cannot start"
    : false

const orphanedPids = new Set()

const listenersOn = (port) => {
  const listed = spawnSync("lsof", ["-nP", `-tiTCP:${port}`, "-sTCP:LISTEN"], { encoding: "utf8" })
  const pids = listed.error?.code === "ENOENT"
    ? [...(spawnSync("ss", ["-Htlpn", `sport = :${port}`], { encoding: "utf8" }).stdout ?? "").matchAll(/\bpid=(\d+)/g)].map(([, pid]) => Number(pid))
    : (listed.stdout ?? "").split("\n").map(Number)
  return pids.filter((pid) => pid > 1)
}

const portClosed = (port) =>
  new Promise((done) => {
    const socket = createConnection({ port, host: "127.0.0.1" })
    socket.once("error", (error) => done(error.code === "ECONNREFUSED"))
    socket.once("connect", () => {
      socket.destroy()
      done(false)
    })
  })

const app = (...args) => spawnSync("node", [join(here, "app.mjs"), ...args], { cwd: ui, encoding: "utf8" })

function recreateEmptyDatabase() {
  for (const statement of [
    `DROP DATABASE IF EXISTS ${target.ports.database} WITH (FORCE)`,
    `CREATE DATABASE ${target.ports.database}`,
  ]) {
    const run = spawnSync(
      "docker",
      ["exec", "orbit-factory-postgres", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", statement],
      { encoding: "utf8" },
    )
    assert.equal(run.status, 0, run.stdout + run.stderr)
  }
}

function orphanRunningApi() {
  const up = app("up", "web")
  assert.equal(up.status, 0, up.stdout + up.stderr)
  const pids = listenersOn(target.ports.api)
  assert.ok(pids.length > 0, `expected Orbit.Api to listen on port ${target.ports.api}`)
  for (const pid of pids) orphanedPids.add(pid)
  rmSync(pidFile, { force: true })
  recreateEmptyDatabase()
}

async function signInWorks() {
  forgetSignIns(target.ports)
  const email = TEST_ACCOUNTS.web0.email
  const send = await fetch(`${apiOrigin}/api/auth/send-code`, {
    method: "POST",
    headers: { "content-type": "application/json", connection: "close" },
    body: JSON.stringify({ email, language: "en" }),
  })
  const sendBody = await send.text()
  assert.equal(send.status, 200, `POST auth/send-code answered ${send.status}: ${sendBody}`)
  const verify = await fetch(`${apiOrigin}/api/auth/verify-code`, {
    method: "POST",
    headers: { "content-type": "application/json", connection: "close" },
    body: JSON.stringify({ email, code: TEST_CODE, language: "en" }),
  })
  const verifyBody = await verify.text()
  assert.equal(verify.status, 200, `POST auth/verify-code answered ${verify.status}: ${verifyBody}`)
}

after(async () => {
  if (missing) return
  for (const pid of orphanedPids) {
    try {
      process.kill(pid, "SIGKILL")
    } catch {
      // The orphan API already exited when stop worked.
    }
  }
  for (let wait = 0; wait < 30 && !(await portClosed(target.ports.api)); wait += 1) {
    await new Promise((done) => setTimeout(done, 200))
  }
  app("up", "web")
})

test("app.mjs stop api stops an Orbit.Api that has no api.pid, and up migrates the empty database", { skip: missing, timeout: 600_000 }, async () => {
  orphanRunningApi()

  const stopped = app("stop", "api")
  assert.equal(stopped.status, 0, stopped.stdout + stopped.stderr)
  assert.equal(await portClosed(target.ports.api), true, `port ${target.ports.api} still had a listener after app.mjs stop api`)

  const up = app("up", "web")
  assert.equal(up.status, 0, up.stdout + up.stderr)
  for (const pid of listenersOn(target.ports.api)) orphanedPids.delete(pid)
  await signInWorks()
})

test("app.mjs up replaces an Orbit.Api with no api.pid instead of reusing it on an empty database", { skip: missing, timeout: 600_000 }, async () => {
  orphanRunningApi()

  const up = app("up", "web")
  assert.equal(up.status, 0, up.stdout + up.stderr)
  assert.equal(existsSync(pidFile), true, "up must write api.pid for the fresh API")
  for (const pid of listenersOn(target.ports.api)) orphanedPids.delete(pid)
  await signInWorks()
})
