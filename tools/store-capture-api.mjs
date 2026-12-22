#!/usr/bin/env node
// The API of the store capture: an orbit-api worktree on the isolated orbit_store_capture database, dropped after the run.
import { execFileSync, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync } from "node:fs"
import { createServer } from "node:http"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { setTimeout as sleepFor } from "node:timers/promises"
import { pathToFileURL } from "node:url"

export const STORE_DB = "orbit_store_capture"
export const STORE_ROLE = "orbit_store_role"
const DEFAULT_WORKTREE = join(homedir(), ".ecliptic-build", "wt", "orbit-store-api-capture")
const DEFAULT_LOG = join(homedir(), ".ecliptic-build", "shots", "store-work", "orbit-api.log")

const USAGE = `usage: store-capture-api.mjs [--api-dir <dir>] [--worktree <dir>] [--ref <ref>] [--port <port>] [--upstream-port <port>] -- <command> [args...]

  Builds orbit-api at --ref in a detached worktree, creates the isolated ${STORE_DB} database in the orbit-postgres
  container, starts the API on it with the demo accounts in TEST_ACCOUNTS and bot protection off, and serves it on
  --port through a bridge that sets the app version and answers the retrospective of the Progress screen from the recap.
  It runs <command> with STORE_SEED_ENCRYPTION_KEY set to the key the API seals conversations with, for example
  tools/store-capture.mjs. When the command ends (or on SIGINT and SIGTERM) it stops the API and drops the database and the role.

  --api-dir <dir>        orbit-api checkout with the origin remote (default ~/Developer/orbit-api)
  --worktree <dir>       detached worktree (default ${DEFAULT_WORKTREE})
  --ref <ref>            commit to build (default origin/main)
  --port <port>          port of the bridge, the one that the builds of store-build.mjs call (default 5055)
  --upstream-port <port> port of the API behind the bridge (default 5057)
  --help, -h             print this usage and exit 0

exit codes: the exit code of <command>, 1 the API or the cleanup failed, 2 usage error, 130 interrupted`

export const parseArgs = (argv) => {
  const options = { apiDir: join(homedir(), "Developer", "orbit-api"), worktree: DEFAULT_WORKTREE, ref: "origin/main", port: 5055, upstreamPort: 5057, log: DEFAULT_LOG }
  const values = { "--api-dir": "apiDir", "--worktree": "worktree", "--ref": "ref", "--port": "port", "--upstream-port": "upstreamPort" }
  let i = 0
  for (; i < argv.length && argv[i] !== "--"; i++) {
    const key = values[argv[i]]
    if (!key) return { error: `unknown option ${argv[i]}` }
    if (argv[i + 1] === undefined) return { error: `${argv[i]} needs a value` }
    const value = argv[++i]
    if (key === "port" || key === "upstreamPort") {
      if (!/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) return { error: `${argv[i - 1]} must be a port, got ${value}` }
      options[key] = Number(value)
    } else options[key] = key === "ref" ? value : resolve(value)
  }
  const command = argv.slice(i + 1)
  if (argv[i] !== "--" || command.length === 0) return { error: "a command after -- is required" }
  if (options.port === options.upstreamPort) return { error: "--port and --upstream-port must differ" }
  return { options, command }
}

/** The SQL of the isolated database. The names are fixed, so a run can never drop another database. */
export const createSql = (password) => ({
  reset: `DROP DATABASE IF EXISTS ${STORE_DB} WITH (FORCE); DROP ROLE IF EXISTS ${STORE_ROLE}; CREATE ROLE ${STORE_ROLE} WITH LOGIN SUPERUSER PASSWORD '${password}';`,
  create: `CREATE DATABASE ${STORE_DB} OWNER ${STORE_ROLE};`,
})
export const dropSql = `DROP DATABASE IF EXISTS ${STORE_DB} WITH (FORCE); DROP ROLE IF EXISTS ${STORE_ROLE};`
/** After the migrations: no minimum version, and the flags that the guided screens and the conversation need. */
export const flagsSql = `
  UPDATE "AppConfigs" SET "Value" = '0.0.0' WHERE "Key" = 'MinSupportedVersion';
  UPDATE "AppFeatureFlags" SET "Enabled" = true WHERE "Key" IN ('ai_conversation_recording', 'astra_conversation_recording', 'ai_block_first', 'astra_block_first', 'orbit_guided_flows', 'gamification_free_tier');
`

/** The environment of the API: a Development host (only Development and Staging read TEST_ACCOUNTS), fake AWS and S3 values, a new key and password. */
export const apiEnv = ({ upstreamPort, password, encryptionKey, jwtKey, fake }) => ({
  ASPNETCORE_ENVIRONMENT: "Development",
  ConnectionStrings__DefaultConnection: `Host=127.0.0.1;Port=5432;Database=${STORE_DB};Username=${STORE_ROLE};Password=${password}`,
  Encryption__Key: encryptionKey,
  Jwt__SecretKey: jwtKey,
  Jwt__Issuer: "Orbit",
  Jwt__Audience: "Orbit",
  BotProtection__Enabled: "false",
  Storage__S3__Bucket: "local-store-capture",
  Storage__S3__PublicBaseUrl: `http://127.0.0.1:${upstreamPort}/local-s3`,
  Storage__S3__Region: "us-east-1",
  Storage__S3__AccessKeyId: fake(8),
  Storage__S3__SecretAccessKey: fake(16),
  Ses__AccessKeyId: fake(8),
  Ses__SecretAccessKey: fake(16),
  Ses__Region: "us-east-1",
  Ses__FromEmail: "noreply@useorbit.org",
  Ses__SupportEmail: "support@useorbit.org",
  Ses__MarketingFromEmail: "hello@useorbit.org",
  Ses__TransactionalConfigurationSet: "local-tx",
  Ses__MarketingConfigurationSet: "local-mkt",
  Ses__TopicArn: "arn:aws:sns:us-east-1:000000000000:local",
  TEST_ACCOUNTS: "demo-en@useorbit.org:111111:pro,demo-pt@useorbit.org:222222:pro",
})

const NARRATIVES = {
  pt: {
    highlights: "Começo da manhã e Tomar vitaminas mantiveram 90% de conclusão no último mês.",
    missed: "A leitura da noite escapou em duas sextas-feiras corridas.",
    trends: "Quartas e sextas foram seus dias mais consistentes.",
    suggestion: "Deixe o livro aberto na cabeceira logo depois do jantar.",
  },
  en: {
    highlights: "Morning reset and Take vitamins held 90% completion across the last month.",
    missed: "Evening reading slipped twice on busy Fridays.",
    trends: "Wednesdays and Fridays were your most consistent days.",
    suggestion: "Leave your book open on the nightstand right after dinner.",
  },
}

/** The retrospective of the Progress screen. The API writes its narrative with the AI, so the capture takes the metrics of the recap and a fixed narrative. */
export const retrospectiveBody = (recap, language) => ({
  period: recap.period,
  metrics: recap.metrics,
  narrative: language.toLowerCase().startsWith("pt") ? NARRATIVES.pt : NARRATIVES.en,
  fromCache: false,
  ...(recap.dateFrom ? { dateFrom: recap.dateFrom, dateTo: recap.dateTo } : {}),
})

/**
 * The bridge as a function of one request: GET /api/habits/retrospective answers from /api/gamification/recap,
 * every other call goes to the API with x-app-version 9.9.9. Returns { status, type, body }.
 */
export const bridge = (upstream, fetchImpl = fetch) => async ({ method, url, authorization, body }) => {
  const parsed = new URL(url, "http://bridge")
  const headers = { "x-app-version": "9.9.9", ...(authorization ? { Authorization: authorization } : {}), ...(body?.length ? { "Content-Type": "application/json" } : {}) }
  if (method === "GET" && parsed.pathname === "/api/habits/retrospective") {
    const period = parsed.searchParams.get("period") ?? "month"
    const response = await fetchImpl(`${upstream}/api/gamification/recap?period=${encodeURIComponent(period)}`, { headers })
    const text = await response.text()
    if (!response.ok) return { status: response.status, type: "application/json", body: text }
    return { status: 200, type: "application/json", body: JSON.stringify(retrospectiveBody(JSON.parse(text), parsed.searchParams.get("language") ?? "en")) }
  }
  const response = await fetchImpl(`${upstream}${parsed.pathname}${parsed.search}`, { method, headers, body: method === "GET" || method === "HEAD" || !body?.length ? undefined : body })
  return { status: response.status, type: response.headers.get("content-type") ?? "application/json", body: Buffer.from(await response.arrayBuffer()) }
}

export const listen = (handle, port) =>
  new Promise((done, fail) => {
    const server = createServer(async (req, res) => {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      try {
        const out = await handle({ method: req.method, url: req.url ?? "/", authorization: req.headers.authorization, body: Buffer.concat(chunks) })
        res.writeHead(out.status, { "Content-Type": out.type })
        res.end(out.body)
      } catch (error) {
        console.error("store-capture-api: bridge request failed", error)
        res.writeHead(502, { "Content-Type": "application/json" })
        res.end('{"error":"bridge request failed"}')
      }
    })
    server.once("error", fail)
    server.listen(port, "127.0.0.1", () => done(server))
  })

const dockerPsql = (sql, db = "postgres") =>
  execFileSync("docker", ["exec", "-i", "orbit-postgres", "psql", "-U", "postgres", "-d", db, "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] })

const realSeams = {
  exec: (command, args, options) => execFileSync(command, args, { encoding: "utf8", stdio: "inherit", ...options }),
  psql: dockerPsql,
  spawnApi: (args, options) => spawn("dotnet", args, options),
  openLog: (file) => {
    mkdirSync(dirname(file), { recursive: true })
    return openSync(file, "w")
  },
  closeLog: closeSync,
  tailLog: (file) => (existsSync(file) ? readFileSync(file, "utf8").slice(-2000) : ""),
  listen,
  fetch,
  sleep: sleepFor,
  runChild: (command, args, env) =>
    new Promise((done) => {
      const child = spawn(command, args, { stdio: "inherit", env })
      child.once("error", () => done(1))
      child.once("close", (code) => done(code ?? 1))
    }),
  signals: process,
  out: console.log,
  err: console.error,
}

const SIGNALS = ["SIGINT", "SIGTERM"]
const INTERRUPTED = Symbol("interrupted")

/** Waits until /health of the upstream API answers, the API process exits, or a signal stops the run. */
const waitForApi = async (api, upstreamPort, { fetchImpl, sleep, tailLog, log, stopped, timeoutMs = 120000 }) => {
  for (let waited = 0; waited < timeoutMs; waited += 1000) {
    if (stopped()) throw INTERRUPTED
    if (api.exitCode !== null) throw new Error(`Orbit.Api exited early with code ${api.exitCode}:\n${tailLog(log)}`)
    try {
      const response = await fetchImpl(`http://127.0.0.1:${upstreamPort}/health`)
      if (response.ok || response.status === 404) return
    } catch {
      // not listening yet
    }
    await sleep(1000)
  }
  throw new Error(`Orbit.Api on port ${upstreamPort} did not become ready within ${timeoutMs}ms`)
}

/** The command with its seams injected. Returns the exit code. */
export const run = async (argv, env = process.env, overrides = {}) => {
  const s = { ...realSeams, ...overrides }
  const own = argv.includes("--") ? argv.slice(0, argv.indexOf("--")) : argv
  if (own.includes("--help") || own.includes("-h")) {
    s.out(USAGE)
    return 0
  }
  const parsed = parseArgs(argv)
  if (parsed.error) {
    s.err(`store-capture-api: ${parsed.error}`)
    return 2
  }
  const { options, command } = parsed
  const fakeBytes = s.randomBytes ?? randomBytes
  const key = fakeBytes(32)
  const password = fakeBytes(16).toString("hex")
  const fake = (size) => fakeBytes(size).toString("hex")
  const git = (...args) => s.exec("git", ["-C", options.apiDir, ...args])
  let code = 0
  let api
  let log
  let server
  let created = false
  let stopped = false
  let wake
  const interrupted = new Promise((done) => (wake = done))
  const onSignal = () => {
    stopped = true
    wake(130)
  }
  // The handlers stand from the start, so a signal during the build, the database or the API start still reaches the cleanup.
  for (const signal of SIGNALS) s.signals.on(signal, onSignal)
  try {
    git("fetch", "-q", "origin")
    const sha = s.exec("git", ["-C", options.apiDir, "rev-parse", options.ref], { stdio: ["ignore", "pipe", "inherit"] }).trim()
    if (!existsSync(join(options.worktree, ".git"))) {
      rmSync(options.worktree, { recursive: true, force: true })
      git("worktree", "prune")
      git("worktree", "add", "--detach", options.worktree, sha)
    } else s.exec("git", ["-C", options.worktree, "checkout", "-f", "--detach", sha])
    s.err(`store-capture-api: building Orbit.Api at ${sha}`)
    s.exec("dotnet", ["build", "src/Orbit.Api", "-v", "q"], { cwd: options.worktree })

    const sql = createSql(password)
    created = true
    s.psql(sql.reset)
    s.psql(sql.create)
    log = s.openLog(options.log)
    api = s.spawnApi(["run", "--no-build", "--project", "src/Orbit.Api", "--urls", `http://127.0.0.1:${options.upstreamPort}`], {
      cwd: options.worktree,
      env: { ...env, ...apiEnv({ upstreamPort: options.upstreamPort, password, encryptionKey: key.toString("base64"), jwtKey: fakeBytes(48).toString("base64"), fake }) },
      stdio: ["ignore", log, log],
    })
    await waitForApi(api, options.upstreamPort, { fetchImpl: s.fetch, sleep: s.sleep, tailLog: s.tailLog, log: options.log, stopped: () => stopped })
    if (stopped) throw INTERRUPTED
    s.psql(flagsSql, STORE_DB)
    server = await s.listen(bridge(`http://127.0.0.1:${options.upstreamPort}`, s.fetch), options.port)
    if (stopped) throw INTERRUPTED

    code = await Promise.race([s.runChild(command[0], command.slice(1), { ...env, STORE_SEED_ENCRYPTION_KEY: key.toString("base64") }), interrupted])
  } catch (error) {
    if (error === INTERRUPTED) code = 130
    else {
      s.err(`store-capture-api: ${error.message}`)
      code = 1
    }
  } finally {
    for (const signal of SIGNALS) s.signals.off(signal, onSignal)
    server?.close()
    api?.kill("SIGTERM")
    if (log !== undefined) s.closeLog(log)
    if (api) await s.sleep(1000)
    if (created) {
      try {
        s.psql(dropSql)
      } catch (error) {
        s.err(`store-capture-api: the database ${STORE_DB} was not dropped: ${error.message}`)
        code = 1
      }
    }
  }
  return code
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exit(await run(process.argv.slice(2), process.env))
