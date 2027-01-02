#!/usr/bin/env node
/**
 * One complete Orbit for one agent: its own database, API, web app and phone.
 *
 *   node factory/app.mjs up [web] [android] [ios]   start what does not run yet (no name starts web)
 *   node factory/app.mjs build                      build the web app for production, which `ORBIT_WEB=production` then serves
 *   node factory/app.mjs down                       stop all of it and drop the database
 *
 * `ORBIT_SLOT` (0 to 9) selects the ports, the database and the devices, so two agents never share one.
 * `ORBIT_UI` and `ORBIT_API` are the checkouts to run. The defaults are this checkout and `../api`.
 */
import { spawn, spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { createServer, request as httpRequest } from "node:http"
import { createConnection } from "node:net"
import { homedir } from "node:os"
import { basename, dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const here = dirname(fileURLToPath(import.meta.url))
const FACTORY = process.env.ORBIT_FACTORY_ROOT ?? join(homedir(), "Developer", "orbit-factory")
const SDK = process.env.ANDROID_HOME ?? join(homedir(), "Library", "Android", "sdk")
const ADB = join(SDK, "platform-tools", "adb")
const PHONE_APP = "org.useorbit.app"
const IOS_APP_STORE_ID = process.env.ORBIT_IOS_APP_STORE_ID ?? "6831372835"
const PHONE_ENV = {
  ANDROID_HOME: SDK,
  ANDROID_SDK_ROOT: SDK,
  DEVELOPER_DIR: process.env.DEVELOPER_DIR ?? "/Applications/Xcode.app/Contents/Developer",
  LANG: "en_US.UTF-8",
  LC_ALL: "en_US.UTF-8",
  EXPO_NO_TELEMETRY: "1",
  EXPO_NO_METRO_WORKSPACE_ROOT: "1",
  SENTRY_DISABLE_AUTO_UPLOAD: "true",
  EXPO_PUBLIC_HIDE_LOG_BOX: "1",
}
/** One free and one Pro account for each phone and for each of the four parallel web workers. */
export const TEST_ACCOUNTS = Object.fromEntries(["web0", "web1", "web2", "web3", "android", "ios"].map((name) => [name, { email: `${name}@orbit.test`, proEmail: `${name}-pro@orbit.test` }]))
export const TEST_CODE = "424242"
const filler = (length) => "local".repeat(length).slice(0, length)

/** The ports, the database name and the devices of one slot. */
export function slotOf(value) {
  const slot = Number(value ?? 0)
  if (!Number.isInteger(slot) || slot < 0 || slot > 9) throw new Error(`ORBIT_SLOT must be 0 to 9, got ${value}`)
  return {
    slot,
    api: 5100 + slot,
    web: 3100 + slot,
    metro: 8200 + slot,
    model: 9300 + slot,
    sentry: 9400 + slot,
    database: `orbit_factory_${slot}`,
    emulatorPort: 5600 + slot * 2,
    avd: `Orbit_Factory_${slot}`,
    simulator: `Orbit Factory ${slot}`,
  }
}

/** The settings of a local API. Every credential is filler, so this API reaches no real mail, payment, storage or push service. */
export function apiEnvironment(ports, host = "localhost") {
  const database = `Host=${host};Port=5433;Database=${ports.database};Username=postgres`
  const settings = {
    "ConnectionStrings:DefaultConnection": database,
    "ConnectionStrings:SessionConnection": database,
    "Database:MigrateOnStartup": "true",
    "Jwt:SecretKey": filler(48),
    "Encryption:Key": Buffer.from(filler(32)).toString("base64"),
    "BotProtection:Enabled": "false",
    "OnboardingSecurity:SigningSecret": filler(48),
    "Waitlist:SigningKey": filler(48),
    "Marketing:UnsubscribeSigningKey": filler(48),
    "Storage:S3:Bucket": "local",
    "Storage:S3:PublicBaseUrl": "http://localhost:9090/local",
    "Storage:S3:Region": "us-east-1",
    "Storage:S3:AccessKeyId": "local",
    "Storage:S3:SecretAccessKey": "local",
    "Ses:AccessKeyId": "local",
    "Ses:SecretAccessKey": "local",
    "Ses:Region": "us-east-1",
    "Ses:FromEmail": "local@orbit.test",
    "Ses:SupportEmail": "local@orbit.test",
    "Ses:MarketingFromEmail": "local@orbit.test",
    "Ses:TransactionalConfigurationSet": "local",
    "Ses:MarketingConfigurationSet": "local",
    "Ses:TopicArn": "arn:aws:sns:us-east-1:000000000000:local",
    "Frontend:BaseUrl": `http://localhost:${ports.web}`,
    "Cors:AllowedOrigins:0": `http://localhost:${ports.web}`,
    "AI:ApiKey": process.env.ORBIT_AI_KEY ?? "local",
    ...(process.env.ORBIT_AI_KEY ? {} : { "AI:BaseUrl": `http://localhost:${ports.model}/v1` }),
    "Stripe:SecretKey": "local",
    "Stripe:WebhookSecret": "local",
    "Google:ClientId": "local",
    "Google:ClientSecret": "local",
  }
  return {
    ...Object.fromEntries(Object.entries(settings).map(([key, value]) => [key.replaceAll(":", "__"), value])),
    AWS_ENDPOINT_URL_S3: `http://${host === "localhost" ? "127.0.0.1" : host}:9090`,
    ASPNETCORE_ENVIRONMENT: "Development",
    ASPNETCORE_URLS: `http://0.0.0.0:${ports.api}`,
    TEST_ACCOUNTS: Object.values(TEST_ACCOUNTS).map(({ email, proEmail }) => `${email}:${TEST_CODE},${proEmail}:${TEST_CODE}:pro`).join(","),
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
const run = (command, args, options = {}) => spawnSync(command, args, { encoding: "utf8", maxBuffer: 1 << 26, ...options })

export function must(command, args, options) {
  const result = run(command, args, options)
  if (result.status === 0) return result.stdout.trim()
  const reason = [result.stderr, result.stdout, result.error?.message].find((text) => text?.trim()) ?? ""
  throw new Error(`${command} ${args.join(" ")}: ${reason.trim().slice(-1500)}`)
}

/** `must` that leaves the event loop free, so the waits that run beside a long build keep their own clock. */
function mustLong(command, args, options) {
  return new Promise((done, fail) => {
    const child = spawn(command, args, { ...options, stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    const keep = (chunk) => { output = (output + chunk).slice(-20_000) }
    child.stdout.setEncoding("utf8").on("data", keep)
    child.stderr.setEncoding("utf8").on("data", keep)
    child.once("error", fail)
    child.once("close", (status) =>
      status === 0 ? done(output.trim()) : fail(new Error(`${command} ${args.join(" ")}: ${output.trim().slice(-1500)}`)))
  })
}

async function answers(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000), redirect: "manual" })
    return response.status < 500
  } catch {
    return false
  }
}

/** The newest background program of each log. A wait for a program that ended ends at once. */
const programs = new Map()
const ended = (log) => {
  const program = programs.get(log)
  return program !== undefined && (program.exitCode !== null || program.signalCode !== null)
}

export async function until(name, check, seconds, log) {
  const end = Date.now() + seconds * 1000
  // A blocking call elsewhere (`spawnSync` of the API build) can hold the event loop past `end`: the last check still runs.
  while (!ended(log)) {
    if (await check()) return
    if (Date.now() >= end) break
    await sleep(500)
  }
  const tail = log && existsSync(log) ? `\n${readFileSync(log, "utf8").slice(-2500)}` : ""
  throw new Error(`${name} ${ended(log) ? "stopped at its start" : `did not start in ${seconds} s`}.${tail}`)
}

export function context(slot = process.env.ORBIT_SLOT) {
  const ports = slotOf(slot)
  const ui = resolve(process.env.ORBIT_UI ?? join(here, ".."))
  const api = resolve(process.env.ORBIT_API ?? join(ui, "..", "api"))
  const state = join(FACTORY, "state", `slot-${ports.slot}`)
  mkdirSync(state, { recursive: true })
  return { ports, ui, api, state }
}

function listenersOf(port) {
  if (!Number.isInteger(port)) return []
  const listed = run("lsof", ["-nP", `-tiTCP:${port}`, "-sTCP:LISTEN"])
  const pids = listed.error?.code === "ENOENT"
    ? [...(run("ss", ["-Htlpn", `sport = :${port}`]).stdout ?? "").matchAll(/\bpid=(\d+)/g)].map(([, pid]) => Number(pid))
    : (listed.stdout ?? "").split("\n").map(Number)
  return [...new Set(pids.filter((pid) => pid > 1 && pid !== process.pid))]
}

function tracked(state, name) {
  const file = join(state, `${name}.pid`)
  if (!existsSync(file)) return false
  const pid = Number(readFileSync(file, "utf8"))
  if (!(pid > 1)) return false
  try {
    return process.kill(-pid, 0)
  } catch {
    // The recorded process group is no longer running.
    return false
  }
}

export function background(target, name, command, args, options) {
  stop(target, name)
  const { state } = target
  const log = join(state, `${name}.log`)
  const output = openSync(log, "w")
  const child = spawn(command, args, { ...options, detached: true, stdio: ["ignore", output, output] })
  child.unref()
  programs.set(log, child)
  writeFileSync(join(state, `${name}.pid`), String(child.pid))
  return log
}

export function stop({ state, ports }, name) {
  const file = join(state, `${name}.pid`)
  const recorded = existsSync(file) ? Number(readFileSync(file, "utf8")) : 0
  const group = recorded > 1 ? -recorded : 0
  const port = ports?.[name]
  const signal = (id, kind) => {
    try {
      return process.kill(id, kind)
    } catch (error) {
      // macOS answers EPERM, not ESRCH, for a group whose last process is dead and still waits for its parent.
      if (error.code !== "ESRCH" && error.code !== "EPERM") throw error
      return false
    }
  }
  const sent = new Set()
  const terminate = () => {
    let active = group < -1 && signal(group, sent.has(group) ? 0 : (sent.add(group), "SIGTERM"))
    for (const pid of listenersOf(port)) {
      if (signal(pid, sent.has(pid) ? 0 : (sent.add(pid), "SIGTERM"))) active = true
    }
    return active
  }
  // A Next server can ignore SIGTERM and keep its memory and its port, so one that is still there after five seconds is killed.
  let on = terminate()
  for (let wait = 0; on && wait < 50; wait += 1) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    on = terminate()
  }
  if (on) {
    if (group < -1) signal(group, "SIGKILL")
    for (const pid of listenersOf(port)) signal(pid, "SIGKILL")
    for (let wait = 0; wait < 20 && ((group < -1 && signal(group, 0)) || listenersOf(port).length > 0); wait += 1) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
  rmSync(file, { force: true })
}

export const psql = (statement, database = "postgres") => must("docker", ["exec", "orbit-factory-postgres", "psql", "-U", "postgres", "-d", database, "-v", "ON_ERROR_STOP=1", "-tAc", statement])

function container(name, args) {
  if (run("docker", ["start", name]).status !== 0) must("docker", ["run", "-d", "--name", name, ...args])
}

export async function upServices({ ports }) {
  container("orbit-factory-postgres", ["-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-p", "5433:5432", "postgres:17", "-c", "max_connections=400"])
  container("orbit-storage", ["-e", "COM_ADOBE_TESTING_S3MOCK_STORE_INITIAL_BUCKETS=local", "-p", "9090:9090", "adobe/s3mock:latest"])
  await until("The file storage", () => answers("http://localhost:9090/local"), 60)
  await until("Postgres", () => run("docker", ["exec", "orbit-factory-postgres", "pg_isready", "-U", "postgres"]).status === 0, 60)
  if (psql(`SELECT 1 FROM pg_database WHERE datname = '${ports.database}'`) !== "1") psql(`CREATE DATABASE ${ports.database}`)
}

/** The flags that a new database has off and production has on for every person. */
const LIVE_FLAGS = ["ai_block_first", "ai_conversation_recording"]
export const setFlags = ({ database }, off = []) =>
  psql(`UPDATE "AppFeatureFlags" SET "Enabled" = "Key" NOT IN ('${["", ...off].join("', '")}') WHERE "Key" IN ('${LIVE_FLAGS.join("', '")}')`, database)

const hasSchema = ({ database }) =>
  run("docker", ["exec", "orbit-factory-postgres", "psql", "-U", "postgres", "-d", database, "-tAc", `SELECT to_regclass('public."EmailChallenges"') IS NOT NULL`]).stdout?.trim() === "t"

/** The development app carries the version of app.json, which the release build replaces, so the local API accepts every version. */
const DEVELOPMENT_FLOOR = "0.0.0"
const floorOf = ({ database }) => psql(`SELECT "Value" FROM "AppConfigs" WHERE "Key" = 'MinSupportedVersion'`, database)

async function upApi(target) {
  const { ports, api, state } = target
  const health = `http://localhost:${ports.api}/health`
  const running = tracked(state, "api") && (await answers(health)) && hasSchema(ports)
  if (!running) {
    await upServices(target)
    await mustLong("dotnet", ["build", "src/Orbit.Api", "-v", "q", "--nologo"], { cwd: api })
    await launchApi(target)
  }
  // An API that an earlier `up` started and then left at its time limit still has the floor and the flags of the migration.
  setFlags(ports)
  // A database with no floor row gets the default floor of the API, which is the development floor.
  if ([DEVELOPMENT_FLOOR, ""].includes(floorOf(ports))) return
  psql(`UPDATE "AppConfigs" SET "Value" = '${DEVELOPMENT_FLOOR}' WHERE "Key" = 'MinSupportedVersion'`, ports.database)
  // The API keeps the floor that it read for 30 minutes (AppConfigService), so a running API starts again to read the new one.
  if (running) await launchApi(target)
}

async function launchApi(target) {
  const { ports, api } = target
  if (!process.env.ORBIT_AI_KEY) {
    await until("The model", async () => (await fetch(`http://localhost:${ports.model}/`).catch(() => null)) !== null, 30,
      background(target, "model", process.execPath, [join(here, "fake-model.mjs"), String(ports.model)], {}))
  }
  const log = background(target, "api", "dotnet", ["run", "--no-build", "--no-launch-profile", "--project", "src/Orbit.Api"], {
    cwd: api,
    env: { ...process.env, ...apiEnvironment(ports) },
  })
  await until("The API", () => answers(`http://localhost:${ports.api}/health`), 120, log)
}

/** The API accepts a few sign-ins for each minute and a number of code emails for each day and address. Tests that run again and again pass those numbers, so each run starts from zero. */
export const forgetSignIns = ({ database }) => psql(`DELETE FROM "DistributedRateLimitBuckets" WHERE "PolicyName" LIKE 'auth%' OR "PolicyName" LIKE 'send-code%'`, database)

/** The address of the local Sentry (`fake-sentry.mjs`). The apps send to it as they send to the real one. */
const sentryDsn = (ports) => `http://local@localhost:${ports.sentry}/1`

async function upSentry(target) {
  const ready = () => answers(`http://localhost:${target.ports.sentry}/transactions`)
  if (tracked(target.state, "sentry") && (await ready())) return
  // A loaded machine (load average 630) can need more than 30 s to start a node program.
  await until("The local Sentry", ready, 120, background(target, "sentry", process.execPath, [join(here, "fake-sentry.mjs"), String(target.ports.sentry)], {}))
}

/**
 * Puts both test accounts of a platform back to a person who finished the first steps and has no data, in English and the theme of the phone.
 * The account reset keeps the language, the theme and the motion of Orbit, and a flow can change them, so a later flow would open in Portuguese or with Orbit still.
 */
async function freshAccounts({ ports }, platform) {
  forgetSignIns(ports)
  const call = async (method, path, body, token) => {
    const response = await fetch(`http://localhost:${ports.api}/api/${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body && JSON.stringify(body),
    })
    const text = await response.text()
    if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 300)}`)
    return text ? JSON.parse(text) : null
  }
  await Promise.all(
    Object.values(TEST_ACCOUNTS[platform]).map(async (email) => {
      await call("POST", "auth/send-code", { email, language: "en" })
      const { token } = await call("POST", "auth/verify-code", { email, code: TEST_CODE, language: "en" })
      await call("POST", "profile/reset", undefined, token)
      for (const path of ["onboarding", "tour", "import-prompt/dismiss"]) await call("PUT", `profile/${path}`, undefined, token)
      await call("PUT", "profile/marketing-consent", { enabled: false }, token)
      await call("PUT", "profile/language", { language: "en" }, token)
      await call("PUT", "profile/theme-preference", { themePreference: null }, token)
      await call("PUT", "profile/mascot-motion", { enabled: true }, token)
    }),
  )
}

// The production settings of the web app name the real API for live events, so a production build needs the local address here.
export const webEnvironment = (ports) => ({ ...process.env, API_BASE: `http://localhost:${ports.api}`, NEXT_PUBLIC_EVENT_API_BASE: `http://localhost:${ports.api}`, NEXT_PUBLIC_SITE_URL: `http://localhost:${ports.web}`, NEXT_PUBLIC_SENTRY_DSN: sentryDsn(ports), NEXT_PUBLIC_FACTORY_ANALYTICS: `http://localhost:${ports.sentry}`, NEXT_TELEMETRY_DISABLED: "1" })

const buildWeb = ({ ports, ui }) => must(join(ui, "node_modules", ".bin", "turbo"), ["run", "build", "--filter=@orbit/web", "--env-mode=loose"], { cwd: ui, env: webEnvironment(ports) })

export async function upWeb(target) {
  const { ports, ui, state } = target
  const url = `http://localhost:${ports.web}`
  if (tracked(state, "web") && (await answers(`${url}/login`))) return
  const next = join(ui, "node_modules", ".bin", "next")
  // The proof swaps the code under a running dev server. The next server on that saved cache reloaded /profile 667 times, and the flow timed out.
  stop(target, "web")
  rmSync(join(ui, "apps", "web", ".next", "dev"), { recursive: true, force: true })
  const log = background(target, "web", next, [process.env.ORBIT_WEB === "production" ? "start" : "dev", "--port", String(ports.web)], { cwd: join(ui, "apps", "web"), env: webEnvironment(ports) })
  await until("The web app", () => answers(`${url}/login`), 180, log)
  run("git", ["-C", ui, "restore", "apps/web/next-env.d.ts"])
}

// ---------------------------------------------------------------- the phone

/**
 * The development app of one platform. It holds only native code, and Metro serves the code of the agent into it.
 * One build serves every agent until the native fingerprint changes.
 */
async function phoneApp(platform, ui) {
  const mobile = join(ui, "apps", "mobile")
  const services = join(mobile, "google-services.json")
  if (!existsSync(services)) writeFileSync(services, JSON.stringify(localFirebase()))
  const { createFingerprintAsync, SourceSkips } = createRequire(join(ui, "package.json"))("@expo/fingerprint")
  const { hash: fingerprint } = await createFingerprintAsync(mobile, { platforms: [platform], silent: true, sourceSkips: SourceSkips.PackageJsonScriptsAll })
  return await buildOnce({
    name: platform,
    file: join(FACTORY, "apps", `${fingerprint}.${platform === "android" ? "apk" : "app"}`),
    lock: join(FACTORY, "apps", `${platform}.lock`),
    build: () => {
      console.error(`The native code changed. The ${platform} build takes about 7 minutes.`)
      return platform === "android" ? buildAndroid(mobile) : buildIos(mobile)
    },
  })
}

/** A live holder that keeps a build lock longer than this is stuck, so the wait stops with the name of that process. A build takes about 7 minutes. */
const BUILD_LOCK_LIMIT_MS = 60 * 60_000
/** A lock with no holder file is from a holder that stopped before it wrote the file, or from an older app.mjs that writes none. */
const HOLDERLESS_LOCK_LIMIT_MS = 30 * 60_000

/** The start time of a process, or null when no process has that number. A start time tells the holder from a later process that got its number. */
function startOf(pid) {
  const listed = run("ps", ["-o", "lstart=", "-p", String(pid)])
  if (!listed.error) return listed.status === 0 ? listed.stdout.trim() : null
  try {
    process.kill(pid, 0)
    return ""
  } catch (error) {
    return error.code === "EPERM" ? "" : null
  }
}

const holderOf = (lock) => {
  try {
    return JSON.parse(readFileSync(join(lock, "holder.json"), "utf8"))
  } catch {
    // No holder file yet, or the lock went away.
    return null
  }
}

const holds = (holder) => {
  const started = startOf(holder.pid)
  return started !== null && (started === "" || holder.started === "" || started === holder.started)
}

/**
 * Builds `file` once for all agents: one process holds `lock` and builds, and the others wait for `file`.
 * A build that is killed never reaches its `finally`, so the lock names its holder, and the next process takes over the lock of a holder that is gone.
 */
export async function buildOnce({ name, file, lock, build, poll = 5000 }) {
  mkdirSync(dirname(file), { recursive: true })
  let told = false
  while (!existsSync(file)) {
    try {
      mkdirSync(lock)
    } catch (error) {
      if (error.code !== "EEXIST") throw error
      const holder = holderOf(lock)
      let since
      try {
        since = holder?.since ?? statSync(lock).mtimeMs
      } catch {
        // The holder released the lock in this moment.
        continue
      }
      const held = Date.now() - since
      if (holder ? !holds(holder) : held > HOLDERLESS_LOCK_LIMIT_MS) {
        console.error(`The ${name} build lock ${lock} has no live holder (${holder ? `process ${holder.pid} ended` : `no holder for ${Math.round(held / 60_000)} minutes`}). This process takes it over.`)
        rmSync(lock, { recursive: true, force: true })
        continue
      }
      if (held > BUILD_LOCK_LIMIT_MS) {
        throw new Error(
          `The ${name} build of process ${holder?.pid ?? "unknown"} has held ${lock} for ${Math.round(held / 60_000)} minutes, and a build takes about 7. ` +
            `Stop that process, or delete ${lock} when no ${name} build runs, and start again.`,
        )
      }
      if (!told) console.error(`The ${name} build of process ${holder?.pid ?? "unknown"} holds ${lock}. This process waits for it.`)
      told = true
      await sleep(poll)
      continue
    }
    const mine = { pid: process.pid, started: startOf(process.pid) ?? "", since: Date.now() }
    writeFileSync(join(lock, "holder.json"), JSON.stringify(mine))
    try {
      const built = await build()
      // A name of its own: a process that took over a stuck lock can build at the same time.
      const next = `${file}.${process.pid}.new`
      rmSync(next, { recursive: true, force: true })
      cpSync(built, next, { recursive: true })
      try {
        renameSync(next, file)
      } catch (error) {
        if (!existsSync(file)) throw error
        rmSync(next, { recursive: true, force: true })
      }
    } finally {
      if (holderOf(lock)?.pid === mine.pid) rmSync(lock, { recursive: true, force: true })
    }
  }
  return file
}

/** Prebuild needs a Firebase file. This one names no real project, so the local app registers for no push. */
const localFirebase = () => ({
  project_info: { project_number: "123456789", project_id: "orbit-factory", storage_bucket: "orbit-factory.invalid" },
  client: [
    {
      client_info: { mobilesdk_app_id: "1:123456789:android:0000000000000000", android_client_info: { package_name: PHONE_APP } },
      api_key: [{ current_key: "A".padEnd(39, "0") }],
    },
  ],
  configuration_version: "1",
})

const expo = (mobile) => join(mobile, "..", "..", "node_modules", ".bin", "expo")

function buildAndroid(mobile) {
  const env = { ...process.env, ...PHONE_ENV }
  must(expo(mobile), ["prebuild", "--platform", "android", "--no-install"], { cwd: mobile, env: { ...env, CI: "1" } })
  must("nice", ["./gradlew", "--max-workers=8", "--build-cache", "-PreactNativeArchitectures=arm64-v8a", "assembleDebug"], { cwd: join(mobile, "android"), env })
  return join(mobile, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk")
}

function buildIos(mobile) {
  const env = { ...process.env, ...PHONE_ENV }
  const data = join(mobile, ".artifacts", "ios-debug")
  rmSync(join(mobile, "ios"), { recursive: true, force: true })
  must(expo(mobile), ["prebuild", "--platform", "ios"], { cwd: mobile, env: { ...env, CI: "1" } })
  must(
    "nice",
    [
      ...["xcodebuild", "-jobs", "8"],
      ...["-workspace", "ios/Orbit.xcworkspace", "-scheme", "Orbit", "-configuration", "Debug", "-sdk", "iphonesimulator"],
      ...["-destination", "generic/platform=iOS Simulator", "-derivedDataPath", data],
      ...["ONLY_ACTIVE_ARCH=YES", "ARCHS=arm64", "CODE_SIGNING_ALLOWED=YES", "CODE_SIGN_IDENTITY=-", "build"],
    ],
    { cwd: mobile, env },
  )
  return join(data, "Build", "Products", "Debug-iphonesimulator", "Orbit.app")
}

/** One start for each key. `up android ios` asks for Metro twice at once, and a second Metro on the same port stops at its start. */
export function startOnce(started, key, start) {
  if (!started.has(key)) started.set(key, start())
  return started.get(key)
}

const metros = new Map()
const upMetro = (target) => startOnce(metros, target.ports.metro, () => startMetro(target))

async function startMetro(target) {
  const { ports, ui } = target
  const status = `http://localhost:${ports.metro}/status`
  // Metro reads its config once, so a Metro that started on another revision of metro.config.js serves the wrong setup.
  const config = readFileSync(join(ui, "apps", "mobile", "metro.config.js"), "utf8")
  const stamp = join(target.state, "metro.config")
  if (await answers(status)) {
    if (tracked(target.state, "metro") && existsSync(stamp) && readFileSync(stamp, "utf8") === config) return
    stop(target, "metro")
    await until("The old Metro stopping", async () => !(await answers(status)), 30)
  }
  writeFileSync(stamp, config)
  const log = background(target, "metro", join(ui, "node_modules", ".bin", "expo"), ["start", "--dev-client", "--localhost", "--port", String(ports.metro)], {
    cwd: join(ui, "apps", "mobile"),
    env: {
      ...process.env,
      ...PHONE_ENV,
      // The dev server serves a lazy import() as a bundle URL under its server root. With the root pinned to apps/mobile,
      // the chat modules of packages/shared cannot load and the chat panel shows an error. metro.config.js pins release builds.
      EXPO_NO_METRO_WORKSPACE_ROOT: "0",
      // Keep Metro from generating ignored declarations that alter the factory type check.
      EXPO_NO_TYPESCRIPT_SETUP: "1",
      // Local Metro builds have no release environment to supply the store ID.
      ORBIT_IOS_APP_STORE_ID: IOS_APP_STORE_ID,
      EXPO_PUBLIC_API_BASE: `http://localhost:${ports.api}`,
      EXPO_PUBLIC_SENTRY_DSN: sentryDsn(ports),
      EXPO_PUBLIC_FACTORY_ANALYTICS: `http://localhost:${ports.sentry}`,
      // The local API has the same filler Google client, so the Google button opens its page and a flow can finish it.
      EXPO_PUBLIC_GOOGLE_CLIENT_ID: "local",
    },
  })
  // A Mac that runs the phones of several agents can take over two minutes to start Metro.
  await until("Metro", () => answers(status), 300, log)
}

const openLink = (ports) => `exp+orbit://expo-development-client/?url=${encodeURIComponent(`http://localhost:${ports.metro}`)}&disableOnboarding=1`

/** A 360 by 640 dp phone, the smallest screen that Orbit supports. */
const AVD_SETTINGS = { "hw.lcd.width": "1080", "hw.lcd.height": "1920", "hw.lcd.density": "480", "hw.ramSize": "3072", "hw.cpu.ncore": "4", "hw.keyboard": "yes", "hw.gpu.enabled": "yes", "hw.gpu.mode": "host" }

function ensureAvd(name) {
  const config = join(homedir(), ".android", "avd", `${name}.avd`, "config.ini")
  if (existsSync(config)) return
  must(join(SDK, "cmdline-tools", "latest", "bin", "avdmanager"), ["create", "avd", "--name", name, "--package", "system-images;android-36.1;google_apis;arm64-v8a", "--force"], { input: "no\n", env: { ...process.env, ...PHONE_ENV } })
  const kept = readFileSync(config, "utf8").split("\n").filter((line) => line && !Object.hasOwn(AVD_SETTINGS, line.split("=")[0].trim()))
  writeFileSync(config, `${[...kept, ...Object.entries(AVD_SETTINGS).map(([key, value]) => `${key}=${value}`)].join("\n")}\n`)
}

/** Starts again when the program that `start` made is gone, up to three starts. Any other error goes to the caller at once. */
export async function whileGone(start, gone, tries = 3) {
  for (let left = tries - 1; ; left -= 1) {
    try {
      return await start()
    } catch (error) {
      if (left === 0 || !(await gone())) throw error
    }
  }
}

/** Whether the Android system answers. The boot property survives framework restarts, so it alone is not enough. */
const androidServices = (adb) => /\bmSystemReady=true mBooted=true\b/.test(adb("shell", "dumpsys", "activity", "processes").stdout ?? "") && adb("shell", "settings", "get", "global", "adb_enabled").stdout?.trim() === "1"

/** Starts the emulator of the place, unless it runs, and gives its Android the long startup limits. */
async function startAndroid(target) {
  const { ports, state } = target
  const serial = `emulator-${ports.emulatorPort}`
  const adb = (...args) => run(ADB, ["-s", serial, ...args])
  const booted = () => adb("shell", "getprop", "sys.boot_completed").stdout?.trim() === "1"
  const services = () => androidServices(adb)
  const log = join(state, "emulator.log")
  if (!booted()) {
    ensureAvd(ports.avd)
    background(target, "emulator", join(SDK, "emulator", "emulator"), ["-avd", ports.avd, "-port", String(ports.emulatorPort), "-no-window", "-no-audio", "-no-boot-anim", "-no-metrics", "-no-snapshot"], { env: { ...process.env, ...PHONE_ENV } })
    await until("The Android emulator", booted, 600, log)
  }
  await until("The Android system services", services, 600, log)
  // Android caches the startup timeout in the framework. Restart zygote once after setting its multiplier.
  // https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android16-release/services/core/java/com/android/server/am/ActivityManagerService.java
  const startupReady = "debug.orbit.factory.startup_timeouts"
  if (adb("shell", "getprop", startupReady).stdout?.trim() === "1") return
  const root = (...args) => must(ADB, ["-s", serial, "shell", "su", "0", ...args])
  if (adb("shell", "getprop", "ro.hw_timeout_multiplier").stdout?.trim() !== "10") {
    root("setprop", "ro.hw_timeout_multiplier", "10")
  }
  adb("shell", "settings", "put", "global", "system_server_watchdog_timeout_ms", "600000")
  const server = must(ADB, ["-s", serial, "shell", "pidof", "system_server"])
  root("setprop", "ctl.restart", "zygote")
  await until("The restarted Android framework", () => {
    const current = adb("shell", "pidof", "system_server").stdout?.trim()
    return Boolean(current && current !== server && booted() && services())
  }, 600, log)
  root("setprop", startupReady, "1")
}

async function upAndroid(target) {
  const { ports, ui, state } = target
  const serial = `emulator-${ports.emulatorPort}`
  const adb = (...args) => run(ADB, ["-s", serial, ...args])
  const services = () => androidServices(adb)
  const app = phoneApp("android", ui)
  // The emulator can crash in its graphics when the framework restarts. The crash leaves a phone to delete, and a new one starts.
  await whileGone(() => startAndroid(target), async () => {
    await sleep(1000)
    if (!ended(join(state, "emulator.log"))) return false
    removeAvd(ports.avd)
    return true
  })
  const [file] = await Promise.all([app, upMetro(target)])
  let installed
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await until("The Android system services", services, 600)
    // The running system server reads its watchdog timeout from this setting, which stays across restarts.
    adb("shell", "settings", "put", "global", "system_server_watchdog_timeout_ms", "600000")
    installed = adb("install", "-r", "-d", "-g", file)
    if (installed.status === 0) break
  }
  if (installed.status !== 0) throw new Error(`adb install: ${installed.stderr || installed.stdout}`)
  // The phone runs its animations as the phone of a person does: with them off, the app draws no motion and hides a defect of it.
  for (const scale of ["window_animation_scale", "transition_animation_scale", "animator_duration_scale"]) adb("shell", "settings", "put", "global", scale, "1")
  openFresh.android(target)
  return { serial }
}

async function upIos(target, tablet = false) {
  const { ports, ui } = target
  const env = { ...process.env, ...PHONE_ENV }
  const simctl = (...args) => must("xcrun", ["simctl", ...args], { env })
  const find = () => Object.values(JSON.parse(simctl("list", "devices", "-j")).devices).flat().find((device) => device.name === ports.simulator && device.isAvailable)
  const app = phoneApp("ios", ui)
  const udid = find()?.udid ?? simctl("create", ports.simulator, tablet ? "com.apple.CoreSimulator.SimDeviceType.iPad-Air-11-inch-M4" : "com.apple.CoreSimulator.SimDeviceType.iPhone-17e")
  simctl("bootstatus", udid, "-b")
  const [file] = await Promise.all([app, upMetro(target)])
  simctl("install", udid, file)
  // iOS asks before it opens a link from another program. This approval stops the question on the simulator.
  for (const scheme of ["exp+orbit", "orbit"]) simctl("spawn", udid, "defaults", "write", "com.apple.launchservices.schemeapproval", `com.apple.CoreSimulator.CoreSimulatorBridge-->${scheme}`, PHONE_APP)
  openFresh.ios(target)
  return { udid }
}

const DEV_MENU_OFF = `<?xml version="1.0" encoding="utf-8"?><map><boolean name="showsAtLaunch" value="false"/><boolean name="isOnboardingFinished" value="true"/><boolean name="showFab" value="false"/></map>`

/** Opens the app as a person who installed it a moment ago: no session, no saved data and no development menu. */
const openFresh = {
  android({ ports }) {
    const adb = (...args) => must(ADB, ["-s", `emulator-${ports.emulatorPort}`, ...args])
    adb("shell", "pm", "clear", PHONE_APP)
    adb("shell", `run-as ${PHONE_APP} sh -c 'mkdir -p shared_prefs && cat > shared_prefs/expo.modules.devmenu.sharedpreferences.xml' <<'XML'\n${DEV_MENU_OFF}\nXML`)
    for (const port of [ports.metro, ports.api, ports.sentry]) adb("reverse", `tcp:${port}`, `tcp:${port}`)
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", `'${openLink(ports)}'`, PHONE_APP)
  },
  ios({ ports }) {
    const env = { ...process.env, ...PHONE_ENV }
    const simctl = (...args) => run("xcrun", ["simctl", ...args], { env })
    simctl("terminate", ports.simulator, PHONE_APP)
    simctl("keychain", ports.simulator, "reset")
    const data = simctl("get_app_container", ports.simulator, PHONE_APP, "data").stdout.trim()
    for (const folder of data ? ["Documents", "Library", "tmp"] : []) {
      rmSync(join(data, folder), { recursive: true, force: true })
      mkdirSync(join(data, folder))
    }
    for (const [key, value] of [["EXDevMenuShowFloatingActionButton", "NO"], ["EXDevMenuShowsAtLaunch", "NO"], ["EXDevMenuIsOnboardingFinished", "YES"]]) {
      simctl("spawn", ports.simulator, "defaults", "write", PHONE_APP, key, "-bool", value)
    }
    simctl("openurl", ports.simulator, openLink(ports))
  },
}

/**
 * The Playwright runs of one CI machine, from `FLOW_SHARD` ("1/3"). Playwright runs a project that another one depends on in full on each
 * shard, so the machines share the parallel project, and the last one then runs the project that must run alone.
 * https://playwright.dev/docs/test-sharding
 */
export function flowRuns(shard) {
  if (!shard) return [[]]
  const [index, total] = shard.split("/")
  return [["--project=parallel", `--shard=${shard}`], ...(index === total ? [["--project=global-flag", "--no-deps"]] : [])]
}

/** Runs Playwright flows on the web app of the slot. With no file it runs all of them. */
function webFlow({ ports, ui, state }, files) {
  forgetSignIns(ports)
  const web = join(ui, "apps", "web")
  const output = join(state, "flows", "web")
  // Playwright empties the output folder at the start of a run, so each run of a machine has its own.
  const statuses = flowRuns(process.env.FLOW_SHARD).map((selection, run) => spawnSync(join(ui, "node_modules", ".bin", "playwright"), ["test", "-c", "playwright.flows.config.ts", ...selection, ...files.map((file) => relative(web, file))], {
    cwd: web,
    env: { ...process.env, FLOW_BASE_URL: `http://localhost:${ports.web}`, FLOW_OUTPUT: run === 0 ? output : `${output}-${run + 1}` },
    stdio: "inherit",
  }).status ?? 1)
  process.exitCode = statuses.find((status) => status !== 0) ?? 0
}

export function phoneFlowTags(file) {
  // The engine stops an app from a checkout with no installed packages, so only the flows load this one.
  const { load } = createRequire(import.meta.url)("js-yaml")
  return load(readFileSync(file, "utf8").split(/^---\s*$/m, 1)[0])?.tags ?? []
}

function apiPortClosed(port) {
  return new Promise((done) => {
    const socket = createConnection({ port, host: "127.0.0.1" })
    socket.once("error", (error) => done(error.code === "ECONNREFUSED"))
    socket.once("connect", () => {
      socket.destroy()
      done(false)
    })
  })
}

// Maestro asks this loopback fixture to raise the real version floor after sign-in.
async function withMinimumVersion(target, platform, runFlow) {
  const { ports } = target
  const original = psql(`SELECT quote_literal("Value") FROM "AppConfigs" WHERE "Key" = 'MinSupportedVersion'`, ports.database)
  const restartWithFloor = async (value) => {
    stop(target, "api")
    await until("The API to release its port", () => apiPortClosed(ports.api), 45)
    psql(`UPDATE "AppConfigs" SET "Value" = ${value} WHERE "Key" = 'MinSupportedVersion'`, ports.database)
    await launchApi(target)
  }
  let raisedAt
  const server = createServer(async (request, response) => {
    try {
      if (request.method === "POST" && request.url === "/minimum-version" && !raisedAt) {
        raisedAt = new Date()
        // The API caches AppConfig reads in process, so it must restart to see the new floor.
        await restartWithFloor("'999.0.0'")
        response.writeHead(204).end()
      } else if (request.method === "GET" && request.url === "/ios-store-url" && platform === "ios" && raisedAt) {
        // The simulator has no App Store. SpringBoard records the URL before Safari follows any redirects.
        const start = raisedAt.toISOString().slice(0, 19).replace("T", " ") + "+0000"
        const logs = must("xcrun", ["simctl", "spawn", ports.simulator, "log", "show", "--start", start, "--style", "compact", "--predicate",
          'process == "SpringBoard" AND eventMessage BEGINSWITH "Handling OpenURL from Orbit:"'], { env: { ...process.env, ...PHONE_ENV } })
        const urls = Array.from(logs.matchAll(/Handling OpenURL from Orbit:\d+: (\S+)/g), ([, url]) => url)
        response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(urls))
      } else {
        response.writeHead(404).end()
      }
    } catch (error) {
      response.writeHead(500).end(String(error))
    }
  })
  await new Promise((ready, reject) => server.once("error", reject).listen(0, "127.0.0.1", ready))
  try {
    return await runFlow([
      "-e", `VERSION_GATE_FIXTURE=http://127.0.0.1:${server.address().port}`,
      "-e", `IOS_APP_STORE_ID=${IOS_APP_STORE_ID}`,
    ])
  } finally {
    await new Promise((closed) => server.close(closed))
    if (raisedAt) await restartWithFloor(original)
  }
}

/** The code that the Google page of a flow gives back. The local API has a filler Google client, so its exchange refuses this code. */
export const LOCAL_GOOGLE_CODE = "local-google-code"

/**
 * The callback that Google sends to the app for the sign-in page on top of the screen: the `state` of the authorize URL that Chrome opened,
 * with a code. `dumpsys` prints each activity intent in full, and the topmost task comes first. Null when no Google page is open.
 */
export function googleCallbackOf(activities) {
  const page = /https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?[^\s}]+/.exec(activities)
  if (!page) return null
  const authorize = new URL(page[0])
  const state = authorize.searchParams.get("state")
  const redirect = authorize.searchParams.get("redirect_uri")
  if (!state || !redirect) return null
  const callback = new URL(redirect)
  callback.search = new URLSearchParams({ state, code: LOCAL_GOOGLE_CODE, scope: "openid email profile" }).toString()
  return { state, url: callback.toString() }
}

// Maestro asks this loopback fixture to finish the Google page that Chrome shows: Google sends a person who chose an account to the
// redirect URI, and Android gives that app link to Orbit. The local client is a filler, so Google itself only shows an error page.
async function withGooglePage(target, platform, runFlow) {
  if (platform !== "android") return await runFlow(["-e", "GOOGLE_PAGE_FIXTURE="])
  const adb = (...args) => must(ADB, ["-s", `emulator-${target.ports.emulatorPort}`, ...args])
  const server = createServer((request, response) => {
    try {
      if (request.method !== "POST" || request.url !== "/finish") return response.writeHead(404).end()
      const callback = googleCallbackOf(adb("shell", "dumpsys", "activity", "activities"))
      if (!callback) return response.writeHead(409).end("No Google page is open")
      adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", `'${callback.url}'`, PHONE_APP)
      response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ state: callback.state }))
    } catch (error) {
      response.writeHead(500).end(String(error))
    }
  })
  await new Promise((ready, reject) => server.once("error", reject).listen(0, "127.0.0.1", ready))
  try {
    return await runFlow(["-e", `GOOGLE_PAGE_FIXTURE=http://127.0.0.1:${server.address().port}`])
  } finally {
    await new Promise((closed) => server.close(closed))
  }
}

/** The Metro manifest with the bundle of `deadPort`, so the development build loads a manifest and then finds no server for its bundle. */
const withDeadBundle = (manifest, metroPort, deadPort) => manifest.replace(new RegExp(`(//(?:127\\.0\\.0\\.1|localhost)):${metroPort}/`, "g"), `$1:${deadPort}/`)

// Maestro opens the development build on this loopback fixture, which serves the manifest of Metro with a bundle URL where nothing listens.
// The iPhone then shows the red screen "Could not connect to development server." of React Native, as when Metro stalls under load.
async function withDeadDevServer(target, platform, runFlow) {
  if (platform !== "ios") return await runFlow(["-e", "DEAD_SERVER_LINK="])
  const { ports } = target
  const closed = createServer()
  await new Promise((ready, reject) => closed.once("error", reject).listen(0, "127.0.0.1", ready))
  const deadPort = closed.address().port
  await new Promise((done) => closed.close(done))
  const server = createServer(async (request, response) => {
    try {
      const headers = Object.fromEntries(["accept", "expo-platform", "expo-dev-client-id"].filter((name) => request.headers[name]).map((name) => [name, request.headers[name]]))
      const manifest = await fetch(`http://127.0.0.1:${ports.metro}${request.url}`, { method: request.method, headers })
      const kept = [...manifest.headers].filter(([name]) => !["content-length", "content-encoding", "transfer-encoding", "connection"].includes(name))
      response.writeHead(manifest.status, Object.fromEntries(kept)).end(withDeadBundle(await manifest.text(), ports.metro, deadPort))
    } catch (error) {
      response.writeHead(500).end(String(error))
    }
  })
  await new Promise((ready, reject) => server.once("error", reject).listen(0, "127.0.0.1", ready))
  try {
    const link = `exp+orbit://expo-development-client/?url=${encodeURIComponent(`http://localhost:${server.address().port}`)}&disableOnboarding=1`
    return await runFlow(["-e", `DEAD_SERVER_LINK=${link}`])
  } finally {
    await new Promise((done) => server.close(done))
  }
}

/** Runs Maestro flows on one phone of the slot. Each flow starts on a fresh app. */
async function phoneFlow(target, platform, files) {
  let failed = 0
  for (const file of files) {
    const tablet = phoneFlowTags(file).includes("tablet")
    const phoneTarget = platform === "ios" && tablet ? { ...target, ports: { ...target.ports, simulator: `${target.ports.simulator} Tablet` } } : target
    if (platform === "ios" && tablet) await upIos(phoneTarget, true)
    const device = platform === "android" ? `emulator-${target.ports.emulatorPort}` : must("xcrun", ["simctl", "getenv", phoneTarget.ports.simulator, "SIMULATOR_UDID"], { env: { ...process.env, ...PHONE_ENV } })
    await freshAccounts(target, platform)
    const androidTablet = platform === "android" && tablet
    const overrides = androidTablet ? ["size", "density"].map((key) => {
      const output = must(ADB, ["-s", device, "shell", "wm", key])
      return output.match(/Override (?:size|density):\s*(\S+)/)?.[1] ?? "reset"
    }) : []
    let monthEnd = null
    try {
      if (androidTablet) {
        must(ADB, ["-s", device, "shell", "wm", "size", "800x1280"])
        must(ADB, ["-s", device, "shell", "wm", "density", "160"])
      }
      const flowStart = Date.now()
      openFresh[platform](phoneTarget)
      monthEnd = platform === "android" && readFileSync(file, "utf8").includes("parts/next-weekday.js") ? toMonthEnd(device) : null
      failed += await runPhoneFlow(phoneTarget, platform, device, file, { ...monthEnd, extra: [...(monthEnd?.extra ?? []), "-e", `FLOW_START=${flowStart}`] })
    } finally {
      monthEnd?.stop()
      if (androidTablet) for (const [index, key] of ["size", "density"].entries()) must(ADB, ["-s", device, "shell", "wm", key, overrides[index]])
    }
  }
  process.exitCode = failed ? 1 : 0
}

/**
 * A flow that picks the next weekday with `parts/next-weekday.js` meets the next month only on the last days of a month,
 * so on Android the phone moves to the last day of the next month, and the iPhone keeps the real day: each run covers both cases.
 * The phone moves when the flow typed its first text after sign-in, far from the save and from the calendar, because the API keeps
 * its own day: a phone that is ahead of the API at sign-in reads each 15 minute token as expired and refreshes it every 30 seconds.
 * `TODAY` gives the script that day, because the script runs with the clock of the computer.
 * The simulator has the clock of the Mac, which the other slots share.
 */
function toMonthEnd(device) {
  const [year, month] = phoneShell(device, "date", "+%Y-%m").split("-").map(Number)
  const end = new Date(year, month + 1, 0)
  let moved = false
  return {
    extra: ["-e", `TODAY=${end.getFullYear()}-${two(end.getMonth() + 1)}-${two(end.getDate())}`],
    onOutput(text) {
      if (moved || !/Run parts\/sign-in\.yaml\.\.\. COMPLETED[\s\S]*\nInput text .*COMPLETED/.test(text)) return
      moved = true
      phoneShell(device, "settings", "put", "global", "auto_time", "0")
      phoneShell(device, "su", "0", "date", `${two(end.getMonth() + 1)}${two(end.getDate())}1200${end.getFullYear()}.00`)
    },
    stop() {
      if (moved) backToHostClock(device)
    },
  }
}

const phoneShell = (device, ...args) => must(ADB, ["-s", device, "shell", ...args])
const two = (value) => String(value).padStart(2, "0")

function backToHostClock(device) {
  const now = new Date()
  phoneShell(device, "su", "0", "date", `${two(now.getMonth() + 1)}${two(now.getDate())}${two(now.getHours())}${two(now.getMinutes())}${now.getFullYear()}.${two(now.getSeconds())}`)
  phoneShell(device, "settings", "put", "global", "auto_time", "1")
}

/** The days that a `clock-ahead` flow puts the Android clock ahead of the API, and the seconds that the API then takes for each refresh. */
export const CLOCK_AHEAD_DAYS = 3
export const SLOW_REFRESH_MS = 25_000

/**
 * A phone whose clock runs days ahead of the API, with an API under load that answers a refresh after the 10 second wait of the app.
 * The phone reaches the API through this loopback proxy, which holds each refresh and passes every other request on at once.
 * The simulator has the clock of the Mac, which the other slots share, so the iPhone keeps the real day.
 */
async function withClockAhead(target, platform, device, runFlow) {
  if (platform !== "android") return await runFlow()
  const { ports } = target
  const server = createServer((request, response) => {
    const forward = () => {
      const upstream = httpRequest({ host: "127.0.0.1", port: ports.api, path: request.url, method: request.method, headers: request.headers }, (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers)
        answer.pipe(response)
      })
      upstream.once("error", (error) => response.headersSent ? response.destroy() : response.writeHead(502).end(String(error)))
      request.pipe(upstream)
    }
    if (request.method === "POST" && request.url?.startsWith("/api/auth/refresh")) setTimeout(forward, SLOW_REFRESH_MS)
    else forward()
  })
  await new Promise((ready, reject) => server.once("error", reject).listen(0, "127.0.0.1", ready))
  const ahead = new Date(Date.now() + CLOCK_AHEAD_DAYS * 86_400_000)
  try {
    must(ADB, ["-s", device, "reverse", `tcp:${ports.api}`, `tcp:${server.address().port}`])
    phoneShell(device, "settings", "put", "global", "auto_time", "0")
    phoneShell(device, "su", "0", "date", `${two(ahead.getMonth() + 1)}${two(ahead.getDate())}${two(ahead.getHours())}${two(ahead.getMinutes())}${ahead.getFullYear()}.${two(ahead.getSeconds())}`)
    return await runFlow()
  } finally {
    backToHostClock(device)
    run(ADB, ["-s", device, "reverse", `tcp:${ports.api}`, `tcp:${ports.api}`])
    server.closeAllConnections()
    await new Promise((closed) => server.close(closed))
  }
}

/** Runs one Maestro flow and gives 1 when it fails. */
async function runPhoneFlow(target, platform, device, file, { extra = [], onOutput = () => {} }) {
  const { ports, state } = target
  const output = join(state, "flows", platform, basename(file, ".yaml"))
  rmSync(output, { recursive: true, force: true })
  const runOnce = (fixture) => new Promise((resolve, reject) => {
    const child = spawn("maestro", ["--device", device, "test", "-e", `EMAIL=${TEST_ACCOUNTS[platform].email}`, "-e", `PRO_EMAIL=${TEST_ACCOUNTS[platform].proEmail}`, "-e", `CODE=${TEST_CODE}`, "-e", `API=http://localhost:${ports.api}`, "-e", `SENTRY=http://localhost:${ports.sentry}`, ...extra, ...fixture, "--test-output-dir", output, file], {
      env: {
        ...process.env,
        ...PHONE_ENV,
        MAESTRO_CLI_NO_ANALYTICS: "1",
        // On a busy host Android can take longer than Maestro's 15 s to start instrumentation.
        ...(platform === "android" ? { MAESTRO_DRIVER_STARTUP_TIMEOUT: process.env.MAESTRO_DRIVER_STARTUP_TIMEOUT ?? "240000" } : {}),
      },
    })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (chunk) => {
      stdout += chunk
      onOutput(stdout)
    })
    child.stderr.on("data", (chunk) => { stderr += chunk })
    child.once("error", reject)
    child.once("close", (status) => resolve({ status, stdout, stderr }))
  })
  const runFlow = async (fixture = []) => {
    const result = await runOnce(fixture)
    // A busy emulator can disappear from adb briefly before Maestro starts the flow.
    const disconnected = `Device with id ${device} is not connected`
    if (platform !== "android" || result.status === 0 || ![result.stdout, result.stderr].some((output) => output.trim() === disconnected)) return result
    await until("The Android device to reconnect", () => run(ADB, ["-s", device, "get-state"]).stdout?.trim() === "device", 120)
    return runOnce(fixture)
  }
  const tags = phoneFlowTags(file)
  const result = tags.includes("minimum-version")
    ? await withMinimumVersion(target, platform, runFlow)
    : tags.includes("google-page")
      ? await withGooglePage(target, platform, runFlow)
      : tags.includes("dead-dev-server")
        ? await withDeadDevServer(target, platform, runFlow)
        : tags.includes("clock-ahead")
          ? await withClockAhead(target, platform, device, runFlow)
          : await runFlow()
  if (result.status === 0) dropDeviceLogs(output)
  const steps = result.stdout.split("\n").filter((line) => /COMPLETED|FAILED|rror/.test(line))
  console.log(`${result.status === 0 ? "pass" : "FAIL"} ${platform} ${file}\n${result.status === 0 ? "" : `${steps.slice(-8).join("\n")}\n${result.stderr.slice(-800)}\nPictures: ${output}`}`)
  return result.status === 0 ? 0 : 1
}

const FACTORY_AVD = /^Orbit_Factory_\d+$/
const FACTORY_SIMULATOR = /^Orbit Factory \d+( Tablet)?$/

/** Deletes the Android phone of a place. Its disk only grows, to 22 GB after some tickets, and a clean one starts at 2 GB. */
export function removeAvd(name, folder = join(homedir(), ".android", "avd")) {
  if (!FACTORY_AVD.test(name)) throw new Error(`${name} is not a phone of the factory`)
  for (const file of [`${name}.avd`, `${name}.ini`]) rmSync(join(folder, file), { recursive: true, force: true })
}

/** The simulators of one place in the answer of `simctl list devices -j`: the iPhone and the tablet, never a device of a person. */
export const simulatorsOf = (listed, name) =>
  Object.values(listed.devices).flat().filter((device) => FACTORY_SIMULATOR.test(device.name) && (device.name === name || device.name === `${name} Tablet`))

/** Stops the phones of the place and deletes them. The next `up` makes clean ones, so no phone keeps the data of an old ticket. */
async function downPhones(target) {
  const { ports } = target
  const env = { ...process.env, ...PHONE_ENV }
  run(ADB, ["-s", `emulator-${ports.emulatorPort}`, "emu", "kill"])
  const alive = () => run("pgrep", ["-f", `avd ${ports.avd}( |$)`]).status === 0
  for (const end = Date.now() + 60_000; alive() && Date.now() < end; ) await new Promise((done) => setTimeout(done, 500))
  // An emulator that still runs writes to its disk, so its files stay for the next `down`.
  if (!alive()) removeAvd(ports.avd)
  const listed = run("xcrun", ["simctl", "list", "devices", "-j"], { env })
  for (const { udid } of listed.status === 0 ? simulatorsOf(JSON.parse(listed.stdout), ports.simulator) : []) {
    run("xcrun", ["simctl", "shutdown", udid], { env })
    run("xcrun", ["simctl", "delete", udid], { env })
  }
}

/** Deletes the device log of a flow that passed. One log of the simulator has about 50 MB, and only a failure needs it. */
export function dropDeviceLogs(output) {
  for (const entry of existsSync(output) ? readdirSync(output, { recursive: true }) : []) {
    if (basename(entry) === "device-simulator.log") rmSync(join(output, entry), { force: true })
  }
}

/** A flow path counts from the current folder or from the root of the UI checkout. */
const flowFiles = ({ ui }, files) =>
  files.map((file) => {
    const found = [resolve(file), join(ui, file)].find(existsSync)
    if (!found) throw new Error(`There is no flow ${file}`)
    return found
  })

async function main([command, ...parts]) {
  const target = context()
  if (command === "up") {
    const started = Date.now()
    // A part that fails first still lets the other part finish, so no `up` leaves the API half built.
    const failed = (await Promise.allSettled([upApi(target), upSentry(target)])).find(({ status }) => status === "rejected")
    if (failed) throw failed.reason
    const [, android, ios] = await Promise.all([
      parts.length === 0 || parts.includes("web") ? upWeb(target) : null,
      parts.includes("android") ? upAndroid(target) : null,
      parts.includes("ios") ? upIos(target) : null,
    ])
    const { ports, state } = target
    console.log(
      JSON.stringify(
        {
          api: `http://localhost:${ports.api}`,
          web: `http://localhost:${ports.web}`,
          accounts: ["web0", ...(android ? ["android"] : []), ...(ios ? ["ios"] : [])].flatMap((name) => Object.values(TEST_ACCOUNTS[name])),
          code: TEST_CODE,
          ...(android ? { android: android.serial } : {}),
          ...(ios ? { ios: ios.udid } : {}),
          logs: state,
          seconds: Math.round((Date.now() - started) / 1000),
        },
        null,
        1,
      ),
    )
  } else if (command === "flow" && parts[0] === "web") {
    webFlow(target, flowFiles(target, parts.slice(1)))
  } else if (command === "flow" && ["android", "ios"].includes(parts[0]) && parts.length > 1) {
    await phoneFlow(target, parts[0], flowFiles(target, parts.slice(1)))
  } else if (command === "stop" && parts.length > 0) {
    for (const name of parts) stop(target, name)
  } else if (command === "build") {
    console.log(buildWeb(target))
  } else if (command === "down") {
    await downPhones(target)
    for (const name of ["web", "metro", "api", "model", "sentry", "emulator"]) stop(target, name)
    psql(`DROP DATABASE IF EXISTS ${target.ports.database} WITH (FORCE)`)
  } else {
    throw new Error("usage: app.mjs up [web] [android] [ios] | build | flow web [file...] | flow <android|ios> <file>... | stop <api|web|metro>... | down")
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}
