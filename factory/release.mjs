#!/usr/bin/env node
/**
 * Releases what `main` has and an environment does not.
 *
 *   node factory/release.mjs staging [--dry-run]      the factory runs this by itself
 *   node factory/release.mjs production [--dry-run]   only with the owner present
 *
 * Production takes only what staging has, because a person can test that and each release workflow refuses any other commit.
 * The order is API, web, landing, Android, iPhone. Each step starts its GitHub workflow, waits for the result and reads the
 * version that the service then serves. The first failure stops the rest. Android and iPhone carry one version and one commit.
 */
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { liveHold, passedCommits, stateDirectory } from "../tools/lib/eval-hold.mjs"
import { REPOSITORIES, TEST_PATH, sleep } from "./shared.mjs"

/** The API paths that change what the assistant reads or does. Production takes them only after the evaluation passed on staging. */
const AI = /^src\/(Orbit\.Application\/Chat\/|Orbit\.Infrastructure\/AI\/|Orbit\.Infrastructure\/Services\/(Prompts\/|SystemPromptBuilder|AiIntentService|Agent(Catalog|Operation)|Pending|Conversation|ModelToolPayload))/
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
const TRACKS = { staging: "internal", production: "open" }
const COMMIT = /"commit":"([0-9a-f]{40})"|name="orbit-build" content="([0-9a-f]{40})"/

const gh = (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 26 }).trim()
const api = (path, filter) => JSON.parse(gh("api", path, "--jq", filter))

/** The commit that a service serves. A free staging service sleeps, so the first answers can be errors. */
async function servedCommit(url) {
  for (let tries = 0; tries < 12; tries += 1) {
    const text = await fetch(url, { signal: AbortSignal.timeout(30_000) }).then((answer) => answer.text(), () => "")
    const found = COMMIT.exec(text)
    if (found) return found[1] ?? found[2]
    await sleep(10_000)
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

/** The commit of the app that staging has on Android and on the iPhone. Null when the two differ. */
export function stagedApp(android, ios) {
  const [play, apple] = [android, ios].map((entries) => entries.find((entry) => entry.environment === "staging")?.sha ?? null)
  return play === apple ? play : null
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

/** Releases to one environment and returns a line for each step. */
export async function release(environment, { dryRun = false, say = console.log } = {}) {
  const done = []
  const tell = (line) => {
    say(`release ${environment}: ${line}`)
    done.push(line)
  }
  for (const service of SERVICES) {
    const live = await servedCommit(service.origins[environment])
    const target = environment === "production" ? await servedCommit(service.origins.staging) : greenCommit(service)
    if (!brings(service.repository, service.paths, live, target)) continue
    if (service.name === "api" && environment === "staging" && liveHold(stateDirectory(), Date.now())) {
      tell("api waits, because an evaluation of the AI runs on staging")
      continue
    }
    if (service.name === "api" && environment === "production" && brings(service.repository, AI, live, target) && !evaluated(target, passedCommits(stateDirectory()), compareOf(service.repository))) {
      throw new Error(`the AI changed and ${target.slice(0, 10)} has no passing evaluation. Run the ai-eval skill on staging first.`)
    }
    if (!dryRun) {
      await passed(start(service.repository, "release.yml", { environment, branch: "main", sha: target }))
      const serves = await servedCommit(service.origins[environment])
      if (serves !== target) throw new Error(`${service.name} serves ${serves} after the release of ${target}`)
    }
    tell(`${service.name} ${live.slice(0, 10)} to ${target.slice(0, 10)}`)
  }

  const records = (task) => api(`repos/${REPOSITORIES.ui}/deployments?task=${task}&per_page=100`, "[.[] | {sha, environment, payload}]")
  const [android, ios] = [records("android-release"), records("ios-release")]
  const target = environment === "production" ? stagedApp(android, ios) : greenCommit(SERVICES[1])
  if (!target) throw new Error("staging has two commits of the app, one on Android and one on the iPhone. Release staging first.")
  const live = android.find((entry) => entry.environment === environment)?.sha
  if (live && !brings(REPOSITORIES.ui, APP, live, target)) return done
  const { version, code, build } = nextMobile(android.map((entry) => entry.payload), ios.map((entry) => entry.payload))
  if (!dryRun) {
    const shared = { app_version: version, source_sha: target }
    const play = start(REPOSITORIES.ui, "android-release.yml", { ...shared, android_version_code: code, track: TRACKS[environment] })
    // The iPhone workflow looks for an Android run whose title already carries the version.
    await sleep(60_000)
    const apple = start(REPOSITORIES.ui, "ios-release.yml", { ...shared, build_number: build, variant: environment })
    await Promise.all([passed(play), passed(apple)])
  }
  tell(`Android ${version} (${code}) and iPhone ${version} (${build}) at ${target.slice(0, 10)}`)
  return done
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [environment, ...options] = process.argv.slice(2)
  if (!TRACKS[environment]) throw new Error("usage: node factory/release.mjs <staging|production> [--dry-run]")
  const done = await release(environment, { dryRun: options.includes("--dry-run") })
  if (done.length === 0) console.log(`${environment} already has everything`)
}
