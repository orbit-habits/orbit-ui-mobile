import { EventEmitter } from "node:events"
import { join } from "node:path"
import { format } from "node:util"

import { T, check, root, same, stage } from "./_harness.mjs"
import { apiEnv, bridge, createSql, dropSql, flagsSql, listen, parseArgs, retrospectiveBody, run } from "../store-capture-api.mjs"

const recap = { period: "week", metrics: { completed: 12 }, dateFrom: "2026-11-01", dateTo: "2026-11-07", insights: ["dropped"] }
const reply = (text) => ({ ok: true, status: 200, text: async () => text, headers: { get: () => "text/plain" }, arrayBuffer: async () => new TextEncoder().encode(text).buffer })

const CREATE = createSql("").create
const CLEANUP = ["kill SIGTERM", "close log", "sleep 1000", "drop"]

/** One run with every seam as a recorder, so no case reaches git, dotnet, docker or a port. `log` holds each step in its order. */
const runWith = async ({ fails, exitCode = null, health = [200], child = () => 0, signalOnProbe, worktree = join(root, "api", "new") } = {}) => {
  const log = []
  const seen = {}
  const errors = []
  const signals = new EventEmitter()
  const step = (line) => {
    log.push(line)
    if (line === fails) throw new Error(`failed: ${line}`)
  }
  let probes = 0
  let draws = 0
  const code = await run(["--worktree", worktree, "--", "node", "seed.mjs"], {}, {
    randomBytes: (size) => Buffer.alloc(size, ++draws),
    exec: (command, args) => (step(`${command} ${(args[0] === "-C" ? args.slice(2) : args).join(" ")}`), "abc123\n"),
    psql: (sql, db) => step(sql === dropSql ? "drop" : sql.includes("CREATE ROLE") ? "reset" : sql === CREATE ? "create" : sql === flagsSql ? `flags ${db}` : `sql ${sql}`),
    spawnApi: (args, options) => {
      step("spawn api")
      Object.assign(seen, { args, options })
      return { exitCode, kill: (signal) => step(`kill ${signal}`) }
    },
    openLog: () => (step("open log"), 7),
    closeLog: () => step("close log"),
    tailLog: () => "the log tail",
    listen: async (_handle, port) => (step(`listen ${port}`), { close: () => step("close bridge") }),
    fetch: async () => {
      if (signalOnProbe && probes === 0) signals.emit(signalOnProbe)
      const status = health[Math.min(probes++, health.length - 1)]
      if (!status) throw new Error("ECONNREFUSED")
      return { ok: status < 300, status }
    },
    sleep: async (ms) => step(`sleep ${ms}`),
    runChild: async (command, args, env) => {
      step(`child ${command} ${args.join(" ")}`)
      seen.childKey = env.STORE_SEED_ENCRYPTION_KEY
      return child(signals)
    },
    signals,
    out: () => {},
    err: (line) => errors.push(line),
  })
  return { code, log, probes, ...seen, errors: errors.join("\n") }
}

const lifecycle = async () => {
  const worktree = join(root, "api", "new")
  const ok = await runWith()
  same("run builds, creates the database, starts the API, runs the command, then cleans up", [ok.code, ok.log], [0, ["git fetch -q origin", "git rev-parse origin/main", "git worktree prune", `git worktree add --detach ${worktree} abc123`, "dotnet build src/Orbit.Api -v q", "reset", "create", "open log", "spawn api", "flags orbit_store_capture", "listen 5055", "child node seed.mjs", "close bridge", ...CLEANUP]])
  T("run gives the API and the command the same seal key", Buffer.from(ok.childKey, "base64").length === 32 && ok.options.env.Encryption__Key === ok.childKey, `API ${ok.options.env.Encryption__Key}, command ${ok.childKey}`)
  same("run starts the built API in the worktree on the upstream port", [ok.options.cwd, ok.args.includes("--no-build"), ok.args.at(-1)], [worktree, true, "http://127.0.0.1:5057"])

  const kept = join(stage("api/kept/.git", "gitdir"), "..")
  const reused = await runWith({ worktree: kept })
  same("run checks out the ref in a worktree that exists and adds none", reused.log.slice(2, 4), ["git checkout -f --detach abc123", "dotnet build src/Orbit.Api -v q"])

  const failed = await runWith({ child: () => 3 })
  same("run returns the exit code of a failed command and still drops the database", [failed.code, failed.log.slice(-5)], [3, ["close bridge", ...CLEANUP]])
  const unbuilt = await runWith({ fails: "dotnet build src/Orbit.Api -v q" })
  same("run exits 1 on a failed build and touches no database", [unbuilt.code, unbuilt.log.at(-1)], [1, "dotnet build src/Orbit.Api -v q"])
  const uncreated = await runWith({ fails: "create" })
  same("run drops the role when the create of the database fails", [uncreated.code, uncreated.log.slice(-3)], [1, ["reset", "create", "drop"]])
  const undropped = await runWith({ fails: "drop" })
  T("run exits 1 and names the database when the drop fails", undropped.code === 1 && undropped.errors.includes("the database orbit_store_capture was not dropped: failed: drop"), undropped.errors)

  for (const signal of ["SIGINT", "SIGTERM"]) {
    const stopped = await runWith({ child: (signals) => (signals.emit(signal), new Promise(() => {})) })
    same(`run exits 130 on ${signal} during the command and cleans up`, [stopped.code, stopped.log.slice(-5)], [130, ["close bridge", ...CLEANUP]])
  }
}

const readiness = async () => {
  for (const signal of ["SIGINT", "SIGTERM"]) {
    const waiting = await runWith({ health: [0], signalOnProbe: signal })
    same(`run exits 130 on ${signal} while it waits for the API, starts no command and drops the database`, [waiting.code, waiting.probes, waiting.log.slice(waiting.log.indexOf("spawn api")), waiting.errors.includes("exited early")], [130, 1, ["spawn api", "sleep 1000", ...CLEANUP], false])
    const ready = await runWith({ health: [200], signalOnProbe: signal })
    same(`run exits 130 on ${signal} in the probe that finds the API ready, with no flags, bridge or command`, [ready.code, ready.log.slice(-5)], [130, ["spawn api", ...CLEANUP]])
  }

  const slow = await runWith({ health: [0, 500, 404] })
  same("run waits through a refused call and a 500, and takes a 404 as ready", [slow.code, slow.probes, slow.log.slice(slow.log.indexOf("spawn api") + 1, slow.log.indexOf("listen 5055"))], [0, 3, ["sleep 1000", "sleep 1000", "flags orbit_store_capture"]])
  const exited = await runWith({ exitCode: 134 })
  T("run reports an API that exits early with its log", exited.errors.includes("Orbit.Api exited early with code 134:\nthe log tail"), exited.errors)
  same("run starts no command after an early API exit and cleans up", [exited.code, exited.probes, exited.log.slice(-5)], [1, 0, ["spawn api", ...CLEANUP]])
  const dead = await runWith({ health: [0] })
  T("run stops the wait for the API after 120 seconds", dead.probes === 120 && dead.errors.includes("did not become ready within 120000ms"), dead.errors)
  same("run drops the database of an API that never gets ready", [dead.code, dead.log.slice(-4)], [1, CLEANUP])
}

export const cases = async () => {
  const parsed = parseArgs(["--port", "6000", "--ref", "abc", "--", "node", "seed.mjs"])
  same("parseArgs reads the options and the command after --", [parsed.options.port, parsed.options.upstreamPort, parsed.options.ref, parsed.command], [6000, 5057, "abc", ["node", "seed.mjs"]])
  same("parseArgs refuses an unknown option, a missing value, no command, a bad port and equal ports", [["--x", "--", "a"], ["--ref"], ["--port", "1"], ["--port", "70000", "--", "a"], ["--upstream-port", "5055", "--", "a"]].map((argv) => parseArgs(argv).error), ["unknown option --x", "--ref needs a value", "a command after -- is required", "--port must be a port, got 70000", "--port and --upstream-port must differ"])
  same("the drop names only the isolated database and role", dropSql, "DROP DATABASE IF EXISTS orbit_store_capture WITH (FORCE); DROP ROLE IF EXISTS orbit_store_role;")
  same("the create resets then creates the isolated database with the password", createSql("pw"), { reset: `${dropSql} CREATE ROLE orbit_store_role WITH LOGIN SUPERUSER PASSWORD 'pw';`, create: "CREATE DATABASE orbit_store_capture OWNER orbit_store_role;" })
  T("the flags SQL clears the minimum version and turns on the three capture flags under each of their keys, with no retired flag", ["'0.0.0'", "'ai_conversation_recording', 'astra_conversation_recording', 'ai_block_first', 'astra_block_first', 'gamification_free_tier'"].every((part) => flagsSql.includes(part)) && !flagsSql.includes("orbit_guided_flows"))
  const env = apiEnv({ upstreamPort: 5057, password: "pw", encryptionKey: "key", jwtKey: "jwt", fake: (size) => `f${size}` })
  same("apiEnv points the API at the isolated database with bot protection off", [env.ASPNETCORE_ENVIRONMENT, env.ConnectionStrings__DefaultConnection, env.Encryption__Key, env.Jwt__SecretKey, env.BotProtection__Enabled, env.Storage__S3__PublicBaseUrl, env.Ses__SecretAccessKey], ["Development", "Host=127.0.0.1;Port=5432;Database=orbit_store_capture;Username=orbit_store_role;Password=pw", "key", "jwt", "false", "http://127.0.0.1:5057/local-s3", "f16"])
  const body = retrospectiveBody(recap, "pt-BR")
  same("retrospectiveBody keeps the period, metrics and dates of the recap", [body.period, body.metrics, body.dateFrom, body.dateTo, body.fromCache, body.insights], ["week", { completed: 12 }, "2026-11-01", "2026-11-07", false, undefined])
  T("retrospectiveBody writes the narrative in the language", body.narrative.highlights.startsWith("Começo") && retrospectiveBody(recap, "en").narrative.highlights.startsWith("Morning"))
  T("retrospectiveBody leaves out the dates of a recap with none", !("dateFrom" in retrospectiveBody({ period: "week", metrics: {} }, "en")))
  const calls = []
  const handle = bridge("http://api", async (url, init) => (calls.push({ url, ...init }), reply(url.includes("/recap") ? JSON.stringify(recap) : "ok")))
  const retro = await handle({ method: "GET", url: "/api/habits/retrospective?period=week&language=pt-BR", authorization: "Bearer t", body: Buffer.alloc(0) })
  same("bridge answers the retrospective from the recap of the same period", [calls[0].url, calls[0].headers, retro.status, JSON.parse(retro.body)], ["http://api/api/gamification/recap?period=week", { "x-app-version": "9.9.9", Authorization: "Bearer t" }, 200, body])
  const post = await handle({ method: "POST", url: "/api/habits?x=1", body: Buffer.from("{}") })
  same("bridge forwards every other call with the app version and the body", [calls[1].url, calls[1].method, calls[1].headers, String(calls[1].body), post.status, post.type, String(post.body)], ["http://api/api/habits?x=1", "POST", { "x-app-version": "9.9.9", "Content-Type": "application/json" }, "{}", 200, "text/plain", "ok"])
  await handle({ method: "GET", url: "/api/habits", body: Buffer.from("{}") })
  same("bridge sends no body on a GET", calls[2].body, undefined)
  const server = await listen(async () => {
    throw new Error("secret-marker-/Users/x")
  }, 0)
  const logged = []
  const keepError = console.error
  console.error = (...args) => logged.push(format(...args))
  try {
    const failed = await fetch(`http://127.0.0.1:${server.address().port}/api/habits`)
    const text = await failed.text()
    same("listen answers a failed request with a fixed 502 body and no error text", [failed.status, text, text.includes("secret-marker")], [502, '{"error":"bridge request failed"}', false])
    const stderr = logged.join("\n")
    T("listen writes the caught error and stack to stderr", stderr.includes("store-capture-api: bridge request failed") && stderr.includes("secret-marker-/Users/x") && stderr.includes("at "), stderr)
  } finally {
    console.error = keepError
    await new Promise((done) => server.close(done))
  }
  await lifecycle()
  await readiness()
  check("store-capture-api.mjs", "prints usage on --help", ["--help"], { status: 0, stdout: /usage: store-capture-api\.mjs/ })
}
