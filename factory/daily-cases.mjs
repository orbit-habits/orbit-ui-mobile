/**
 * Once each day the factory reads the failed AI turns of production and opens their cases of
 * `evals/astra/core/human-phrasings.yaml` as a pull request (orbit-habits/orbit-tickets#3023, #2878). The tool
 * `evals/astra/failed-turns.mjs` writes the cases. This step gives it an admin session, a fresh checkout of `main` and the pull request.
 *
 * The admin access is a refresh token of an admin account of production. The factory keeps the newest one in
 * `state/admin-session.json`, because each refresh replaces it. The first one, or one that the owner gives after the saved
 * one stopped working, comes from the AWS parameter `ADMIN_REFRESH`, which the factory reads with its own login as it reads
 * the key of the evaluation. No token is in the repository or in a log.
 *
 * Each run starts from `main`, so the branch holds every record after the last taken one, and the open pull request gets
 * the newer records of each day. The cases hold the grade `held` and are must-pass, so a person merges the pull request after
 * reading the turns. A failure writes one line to `factory.log` and stops no other work.
 */
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { REPOSITORIES, ROOT, exec, fetchMain, gh as githubCli, git, readJson, say } from "./shared.mjs"

export const ADMIN_REFRESH = "/orbit/production/factory/AdminRefreshToken"
export const PRODUCTION_API = "https://api.useorbit.org"
export const BRANCH = "chore/failed-turn-cases"
export const CASES_FILE = "evals/astra/core/human-phrasings.yaml"
const TOOL = "evals/astra/failed-turns.mjs"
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

/** A clean checkout of `origin/main` of the source, ready for the tool. A run that stopped leaves its checkout, so it goes first. */
async function checkoutOf({ source, root, prepare }) {
  const folder = join(root, "runs", "failed-turn-cases", "ui")
  await dropCheckout(source, folder)
  await fetchMain(source)
  await git(source, "worktree", "add", "-q", "--detach", folder, "origin/main")
  await prepare(folder)
  return folder
}

async function dropCheckout(source, folder) {
  if (existsSync(join(folder, ".git"))) await git(source, "worktree", "remove", "--force", folder)
  rmSync(dirname(folder), { recursive: true, force: true })
  await git(source, "worktree", "prune")
}

/** The text of the cases file on the branch of the open pull request, or null. */
async function branchText(folder) {
  try {
    await git(folder, "fetch", "-q", "origin", `refs/heads/${BRANCH}`)
    return await git(folder, "show", `FETCH_HEAD:${CASES_FILE}`)
  } catch {
    return null
  }
}

/**
 * One run: the admin session, the tool on a clean `main`, and the pull request when the file changed. Returns the line that
 * the log shows. Each failure becomes that one line, so the factory goes on with its other work.
 */
export async function collectCases({
  origin = PRODUCTION_API,
  source,
  root = ROOT,
  readParameter = awsParameter,
  prepare = async () => {},
  gh = githubCli,
} = {}) {
  let folder = null
  try {
    const token = await adminToken({ origin, root, readParameter })
    folder = await checkoutOf({ source, root, prepare })
    const before = readFileSync(join(folder, CASES_FILE), "utf8")
    const { stdout } = await exec("node", [TOOL], {
      cwd: folder,
      encoding: "utf8",
      env: { ...process.env, ORBIT_ADMIN_TOKEN: token, ORBIT_EVAL_BASE_URL: origin, ORBIT_FAILED_TURNS_FILE: join(folder, CASES_FILE) },
    }).catch((error) => { throw new Error(`failed-turns.mjs stopped: ${(error.stderr ?? "").match(/^\w*Error: .*$/m)?.[0] ?? (error.stderr?.trim() || error.message)}`) })
    const after = readFileSync(join(folder, CASES_FILE), "utf8")
    const counted = stdout.trim()
    if (after === before) return `failed turn cases: ${counted} No pull request.`
    const open = JSON.parse((await gh(["pr", "list", "-R", REPOSITORIES.ui, "--head", BRANCH, "--state", "open", "--json", "url"])) || "[]")
    if (open?.[0] && (await branchText(folder)) === after.trimEnd()) return `failed turn cases: ${counted} ${open[0].url} already holds them.`
    await git(folder, "add", CASES_FILE)
    await git(folder, "commit", "-q", "--no-verify", "-m", "test(evals): add the failed AI turns of production to the human-phrasing set")
    await git(folder, "push", "-q", "--force", "origin", `HEAD:refs/heads/${BRANCH}`)
    if (open?.[0]) return `failed turn cases: ${counted} ${open[0].url} has them now.`
    const url = await gh(["pr", "create", "-R", REPOSITORIES.ui, "--head", BRANCH, "--base", "main",
      "--title", "Add the failed AI turns of production to the human-phrasing set", "--body", pullBody(counted)])
    return `failed turn cases: ${counted} Opened ${url}.`
  } catch (error) {
    return `failed turn cases stopped: ${error.message.split("\n")[0].slice(0, 300)}`
  } finally {
    if (folder) await dropCheckout(source, folder).catch(() => {
      // The run already has its one line. checkoutOf removes a checkout that stayed before the next run makes its own.
    })
  }
}

const pullBody = (counted) => [
  `The factory read the failed AI turns that production recorded for the named accounts: ${counted}`,
  "",
  "Each new situation holds the message of one failed turn as its only phrasing, the habits that the account held, and the grade `held`. The cases are must-pass, so read each turn before the merge, and tighten a grade to the exact change list or question where the turn shows it.",
  "",
  "Tracks orbit-habits/orbit-tickets#2878",
].join("\n")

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
