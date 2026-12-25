/**
 * Once each day the factory reads the failed AI turns of production and keeps each one as a conversation of the evaluation
 * (orbit-habits/orbit-tickets#3023, #3070). The records hold real words and habits, and this repository is public, so they stay
 * in the state folder of this computer: `evals/ai/failed-turns.mjs` writes them, and each evaluation run asks them again.
 *
 * The admin access is a refresh token of an admin account of production. The factory keeps the newest one in
 * `state/admin-session.json`, because each refresh replaces it. The first one, or one that the owner gives after the saved
 * one stopped working, comes from the AWS parameter `ADMIN_REFRESH`, which the factory reads with its own login as it reads
 * the key of the evaluation. No token is in the repository or in a log. A failure writes one line to `factory.log` and stops no other work.
 */
import { spawnSync } from "node:child_process"
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { FILE, takeFailedTurns } from "../evals/ai/failed-turns.mjs"
import { ROOT, readJson, say } from "./shared.mjs"

export const ADMIN_REFRESH = "/orbit/production/factory/AdminRefreshToken"
export const PRODUCTION_API = "https://api.useorbit.org"
const DAY = 86_400_000

const stateOf = (root) => join(root, "state", "failed-turn-cases.json")
const sessionOf = (root) => join(root, "state", "admin-session.json")

/** True when a day passed since the last run began. A run that failed waits for the next day too, so a missing access writes one line a day. */
export const casesDue = (now, last) => now - (last?.at ?? 0) >= DAY

/** The value of the AWS parameter, or null when there is none or no AWS login. */
const awsParameter = (name) =>
  spawnSync("aws", ["ssm", "get-parameter", "--with-decryption", "--name", name, "--query", "Parameter.Value", "--output", "text"], { encoding: "utf8" }).stdout?.trim() || null

/**
 * An access token of the admin. The saved refresh token goes first. The parameter is read only when no saved token works,
 * because a refresh token that was already used ends its whole session.
 */
async function adminToken({ origin, root, readParameter }) {
  const file = sessionOf(root)
  const saved = readJson(file)?.refreshToken ?? null
  if (saved) {
    const token = await refresh(origin, saved, file)
    if (token) return token
    rmSync(file, { force: true })
  }
  const given = readParameter(ADMIN_REFRESH)
  if (given && given !== saved) {
    const token = await refresh(origin, given, file)
    if (token) return token
  }
  throw new Error(`no admin access: give the refresh token of an admin of ${origin} in the AWS parameter ${ADMIN_REFRESH}`)
}

/** The access token of one refresh, with the new refresh token saved before anything else. Null when the API refuses the token. */
async function refresh(origin, refreshToken, file) {
  const answer = await fetch(`${origin}/api/auth/refresh`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ refreshToken }),
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  }).catch((error) => { throw new Error(`the admin session refresh did not reach the API: ${error.cause?.message ?? error.message}`) })
  if (answer.status === 400 || answer.status === 401) return null
  if (!answer.ok) throw new Error(`the admin session refresh answered HTTP ${answer.status}`)
  const session = await answer.json()
  save(file, session.refreshToken)
  return session.token
}

function save(file, refreshToken) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ refreshToken }), { mode: 0o600 })
  chmodSync(file, 0o600)
}

/** One run. Returns the line that the log shows: each failure becomes that one line, so the factory goes on with its other work. */
export async function collectCases({ origin = PRODUCTION_API, root = ROOT, readParameter = awsParameter, file = FILE } = {}) {
  try {
    const token = await adminToken({ origin, root, readParameter })
    return `failed turn cases: ${await takeFailedTurns({ api: origin, token, file })} new.`
  } catch (error) {
    return `failed turn cases stopped: ${error.message.split("\n")[0].slice(0, 300)}`
  }
}

/**
 * The daily step of the factory: it runs when a day passed since the last run, and writes its one line to `factory.log`.
 * It never throws, so the loop of the factory goes on.
 */
export async function dailyCases({ now = Date.now(), root = ROOT, tell = say, ...options } = {}) {
  try {
    if (!casesDue(now, readJson(stateOf(root)))) return null
    mkdirSync(dirname(stateOf(root)), { recursive: true })
    writeFileSync(stateOf(root), JSON.stringify({ at: now }))
    const line = await collectCases({ root, ...options })
    tell(line)
    return line
  } catch (error) {
    const line = `failed turn cases stopped: ${error.message.split("\n")[0].slice(0, 300)}`
    tell(line)
    return line
  }
}
