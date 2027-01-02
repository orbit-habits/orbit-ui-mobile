#!/usr/bin/env node
/**
 * The Orbit factory. One agent owns one ticket from start to merge.
 *
 *   node factory/run.mjs                     deliver open tickets until stopped
 *   node factory/run.mjs --only <n>,<n>      deliver these tickets, then stop
 *   node factory/run.mjs --status            show what runs now and the last lines of the log
 *
 * One ticket: checkouts, agent, proof, review (when risky), push, pull request with auto-merge, done. GitHub merges a green pull request.
 * A technical failure keeps the checkout for a later attempt. The queue can then use the test devices for another job.
 */
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, globSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, statfsSync, writeFileSync } from "node:fs"
import { availableParallelism, homedir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { STALL_MINUTES, agentLog, home, isLate, isLost, isStalled, readCodexWeek, runAgent, stopAgents, stopTree } from "./agent.mjs"
import { dailyCases } from "./daily-cases.mjs"
import { dailySweep } from "./daily-sweep.mjs"
import { EVALUATION_KEY } from "./evaluate.mjs"
import { DRAFT_LABEL, hourlyIntake, modelOf } from "./intake.mjs"
import { SERVICES, inWindow, nightOf, release } from "./release.mjs"
import { HERE, REPOSITORIES, ROOT, TEST_PATH, TICKETS, brasilia, config, exec, fetchMain, fileBug, gh, ghJson, git, hasPass, online, readJson, say, sh, sleep } from "./shared.mjs"

const SOURCES = { ui: "orbit-ui-mobile", api: "orbit-api", landing: "orbit-landing-page" }
const WAITS = "needs:owner"
const AGENT_MINUTES = 240
/**
 * The whole-app pass runs every flow on three devices and then uses each screen by hand, which takes longer than one agent run.
 * A run that its time stops goes on in the same session, so the pass keeps what it saw, and an agent that never ends still frees its place the same day.
 */
const VERSION_ROUNDS = 3
/** CI is the only check, so a red CI gets as many fixes as the local check had. */
const CHECK_FIXES = 2
const REBASES = 3
/** A ticket that stopped on an error of the factory itself starts again after this time. */
const PAUSE = 5 * 60_000
const STATE = join(ROOT, "state", "running.json")
const VERSION = join(ROOT, "state", "version.json")
/** When staging last got a version that an agent used from start to end. */
const STAGED = join(ROOT, "state", "staged.json")
/** The night of the last try of the production release, and when a release last went to its end. */
const PRODUCTION = join(ROOT, "state", "production.json")
const WEEKS = join(ROOT, "state", "weeks.json")
/** When a ticket that failed two times starts again, by number. */
const FAILED = join(ROOT, "state", "failed.json")
const DAY = 86_400_000
/** agy calls a window empty below half a percent of room, so a week used this far has no room left. */
const FULL_WEEK = 0.995

// ---------------------------------------------------------------- decisions

const labels = (ticket) => ticket.labels.map((label) => label.name)
/** The label that routes a filed ticket to its repository: `ui`, `api` or `landing`, as an agent names it. */
const repoLabel = (name) => (SOURCES[name] ? [`repo:${name}`] : [])
/** A find waits its turn. Only one that stops a person goes before the launch, so the finds of the launch tickets do not make the launch list grow. */
export const findLabels = ({ repo, blocks }) => [...repoLabel(repo), ...(blocks === true ? ["priority:first"] : [])]

/** The finds of a result. A worker sometimes writes a find as one sentence, and that sentence is then the title and the body. A find with no words goes away. */
export const findsOf = ({ found } = {}) =>
  (Array.isArray(found) ? found : [])
    .map((find) => (typeof find === "string" ? { body: find } : { ...find }))
    .map((find) => ({ ...find, title: String(find.title || find.body || "").trim().split("\n")[0].slice(0, 200), body: String(find.body || find.title || "") }))
    .filter(({ title }) => title !== "")

/**
 * The tickets that a run may take now, the most urgent first. A ticket that an urgent ticket waits for is as urgent.
 * Work that already began goes to its end before anything new, also when a blocker came later.
 */
export function queueOf(tickets, busy = new Set(), begun = () => false) {
  const open = new Set(tickets.map((ticket) => ticket.number))
  const urgent = new Set()
  const hurry = (ticket) => {
    if (urgent.has(ticket.number)) return
    urgent.add(ticket.number)
    tickets.filter(({ number }) => blockersOf(ticket).includes(number)).forEach(hurry)
  }
  tickets.filter((ticket) => labels(ticket).includes("priority:first")).forEach(hurry)
  const rank = (ticket) => (urgent.has(ticket.number) ? 0 : labels(ticket).includes("Bug") ? 1 : 2)
  return tickets
    .filter((ticket) => !busy.has(ticket.number))
    .filter((ticket) => !labels(ticket).some((name) => name === WAITS || name === "owner-work" || name === "progress-log" || name === DRAFT_LABEL))
    .filter((ticket) => begun(ticket.number) || !blockersOf(ticket).some((number) => open.has(number)))
    .sort((a, b) => begun(b.number) - begun(a.number) || rank(a) - rank(b) || a.number - b.number)
}

/** The tickets that must close first: the links of GitHub, and the `Blocked by #<n>` lines of the text. */
export const blockersOf = ({ body, blockedBy }) => [
  ...(blockedBy?.nodes ?? []).map(({ number }) => number),
  ...[...(body ?? "").matchAll(/^(?:Blocked by|Depends on)\b.*$/gim)].flatMap(([line]) => [...line.matchAll(/#(\d+)/g)].map(([, number]) => Number(number))),
]

/** Where a person sees the version of each phone app. */
const STORES = {
  "android-release": { page: "https://play.google.com/store/apps/details?id=org.useorbit.app&hl=en", version: /\[\[\["(\d+\.\d+\.\d+)"\]\]/ },
  "ios-release": { page: "https://itunes.apple.com/lookup?id=6831372835&country=br", version: /"version":"(\d+\.\d+\.\d+)"/ },
}
/** The task of a `deploy-first:<environment>/min-version` need: the API refuses every phone app without the merge. */
const FLOOR = "min-version"
const WAIT = /\b(wait\w*|until|after|once|before)\b/i
const RELEASE = /\b(releas\w*|deploy\w*|in production|in the hands)\b/i
/** A wait for the phone app of a `repo:ui` blocker also waits for both stores. */
const PHONE = /\b(stores?|App Store|Google Play|build|phones?|iPhone|Android|app version)\b/i
const FLOOR_TEXT = /MinSupportedVersion|\b(version floor|minimum (supported )?version|floor)\b/i
/** A line that tells to raise the floor gives the work of the ticket, not a wait for it: `After #1, raise MinSupportedVersion`. */
const RAISE = /(^|[,.;:]\s*|\b(then|and|to)\s+)(raise|bump|lift|set)\b/i

const newer = (a, b) => {
  const [x, y] = [a, b].map((version) => version.split(".").map(Number))
  for (let index = 0; index < 3; index += 1) if ((x[index] ?? 0) !== (y[index] ?? 0)) return (x[index] ?? 0) > (y[index] ?? 0)
  return false
}

/** The floor of the API at `origin`: the version that it names when it refuses an app that is too old. */
export async function floorOf(origin, get = fetch) {
  const answer = await get(origin, { headers: { "X-App-Version": "0.0.0" }, signal: AbortSignal.timeout(30_000) })
  if (answer.status === 426) return (await answer.json()).minVersion
  if (answer.ok) return "0.0.0"
  throw new Error(`${origin} answered ${answer.status}`)
}

const RELEASED = {
  async store(task) {
    const { page, version } = STORES[task]
    // Apple keeps an old answer for the same address, so each read asks for a new one.
    return version.exec(await (await fetch(`${page}&t=${Date.now()}`, { signal: AbortSignal.timeout(20_000) })).text())?.[1] ?? null
  },
  /** The time of the commit that people have: of one phone version, or of the newest good release of a service. */
  async commitTime(repository, environment, task, version) {
    const records = await ghJson(["api", `repos/${repository}/deployments?environment=${environment}&task=${task}&per_page=50`])
    for (const { id, sha, payload } of records) {
      if (STORES[task] ? payload.app_version !== version : (await ghJson(["api", `repos/${repository}/deployments/${id}/statuses?per_page=1`]))[0]?.state !== "success") continue
      return Date.parse((await ghJson(["api", `repos/${repository}/commits/${sha}`])).commit.committer.date)
    }
    return null
  },
  /** The oldest phone version whose commit is from `since` or later, or null when no release has one yet. */
  async firstVersion(repository, environment, task, since) {
    let first = null
    for (const { sha, payload } of await ghJson(["api", `repos/${repository}/deployments?environment=${environment}&task=${task}&per_page=50`])) {
      if (Date.parse((await ghJson(["api", `repos/${repository}/commits/${sha}`])).commit.committer.date) < since) break
      first = payload.app_version ?? first
    }
    return first
  },
  floor: (environment) => floorOf(SERVICES.find(({ name }) => name === "api").origins[environment]),
}

/**
 * The `<environment>/<task>` releases that each closed blocker must reach: its `deploy-first:` labels, and the production
 * releases that a line of the ticket waits for. A line that names no blocker waits for each of them.
 */
function needsOf({ body, blockedBy }) {
  const closed = (blockedBy?.nodes ?? []).filter((blocker) => blocker.closedAt)
  const waits = (body ?? "").split("\n").filter((line) => WAIT.test(line))
  return closed.map((blocker) => {
    const names = blocker.labels.nodes.map(({ name }) => name)
    const repo = names.find((name) => name.startsWith("repo:"))?.slice("repo:".length) ?? "ui"
    const lines = waits.filter((line) => {
      const named = [...line.matchAll(/#(\d+)/g)].map(([, number]) => Number(number))
      return named.includes(blocker.number) || !named.some((number) => closed.some((other) => other.number === number))
    })
    const floor = lines.some((line) => FLOOR_TEXT.test(line) && !RAISE.test(line))
    const phone = repo === "ui" && (floor || lines.some((line) => PHONE.test(line)))
    const released = phone || lines.some((line) => RELEASE.test(line))
    const needs = [
      ...names.map((name) => /^deploy-first:(\w+\/.+)$/.exec(name)?.[1]).filter(Boolean),
      ...(released ? ["production/deploy"] : []),
      ...(phone ? Object.keys(STORES).map((task) => `production/${task}`) : []),
      ...(floor ? [`production/${FLOOR}`] : []),
    ]
    return { closedAt: Date.parse(blocker.closedAt), repository: REPOSITORIES[repo] ?? REPOSITORIES.ui, needs: [...new Set(needs)] }
  })
}

/**
 * True while a closed blocker is not in the hands of people yet. A blocker needs this when it has a
 * `deploy-first:<environment>/<task>` label, or when the text of the ticket waits for its release. A phone app counts only when
 * the public page of its store shows a version with the merge, so nothing closes the app of a person who cannot update. A
 * `min-version` need, or a text that waits for the floor, also waits until the API refuses every phone version without the merge.
 */
export async function waitsForRelease(ticket, released = RELEASED) {
  for (const { closedAt, repository, needs } of needsOf(ticket)) {
    for (const need of needs) {
      const [, environment, task] = /^(\w+)\/(.+)$/.exec(need)
      if (task === FLOOR) {
        const floor = await released.floor(environment)
        for (const store of Object.keys(STORES)) {
          const first = await released.firstVersion(repository, environment, store, closedAt)
          if (first === null || newer(first, floor)) return true
        }
        continue
      }
      const version = STORES[task] ? await released.store(task) : null
      const at = await released.commitTime(repository, environment, task, version)
      if (at === null || at < closedAt) return true
    }
  }
  return false
}

const RISKY = [
  /(^|\/)Migrations\//,
  /(^|\/|-|\()(auth|login|session|token|password)/i,
  /(^|\/|-)(stripe|billing|payment|purchase|subscription|iap|checkout)/i,
  /(^|\/)(Security|Encryption|AccountDeletion)/,
]

/** A change to sign-in, money or the database gets a second agent before the merge. Every other change merges on the checks. */
export const isRisky = (paths) => paths.some((path) => !TEST_PATH.test(path) && RISKY.some((rule) => rule.test(path)))

/** The first account of the config with room, so the quota that must be used first stands first. */
export function accountFor(accounts, running, resting, now = Date.now()) {
  return accounts.find((account) => (resting[account.name] ?? 0) <= now && (running[account.name] ?? 0) < account.agents) ?? null
}

/** An account spends at most one seventh of its week for each day that began. Returns the time from which it has room. */
export const dayLine = ({ used, resetsAt }) => resetsAt - 7 * DAY + Math.floor(used * 7) * DAY

/** The highest live reading of one account. A chat of the owner counts only when it is on the same account, so in the same week. */
export function weekOf(own, chat, now = Date.now()) {
  const [first, ...rest] = [own, chat].filter((reading) => reading?.resetsAt > now)
  return rest.some((reading) => reading.resetsAt === first.resetsAt && reading.used > first.used) ? rest[0] : (first ?? null)
}

const RED = ["FAILURE", "TIMED_OUT", "STARTUP_FAILURE", "ERROR"]
const redChecks = (pull) => (pull.checks ?? []).filter((check) => check.isRequired && RED.includes(check.conclusion ?? check.state))

/** GitHub sometimes leaves a green pull request with auto-merge on unmerged. After this time the factory merges it itself. */
const STALL_MS = 10 * 60 * 1000

/** The reason of a failed run for the log: a failed command gives its first line and its error output, never only its long arguments. */
export const reasonOf = (error) =>
  error.stderr?.trim() ? `${error.message.split("\n")[0].slice(0, 150)}: ${error.stderr.trim().slice(-250)}` : error.message.slice(0, 400)

/**
 * `merged`, `closed`, `conflict`, `failed`, `stalled` or `waiting`. Only a required check decides. The stall time starts when
 * auto-merge is on and the last required check has ended, because GitHub merges only after both.
 */
export function verdictOf(pull, now = Date.now()) {
  if (pull.state !== "OPEN") return pull.state.toLowerCase()
  if (pull.mergeable === "CONFLICTING") return "conflict"
  if (redChecks(pull).length > 0) return "failed"
  if (pull.mergeStateStatus !== "CLEAN" || !pull.autoMergeRequest) return "waiting"
  const ends = (pull.checks ?? []).filter((check) => check.isRequired).map((check) => Date.parse(check.completedAt ?? check.createdAt ?? ""))
  const green = Math.max(Date.parse(pull.autoMergeRequest.enabledAt), ...ends)
  return now - green > STALL_MS ? "stalled" : "waiting"
}

export function pullTextOf(ticket, result) {
  const flows = (result.flows ?? []).map((flow) => `\`${flow}\``).join(", ")
  return [
    result.summary,
    "",
    `**Proof:** ${result.proof}`,
    `**Risk:** ${result.risk || "none"}`,
    ...(flows ? [`**Flow:** ${flows}`] : []),
    "",
    `Tracks ${TICKETS}#${ticket.number}`,
  ].join("\n")
}

// ---------------------------------------------------------------- the files of one ticket

const folderOf = (ticket) => join(ROOT, "runs", String(ticket.number))
/** A run that a restart of the factory goes on with. */
const isBegun = (number) => ["work.json", "ship.json"].some((file) => existsSync(join(ROOT, "runs", String(number), file)))
const sourceOf = (name) => join(homedir(), "Developer", SOURCES[name])

async function checkouts(ticket, branch) {
  const folder = folderOf(ticket)
  mkdirSync(folder, { recursive: true })
  await Promise.all(
    Object.keys(REPOSITORIES).map(async (name) => {
      await fetchMain(sourceOf(name))
      await git(sourceOf(name), "worktree", "add", "-q", "--no-track", "-B", branch, join(folder, name), "origin/main")
    }),
  )
  await packages(join(folder, "ui"))
  return folder
}

const CLONE = "import ctypes,sys; sys.exit(-ctypes.CDLL(None).clonefile(sys.argv[1].encode(), sys.argv[2].encode(), 0))"
const clone = (from, to) => sh("python3", ["-c", CLONE, from, to])
const installs = new Map()

/** Installs the packages once for each lock file. Every other checkout gets an APFS clone, which shares the disk blocks and takes seconds. */
async function packages(ui) {
  const inputs = (await git(ui, "ls-files", "package-lock.json", ".npmrc", "patches", "apps/mobile/scripts/fix-hoisting.js")).split("\n").filter(Boolean)
  const key = inputs.reduce((hash, path) => hash.update(readFileSync(join(ui, path))), createHash("sha256").update(process.version)).digest("hex").slice(0, 16)
  const store = join(ROOT, "packages", key)
  if (!existsSync(store) && !installs.has(key)) {
    const install = async () => {
      await sh("npm", ["ci", "--prefer-offline", "--no-audit", "--fund=false"], { cwd: ui })
      const owners = [".", ...(await git(ui, "ls-files", "*/package.json")).split("\n").map(dirname)].filter((owner) => existsSync(join(ui, owner, "node_modules")))
      const draft = `${store}.draft`
      rmSync(join(ROOT, "packages"), { recursive: true, force: true })
      for (const owner of owners) {
        mkdirSync(join(draft, owner), { recursive: true })
        await clone(join(ui, owner, "node_modules"), join(draft, owner, "node_modules"))
      }
      writeFileSync(join(draft, "owners.json"), JSON.stringify(owners))
      renameSync(draft, store)
    }
    const running = install().finally(() => installs.delete(key))
    installs.set(key, running)
    return running
  }
  await installs.get(key)
  for (const owner of readJson(join(store, "owners.json"))) await clone(join(store, owner, "node_modules"), join(ui, owner, "node_modules"))
}

/** Stops the app and the phones of a place. A phone that stays on holds about 7 GB of memory. */
export async function shutDown(slot) {
  try {
    await exec("node", [join(HERE, "app.mjs"), "down"], { env: { ...process.env, ORBIT_SLOT: String(slot) } })
    return true
  } catch (error) {
    const reason = error.stderr || error.message
    say(`cannot stop the app of place ${slot}: ${reason.trim().slice(-300)}`)
    return false
  }
}

async function discard(ticket, slot) {
  await shutDown(slot)
  await removeFolder(ticket)
}

async function removeFolder(ticket) {
  const folder = folderOf(ticket)
  if (!existsSync(folder)) return
  for (const name of Object.keys(REPOSITORIES)) {
    // A process of the run can write into a checkout after its removal, so a folder with no `.git` holds only loose files.
    if (existsSync(join(folder, name, ".git"))) await git(sourceOf(name), "worktree", "remove", "--force", join(folder, name))
  }
  rmSync(folder, { recursive: true, force: true })
  await Promise.all(Object.keys(REPOSITORIES).map((name) => git(sourceOf(name), "worktree", "prune")))
}

/** Commits what the agent left uncommitted and returns the changed paths of each checkout. */
async function changedIn(folder) {
  const changed = {}
  for (const name of Object.keys(REPOSITORIES)) {
    const cwd = join(folder, name)
    if (await git(cwd, "status", "--porcelain")) {
      await git(cwd, "add", "-A")
      await git(cwd, "commit", "-q", "--no-verify", "-m", "chore: save the rest of the change")
    }
    const paths = (await git(cwd, "diff", "--name-only", "origin/main...HEAD")).split("\n").filter(Boolean)
    if (paths.length > 0) changed[name] = paths
  }
  return changed
}

function readResult(folder) {
  try {
    return readJson(join(folder, "result.json"))
  } catch (error) {
    return { status: "broken", summary: `result.json is not JSON: ${error.message}` }
  }
}

// ---------------------------------------------------------------- one ticket

const promptOf = (ticket, before = "") =>
  [
    readFileSync(join(HERE, "worker.md"), "utf8"),
    `# Ticket ${ticket.number}: ${ticket.title}`,
    ticket.body ?? "",
    ...ticket.comments.slice(-8).map((comment) => `## Comment\n\n${comment.body}`),
    ...(before ? [`# The attempt before this one\n\nIt failed for this reason:\n\n${before.slice(0, 4000)}`] : []),
  ]
    .join("\n\n")
    .slice(0, 120_000)

const GO_ON = "The work stopped in the middle, through no fault of yours. Look at the files and the app, and go on to the end."
/** A headless agent that ends its turn, for example to wait for a helper agent, ends its session, and that stops each helper and background command. */
const UNFINISHED = "Your turn ended before you wrote `result.json`. The end of a turn stops each helper agent and each background command of this session, so nothing works for you now. Do the work that is missing yourself, in the foreground. Then write `result.json`."
const LOST_RUNS = 10
const DECIDE = "Nobody else finishes this. Repair what stopped you, or prove the work another way, and run the failed check again. Then write `result.json` again. Write `incomplete` only when it still fails, with the exact failure. Never enter a password or a code, and never pay."

/**
 * The agent of one attempt. Each step goes on in the same session, also after a lost network or a restart of the factory.
 * An account that meets its limit rests, and another account goes on in the same files. `fresh` starts a separate agent
 * that knows nothing of the work.
 */
/**
 * The key of the AI evaluation, which the factory reads once with its own AWS login. An agent has no cloud login, so this key
 * is the only way its `evaluate.mjs` reaches the real model. The API of slot 9 still holds each run to its daily ceiling.
 */
let evaluationKey
const evaluationKeyOf = () => {
  evaluationKey ??= spawnSync("aws", ["ssm", "get-parameter", "--with-decryption", "--name", EVALUATION_KEY, "--query", "Parameter.Value", "--output", "text"], { encoding: "utf8" }).stdout?.trim() || null
  return evaluationKey ? { ORBIT_EVAL_KEY: evaluationKey } : {}
}

/** The intake reads untrusted text in a new thread without tools. */
export const intakeModel = () => async (prompt) => {
  const current = config()
  const account = current.accounts.find(({ engine }) => engine === "codex" || engine === "claude")
  if (!account) throw new Error("the intake needs a tool-free runner in config.json")
  return await modelOf({ account, ...modelsOf(current, account)[0] })(prompt)
}

/** The models of an account, one for each attempt. The second one also reviews. An account with one model takes only first attempts. */
export const modelsOf = ({ models }, account) => models[account.name] ?? models[account.engine]

export function buildLimits(localJobs, cpus = availableParallelism(), env = process.env) {
  const perJob = Math.max(1, Math.floor(cpus / Math.max(1, localJobs)))
  const names = ["DOTNET_PROCESSOR_COUNT", "GOMAXPROCS", "RAYON_NUM_THREADS"]
  return Object.fromEntries(names.map(name => [name, String(Math.min(perJob, Number(env[name]) > 0 ? Number(env[name]) : perJob))]))
}

export function phoneEnvironment(module = process.env.DELIVERY_PHONES, options = process.env.NODE_OPTIONS) {
  if (!module) return {}
  if (!existsSync(module)) throw Error("Missing shared phone runner")
  return { NODE_OPTIONS: [options, "--import=" + pathToFileURL(module).href].filter(Boolean).join(" "), DELIVERY_PHONES: module, PATH: join(ROOT, "state", "phones", "bin") + ":" + process.env.PATH }
}

const sharedTests = "All tickets share one Android and one iPhone through a queue. `up android ios` starts no phone: the first flow that needs one gets it. Put related flows in one command. Stop the servers with `node ui/factory/app.mjs stop metro web api` when no test needs them."

/** When a flow of this place last wrote a file. One command can run flows for more than an hour, and each flow that ends moves the work. */
export function flowAt(slot) {
  const times = globSync(join(ROOT, "state", `slot-${slot}`, "flows", "*", "*")).map((path) => statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0)
  return Math.max(0, ...times)
}

function agentOf({ ticket, slot, folder, attempt, pool, session = null, branch = null, reason = "", minutes = AGENT_MINUTES }) {
  const settings = config()
  const env = { ...buildLimits(settings.localJobs ?? settings.slots), ...phoneEnvironment(), ORBIT_SLOT: String(slot), ORBIT_UI: join(folder, "ui"), ORBIT_API: join(folder, "api"), ...evaluationKeyOf() }
  const agent = {
    session,
    env,
    remember(next) {
      agent.session = next
      if (branch) writeFileSync(join(folder, "work.json"), JSON.stringify({ branch, attempt, session: next, reason }))
    },
    /** `done` tells if the step has its result. A run that ends with no failure and no result goes on one time in the same session. */
    async work(step, prompt, { fresh = false, resumed = false, rounds = 1, done = null } = {}) {
      let lost = 0
      let late = 0
      let unfinished = false
      let reminded = false
      let stalled = null
      for (let again = resumed; ; again = true) {
        const known = fresh ? null : agent.session
        const level = fresh || stalled ? 1 : attempt - 1
        const account = await pool.take(known?.account, level)
        const tier = modelsOf(config(), account)[level]
        const same = known?.account === account.name
        const build = step === "build"
        const text = textOf() + (env.NODE_OPTIONS ? "\n\n" + sharedTests : "")
        unfinished = false
        say(`#${ticket.number} ${again ? `${step} goes on` : step} on ${account.name} (${tier.model}), attempt ${attempt}`)
        const run = await runAgent({
          account,
          ...tier,
          cwd: folder,
          prompt: text,
          session: same ? known.id : null,
          env,
          log: agentLog(ROOT, ticket.number, step),
          minutes,
          movedAt: () => flowAt(slot),
          onSession: (id) => fresh || agent.remember({ id, account: account.name }),
          onWeek: (week) => pool.read(account, week),
        })
        pool.give(account, run.restUntil)
        if (run.restUntil) {
          say(`${account.name} rests until ${brasilia(run.restUntil)}`)
        } else if (isLost(run.failed) && lost < LOST_RUNS) {
          lost += 1
          say(`#${ticket.number} lost the connection in ${step}: ${run.failed.slice(0, 120)}`)
          await sleep(30_000)
          await online()
        } else if (isStalled(run.failed) && stalled === null) {
          stalled = run.failed
          if (!fresh) agent.remember(null)
          say(`#${ticket.number} ${step} stopped: ${run.failed}. It starts in a new session on the stronger model, in the same files`)
        } else if (isLate(run.failed) && late < rounds - 1) {
          late += 1
          say(`#${ticket.number} ${step} ${run.failed}, and it goes on in the same session`)
        } else if (!run.failed && done !== null && !done() && !reminded) {
          reminded = true
          unfinished = true
          say(`#${ticket.number} ${step} ended its turn with no result, and it goes on in the same session`)
        } else return run

        function textOf() {
          if (fresh) return prompt
          if (same && unfinished) return UNFINISHED
          if (same && again) return build ? GO_ON : `${GO_ON}\n\n${prompt}`
          if (same || (build && !again)) return prompt
          return `${build ? prompt : promptOf(ticket)}\n\n# State\n\nAnother agent already worked in these files. Read its commits and its changes, and go on.${stalled ? ` It stopped for this reason: ${stalled}. Find another way.` : ""}${build ? "" : `\n\n${prompt}`}`
        }
      }
    },
  }
  return agent
}

/** Leaves a finished change that the check, the proof or the review refused. The stronger model goes on in its files with no memory of the first session. */
export function handOver(folder, work) {
  const pending = join(folder, "work.json.next")
  writeFileSync(pending, JSON.stringify(work))
  rmSync(join(folder, "result.json"), { force: true })
  renameSync(pending, join(folder, "work.json"))
  return work
}

// A retry needs the same working files, including changes without a commit. A failed pull request has its own lifecycle.
export function parkWork(folder, reason) {
  if (existsSync(join(folder, "ship.json"))) return false
  const saved = readJson(join(folder, "work.json"))
  if (!saved?.branch || !Object.keys(REPOSITORIES).every(name => existsSync(join(folder, name, ".git")))) return false
  const resume = "Continue in this checkout. Check the diff and commits before you edit. Repeat the failed step and verify the final change."
  handOver(folder, { branch: saved.branch, attempt: 2, session: null, reason: resume + "\n" + String(reason).slice(0, 3400), parked: true })
  return true
}

// A parked ticket must pass the dependency and release checks again before it receives a device.
export function inFlight(folder) {
  return existsSync(join(folder, "ship.json")) || (existsSync(join(folder, "work.json")) && !readJson(join(folder, "work.json")).parked)
}

/** Only the queue can hold work. A legacy blocked result is an incomplete attempt, even after a restart. */
export async function decided(folder, agent) {
  const result = readResult(folder)
  const incomplete = (value) => ["blocked", "incomplete"].includes(value?.status)
  if (!incomplete(result)) return result
  rmSync(join(folder, "result.json"))
  await agent.work("decide", DECIDE)
  const next = readResult(folder) ?? result
  return incomplete(next) ? { status: "retry", summary: next.summary } : next
}

/** Delivers one ticket and returns the line that the log shows. */
export async function deliver(listed, slot, pool) {
  const ticket = { ...listed, ...(await ghJson(["issue", "view", String(listed.number), "-R", TICKETS, "--json", "comments"])) }
  const saved = readJson(join(folderOf(ticket), "ship.json"))
  let begun = saved ? null : readJson(join(folderOf(ticket), "work.json"))
  let reason = begun?.reason ?? ""
  if (saved) {
    const folder = folderOf(ticket)
    const agent = agentOf({ ticket, slot, folder, attempt: saved.attempt, pool, session: saved.session })
    const failure = await land({ ticket, folder, agent, ...saved })
    if (failure === null) return await close(ticket, slot, saved.result)
    reason = failure
  }
  for (let attempt = begun?.attempt ?? (saved?.attempt ?? 0) + 1; attempt <= 2; attempt += 1) {
    if (!begun) await discard(ticket, slot)
    const branch = begun?.branch ?? `feature/ticket-${ticket.number}-${Date.now().toString(36)}`
    const folder = begun ? folderOf(ticket) : await checkouts(ticket, branch)
    const agent = agentOf({ ticket, slot, folder, attempt, pool, branch, session: begun?.session, reason })
    const built = begun !== null && readResult(folder) !== null
    const run = built ? { failed: null } : await agent.work("build", promptOf(ticket, reason), { resumed: begun !== null, done: () => readResult(folder) !== null })
    begun = null
    const result = await decided(folder, agent)
    if (!["done", "already-done"].includes(result?.status)) {
      reason = run.failed || result?.summary || "The previous attempt did not complete the work."
      if (attempt === 1) {
        say(`#${ticket.number} attempt 1 failed: ${reason.slice(0, 300).replace(/\.$/, "")}. The stronger model goes on in the same files`)
        begun = handOver(folder, { branch, attempt: 2, session: null, reason })
        continue
      }
      return await tryAgain(ticket, slot, reason)
    }
    const works = isAlreadyDone(result, Object.keys(await changedIn(folder)).length)
    const shown = works ? { ...result, summary: `Already works on \`main\`. ${result.summary}` } : result
    const refused = await verify({ ticket, folder, agent, works })
    const failure = refused ?? (await publish({ ticket, folder, branch, agent, attempt, result: shown }))
    if (failure === null) return await close(ticket, slot, shown)
    reason = failure
    if (refused !== null && attempt === 1) begun = handOver(folder, { branch, attempt: 2, session: null, reason })
    say(`#${ticket.number} attempt ${attempt} failed: ${reason.slice(0, 300)}`)
  }
  return await tryAgain(ticket, slot, reason)
}

/** A change that takes lines out of a test that `main` has. A second agent decides if the test still guards the same thing. */
async function weakensTest(folder) {
  const lines = await Promise.all(Object.keys(REPOSITORIES).map((name) => git(join(folder, name), "diff", "--numstat", "--diff-filter=MD", "origin/main...HEAD")))
  return lines.flatMap((text) => text.split("\n").filter(Boolean)).some((line) => {
    const [, removed, path] = line.split("\t")
    return Number(removed) > 0 && TEST_PATH.test(path)
  })
}

/**
 * A result that changed no app code says that `main` already does the work, also when the agent wrote `done` with a measured proof.
 * Its proof is the flow of the ticket that passes on this code, and the flow goes to `main` as a guard.
 */
export const isAlreadyDone = (result, changedRepositories) => result?.status === "already-done" || (result?.status === "done" && changedRepositories === 0)

/** The proofs and the staging releases that run now. A restart kills them, and each one starts again from zero. */
let checks = 0

/** The free space of the disk of a folder, in GB. */
export function freeGb(folder) {
  const { bsize, bavail } = statfsSync(folder)
  return (bsize * bavail) / 1e9
}

/** Tells whether the disk has room for one more place, which takes about 20 GB. It speaks only when the answer changes. */
export function hasRoom(tell) {
  let full = false
  return (free, least) => {
    if (full !== free < least) {
      full = !full
      tell(full ? `the disk has ${Math.round(free)} GB free, less than ${least}: no new work starts` : `the disk has ${Math.round(free)} GB free: work starts again`)
    }
    return !full
  }
}

/** The place of the next run: the place that it had before, while the config still has it, or the first free one. A full factory has none. */
export function placeFor({ slots, used, old, localJobs = slots, waiting = 0 }) {
  if (used.length >= slots || used.length - waiting >= localJobs) return undefined
  const free = Array.from({ length: slots }, (_, slot) => slot).filter((slot) => !used.includes(slot))
  return free.includes(old) ? old : free[0]
}

/** Newer factory code waits for a moment with no proof, for at most one hour. */
export const restartsNow = ({ newer, running, waited }) => newer && (running === 0 || waited > 3_600_000)

/** The modules that `entry` loads, with each module that they import. The process holds these in memory, so only a change to one of them needs a restart. */
export function loadedBy(entry, folder = HERE) {
  const loaded = new Set()
  const read = (file) => {
    if (loaded.has(file)) return
    loaded.add(file)
    for (const [, next] of readFileSync(join(folder, file), "utf8").matchAll(/from "\.\/([\w.-]+\.mjs)"/g)) read(next)
  }
  read(entry)
  return loaded
}

/** A proof with no new flow for this long hangs, so it stops and counts as a failed step. */
function watched(run, movedAt) {
  const started = Date.now()
  const watch = setInterval(() => {
    if (Date.now() - Math.max(started, movedAt()) > STALL_MINUTES * 60_000) stopTree(run.child.pid)
  }, Math.min(60_000, STALL_MINUTES * 6_000))
  return run.finally(() => clearInterval(watch))
}

/** The proof on the app, then the second agent for a risky change. CI runs the types, the lint and the complete tests on the pull request. Returns null, or the reason of the failure. */
async function verify({ ticket, folder, agent, works = false }) {
  const runStep = async (step) => {
    if (hasPass(folder, step)) return null
    const started = Date.now()
    checks += 1
    try {
      // A change that a fix emptied is an already-works close too, so it needs the flow of the ticket.
      const empty = Object.keys(await changedIn(folder)).length === 0
      const env = { ...process.env, ...agent.env, ...(works || empty ? { ORBIT_PROOF_WORKS: "1" } : {}) }
      await watched(exec("node", [`ui/factory/${step}.mjs`], { cwd: folder, env, encoding: "utf8", maxBuffer: 1 << 28 }), () => flowAt(agent.env.ORBIT_SLOT))
      say(`#${ticket.number} ${step} passed in ${Math.round((Date.now() - started) / 1000)} s`)
      return null
    } catch (error) {
      return [error.stdout, error.stderr].filter((text) => text?.trim()).join("\n").slice(0, 8000) || error.message
    } finally {
      checks -= 1
    }
  }
  const settle = async () => {
    for (let round = 0; ; round += 1) {
      const step = "proof"
      const broken = await runStep(step)
      if (broken === null) return null
      if (round === 2) return `the local ${step} fails:\n${broken}`
      const lines = broken.split("\n")
      const first = lines.find((line) => line.startsWith("FAIL")) ?? lines[0]
      say(`#${ticket.number} ${step} failed: ${first.slice(0, 200)}`)
      await agent.work(`${step}-fix`, `\`node ui/factory/${step}.mjs\` fails. Find the cause, fix it and commit.\n\n${broken}`)
      await changedIn(folder)
    }
  }
  const broken = await settle()
  if (broken) return broken
  const paths = Object.values(await changedIn(folder)).flat()
  if (!isRisky(paths) && !(await weakensTest(folder))) return null
  for (let round = 0; ; round += 1) {
    const file = join(folder, "review.json")
    rmSync(file, { force: true })
    await agent.work("review", readFileSync(join(HERE, "review.md"), "utf8"), { fresh: true })
    const { problems } = readJson(file, { problems: ["the reviewer wrote no review.json"] })
    say(`#${ticket.number} review: ${problems.length} problems`)
    if (problems.length === 0) return null
    if (round === 1) return `the review still blocks:\n${problems.join("\n")}`
    await agent.work("review-fix", `A second agent read the change. Fix each real problem, prove it with a test, and commit.\n\n- ${problems.join("\n- ")}`)
    const again = await settle()
    if (again) return again
  }
}

/** Pushes each changed checkout and opens its pull request. The API comes first, so the app never needs a server that `main` does not have. */
async function publish({ ticket, folder, branch, agent, attempt, result }) {
  const changed = await changedIn(folder)
  const pulls = []
  for (const name of ["api", "ui", "landing"].filter((name) => changed[name])) {
    await git(join(folder, name), "push", "-q", "--force-with-lease", "origin", `HEAD:refs/heads/${branch}`)
    // A run that stopped after GitHub made the pull request, or a create that GitHub made but answered with an error, finds it here.
    const openPull = async () => (await ghJson(["pr", "list", "-R", REPOSITORIES[name], "--head", branch, "--state", "open", "--json", "url"]))[0]?.url
    const url = (await openPull())
      ?? (await gh(["pr", "create", "-R", REPOSITORIES[name], "--head", branch, "--base", "main", "--title", result.title.slice(0, 200), "--body", pullTextOf(ticket, result)])
        .catch(async (error) => (await openPull()) ?? Promise.reject(error)))
    pulls.push({ name, number: Number(url.split("/").pop()) })
    say(`#${ticket.number} opened ${url}`)
  }
  const ship = { branch, attempt, result, pulls, session: agent.session }
  writeFileSync(join(folder, "ship.json"), JSON.stringify(ship))
  // The wait for GitHub needs no app. An agent that fixes a red check starts it again.
  await shutDown(agent.env.ORBIT_SLOT)
  return await land({ ticket, folder, agent, ...ship })
}

/** Merges the pull requests in order. Returns null, or the reason of the failure after it closed what is still open. */
async function land({ ticket, folder, agent, branch, pulls }) {
  for (const pull of pulls) {
    const failure = await merge({ ticket, folder, agent, branch, ...pull })
    if (failure === null) continue
    for (const other of pulls) {
      if ((await readPull(other.name, other.number)).state !== "OPEN") continue
      await gh(["pr", "close", String(other.number), "-R", REPOSITORIES[other.name], "--delete-branch", "--comment", "The factory starts this ticket again from a clean checkout."])
    }
    return failure
  }
  return null
}

const PULL_QUERY = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){
  state mergeable mergeStateStatus headRefOid autoMergeRequest{enabledAt}
  commits(last:1){nodes{commit{statusCheckRollup{contexts(first:100){nodes{
    ... on CheckRun{name conclusion completedAt detailsUrl isRequired(pullRequestNumber:$number)}
    ... on StatusContext{name:context state createdAt targetUrl isRequired(pullRequestNumber:$number)}}}}}}}}}}`

async function readPull(name, number) {
  const [owner, repository] = REPOSITORIES[name].split("/")
  const answer = await ghJson(["api", "graphql", "-f", `query=${PULL_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${repository}`, "-F", `number=${number}`])
  const pull = answer.data.repository.pullRequest
  return { ...pull, checks: pull.commits.nodes[0]?.commit.statusCheckRollup?.contexts.nodes ?? [] }
}

/** The end of the log of every red job of a run, so one push can fix every failure. The jobs share `size` characters. */
async function redJobsText(repository, run, size) {
  const { jobs } = await ghJson(["run", "view", run, "-R", repository, "--json", "jobs"])
  const red = jobs.filter(({ conclusion }) => RED.includes(conclusion.toUpperCase()))
  const texts = red.map(async ({ name, databaseId }) => {
    const log = await gh(["run", "view", "--job", String(databaseId), "-R", repository, "--log-failed"]).catch((error) => error.message)
    return `## ${name}\n\n${log.slice(-Math.floor(size / red.length))}`
  })
  return (await Promise.all(texts)).join("\n\n")
}

async function failureText(name, pull) {
  const red = redChecks(pull)
  const runOf = ({ detailsUrl }) => /actions\/runs\/(\d+)/.exec(detailsUrl ?? "")?.[1]
  const runs = [...new Set(red.map(runOf).filter(Boolean))].map((run) => redJobsText(REPOSITORIES[name], run, 120_000).catch((error) => error.message))
  const others = red.filter((check) => !runOf(check)).map((check) => `## ${check.name}\n\n${check.targetUrl ?? check.detailsUrl}`)
  return [...(await Promise.all(runs)), ...others].join("\n\n")
}

/** Waits for the merge of one pull request. A red check goes back to the agent twice, and a conflict up to three times. */
async function merge({ ticket, folder, agent, branch, name, number }) {
  const cwd = join(folder, name)
  let fixes = 0
  let rebases = 0
  let forced = false
  for (;;) {
    const pull = await readPull(name, number)
    const verdict = verdictOf(pull)
    if (verdict === "merged") {
      say(`#${ticket.number} merged ${name}#${number}`)
      return null
    }
    if (verdict === "closed") return `${name}#${number} was closed`
    if (verdict === "failed" || verdict === "conflict") {
      await fetchMain(cwd)
      if (verdict === "failed") {
        if (fixes === CHECK_FIXES) return `${name}#${number} is red after ${CHECK_FIXES} fixes:\n${await failureText(name, pull)}`
        fixes += 1
        await agent.work("ci-fix", `The checks of \`${name}\` failed. Every red job is below. Find the cause of each one, fix all of them before you commit, and run only the failed test files here. CI runs the complete suites again after the push.\n\n${await failureText(name, pull)}`)
      } else {
        if (rebases === REBASES) return `${name}#${number} conflicts with main again`
        rebases += 1
        await agent.work("rebase", `\`${name}\` conflicts with \`origin/main\`. Run \`git rebase origin/main\` there, keep both intents, and run the tests of the files that conflicted. CI runs the complete suites after the push.`)
      }
      await changedIn(folder)
      await git(cwd, "push", "-q", "--force-with-lease", "origin", `HEAD:refs/heads/${branch}`)
      await untilMoved(name, number, pull.headRefOid)
    } else if (verdict === "stalled" && !forced) {
      // GitHub can merge it in the same moment. The next read of the pull request decides, so a failed merge only waits.
      forced = true
      say(`#${ticket.number} ${name}#${number} is green with auto-merge on for more than ${STALL_MS / 60_000} min: the factory merges it`)
      await gh(["pr", "merge", String(number), "-R", REPOSITORIES[name], "--squash", "--delete-branch"]).catch((error) => say(`#${ticket.number} ${name}#${number} did not merge: ${error.message.slice(0, 200)}`))
    } else if (!pull.autoMergeRequest) {
      // The last check can turn green in the same moment, and then GitHub refuses the auto-merge. The next round merges it.
      await gh(["pr", "merge", String(number), "-R", REPOSITORIES[name], "--squash", "--auto", "--delete-branch"]).catch((error) => {
        if (!error.message.includes("is in clean status")) throw error
      })
    }
    await sleep(20_000)
  }
}

/** GitHub shows the old head for a moment after a push. A read before that would send the same failure back again. */
async function untilMoved(name, number, head) {
  for (let tries = 0; tries < 30; tries += 1) {
    if ((await readPull(name, number)).headRefOid !== head) return
    await sleep(4000)
  }
}

async function close(ticket, slot, result) {
  await gh(["issue", "close", String(ticket.number), "-R", TICKETS, "--comment", pullTextOf(ticket, result)])
  for (const found of findsOf(result).slice(0, 3)) {
    say(`#${ticket.number} filed ${await fileBug(found.title, `${found.body}\n\nFound in the work on #${ticket.number}.`, findLabels(found))}`)
  }
  await discard(ticket, slot)
  return "done"
}

/** The tickets that failed two times and still rest. */
export const failedNow = (failed, now = Date.now()) => Object.entries(failed).filter(([, until]) => until > now).map(([number]) => Number(number))

/** Free the slot for other work. The retry deadline survives a restart. */
async function tryAgain(ticket, slot, reason) {
  const until = Date.now() + PAUSE
  const failed = readJson(FAILED, {})
  writeFileSync(FAILED, JSON.stringify({ ...Object.fromEntries(failedNow(failed).map((number) => [number, failed[number]])), [ticket.number]: until }))
  say(`#${ticket.number} retry after ${brasilia(until)}: ${reason.slice(0, 300)}`)
  if (parkWork(folderOf(ticket), reason)) {
    await shutDown(slot)
    return "saved work for retry"
  }
  await discard(ticket, slot)
  return "scheduled for retry"
}

// ---------------------------------------------------------------- main and the versions

/** `main` runs the complete suites when a merge gave other files than its green pull request. A red run becomes the first ticket of the queue. */
async function watchMain() {
  for (const repository of [REPOSITORIES.ui, REPOSITORIES.api]) {
    for (const workflow of ["test.yml", "guards.yml"]) {
      const { workflow_runs: runs } = await ghJson(["api", `repos/${repository}/actions/workflows/${workflow}/runs?branch=main&status=completed&per_page=1`])
      const [run] = runs
      if (!run || !["failure", "timed_out", "startup_failure"].includes(run.conclusion)) continue
      const log = await redJobsText(repository, String(run.id), 40_000).catch((error) => error.message)
      await fileBug(`main is red: ${workflow} of ${repository.split("/")[1]}`, `${run.html_url}\n\nFind the cause and make \`main\` green.\n\n\`\`\`\n${log}\n\`\`\``, ["priority:first", repository === REPOSITORIES.ui ? "repo:ui" : "repo:api"])
    }
  }
}

/**
 * One version: an agent uses the whole app on every device, each problem that no open ticket holds becomes a ticket, one that
 * stops a person at the front of the queue, and staging gets what is on `main`. The agent has no GitHub login, so the open tickets wait in its folder.
 * Production gets that version in the night, in `makeProduction`.
 */
async function makeVersion(slot, pool) {
  const ticket = VERSION_TICKET
  const branch = VERSION_BRANCH
  const folder = folderOf(ticket)
  const begun = readJson(join(folder, "work.json"))
  try {
    if (begun === null) {
      await discard(ticket, slot)
      await checkouts(ticket, branch)
    }
    const open = await ghJson(["issue", "list", "-R", TICKETS, "--state", "open", "--limit", "1000", "--json", "number,title,body"])
    writeFileSync(join(folder, "open-tickets.json"), JSON.stringify(open.map(({ number, title, body }) => ({ number, title, body: body.slice(0, 600) })), null, 1))
    const found = findsOf(await useWholeApp({ folder, slot, pool, begun }))
    const fresh = found.filter(({ ticket: known }) => !open.some(({ number }) => number === known))
    for (const problem of fresh) say(`version filed ${await fileBug(problem.title, problem.body, findLabels(problem))}`)
    const blocking = found.filter((problem) => problem.blocks).length
    if (blocking > 0) return `waits for ${blocking} blocking problems`
    await shutDown(slot)
    checks += 1
    const done = (await release("staging", { say }).finally(() => (checks -= 1))).filter((line) => !WAITS_LINE.test(line))
    writeFileSync(STAGED, JSON.stringify({ at: Date.now() }))
    return done.length > 0 ? `staging has ${done.length} new parts` : "staging already had everything"
  } catch (error) {
    await fileBug(`The staging release stopped`, error.message, ["priority:first", "repo:ui"])
    return `the staging release stopped: ${error.message}`
  } finally {
    await discard(ticket, slot)
  }
}

const VERSION_TICKET = { number: "version", title: "Use the whole app", body: "", comments: [] }
const VERSION_BRANCH = "factory/version"

/** The agent of the whole-app pass and its result. It throws when the pass did not go to its end. */
export async function useWholeApp({ folder, slot, pool, begun, minutes = AGENT_MINUTES }) {
  // The second attempt has the strongest model, and this pass needs it from the start.
  const agent = agentOf({ ticket: VERSION_TICKET, slot, folder, attempt: 2, pool, branch: VERSION_BRANCH, session: begun?.session, minutes })
  const run =
    readResult(folder) === null
      ? await agent.work("build", readFileSync(join(HERE, "version.md"), "utf8"), { resumed: begun !== null, rounds: VERSION_ROUNDS, done: () => readResult(folder) !== null })
      : { failed: null }
  const result = readResult(folder)
  if (result?.status !== "done") throw new Error(`Nobody used the whole app: ${run.failed ?? result?.summary ?? "the agent wrote no result"}`)
  return result
}

const WAITS_LINE = /^\w+ waits/

/**
 * True when the production release starts now: inside the night window, no try yet in this night, and staging got a version
 * after the last release that went to its end. A release that stopped is tried again the next night, and a person can go on at once.
 */
export function productionDue({ now, staged, production }) {
  const night = nightOf(now)
  return inWindow(now) && night !== production?.night && (staged?.at ?? 0) > (production?.completed ?? 0)
}

/**
 * The release of the night: production takes what staging serves, after an agent used that version from start to end.
 * A red smoke test on production stops the rest, and the stop is a ticket at the front of the queue.
 */
async function makeProduction() {
  const tried = Date.now()
  const night = nightOf(tried)
  const before = readJson(PRODUCTION, {})
  writeFileSync(PRODUCTION, JSON.stringify({ ...before, night }))
  checks += 1
  try {
    const done = await release("production", { say })
    // A part that waits (the API for an evaluation, the iPhone for the App Store) is tried again the next night.
    const waits = done.some((line) => WAITS_LINE.test(line))
    if (!waits) writeFileSync(PRODUCTION, JSON.stringify({ night, completed: Date.now() }))
    const parts = done.filter((line) => !WAITS_LINE.test(line)).length
    return parts > 0 ? `production has ${parts} new parts${waits ? ", and one part waits" : ""}` : waits ? "production has a part that waits" : "production already had everything"
  } catch (error) {
    await fileBug("The production release stopped", `${error.message}\n\nThe release stopped at the first failure, and a red smoke test on production stops the rest. Find the cause and fix it. Then \`node factory/release.mjs production\` goes on in the same night, or the factory tries again the next night.`, ["priority:first", "repo:ui"])
    return `the production release stopped: ${error.message}`
  } finally {
    checks -= 1
  }
}

// ---------------------------------------------------------------- all tickets

export function poolOf(read = config, tell = say, liveWeek = readCodexWeek) {
  const running = {}
  const resting = {}
  const told = {}
  const weeks = readJson(WEEKS, {})
  const refreshes = new Map()
  const saveWeek = (account, week) => {
    weeks[account.name] = week
    writeFileSync(WEEKS, JSON.stringify(weeks))
  }
  // All waiting slots share the same read. A cached pause must not prevent the next account check.
  function refresh(account) {
    const key = account.home
    const known = refreshes.get(key)
    if (known?.until > Date.now()) return known.pending
    const before = weeks[account.name]
    const pending = liveWeek(account).then((week) => {
      const current = weeks[account.name]
      if (current !== before && current?.resetsAt === week.resetsAt && current.used > week.used) return
      if (current?.used === week.used && current.resetsAt === week.resetsAt) return
      saveWeek(account, week)
      delete told[account.name]
      tell(`${account.name} live week: ${Math.round(week.used * 100)}% used, resets ${brasilia(week.resetsAt)}`)
    }, () => tell(`cannot read the live week of ${account.name}, keeping the saved reading`))
    refreshes.set(key, { pending, until: Date.now() + 60_000 })
    return pending
  }
  /** The saved week outlives a restart, so a full week rests its account until the reset and no run starts there only to fail. */
  const untilRoom = (account) => {
    const chat = account.chat ? readJson(home(account.chat))?.rateLimits?.seven_day : null
    const week = weekOf(weeks[account.name], chat && { used: chat.used_percentage / 100, resetsAt: chat.resets_at * 1000 })
    const from = !week ? 0 : week.used >= FULL_WEEK ? week.resetsAt : account.dayLine ? dayLine(week) : 0
    if (from > Date.now() && told[account.name] !== from) {
      told[account.name] = from
      tell(`${account.name} used ${Math.round(week.used * 100)}% of its week, so it rests until ${brasilia(from)}`)
    }
    return from
  }
  return {
    read(account, week) {
      if (account.engine === "codex" && weeks[account.name]?.resetsAt !== week.resetsAt) refreshes.delete(account.home)
      saveWeek(account, week)
    },
    async take(preferred, level = 0) {
      for (;;) {
        const current = read()
        const accounts = current.accounts.filter((account) => modelsOf(current, account)[level])
        await Promise.all(accounts.filter((account) => account.engine === "codex").map(refresh))
        const rests = Object.fromEntries(accounts.map((account) => [account.name, Math.max(resting[account.name] ?? 0, untilRoom(account))]))
        const same = accounts.filter((account) => account.name === preferred)
        const account = accountFor(same, running, rests) ?? accountFor(accounts, running, rests)
        if (account) {
          running[account.name] = (running[account.name] ?? 0) + 1
          return account
        }
        await sleep(15_000)
      }
    },
    give(account, restUntil) {
      running[account.name] -= 1
      if (restUntil) resting[account.name] = restUntil
    },
  }
}

const TICKETS_QUERY = `query($owner:String!,$name:String!,$endCursor:String){repository(owner:$owner,name:$name){
  issues(first:50,states:OPEN,after:$endCursor){pageInfo{hasNextPage endCursor}
    nodes{number title body labels(first:20){nodes{name}} blockedBy(first:50){nodes{number closedAt labels(first:20){nodes{name}}}}}}}}`

async function readTickets() {
  const [owner, name] = TICKETS.split("/")
  const pages = await ghJson(["api", "graphql", "--paginate", "--slurp", "-f", `query=${TICKETS_QUERY}`, "-f", `owner=${owner}`, "-f", `name=${name}`])
  return pages.flatMap((page) => page.data.repository.issues.nodes).map((ticket) => ({ ...ticket, labels: ticket.labels.nodes }))
}

async function main(only) {
  const pool = poolOf()
  const active = new Map()
  const finished = new Map()
  mkdirSync(dirname(STATE), { recursive: true })
  const save = () => {
    writeFileSync(`${STATE}.new`, JSON.stringify([...active.values()], null, 1))
    renameSync(`${STATE}.new`, STATE)
  }
  const start = (ticket, slot, work) => {
    const started = Date.now()
    active.set(ticket.number, { ticket: ticket.number, title: ticket.title, slot, started: new Date(started).toISOString() })
    save()
    work(slot)
      .catch((error) => `stopped: ${reasonOf(error)}`)
      .then((outcome) => {
        say(`#${ticket.number} ${outcome} after ${Math.round((Date.now() - started) / 60_000)} min`)
        finished.set(ticket.number, Date.now() + PAUSE)
        active.delete(ticket.number)
        save()
      })
  }
  const before = readJson(STATE, [])
  const slotBefore = (number) => before.find(({ ticket }) => String(ticket) === String(number))?.slot
  const activeWork = number => inFlight(folderOf({ number }))
  const room = hasRoom(say)
  const placeOf = (number) => {
    const { minFreeGb, slots, localJobs } = config()
    if (!room(freeGb(ROOT), minFreeGb)) return undefined
    const jobs = [...active.values()]
    const waiting = jobs.filter(job => existsSync(join(ROOT, "runs", String(job.ticket), "ship.json"))).length
    return placeFor({ slots, localJobs, waiting, used: jobs.map(job => job.slot), old: slotBefore(number) })
  }
  say(`factory started with ${config().slots} places`)
  const loaded = loadedBy("run.mjs")
  let codeRead = Date.now()
  let newerSince = null
  let producing = false
  let collecting = false
  let sweeping = false
  let intaking = false
  const runs = readdirSync(join(ROOT, "runs"))
  // A begun run of a ticket that closed on the way never goes on, so its checkouts go too.
  const closed = new Set((await Promise.all(runs.filter(isBegun).map(async (entry) =>
    (await ghJson(["issue", "view", entry, "-R", TICKETS, "--json", "state"]).catch(() => null))?.state === "CLOSED" ? entry : null))).filter(Boolean))
  const begun = runs.filter((entry) => isBegun(entry) && !closed.has(entry))
  const held = new Set(begun.map(slotBefore))
  await Promise.all([
    // A folder that cannot go never stops the factory: it only writes the reason.
    ...runs.filter((entry) => !begun.includes(entry)).map((entry) => removeFolder({ number: entry }).catch((error) => say(`cannot remove the folder of #${entry}: ${reasonOf(error)}`))),
    // A place that the config lost keeps its phones on, so it stops too.
    ...[...new Set([...Array.from({ length: config().slots }, (_, slot) => slot), ...before.map(({ slot }) => slot)])].filter((slot) => !held.has(slot) || slot >= config().slots).map(shutDown),
  ])
  for (;;) {
    const tickets = await readTickets().catch((error) => {
      say(`cannot read the tickets: ${error.message.slice(0, 200)}`)
      return []
    })
    const resting = [...finished].filter(([, until]) => only !== null || until > Date.now()).map(([number]) => number)
    const failed = only === null ? failedNow(readJson(FAILED, {})) : []
    const queue = queueOf(tickets, new Set([...active.keys(), ...resting, ...failed]), activeWork).filter((ticket) => only === null || only.includes(ticket.number))
    // Resume the previous occupants before a saved retry can take their servers.
    const resume = ({ number }) => Number(activeWork(number) && slotBefore(number) !== undefined)
    queue.sort((a, b) => resume(b) - resume(a))
    if (only === null && Date.now() - codeRead > 300_000) {
      codeRead = Date.now()
      await fetchMain(HERE)
      const changed = (await git(HERE, "diff", "--name-only", "HEAD", "origin/main", "--", ".")).split("\n").filter(Boolean).map((path) => basename(path))
      const newer = changed.some((file) => loaded.has(file))
      // The factory reads or starts each other file fresh at each use, so the checkout takes it with no restart.
      // The service installs its private resource limits on startup. A forced checkout would silently remove them.
      if (changed.length > 0 && !newer) {
        await git(HERE, "checkout", "-q", "--detach", "origin/main").catch((error) => say(`cannot take the new factory files: ${reasonOf(error)}`))
      }
      if (newer && newerSince === null) newerSince = Date.now()
      if (restartsNow({ newer, running: checks, waited: Date.now() - (newerSince ?? Date.now()) })) {
        say("main has newer factory code: the factory restarts on it, and each agent goes on in its own session")
        stopAgents()
        process.exit(0)
      }
    }
    if (only === null) {
      await watchMain().catch((error) => say(`cannot read main: ${error.message.slice(0, 200)}`))
      const last = readJson(VERSION, { at: 0 }).at
      if (Date.now() - last > config().versionHours * 3_600_000 && !active.has("version") && placeOf("version") !== undefined) {
        // The time counts from the end, so a pass that a restart stops goes on after it.
        const work = (slot) => makeVersion(slot, pool).finally(() => writeFileSync(VERSION, JSON.stringify({ at: Date.now() })))
        start({ number: "version", title: "Use the whole app and release staging" }, placeOf("version"), work)
      }
    }
    if (only === null && !producing && !active.has("version") && productionDue({ now: Date.now(), staged: readJson(STAGED), production: readJson(PRODUCTION) })) {
      producing = true
      makeProduction().then((outcome) => say(outcome), (error) => say(`the production release failed: ${reasonOf(error)}`)).finally(() => (producing = false))
    }
    if (only === null && !collecting) {
      // It runs beside the tickets and writes its own line, so a missing access or a down API stops nothing else.
      collecting = true
      dailyCases().finally(() => (collecting = false))
    }
    if (only === null && !sweeping) {
      // The stale lines, the unused files and the copies of main. It runs beside the tickets, and each repository with a hit gets one ticket.
      sweeping = true
      dailySweep().finally(() => (sweeping = false))
    }
    if (only === null && !intaking) {
      // The mail and the store reviews. It runs beside the tickets, and a missing access writes one line an hour.
      intaking = true
      hourlyIntake({ ask: intakeModel() }).finally(() => (intaking = false))
    }
    for (const ticket of queue) {
      if (placeOf(ticket.number) === undefined) break
      if (!activeWork(ticket.number) && (await waitsForRelease(ticket).catch(() => true))) {
        finished.set(ticket.number, Date.now() + PAUSE)
        continue
      }
      const slot = placeOf(ticket.number)
      if (slot === undefined) break
      start(ticket, slot, (place) => deliver(ticket, place, pool))
    }
    save()
    if (only !== null && active.size === 0) return
    await sleep(30_000)
  }
}

function status() {
  for (const entry of readJson(STATE, [])) console.log(`#${entry.ticket} ${entry.title} (${Math.round((Date.now() - Date.parse(entry.started)) / 60_000)} min)`)
  const log = join(ROOT, "logs", "factory.log")
  if (existsSync(log)) console.log(readFileSync(log, "utf8").trim().split("\n").slice(-25).join("\n"))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--status")) status()
  else {
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.on(signal, () => {
        stopAgents()
        process.exit(0)
      })
    }
    mkdirSync(join(ROOT, "runs"), { recursive: true })
    const option = process.argv.indexOf("--only")
    await main(option > 0 ? process.argv[option + 1].split(",").map(Number) : null)
  }
}
