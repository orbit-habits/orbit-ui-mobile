/**
 * Signs in as the staging smoke account through AWS SSM and the bot-bypass header, then runs the suggest-setup probe
 * from origin/main of the api repository with ORBIT_TOKEN in the child environment. Prints no token, code or bypass secret.
 */

import { existsSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { runBounded } from "./bounded-process.mjs"
import { readDriveConfig } from "./config.mjs"
import { redactSecrets } from "./github-auth.mjs"
import { SERVICES } from "./release-train.mjs"

export const SSM_REGION = "us-east-2"
export const BYPASS_PARAMETER = "/orbit/staging/api/BotProtection__SmokeBypassSecret"
export const EMAIL_PARAMETER = "/orbit/staging/api/SMOKE_TEST_EMAIL"
export const ACCOUNTS_PARAMETER = "/orbit/staging/api/TEST_ACCOUNTS"
export const SSM_PARAMETERS = Object.freeze([BYPASS_PARAMETER, EMAIL_PARAMETER, ACCOUNTS_PARAMETER])

const JWT_TOKEN = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g
const PROBE_FILES = Object.freeze(["measure.mjs", "titles.json"])

const rememberSecret = (secrets, value) => {
  if (typeof value !== "string") return
  for (const candidate of [value, value.trim()]) {
    if (candidate !== "") secrets.push(candidate, encodeURIComponent(candidate))
  }
}

export const scrubSecrets = (value, secrets = []) => redactSecrets(value, secrets).replaceAll(JWT_TOKEN, "<redacted>")

/** Reads the 6-digit code of `email` from comma-separated `email:code[:pro]` entries, matching `TestAccounts.cs` in orbit-api. */
export const smokeAccountCode = (email, testAccounts) => {
  const wanted = String(email ?? "").trim().toLowerCase()
  if (wanted === "") return null
  for (const raw of String(testAccounts ?? "").split(",")) {
    const parts = raw.split(":")
    if (parts.length >= 2 && parts[0].trim().toLowerCase() === wanted && /^\d{6}$/.test(parts[1].trim())) return parts[1].trim()
  }
  return null
}

const readSmokeCredentials = async ({ run, awsBin, environment, secrets }) => {
  const result = await run(awsBin, ["ssm", "get-parameters", "--region", SSM_REGION, "--with-decryption", "--output", "json", "--names", ...SSM_PARAMETERS], { env: environment, timeoutMs: 30_000 })
  if (result.timedOut) throw new Error("staging smoke SSM read timed out")
  if (result.error) throw new Error(`staging smoke SSM read could not start (${result.error.code ?? "spawn-error"})`)
  if (result.status !== 0) throw new Error(`staging smoke SSM read failed (exit ${result.status})`)
  let parsed
  try { parsed = JSON.parse(result.stdout) } catch { throw new Error("staging smoke SSM read returned invalid JSON") }
  if (!Array.isArray(parsed?.Parameters)) throw new Error("staging smoke SSM answer has no Parameters list")
  const values = new Map(parsed.Parameters.filter((p) => typeof p?.Name === "string" && typeof p?.Value === "string").map((p) => [p.Name, p.Value]))
  const accountsRaw = values.get(ACCOUNTS_PARAMETER) ?? ""
  rememberSecret(secrets, values.get(BYPASS_PARAMETER))
  rememberSecret(secrets, accountsRaw)
  for (const raw of accountsRaw.split(",")) {
    if (raw.trim().includes(":")) rememberSecret(secrets, raw.trim())
    const codePart = (raw.split(":")[1] ?? "").trim()
    if (codePart.length >= 6) rememberSecret(secrets, codePart)
  }
  const missing = SSM_PARAMETERS.filter((name) => (values.get(name) ?? "").trim() === "")
  if (missing.length > 0) throw new Error(`missing SSM parameter: ${missing.join(", ")}`)
  const email = values.get(EMAIL_PARAMETER).trim()
  const code = smokeAccountCode(email, accountsRaw)
  if (code === null) throw new Error("SMOKE_TEST_EMAIL has no 6-digit code in TEST_ACCOUNTS")
  rememberSecret(secrets, code)
  return { email, code, smokeBypass: values.get(BYPASS_PARAMETER).trim() }
}

const postAuth = async (fetcher, origin, path, headers, body) => {
  let response
  let text
  try {
    response = await fetcher(new URL(path, origin), { method: "POST", headers, redirect: "error", signal: AbortSignal.timeout(90_000), body: JSON.stringify(body) })
    text = await response.text()
  } catch {
    throw new Error(`POST ${path} transport failed`)
  }
  if (!response.ok) throw new Error(`POST ${path} returned HTTP ${response.status}`)
  return text
}

/** Exchanges the SSM smoke credentials for a fresh staging session token through `send-code` and `verify-code`. */
export const signInStagingSmoke = async ({ run = runBounded, fetcher = fetch, awsBin = "aws", origin = SERVICES.api.origins.staging, environment = process.env, secrets = [] } = {}) => {
  const { email, code, smokeBypass } = await readSmokeCredentials({ run, awsBin, environment, secrets })
  const headers = { "Content-Type": "application/json", "X-Orbit-Smoke-Bypass": smokeBypass }
  await postAuth(fetcher, origin, "/api/auth/send-code", headers, { email, language: "en" })
  const verifyText = await postAuth(fetcher, origin, "/api/auth/verify-code", headers, { email, code, language: "en" })
  let session
  try { session = JSON.parse(verifyText) } catch { throw new Error("POST /api/auth/verify-code returned invalid JSON") }
  rememberSecret(secrets, session?.token)
  rememberSecret(secrets, session?.refreshToken)
  if (typeof session?.token !== "string" || session.token.trim() === "") throw new Error("POST /api/auth/verify-code returned no token")
  return { token: session.token.trim() }
}

const stageProbeFromApi = async ({ cwd, gitBin, environment, run }) => {
  const apiRepo = readDriveConfig({ directory: cwd }).repos.api
  const fetched = await run(gitBin, ["-C", apiRepo, "fetch", "origin", "main"], { env: environment, timeoutMs: 60_000 })
  if (fetched.timedOut || fetched.error || fetched.status !== 0) throw new Error("git fetch origin main failed in the api repository")
  const directory = mkdtempSync(join(tmpdir(), "orbit-smoke-probe-"))
  try {
    for (const file of PROBE_FILES) {
      const shown = await run(gitBin, ["-C", apiRepo, "show", `origin/main:bench/SuggestSetupProbe/${file}`], { env: environment, timeoutMs: 60_000 })
      if (shown.timedOut || shown.error || shown.status !== 0) throw new Error(`origin/main in the api repository has no bench/SuggestSetupProbe/${file}`)
      writeFileSync(join(directory, file), shown.stdout)
    }
    return { directory, entry: join(directory, "measure.mjs") }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true })
    throw error
  }
}

export const runStagingSmokeProbe = async (args = [], { cwd = process.cwd(), environment = process.env, awsBin = "aws", gitBin = "git", nodeBin = process.execPath, origin = SERVICES.api.origins.staging, probePath = null, run = runBounded, fetcher = fetch, writeStdout = (t) => process.stdout.write(t), writeStderr = (t) => process.stderr.write(t) } = {}) => {
  const secrets = []
  let staged = null
  try {
    const { token } = await signInStagingSmoke({ run, fetcher, awsBin, origin, environment, secrets })
    if (probePath !== null && !existsSync(probePath)) throw new Error(`suggest-setup probe not found at ${probePath}`)
    if (probePath === null) staged = await stageProbeFromApi({ cwd, gitBin, environment, run })
    const probeResult = await run(nodeBin, [probePath ?? staged.entry, ...args], { cwd, env: { ...environment, ORBIT_TOKEN: token }, timeoutMs: 15 * 60_000 })
    if (probeResult.timedOut) throw new Error("suggest-setup probe timed out")
    if (probeResult.error) throw new Error(`suggest-setup probe could not start (${probeResult.error.code ?? "spawn-error"})`)
    if (probeResult.stdout) writeStdout(scrubSecrets(probeResult.stdout, secrets))
    if (probeResult.stderr) writeStderr(scrubSecrets(probeResult.stderr, secrets))
    return { status: probeResult.status ?? 1 }
  } catch (error) {
    writeStderr(`Blocked: ${scrubSecrets(error.message, secrets)}\n`)
    return { status: 1 }
  } finally {
    if (staged !== null) rmSync(staged.directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  process.exitCode = (await runStagingSmokeProbe(process.argv.slice(2))).status
}
