#!/usr/bin/env node
/**
 * Releases what `main` has and an environment does not.
 *
 *   node factory/release.mjs staging [--dry-run]      the factory runs this by itself
 *   node factory/release.mjs production [--dry-run]   the factory runs this by itself once each night
 *   node factory/release.mjs production --critical "<reason>"   at any time, for a critical bug
 *
 * Production starts at most once in a night, and only between 22:00 and 06:00 America/Sao_Paulo. A critical bug goes at once:
 * the app does not open, a person cannot sign in or pay, a person loses data, the AI answers nobody, or private data is
 * visible to another person. `--dry-run` works at any time, and `--dry-run --at <time>` asks what would happen at that time.
 * The time of the last release comes from the GitHub deployments of the three services and of the phones. A release that
 * stopped half way goes on in the same night, because staging holds the same version as when it began.
 *
 * Production takes only what staging has, because a person can test that and each release workflow refuses any other commit.
 * The order is API, web, landing, Android, iPhone. Each step starts its GitHub workflow, waits for the result and reads the
 * version that the service then serves. The first failure stops the rest. Android and iPhone carry one version and one commit:
 * the newest commit that both phones had on staging, so a staging release that runs at the same time stops nothing.
 *
 * The App Store reviews one version at a time. While it does, Android goes out and the iPhone waits. A later night sends the
 * iPhone the version that Android has, or both take a newer one.
 *
 * Render suspends the free staging services when the free hours of the month end: https://render.com/docs/free
 * Then the web takes the commit that both phones have on staging, and the release records the reason. The API waits.
 */
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { passedCommits, stateDirectory } from "./gate.mjs"
import { REPOSITORIES, TEST_PATH, config, say as log, sleep } from "./shared.mjs"

/** The API paths that change what the assistant reads or does. Production takes them only after the evaluation passed. */
const AI = /^src\/(Orbit\.Api\/(appsettings\.json|Controllers\/(Ai|Chat)Controller)|Orbit\.Application\/(Chat|Common)\/|Orbit\.Infrastructure\/AI\/|Orbit\.Infrastructure\/Services\/(Prompts\/|SystemPromptBuilder|AiIntentService|Agent(Catalog|Operation)|Pending|Conversation|ModelToolPayload))/
const APP = /^(apps\/mobile|packages\/shared)\//
export const SERVICES = [
  {
    name: "api", repository: REPOSITORIES.api, gates: ["test.yml", "guards.yml"], paths: /^(src\/|Dockerfile$)/,
    origins: { staging: "https://api-staging.useorbit.org/health", production: "https://api.useorbit.org/health" },
  },
  {
    name: "web", repository: REPOSITORIES.ui, gates: ["test.yml", "guards.yml"], paths: /^(apps\/web|packages\/shared)\//,
    origins: { staging: "https://orbit-web-staging-eakn.onrender.com/api/health", production: "https://orbit-web-3qmv.onrender.com/api/health" },
  },
  {
    name: "landing", repository: REPOSITORIES.landing, gates: [], paths: /./,
    origins: { staging: "https://orbit-landing-staging.onrender.com", production: "https://useorbit.org" },
  },
]
/** `production` is the Google Play track that people install from. `open` was the track before the launch. */
const TRACKS = { staging: "internal", production: "production" }
const SUSPENDED = "Render suspended its staging service until the free hours come back"
const COMMIT = /"commit":"([0-9a-f]{40})"|name="orbit-build" content="([0-9a-f]{40})"/

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim()
export function readCommand(program, args) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return execFileSync(program, args, { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "pipe"] }).trim()
    } catch (error) {
      const detail = `${error.message} ${error.stderr ?? ""}`
      if (attempt >= 2 || !/unexpected EOF|connection reset|connection refused|timed out|TLS handshake timeout|temporary failure|HTTP 5\d\d/i.test(detail)) throw error
      console.error(`release: GitHub read failed, retrying (${attempt + 1}/2)`)
    }
  }
}
const api = (path, filter) => JSON.parse(readCommand("gh", ["api", path, "--jq", filter]))

/** The commit that a service serves, or null when Render suspended it. A free staging service sleeps, so the first answers can be errors. */
export async function servedCommit(url, { get = fetch, pause = () => sleep(10_000) } = {}) {
  for (let tries = 0; tries < 12; tries += 1) {
    const answer = await get(url, { signal: AbortSignal.timeout(30_000) }).catch(() => null)
    if (answer?.headers.get("x-render-routing") === "suspend") return null
    const found = COMMIT.exec((await answer?.text().catch(() => "")) ?? "")
    if (found) return found[1] ?? found[2]
    await pause()
  }
  throw new Error(`${url} does not say which commit it serves`)
}

/** The newest commit of `main` whose complete suites passed. `runs` lists the green commits of each suite. */
export const newestGreen = (commits, runs) => commits.find((sha) => runs.every((green) => green.includes(sha))) ?? null

function greenCommit({ repository, gates }) {
  const commits = api(`repos/${repository}/commits?sha=main&per_page=100`, "[.[].sha]")
  const runs = gates.map((gate) => api(`repos/${repository}/actions/workflows/${gate}/runs?branch=main&status=success&per_page=100`, "[.workflow_runs[].head_sha]"))
  const sha = newestGreen(commits, runs)
  if (sha === null) throw new Error(`${repository} has no commit on main with green ${gates.join(" and ")}`)
  return sha
}

/** True when `to` is ahead of `from` with a file that matches, tests aside. GitHub lists at most 300 files, so a full list counts as a match. */
function brings(repository, paths, from, to) {
  if (from === to) return false
  const { ahead, files } = api(`repos/${repository}/compare/${from}...${to}`, "{ahead: .ahead_by, files: [.files[]?.filename]}")
  return ahead > 0 && (files.length >= 300 || files.some((file) => paths.test(file) && !TEST_PATH.test(file)))
}

/**
 * True when `target` holds the AI code of a commit whose evaluation passed: that commit is `target` or an older commit of
 * its history, and no commit since then changed an AI path. A change outside the AI needs no new paid evaluation.
 * `compare(from, to)` gives the `status` and the changed `files` of the GitHub compare of the two commits.
 */
export function evaluated(target, passed, compare) {
  return passed.some((commit) => {
    if (commit === target) return true
    const { status, files } = compare(commit, target)
    return status === "ahead" && files.length < 300 && !files.some((file) => AI.test(file) && !TEST_PATH.test(file))
  })
}

const compareOf = (repository) => (from, to) => api(`repos/${repository}/compare/${from}...${to}`, "{status: .status, files: [.files[]?.filename]}")

/**
 * The newest commit of the app that staging had on Android and on the iPhone, from the records, newest first. A staging release
 * that still builds the iPhone, or an iPhone build that failed, leaves the two phones on different commits for a while, and then
 * production takes the last commit that both phones had. Null when the phones never shared a commit on staging.
 */
export function stagedApp(android, ios) {
  const apple = new Set(ios.filter((entry) => entry.environment === "staging").map((entry) => entry.sha))
  return android.find((entry) => entry.environment === "staging" && apple.has(entry.sha))?.sha ?? null
}

/** The commit that production takes, or null when the service waits. `staged` is null when Render suspended the staging service. */
export const productionTarget = ({ name, staged, app }) => staged ?? (name === "web" ? app : null)

/** The step of `ios-release.yml` that stops the run while the App Store reviews an older version. */
export const REVIEW_STEP = "Refuse while a version waits for App Store review"

/**
 * What the phones take in one environment, or null when both have the app. An iPhone that missed the version of Android takes
 * that version from the same commit. `changed(from, to)` tells if the app differs between two commits.
 */
export function phonePlan({ android, ios, environment, app, changed }) {
  const [play, apple] = [android, ios].map((entries) => entries.find((entry) => entry.environment === environment))
  const next = nextMobile(android.map((entry) => entry.payload), ios.map((entry) => entry.payload))
  if (!play || changed(play.sha, app)) return { sha: app, ...next }
  if (!apple || changed(apple.sha, play.sha)) return { sha: play.sha, version: play.payload.app_version, code: null, build: next.build }
  return null
}

/** The next shared version and the build counters, from the records of the past releases. */
export function nextMobile(android, ios) {
  const versions = [...android, ...ios].map((entry) => entry.app_version.split(".").map(Number))
  const [major, minor, patch] = versions.sort((a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2])[0]
  return {
    version: `${major}.${minor}.${patch + 1}`,
    code: Math.max(...android.map((entry) => Number(entry.android_version_code))) + 1,
    build: Math.max(...ios.map((entry) => Number(entry.ios_build_number))) + 1,
  }
}

const start = (repository, workflow, inputs) => {
  const fields = Object.entries(inputs).flatMap(([name, value]) => ["-f", `${name}=${value}`])
  const id = /runs\/(\d+)/.exec(gh("workflow", "run", workflow, "-R", repository, "--ref", "main", ...fields))?.[1]
  if (!id) throw new Error(`${workflow} gave no run`)
  return { repository, id, url: `https://github.com/${repository}/actions/runs/${id}` }
}

async function passed({ repository, id, url }) {
  for (;;) {
    const run = api(`repos/${repository}/actions/runs/${id}`, "{status, conclusion}")
    if (run.status === "completed" && run.conclusion === "success") return
    if (run.status === "completed") throw new Error(`${url} ended as ${run.conclusion}`)
    await sleep(20_000)
  }
}


// ---------------------------------------------------------------- the pace of production

const rulesOf = () => config().release
const zoneParts = (at, zone) =>
  Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    .formatToParts(at).map(({ type, value }) => [type, value]))
const dayAfter = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** True between `from` and `to` o'clock of the zone, midnight inside. */
export function inWindow(at, { zone, from, to } = rulesOf()) {
  const hour = Number(zoneParts(at, zone).hour)
  return hour >= from || hour < to
}

/** The local date on which the night of `at` began, or null outside the window. A release at 02:00 on Tuesday belongs to the night of Monday. */
export function nightOf(at, rules = rulesOf()) {
  if (!inWindow(at, rules)) return null
  const { year, month, day, hour } = zoneParts(at, rules.zone)
  const date = `${year}-${month}-${day}`
  return Number(hour) < rules.to ? dayAfter(date, -1) : date
}

/** The moment at which the night of a local date begins. */
export function nightStart(date, { zone, from } = rulesOf()) {
  const guess = Date.parse(`${date}T${String(from).padStart(2, "0")}:00:00Z`)
  const { year, month, day, hour, minute } = zoneParts(guess, zone)
  return guess - (Date.UTC(year, month - 1, day, hour, minute) - guess)
}

const local = (at, rules = rulesOf()) => `${new Intl.DateTimeFormat("sv-SE", { timeZone: rules.zone, dateStyle: "short", timeStyle: "short" }).format(at)} ${rules.zone}`

/**
 * Whether a production release may start at `now`. `deployments` are the GitHub deployments of the three services and of the
 * phones, each `{ environment, at }` with `at` in milliseconds. Only a deployment inside a night counts, so a critical release
 * at noon does not use the release of the night. A night that already has a production deployment may go on, because a release
 * that stopped half way has not made a second release, until staging got a deployment after the first one: then it is a new version.
 */
export function pace({ now, critical = null, deployments, rules = rulesOf() }) {
  if (critical) return { go: true, critical: true, why: `critical bug: ${critical}` }
  if (!inWindow(now, rules)) {
    const date = zoneParts(now, rules.zone)
    const next = nightStart(`${date.year}-${date.month}-${date.day}`, rules)
    return { go: false, next, why: `production releases only between ${rules.from}:00 and ${String(rules.to).padStart(2, "0")}:00 ${rules.zone}. The next release can start at ${local(next, rules)}` }
  }
  const night = nightOf(now, rules)
  const tonight = deployments.filter((entry) => entry.environment === "production" && nightOf(entry.at, rules) === night)
  if (tonight.length === 0) return { go: true, why: "no release yet in this night" }
  const began = Math.min(...tonight.map((entry) => entry.at))
  if (deployments.some((entry) => entry.environment === "staging" && entry.at > began)) {
    const next = nightStart(dayAfter(night, 1), rules)
    return { go: false, next, why: `production released at ${local(began, rules)} and staging has a newer version since then. The next release can start at ${local(next, rules)}` }
  }
  return { go: true, resumed: true, why: `the release of ${local(began, rules)} goes on` }
}

/** The GitHub deployments of the three services and of the phones, with the time of each. */
export function readDeployments() {
  return Object.values(REPOSITORIES).flatMap((repository) =>
    api(`repos/${repository}/deployments?per_page=100`, "[.[] | {environment, at: .created_at}]")
      .filter(({ environment }) => environment === "production" || environment === "staging")
      .map(({ environment, at }) => ({ environment, at: Date.parse(at) })))
}

/** True when the run of the iPhone stopped only because the App Store reviews an older version. */
const inReview = ({ repository, id }) =>
  api(`repos/${repository}/actions/runs/${id}/jobs`, '[.jobs[].steps[]? | select(.conclusion == "failure") | .name]').includes(REVIEW_STEP)

/** Releases to one environment and returns a line for each step. */
export async function release(environment, { dryRun = false, say = console.log, critical = null, now = Date.now() } = {}) {
  const done = []
  const tell = (line) => {
    say(`release ${environment}: ${line}`)
    done.push(line)
  }
  if (environment === "production") {
    const allowed = pace({ now, critical, deployments: readDeployments() })
    say(`release production: ${allowed.go ? "may start" : dryRun ? "may not start now, and this is a dry run" : "stops"}: ${allowed.why}`)
    if (!allowed.go && !dryRun) throw new Error(allowed.why)
  }
  const records = (task) => api(`repos/${REPOSITORIES.ui}/deployments?task=${task}&per_page=100`, "[.[] | {sha, environment, payload}]")
  const [android, ios] = [records("android-release"), records("ios-release")]
  const app = environment === "production" ? stagedApp(android, ios) : greenCommit(SERVICES[1])
  if (environment === "production" && app) {
    const [play, apple] = [android, ios].map((entries) => entries.find((entry) => entry.environment === "staging").sha)
    if (play !== app || apple !== app) say(`release production: staging has ${play.slice(0, 10)} on Android and ${apple.slice(0, 10)} on the iPhone, so the phones take ${app.slice(0, 10)}, the newest commit that both had on staging`)
  }
  for (const service of SERVICES) {
    const live = await servedCommit(service.origins[environment])
    if (live === null && environment === "production") throw new Error(`Render suspended ${service.name} on production`)
    const staged = environment === "production" ? await servedCommit(service.origins.staging) : live
    const target = environment === "production" ? productionTarget({ name: service.name, staged, app }) : live && greenCommit(service)
    if (target === null) {
      tell(`${service.name} waits, because ${SUSPENDED}`)
      continue
    }
    if (!brings(service.repository, service.paths, live, target)) continue
    // Only the API waits. The web and the phones that do not need the new API code go out.
    if (service.name === "api" && environment === "production" && brings(service.repository, AI, live, target) && !evaluated(target, passedCommits(stateDirectory()), compareOf(service.repository))) {
      tell(`api waits, because the AI changed and ${target.slice(0, 10)} has no passing evaluation. Run node factory/evaluate.mjs on that commit, then release again`)
      continue
    }
    if (!dryRun) {
      const reason = staged === null ? { force_unstaged: true, override_reason: `${SUSPENDED}. Every suite passed on this commit, and both phones have it on staging.` } : {}
      await passed(start(service.repository, "release.yml", { environment, branch: "main", sha: target, ...reason }))
      const serves = await servedCommit(service.origins[environment])
      if (serves !== target) throw new Error(`${service.name} serves ${serves} after the release of ${target}`)
    }
    tell(`${service.name} ${live.slice(0, 10)} to ${target.slice(0, 10)}`)
  }

  if (!app) throw new Error("staging never had one commit of the app on both Android and the iPhone. Release staging first.")
  const plan = phonePlan({ android, ios, environment, app, changed: (from, to) => brings(REPOSITORIES.ui, APP, from, to) })
  if (plan === null) return done
  const { version, code, build, sha } = plan
  let sent = true
  if (!dryRun) {
    const shared = { app_version: version, source_sha: sha }
    const play = code === null ? null : start(REPOSITORIES.ui, "android-release.yml", { ...shared, android_version_code: code, track: TRACKS[environment] })
    // The iPhone workflow looks for an Android run whose title already carries the version.
    if (play) await sleep(60_000)
    const apple = start(REPOSITORIES.ui, "ios-release.yml", { ...shared, build_number: build, variant: environment })
    const reviewed = passed(apple).catch((error) => {
      if (!inReview(apple)) throw error
      sent = false
    })
    await Promise.all([play && passed(play), reviewed])
  }
  if (code !== null) tell(`Android ${version} (${code}) at ${sha.slice(0, 10)}`)
  tell(sent ? `iPhone ${version} (${build}) at ${sha.slice(0, 10)}` : `iPhone waits, because the App Store still reviews an older version. It takes ${version} or a newer one after that`)
  return done
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [environment, ...options] = process.argv.slice(2)
  const usage = 'usage: node factory/release.mjs <staging|production> [--dry-run] [--critical "<reason>"]'
  if (!TRACKS[environment]) throw new Error(usage)
  const flag = options.indexOf("--critical")
  const critical = flag < 0 ? null : (options[flag + 1] ?? "").trim()
  if (flag >= 0 && (!critical || critical.startsWith("--"))) throw new Error(`--critical needs the reason. ${usage}`)
  if (critical && environment !== "production") throw new Error(`--critical is for production. ${usage}`)
  const dryRun = options.includes("--dry-run")
  const clock = options.indexOf("--at")
  const now = clock < 0 ? Date.now() : Date.parse(options[clock + 1])
  if (clock >= 0 && (!dryRun || Number.isNaN(now))) throw new Error(`--at takes a time such as 2026-12-23T01:00:00Z, and only with --dry-run. ${usage}`)
  if (critical) log(`release production: critical bug, so the pace of the night does not apply: ${critical}`)
  const done = await release(environment, { dryRun, critical, say: log, now }).catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
  if (done.length === 0) console.log(`${environment} already has everything`)
}
