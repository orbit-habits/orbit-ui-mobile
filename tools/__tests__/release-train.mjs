/** Table tests of the release train: a simulated GitHub, the exact dispatches and the saved state. No network. */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, relative } from "node:path"

import { load } from "js-yaml"

import { HOLD_FILE, recordGate } from "../lib/eval-hold.mjs"
import { appStoreBuildNumber, CADENCE_MS, dispatchArguments, healthUrl, manualStepsOf, nextAction, readTrainState, realPorts, releaseTick, requestTrain, RETRY_MS, needsTerraformFirst, trainSummary, TRAIN_FILE } from "../lib/release-train.mjs"
import { scenario } from "./_drive-tick.mjs"
import { T, root, same, toolPath } from "./_harness.mjs"

const FIXTURE = JSON.parse(readFileSync(new URL("./release-train-fixture.json", import.meta.url), "utf8"))
const START = Date.parse("2026-11-25T12:00:00Z")
const TICK = 2 * 60 * 1000
const HOUR = 60 * 60 * 1000
const sha = (letter) => letter.repeat(40)
const OLD = { api: sha("1"), web: sha("2"), landing: sha("3"), android: sha("4") }
const NEW = { api: sha("a"), web: sha("b"), landing: sha("c"), android: sha("d") }
const REPOS = { api: "orbit-api", web: "orbit-ui-mobile", landing: "orbit-landing-page", android: "orbit-ui-mobile" }

const OWNER = "thomasluizon"
const SLUG_NAMES = { api: "orbit-api", ui: "orbit-ui-mobile", landing: "orbit-landing-page" }
/** The slug port of a test: the owner that a checkout reads from its git remote, and the repository name of each key. */
const slugsOf = (owner) => (key) => `${owner}/${SLUG_NAMES[key]}`

const planEntry = (name, owner = OWNER, { needs = true, commits = [{ sha: NEW[name], message: `change ${name} (#${name.length})` }], deployed = OLD[name], planned = NEW[name] } = {}) => ({
  name, repo: REPOS[name], branch: "main", headSha: planned, deployedSha: deployed, commits, needsRelease: needs, plannedSha: planned,
  ...(name === "android" ? { track: "open" } : { dispatchCommand: `gh workflow run release.yml --repo ${owner}/${REPOS[name]} --ref main -f environment=production -f branch='main' -f sha=${planned}` }),
})
const planOf = (overrides = {}, owner = OWNER) => ({ environment: "production", branch: "main", services: ["api", "web", "landing", "android"].map((name) => planEntry(name, owner, overrides[name] ?? {})) })

let sequence = 0

/** A simulated world. A dispatch makes one completed run; `outcomes` overrides the answer for one step key `<workflow>:<field>`. */
const world = ({ owner = OWNER, plan = planOf({}, owner), files = {}, manual = {}, outcomes = {}, noCredentials = false, codes = 700, builds = { staging: 41, production: 8 }, landingDeployed = true, mainMoves = {} } = {}) => {
  const stateDir = join(root, `release-train-${++sequence}`)
  mkdirSync(stateDir, { recursive: true })
  const events = []
  const tickets = { bugs: [], holds: [] }
  const main = { api: NEW.api, ui: NEW.web, landing: NEW.landing }
  const runs = new Map()
  let counter = 5000
  const clock = { now: START }
  const makePorts = () => ({
    slug: slugsOf(owner),
    plan: async () => { events.push("plan"); return structuredClone(plan) },
    wake: async (urls) => { events.push(`wake ${urls.length}`) },
    mainHead: async (key) => main[key],
    changedFiles: async (service, base, head) => files[service] === undefined ? ["apps/web/a.ts", "apps/mobile/b.ts", "src/Orbit.Api/c.cs"] : files[service],
    manualSteps: async (service) => manual[service] ?? [],
    dispatch: async (args) => {
      events.push(`dispatch ${args.slice(2).join(" ")}`)
      const workflow = args[2]
      const key = args.includes("orbit-api") || args.some((item) => item.endsWith("/orbit-api")) ? "api" : args.some((item) => item.endsWith("/orbit-landing-page")) ? "landing" : "ui"
      const value = (name) => args.find((item) => item.startsWith(`${name}=`))?.split("=")[1]
      const title = workflow === "android-release.yml" ? `Android Release ${value("app_version")} (${value("android_version_code")}) to ${value("track")} on main${value("source_sha") ? ` at ${value("source_sha")}` : ""}` : `${workflow} ${value("environment") ?? value("variant") ?? ""}`
      const run = { ...FIXTURE.run, databaseId: ++counter, headSha: main[key], createdAt: new Date(clock.now).toISOString(), url: `https://github.com/run/${counter}`, displayTitle: title }
      const list = runs.get(`${key}:${workflow}`) ?? []
      list.push(run)
      runs.set(`${key}:${workflow}`, list)
      if (mainMoves[workflow]) main[key] = sha("f")
      return run.databaseId
    },
    listRuns: async (key, workflow) => structuredClone(runs.get(`${key}:${workflow}`) ?? (workflow === "android-release.yml" ? [{ ...FIXTURE.run, headSha: OLD.android, createdAt: "2026-11-01T00:00:00Z", displayTitle: `Android Release 1.4.0 (${codes}) to open on main` }] : [])),
    listMainRuns: async () => [],
    runStatus: async (key, runId) => {
      const run = [...runs.values()].flat().find((entry) => entry.databaseId === runId)
      return { status: run.status, conclusion: run.conclusion, url: run.url, headSha: run.headSha }
    },
    runStarted: async () => outcomes.started ?? true,
    runJobs: async (key, runId) => {
      if (outcomes.jobs instanceof Error) throw outcomes.jobs
      return structuredClone(outcomes.jobs?.(key, runId) ?? [{ name: { api: "prepare", ui: "build", landing: "Release production landing" }[key], conclusion: "success", steps: [{ name: "Set up job", conclusion: "success" }] }])
    },
    failedLog: async () => outcomes.failedLog ?? "step failed",
    waitRelease: async (options) => {
      events.push(`verify ${options.repo} ${options.workflow} ${options.serviceUrl ?? ""}`.trim())
      const run = [...runs.values()].flat().find((entry) => entry.databaseId === options.run)
      const answer = outcomes.wait?.(options, run)
      return answer ?? { code: 0, result: { reason: "SUCCESS", url: run.url } }
    },
    landingDeployed: async () => landingDeployed,
    mobilePlan: async (environment) => ({ environment, nextVersion: environment === "production" ? "1.5.0" : "1.4.1" }),
    newestAndroidCode: async () => codes,
    iosBuildNumber: async (variant) => {
      if (noCredentials) throw Object.assign(new Error("the App Store Connect credentials are not in the driver environment"), { code: "NO_CREDENTIALS" })
      return builds[variant] + 1
    },
  })
  const lines = []
  const context = (ports, { dryRun = false } = {}) => ({
    ports, stateDir, now: () => clock.now, dryRun, log: (line) => lines.push(line),
    tickets: {
      bug: async (input) => { tickets.bugs.push(input); return 900 + tickets.bugs.length },
      hold: async (input) => { tickets.holds.push(input); return 800 + tickets.holds.length },
    },
  })
  let ports = makePorts()
  const tick = async (options) => {
    const before = events.filter((event) => event.startsWith("dispatch") || event.startsWith("verify")).length
    await releaseTick(context(ports, options))
    const acted = events.filter((event) => event.startsWith("dispatch") || event.startsWith("verify")).length - before
    clock.now += TICK
    return acted
  }
  /** Ticks until the train ends or the limit passes. Returns the highest count of dispatches and checks in one tick. */
  const drain = async (limit = 80) => {
    let most = 0
    for (let count = 0; count < limit; count++) {
      most = Math.max(most, await tick())
      const { train } = readTrainState(stateDir)
      if (train && train.status !== "running" && (train.status === "complete" || train.bug !== null)) break
    }
    return most
  }
  return { stateDir, events, tickets, main, runs, clock, lines, tick, drain, restart: () => { ports = makePorts() }, ports: () => ports, context, state: () => readTrainState(stateDir) }
}

const dispatchesOf = (events) => events.filter((event) => event.startsWith("dispatch"))
const releaseDispatches = (events) => dispatchesOf(events).filter((event) => event.startsWith("dispatch release.yml")).map((event) => `${event.match(/orbit-[a-z-]+/)[0]} ${event.match(/environment=(\w+)/)[1]}`)

/** A train under another owner dispatches and verifies only against the slugs that the ports read. No literal owner is in the code. */
const ownerCases = async () => {
  const moved = world({ owner: "acme" })
  await moved.drain()
  const targets = moved.events.filter((event) => event.startsWith("dispatch") || event.startsWith("verify")).flatMap((event) => event.match(/(?<![\w\/:.-])[a-z-]+\/orbit-(?:api|ui-mobile|landing-page)\b/g) ?? [])
  T("release-train: a train under another owner dispatches and verifies only against that owner", moved.state().train.status === "complete" && targets.length > 0 && targets.every((target) => target.startsWith("acme/")), targets.join(" "))
  const slug = slugsOf("acme")
  const command = `gh workflow run release.yml --repo acme/orbit-api --ref main -f environment=production -f branch='main' -f sha=${NEW.api}`
  same("release-train: the pinned command of the other owner gives its slug and the command of the first owner gives null", [dispatchArguments(command, "staging", NEW.api, slug)?.[4], dispatchArguments(command.replace("acme", OWNER), "staging", NEW.api, slug)], ["acme/orbit-api", null])
  const unnamed = world()
  const { slug: _slug, ...portsWithoutSlug } = unnamed.ports()
  let refusal = null
  try { await releaseTick(unnamed.context(portsWithoutSlug)) } catch (error) { refusal = error.message }
  same("release-train: a port set with no slug port stops the tick before it plans, dispatches or writes the train",
    [/slug/.test(refusal ?? ""), unnamed.events.length, existsSync(join(unnamed.stateDir, TRAIN_FILE))], [true, 0, false])
}

const fullTrainCases = async () => {
  const w = world()
  const most = await w.drain()
  same("release-train: one train releases API, web, landing, then mobile, staging then production, with no owner input",
    w.events.filter((event) => !event.startsWith("plan") && !event.startsWith("wake")).map((event) => event.replace(/ --repo \S+/g, "").replace(/ --ref main/g, "").replace(/ -f /g, " ").replace(/branch=main /, "").replace(/ source_sha=\w+/, "").replace(/sha=\w+/, "").trim()),
    [
      "dispatch release.yml environment=staging",
      "verify thomasluizon/orbit-api release https://api-staging.useorbit.org",
      "dispatch release.yml environment=production",
      "verify thomasluizon/orbit-api release https://api.useorbit.org",
      "dispatch release.yml environment=staging",
      "verify thomasluizon/orbit-ui-mobile release https://orbit-web-staging-eakn.onrender.com",
      "dispatch release.yml environment=production",
      "verify thomasluizon/orbit-ui-mobile release https://orbit-web-3qmv.onrender.com",
      "dispatch release.yml environment=staging",
      "verify thomasluizon/orbit-landing-page release https://orbit-landing-staging.onrender.com",
      "dispatch release.yml environment=production",
      "verify thomasluizon/orbit-landing-page release https://useorbit.org",
      "dispatch android-release.yml app_version=1.5.0 android_version_code=701 track=internal",
      "verify thomasluizon/orbit-ui-mobile android",
      "dispatch ios-release.yml variant=staging app_version=1.5.0 build_number=42",
      "dispatch android-release.yml app_version=1.5.0 android_version_code=702 track=open",
      "verify thomasluizon/orbit-ui-mobile android",
      "dispatch ios-release.yml variant=production app_version=1.5.0 build_number=9",
    ])
  // GitHub refuses a dispatch with an input that the workflow does not declare (HTTP 422), so each -f name must be a declared input.
  const declared = Object.keys(load(readFileSync(toolPath("../.github/workflows/android-release.yml"), "utf8")).on.workflow_dispatch.inputs)
  const sent = w.events.filter((event) => event.startsWith("dispatch") && event.includes(" android-release.yml ")).flatMap((event) => [...event.matchAll(/ -f (\w+)=/g)].map((match) => match[1]))
  T("release-train: every input that the train sends to android-release.yml is declared there", sent.length > 0 && sent.every((name) => declared.includes(name)), `sent ${[...new Set(sent)]}, declared ${declared}`)
  const { train } = w.state()
  same("release-train: the train completes and every step is verified", [train.status, train.steps.map((step) => step.state)], ["complete", Array(10).fill("verified")])
  same("release-train: staging and production of the mobile release share the version and the commit", [train.mobile.appVersion, train.mobile.sha, train.steps.filter((step) => step.kind !== "release").map((step) => step.plannedSha)], ["1.5.0", NEW.android, Array(4).fill(NEW.android)])
  T("release-train: each tick makes at most one dispatch or one check", most <= 1, `most ${most}`)
  const apiStaging = w.events.findIndex((event) => event.startsWith("dispatch release.yml") && event.includes("orbit-api") && event.includes("environment=staging"))
  T("release-train: the API staging release is the first dispatch and uses the planned SHA", apiStaging === w.events.findIndex((event) => event.startsWith("dispatch")) && w.events[apiStaging].includes(`sha=${NEW.api}`), w.events[apiStaging])
  same("release-train: each release step logs one release line with the service, the environment, the planned SHA and the run link", w.lines.filter((line) => line.includes(" release api staging ") && line.endsWith(" verified")).map((line) => line.split(" ").slice(1).join(" ")), [`release api staging ${NEW.api} https://github.com/run/5001 verified`])
  T("release-train: the summary names the newest train", trainSummary(w.stateDir).includes("complete") && trainSummary(w.stateDir).includes("ios-production verified"), trainSummary(w.stateDir))
}

/** The release loop of the driver ticks each 60 seconds: a step whose run ended moves to verified on the next tick, whatever else the driver does. */
const loopCases = async () => {
  const w = world()
  await releaseTick(w.context(w.ports()))
  const dispatched = w.state().train.steps[0].state
  w.clock.now += 60 * 1000
  await releaseTick(w.context(w.ports()))
  same("release-train: a step whose run ended is verified on the release tick 60 seconds after its dispatch", [dispatched, w.state().train.steps[0].state], ["dispatched", "verified"])
}

const cadenceCases = async () => {
  const w = world()
  await w.drain()
  const plans = () => w.events.filter((event) => event === "plan").length
  const before = plans()
  w.clock.now += HOUR
  await w.tick()
  same("release-train: no train starts within 4 hours of the end of the previous train", plans(), before)
  const { lastEndedAt } = w.state()
  w.clock.now = lastEndedAt + CADENCE_MS + TICK
  await w.tick()
  T("release-train: a new train starts after the cadence when a service needs a release", plans() === before + 1 && w.state().train.id !== w.state().train.steps[0].id && w.state().train.status === "running")
  const second = w.events.filter((event) => event.startsWith("dispatch")).length
  const planned = plans()
  await w.tick()
  same("release-train: a running train never plans another train", plans(), planned)
  T("release-train: the new train dispatches in order, so two trains never run at once", w.events.filter((event) => event.startsWith("dispatch")).length >= second)

  const idle = world({ plan: planOf({ api: { needs: false }, web: { needs: false }, landing: { needs: false }, android: { needs: false } }) })
  await idle.tick()
  same("release-train: a plan with no release makes no train and no dispatch", [idle.state().train, dispatchesOf(idle.events)], [null, []])
}

const failureCases = async () => {
  const w = world({ outcomes: { wait: (options) => (options.serviceUrl?.includes("api-staging") ? { code: 1, result: { reason: "FAILED", url: "https://github.com/run/5001" } } : null) } })
  await w.drain()
  const { train } = w.state()
  same("release-train: a failed staging step stops the train at that service with no later dispatch", [releaseDispatches(w.events), train.status, train.stoppedAt], [["orbit-api staging"], "stopped", "api-staging"])
  same("release-train: a stopped train files one Bug ticket with the run link, the step and the error", [w.tickets.bugs.length, w.tickets.bugs[0].repoKey, w.tickets.bugs[0].body.split("\n").some((line) => line === "Run: https://github.com/run/5001"), w.tickets.bugs[0].body.includes("api-staging"), w.tickets.bugs[0].body.includes("FAILED")], [1, "api", true, true, true])
  for (let count = 0; count < 5; count++) await w.tick()
  same("release-train: later ticks of a stopped train file no second ticket and dispatch nothing", [w.tickets.bugs.length, releaseDispatches(w.events).length], [1, 1])

  const later = world({ outcomes: { wait: (options) => (options.serviceUrl === "https://api.useorbit.org" ? { code: 1, result: { reason: "FAILED" } } : null) } })
  await later.drain()
  same("release-train: a failed production step stops before web and files its Bug ticket against the API", [releaseDispatches(later.events), later.tickets.bugs[0].repoKey], [["orbit-api staging", "orbit-api production"], "api"])

  const dispatchFails = world()
  const failing = dispatchFails.ports()
  failing.dispatch = async () => { throw new Error("gh workflow run failed: HTTP 422") }
  await dispatchFails.drain()
  same("release-train: a failed dispatch stops the train and files one Bug ticket", [dispatchFails.state().train.status, dispatchFails.tickets.bugs.length, dispatchFails.state().train.steps[0].reason.includes("HTTP 422")], ["stopped", 1, true])

  const ceiling = world({ outcomes: { wait: () => ({ code: 3, result: { reason: "CEILING" } }) } })
  await ceiling.drain()
  same("release-train: a wait-release ceiling stops the train at that service", [ceiling.state().train.status, ceiling.state().train.stoppedAt, releaseDispatches(ceiling.events)], ["stopped", "api-staging", ["orbit-api staging"]])

  const extra = world({ landingDeployed: false })
  await extra.drain()
  same("release-train: a landing release with no successful GitHub Deployment stops the train", [extra.state().train.stoppedAt, extra.state().train.steps.find((step) => step.id === "android-staging").state], ["landing-staging", "pending"])

  const bigApi = world({ files: { api: null } })
  recordGate(bigApi.stateDir, { apiCommit: NEW.api, status: "pass" })
  await bigApi.drain()
  same("release-train: an API compare with an incomplete file list still releases the API, because release.yml checks migrations from git", [bigApi.state().train.steps.filter((step) => step.state === "held").map((step) => step.id), bigApi.state().train.status, releaseDispatches(bigApi.events).filter((entry) => entry.startsWith("orbit-api")), releaseDispatches(bigApi.events).length], [[], "complete", ["orbit-api staging", "orbit-api production"], 6])
  const bigUi = world({ files: { ui: null } })
  await bigUi.drain()
  same("release-train: a UI compare with an incomplete file list releases web and mobile", [bigUi.state().train.status, releaseDispatches(bigUi.events).length, bigUi.events.some((event) => event.startsWith("dispatch android-release.yml"))], ["complete", 6, true])

  const unique = world()
  const original = unique.ports().dispatch
  unique.ports().dispatch = async (args) => { await original(args); await original(args) }
  await unique.drain()
  same("release-train: two matching new runs stop the train, because no run is unique", [unique.state().train.stoppedAt, unique.state().train.steps[0].reason.includes("no run is unique")], ["api-staging", true])

  const absent = world()
  absent.ports().dispatch = async (args) => { absent.events.push(`dispatch ${args.slice(2).join(" ")}`) }
  await absent.drain()
  same("release-train: a dispatch with no new run stops the train after the wait", [absent.state().train.stoppedAt, absent.state().train.steps[0].reason], ["api-staging", "no unique new run appeared for the dispatch"])

  const settle = world({ outcomes: { wait: (options) => (options.serviceUrl?.includes("api-staging") ? { code: 1, result: { reason: "READ_ERROR", error: "Service verification returned HTTP 429" } } : null) } })
  let attempts = 0
  const waiting = settle.ports().waitRelease
  settle.ports().waitRelease = async (options) => (++attempts < 3 ? waiting(options) : { code: 0, result: { reason: "SUCCESS" } })
  await settle.drain()
  T("release-train: a staging health answer that fails while the service wakes retries the verification and then passes", settle.state().train.status === "complete" && settle.events.filter((event) => event.startsWith("wake")).length >= 4, JSON.stringify(settle.state().train.steps[0]))

  const never = world({ outcomes: { wait: (options) => (options.serviceUrl?.includes("api-staging") ? { code: 1, result: { reason: "READ_ERROR", error: "HTTP 429" } } : null) } })
  await never.drain()
  same("release-train: a staging verification that never settles stops the train after 3 checks", [never.state().train.stoppedAt, never.state().train.steps[0].checks], ["api-staging", 3])
}

/** A dispatch whose answer is lost. GitHub applied it or not, and only the listed runs tell which. */
const lostDispatchCases = async () => {
  const lost = "gh workflow run release.yml failed: unexpected end of JSON input"
  /** A world where every dispatch that `fails` names throws `error`, after it made its run when `applied`. */
  const losing = ({ applied, fails = () => true, error = lost, ...options }) => {
    const w = world(options)
    const dispatch = w.ports().dispatch
    w.ports().dispatch = async (args) => {
      if (!fails(args)) return dispatch(args)
      if (applied) await dispatch(args)
      else w.events.push(`dispatch ${args.slice(2).join(" ")}`)
      throw new Error(error)
    }
    return w
  }

  const found = losing({ applied: true })
  await found.drain()
  same("release-train: a lost answer to an applied dispatch finds its run, so the train completes with each dispatch made once",
    [found.state().train.status, found.tickets.bugs.length, dispatchesOf(found.events).length], ["complete", 0, 10])

  const absent = losing({ applied: false })
  await absent.tick()
  const first = absent.state().train.steps[0].state
  await absent.drain()
  same("release-train: a failed dispatch with no run stops the train only after it looked for the run",
    [first, absent.state().train.stoppedAt, absent.state().train.steps[0].reason, dispatchesOf(absent.events).length], ["dispatched", "api-staging", `dispatch failed: ${lost}`, 1])

  const declined = "gh workflow run release.yml failed: HTTP 422: Workflow does not have 'workflow_dispatch' trigger"
  const refused = losing({ applied: false, error: declined })
  await refused.tick()
  same("release-train: a dispatch that GitHub refuses with HTTP 4xx stops the train at once, with no look for a run",
    [refused.state().train.status, refused.state().train.stoppedAt, refused.state().train.steps[0].state, refused.state().train.steps[0].reason], ["stopped", "api-staging", "failed", `dispatch failed: ${declined}`])

  const beside = losing({ applied: false, fails: (args) => args.includes("environment=production") })
  await beside.tick()
  await beside.tick()
  beside.clock.now = START
  await beside.drain()
  same("release-train: the run of an earlier step is never the run of a lost dispatch",
    [beside.state().train.stoppedAt, beside.state().train.steps[1].reason], ["api-production", `dispatch failed: ${lost}`])

  const refusal = "::error::Selected SHA requires a successful test.yml push or workflow_dispatch run"
  const gates = (applied, error = lost) => losing({ applied, error, fails: (args) => args[2] === "test.yml", plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: refusal } })
  const refusedGate = "gh workflow run test.yml failed: HTTP 422: Workflow does not have 'workflow_dispatch' trigger"
  for (const [applied, error] of [[true, lost], [false, lost], [false, refusedGate]]) {
    const w = gates(applied, error)
    let waits = 0
    w.ports().waitRelease = async () => (waits++ === 0 ? { code: 1, result: { reason: "FAILED" } } : { code: 0, result: { reason: "SUCCESS" } })
    const status = w.ports().runStatus
    w.ports().runStatus = async (key, runId) => (runId === 5001 ? { ...(await status(key, runId)), conclusion: "failure" } : status(key, runId))
    await w.drain()
    const made = dispatchesOf(w.events).filter((event) => /test\.yml|guards\.yml/.test(event)).length
    if (error === refusedGate) {
      same("release-train: a test.yml dispatch that GitHub refuses with HTTP 4xx stops the train at once and never dispatches guards.yml",
        [made, w.state().train.status, w.state().train.steps.find((step) => step.state === "failed")?.reason ?? null], [1, "stopped", `the Tests and Guards dispatch failed: ${refusedGate}`])
      continue
    }
    same(`release-train: a lost answer to ${applied ? "an applied" : "a missing"} test.yml dispatch still dispatches guards.yml and then looks for both runs`,
      [made, w.state().train.status, w.state().train.steps.find((step) => step.state === "failed")?.reason ?? null],
      applied ? [2, "complete", null] : [2, "stopped", `the Tests and Guards dispatch failed: ${lost}`])
  }
}

const restartCases = async () => {
  const w = world()
  for (let count = 0; count < 3; count++) await w.tick()
  const step = w.state().train.steps.find((entry) => entry.id === "api-production")
  const dispatched = dispatchesOf(w.events).length
  same("release-train: the train has dispatched API production and not verified it", [step.state, dispatched], ["dispatched", 2])
  w.restart()
  await w.tick()
  same("release-train: a restart after the API production dispatch verifies that run and dispatches nothing new", [dispatchesOf(w.events).length, w.state().train.steps.find((entry) => entry.id === "api-production").state, w.events.at(-1)], [2, "verified", "verify thomasluizon/orbit-api release https://api.useorbit.org"])

  const crash = world()
  await crash.tick()
  const state = crash.state()
  Object.assign(state.train.steps[0], { state: "dispatching", dispatchedRunId: null })
  const { writeFileSync } = await import("node:fs")
  writeFileSync(join(crash.stateDir, TRAIN_FILE), `${JSON.stringify(state)}\n`)
  crash.restart()
  await crash.tick()
  same("release-train: a restart in the middle of a dispatch never dispatches the step again", [dispatchesOf(crash.events).length, crash.state().train.steps[0].runId !== null], [1, true])
}

/** A merge can land between a dispatch and its run, so the run has a later head commit than every earlier read of `main`. */
const movedHeadCases = async () => {
  const raced = () => {
    const w = world()
    const ports = w.ports()
    const dispatch = ports.dispatch
    let merges = 0
    ports.dispatch = async (args) => {
      const key = ["orbit-api", "orbit-landing-page"].findIndex((name) => args.some((item) => item.endsWith(`/${name}`)))
      w.main[["api", "landing"][key] ?? "ui"] = `${++merges}`.padStart(40, "e")
      return dispatch(args)
    }
    return { w, ports, dispatch }
  }
  const headOf = (w, runId) => [...w.runs.values()].flat().find((run) => run.databaseId === runId)?.headSha
  const merged = raced()
  await merged.w.drain()
  const { train } = merged.w.state()
  same("release-train: a merge before each run starts still matches every run, and each step records the head of its run",
    [train.status, train.steps.filter((step) => step.mainSha === headOf(merged.w, step.runId)).length, merged.w.tickets.bugs.length], ["complete", 10, 0])

  const silent = raced()
  const printed = silent.ports.dispatch
  silent.ports.dispatch = async (args) => { await printed(args); return null }
  await silent.w.drain()
  same("release-train: a dispatch that prints no run id matches the one new run, whatever its head commit", [silent.w.state().train.status, silent.w.tickets.bugs.length], ["complete", 0])

  const beside = world()
  const own = beside.ports().dispatch
  beside.ports().dispatch = async (args) => { const id = await own(args); await own(args); return id }
  await beside.tick()
  await beside.tick()
  same("release-train: a second new run beside the dispatched one never hides it, because the printed id names the run", [beside.state().train.steps[0].state, beside.state().train.steps[0].runId], ["verified", 5001])

  // The recorded Android staging step, saved as dispatched with no run id, past the wait for its run.
  const { dispatchedAt, mainAtDispatch, step, run } = FIXTURE.movedHead
  const recorded = world()
  const saved = {
    ...step, id: "android-staging", service: "android", environment: "staging", kind: "android", state: "dispatched",
    dispatchedAt: Date.parse(dispatchedAt), mainSha: mainAtDispatch, runId: null, previousRunId: null, checks: 0,
  }
  writeFileSync(join(recorded.stateDir, TRAIN_FILE), JSON.stringify({ train: { id: "recorded", status: "running", steps: [saved], mobile: null, bug: null } }))
  const checked = []
  recorded.ports().listRuns = async () => [run]
  recorded.ports().runStatus = async () => ({ status: run.status, conclusion: run.conclusion, url: run.url, headSha: run.headSha })
  recorded.ports().waitRelease = async (options) => { checked.push([options.run, options.sha, options.workflowSha]); return { code: 0, result: { reason: "SUCCESS" } } }
  recorded.clock.now = Date.parse(dispatchedAt) + 11 * 60 * 1000
  await recorded.tick()
  same("release-train: the recorded Android staging run, whose head merged after the dispatch read, is found and verified",
    [recorded.state().train.steps[0].state, checked, recorded.tickets.bugs.length], ["verified", [[run.databaseId, step.plannedSha, run.headSha]], 0])
}

const scopeCases = async () => {
  const webOnly = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/page.tsx"] } })
  await webOnly.drain()
  same("release-train: with only web changed, only web staging and web production run", releaseDispatches(webOnly.events), ["orbit-ui-mobile staging", "orbit-ui-mobile production"])

  const noWeb = world({ files: { ui: ["apps/mobile/screen.tsx"] } })
  await noWeb.drain()
  same("release-train: web is skipped when no apps/web or packages/shared file changed, and mobile still runs", [releaseDispatches(noWeb.events).filter((entry) => entry.startsWith("orbit-ui-mobile")), dispatchesOf(noWeb.events).filter((event) => event.includes("android-release")).length], [[], 2])

  const noMobile = world({ files: { ui: ["apps/web/page.tsx"] } })
  const mobileFree = noMobile.ports()
  mobileFree.changedFiles = async (service, base) => (base === OLD.android ? ["apps/web/page.tsx", "tools/x.mjs"] : ["apps/web/page.tsx"])
  await noMobile.drain()
  same("release-train: mobile is skipped when no apps/mobile or packages/shared file changed", dispatchesOf(noMobile.events).filter((event) => event.includes("-release.yml") && !event.startsWith("dispatch release.yml")), [])

  const shared = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, web: { needs: false } }), files: { ui: ["packages/shared/src/a.ts"] } })
  await shared.drain()
  same("release-train: a packages/shared file ships mobile", dispatchesOf(shared.events).filter((event) => event.includes("android-release")).length, 2)

  const fresh = world({ plan: planOf({ web: { deployed: null }, api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: [] } })
  await fresh.drain()
  same("release-train: a service with no baseline always releases", releaseDispatches(fresh.events).length, 2)
}

/** An eval run against staging holds both API steps through the existing hold path, and only the API. */
const evalHoldCases = async () => {
  const hold = (w, { expiresInMs = HOUR, target = "staging" } = {}) => writeFileSync(join(w.stateDir, HOLD_FILE), `${JSON.stringify({ startedAt: new Date(w.clock.now).toISOString(), expiresAt: new Date(w.clock.now + expiresInMs).toISOString(), target, commit: NEW.api, run: "core-must-pass-1a2b3c4d" })}\n`)
  const heldIds = (w) => w.state().train.steps.filter((step) => step.state === "held").map((step) => step.id)
  const dispatched = (w) => dispatchesOf(w.events).map((event) => event.match(/orbit-[a-z-]+/)?.[0] ?? event.split(" ")[1])

  const live = world()
  hold(live)
  await live.drain()
  const reason = live.state().train.steps[0].reason
  same("release-train: a live eval hold holds both API steps with a reason that names the run and the expiry, files no ticket and dispatches no API release",
    [heldIds(live), reason.includes("core-must-pass-1a2b3c4d"), reason.includes(new Date(START + HOUR).toISOString()), live.tickets.holds.length, releaseDispatches(live.events).some((entry) => entry.startsWith("orbit-api"))], [["api-staging", "api-production"], true, true, 0, false])
  same("release-train: a live eval hold holds no web, landing or mobile step", [live.state().train.steps.filter((step) => step.service !== "api").every((step) => step.state === "verified"), live.state().train.status], [true, "complete"])

  const expired = world()
  hold(expired, { expiresInMs: -1000 })
  await expired.drain()
  same("release-train: an expired eval hold holds nothing", [heldIds(expired), releaseDispatches(expired.events).filter((entry) => entry.startsWith("orbit-api"))], [[], ["orbit-api staging", "orbit-api production"]])

  const other = world()
  hold(other, { target: "production" })
  await other.drain()
  same("release-train: a hold record for another target holds nothing", heldIds(other), [])

  const none = world()
  await none.drain()
  same("release-train: with no eval hold the train releases the API as before", [heldIds(none), releaseDispatches(none.events).filter((entry) => entry.startsWith("orbit-api")).length], [[], 2])

  const midway = world()
  await midway.tick()
  hold(midway)
  writeFileSync(join(midway.stateDir, "proof.json"), JSON.stringify({ ticket: 7, startedAt: new Date(midway.clock.now).toISOString(), endedAt: null, until: new Date(midway.clock.now + HOUR).toISOString() }))
  await midway.drain()
  same("release-train: a hold that starts after the API staging dispatch lets that run finish and holds the API production step, also while a proof is live",
    [midway.state().train.steps.filter((step) => step.service === "api").map((step) => `${step.id} ${step.state}`), releaseDispatches(midway.events).filter((entry) => entry.startsWith("orbit-api"))], [["api-staging verified", "api-production held"], ["orbit-api staging"]])

  const ended = world()
  hold(ended, { expiresInMs: 3 * HOUR })
  await ended.drain()
  const first = ended.state().train.id
  ended.clock.now += 4 * HOUR
  await ended.drain()
  same("release-train: after the hold ends the next train plans the API again at once, inside the cadence",
    [ended.state().train.id !== first, releaseDispatches(ended.events).filter((entry) => entry.startsWith("orbit-api"))], [true, ["orbit-api staging", "orbit-api production"]])
}

/** The staging proof of the driver holds every service that still owes its staging release. */
const proofHoldCases = async () => {
  const w = world()
  const record = (world, endedAt) => writeFileSync(join(world.stateDir, "proof.json"), JSON.stringify({ ticket: 7, startedAt: new Date(START).toISOString(), endedAt, until: new Date(START + HOUR).toISOString() }))
  record(w, null)
  await w.drain()
  const held = w.state().train.steps.filter((step) => step.state === "held")
  same("release-train: a live staging proof holds every release step of the API, web and landing, and dispatches none",
    [held.map((step) => step.id), held[0]?.reason.includes("ticket #7"), releaseDispatches(w.events)], [["api-staging", "api-production", "web-staging", "web-production", "landing-staging", "landing-production"], true, []])
  const waiting = w.state().train.id
  for (let count = 0; count < 3; count++) await w.tick()
  same("release-train: while the proof stays live the train plans no new train", w.state().train.id, waiting)
  record(w, new Date(w.clock.now).toISOString())
  await w.drain()
  same("release-train: after the proof ends the next train releases what it held, inside the cadence", releaseDispatches(w.events).length, 6)

  const dead = world()
  record(dead, null)
  dead.clock.now += HOUR
  await dead.drain()
  same("release-train: a proof record past its until holds nothing, so a run that died never holds for ever", releaseDispatches(dead.events).length, 6)

  const late = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }) })
  await late.tick()
  await late.tick()
  record(late, null)
  await late.drain()
  same("release-train: a proof that starts after the web staging release lets web production dispatch", releaseDispatches(late.events), ["orbit-ui-mobile staging", "orbit-ui-mobile production"])
}

/** An API release that changes the AI reaches production only at a commit whose merged core gate report passed. */
const gateCases = async () => {
  const changed = { api: ["src/Orbit.Application/Chat/Tools/Implementations/CreateHabitTool.cs"] }
  const older = sha("9")
  const apiOnly = { web: { needs: false }, landing: { needs: false }, android: { needs: false }, api: { commits: [{ sha: older, message: "older" }, { sha: NEW.api, message: "newer" }] } }
  const release = async (reports) => {
    const w = world({ plan: planOf(apiOnly), files: changed })
    for (const report of reports) recordGate(w.stateDir, report)
    await w.drain()
    return { w, steps: w.state().train.steps.map((step) => [step.state, step.plannedSha]) }
  }
  const none = await release([])
  same("release-train: with no gate report, an AI change reaches staging and production is held with one ticket",
    [none.steps, releaseDispatches(none.w.events), none.w.tickets.holds.length, /Orbit AI core gate/.test(none.w.tickets.holds[0]?.title)],
    [[["verified", NEW.api], ["held", NEW.api]], ["orbit-api staging"], 1, true])
  const failed = await release([{ apiCommit: NEW.api, status: "fail" }, { apiCommit: older, status: "incomplete" }])
  same("release-train: a failed or incomplete gate report holds production", failed.steps.map(([state]) => state), ["verified", "held"])
  const passed = await release([{ apiCommit: NEW.api, status: "pass" }])
  same("release-train: a passing report of the planned commit releases it to production", passed.steps, [["verified", NEW.api], ["verified", NEW.api]])
  const unknown = world({ files: { api: null } })
  await unknown.drain()
  same("release-train: an API compare with an incomplete file list needs a gate report, because it can carry an AI change",
    unknown.state().train.steps.filter((step) => step.state === "held").map((step) => step.id), ["api-production"])
  const moved = await release([{ apiCommit: sha("8"), laterApiCommits: [older], status: "pass" }])
  same("release-train: after main moved, the gated commit goes to staging and then production",
    [moved.steps, moved.w.events.filter((event) => event.startsWith("dispatch")).every((event) => event.endsWith(`sha=${older}`))],
    [[["verified", older], ["verified", older]], true])
}

const holdCases = async () => {
  const migration = world({ files: { api: ["src/Orbit.Infrastructure/Migrations/20261120_Add.cs"] } })
  await migration.drain()
  const { train } = migration.state()
  same("release-train: an API migration dispatches staging and production without a hold, because orbit-api release.yml takes the Render export", [train.steps.filter((step) => step.state === "held").map((step) => step.id), train.status, releaseDispatches(migration.events).filter((entry) => entry.startsWith("orbit-api")), migration.tickets.holds.length], [[], "complete", ["orbit-api staging", "orbit-api production"], 0])

  const terraform = world({ manual: { api: [{ number: 11, text: "- Run terraform apply for the Render service" }] } })
  await terraform.drain()
  same("release-train: a Terraform step under Manual steps holds only the API step and files one hold ticket that names the step", [terraform.state().train.steps.filter((step) => step.state === "held").map((step) => step.id), terraform.tickets.holds.length, releaseDispatches(terraform.events).some((entry) => entry.startsWith("orbit-api")), terraform.tickets.holds[0].reason.includes("api-staging"), terraform.tickets.holds[0].reason.includes("#11"), terraform.tickets.holds[0].repoKey], [["api-staging", "api-production"], 1, false, true, true, "api"])

  // orbit-api#1165: a Terraform step for infra only. The image builds from Dockerfile and src/, so the release carries none of it.
  const infraText = "2. Apply the new read permission: `terraform plan` then `apply` with `-target=aws_iam_role_policy.production_plan`."
  const infraOnly = world({ manual: { api: [{ number: 1165, text: infraText, files: ["infra/github_oidc.tf", "tests/Orbit.Infrastructure.Tests/Fixtures/x.json", ".github/workflows/production-plan.yml"] }] } })
  await infraOnly.drain()
  same("release-train: a Terraform step of a pull request that changes no path of the API release holds nothing", [infraOnly.tickets.holds.length, releaseDispatches(infraOnly.events).filter((entry) => entry.startsWith("orbit-api")).length], [0, 2])
  const carried = ["src/Orbit.Api/Program.cs", "Dockerfile", ".github/workflows/release.yml", ".github/scripts/render-release.sh"]
  const holds = await Promise.all(carried.map(async (file) => {
    const one = world({ manual: { api: [{ number: 12, text: infraText, files: ["infra/main.tf", file] }] } })
    await one.drain()
    return one.tickets.holds.length
  }))
  same("release-train: a Terraform step holds when its pull request changes src/, the Dockerfile, release.yml or a release script", holds, [1, 1, 1, 1])
  same("release-train: needsTerraformFirst holds for unknown files and never for a step that denies Terraform", [needsTerraformFirst({ text: infraText, files: null }), needsTerraformFirst({ text: infraText }), needsTerraformFirst({ text: "None. No Terraform step.", files: ["src/a.cs"] })], [true, true, false])

  const none = world({ manual: { api: [{ number: 11, text: "None. No Terraform step." }] } })
  await none.drain()
  same("release-train: a Manual steps section that denies a Terraform step holds nothing", [none.tickets.holds.length, releaseDispatches(none.events).some((entry) => entry.startsWith("orbit-api"))], [0, true])

  const credentials = world({ noCredentials: true })
  await credentials.drain()
  same("release-train: with no App Store Connect credentials only the iOS steps hold and Android ships", [credentials.state().train.steps.filter((step) => step.state === "held").map((step) => step.id), dispatchesOf(credentials.events).filter((event) => event.includes("android-release")).length, credentials.tickets.holds.length, credentials.state().train.status], [["ios-staging", "ios-production"], 2, 1, "complete"])

  const waits = world({ plan: planOf({ web: { needs: false }, landing: { needs: false }, android: { needs: false } }), manual: { api: [{ number: 11, text: "- Run terraform apply for the Render service" }] } })
  await waits.drain()
  await waits.tick()
  same("release-train: a train of held steps ends at once and a later tick files no second ticket", [waits.state().train.status, waits.tickets.holds.length], ["complete", 1])
}

const refusalCases = async () => {
  const refusal = "::error::Selected SHA requires a successful test.yml push or workflow_dispatch run; dispatch test.yml and guards.yml on that ref, then rerun the release"
  let refused = false
  const w = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: refusal } })
  w.ports().waitRelease = async (options) => {
    w.events.push(`verify ${options.repo} ${options.workflow}`)
    if (!refused) { refused = true; return { code: 1, result: { reason: "FAILED" } } }
    return { code: 0, result: { reason: "SUCCESS" } }
  }
  const run = w.ports().runStatus
  w.ports().runStatus = async (key, runId) => { const status = await run(key, runId); return status.url.endsWith("5001") ? { ...status, conclusion: "failure" } : status }
  await w.drain()
  const testsDispatched = dispatchesOf(w.events).filter((event) => event.startsWith("dispatch test.yml") || event.startsWith("dispatch guards.yml"))
  same("release-train: a refusal for a missing Tests or Guards run dispatches test.yml and guards.yml once, then the release again", [testsDispatched.length, releaseDispatches(w.events)], [2, ["orbit-ui-mobile staging", "orbit-ui-mobile staging", "orbit-ui-mobile production"]])
  same("release-train: the Tests and Guards dispatch runs on main of the repository", testsDispatched.map((event) => event.replace(" --ref main", "")), ["dispatch test.yml --repo thomasluizon/orbit-ui-mobile", "dispatch guards.yml --repo thomasluizon/orbit-ui-mobile"])
  same("release-train: the train completes after the second release dispatch", w.state().train.status, "complete")

  const unfinishedConclusions = new Set()
  const asListed = (rows) => {
    for (const row of rows) if (row.status !== "completed") unfinishedConclusions.add(row.conclusion)
    return rows
  }

  /** A refused web release whose test.yml run has the status that `statusAt` gives for the minutes since the run was listed first. Guards is green at once. */
  const queuedTests = async (statusAt) => {
    let queuedRefused = false
    const queued = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: refusal } })
    queued.ports().waitRelease = async (options) => {
      queued.events.push(`verify ${options.repo} ${options.workflow}`)
      if (!queuedRefused) { queuedRefused = true; return { code: 1, result: { reason: "FAILED" } } }
      return { code: 0, result: { reason: "SUCCESS" } }
    }
    const queuedStatus = queued.ports().runStatus
    queued.ports().runStatus = async (key, runId) => { const status = await queuedStatus(key, runId); return status.url.endsWith("5001") ? { ...status, conclusion: "failure" } : status }
    const listed = queued.ports().listRuns
    let firstSeen = null
    queued.ports().listRuns = async (key, workflow) => {
      const list = await listed(key, workflow)
      if (workflow !== "test.yml" || list.length === 0) return list
      firstSeen ??= queued.clock.now
      return asListed(list.map((run) => ({ ...run, ...statusAt((queued.clock.now - firstSeen) / 60000) })))
    }
    await queued.drain(260)
    return queued
  }
  const waiting = await queuedTests((minutes) => minutes < 180 ? { status: "queued", conclusion: "" } : minutes < 210 ? { status: "in_progress", conclusion: "" } : { status: "completed", conclusion: "success" })
  same("release-train: a Tests run that waits 180 minutes in the runner queue does not stop the train", [waiting.state().train.status, releaseDispatches(waiting.events).length], ["complete", 3])
  const stuck = await queuedTests(() => ({ status: "in_progress", conclusion: "" }))
  same("release-train: a Tests run that runs for more than 90 minutes stops the train", [stuck.state().train.status, stuck.state().train.steps.find((step) => step.state === "failed")?.reason], ["stopped", "the test.yml run did not finish in 90 minutes of run time"])
  const requeued = await queuedTests((minutes) => minutes < 5 ? { status: "in_progress", conclusion: "" } : minutes < 125 ? { status: "queued", conclusion: "" } : minutes < 155 ? { status: "in_progress", conclusion: "" } : { status: "completed", conclusion: "success" })
  same("release-train: a Tests run that goes back to the runner queue between job waves does not count the queue time", [requeued.state().train.status, releaseDispatches(requeued.events).length], ["complete", 3])
  const waves = await queuedTests((minutes) => minutes < 50 ? { status: "in_progress", conclusion: "" } : minutes < 110 ? { status: "queued", conclusion: "" } : { status: "in_progress", conclusion: "" })
  same("release-train: the run time of every job wave adds up to the 90 minute ceiling", [waves.state().train.status, waves.state().train.steps.find((step) => step.state === "failed")?.reason], ["stopped", "the test.yml run did not finish in 90 minutes of run time"])
  const stalled = await queuedTests(() => ({ status: "queued", conclusion: "" }))
  same("release-train: a Tests run that never leaves the runner queue stops the train at the wait ceiling", [stalled.state().train.status, stalled.state().train.steps.find((step) => step.state === "failed")?.reason], ["stopped", "the Tests and Guards runs did not finish before the wait ceiling of 360 minutes"])
  same("release-train: the run time clock of a Tests run is saved in the train state", Object.keys(stuck.state().train.steps.find((step) => step.state === "failed").tests.ran), ["test.yml"])

  const apiOnly = { web: { needs: false }, landing: { needs: false }, android: { needs: false } }
  const sha40 = NEW.api
  const apiRefusals = [
    `Release requires successful API Tests (test.yml) on ${sha40}; dispatch test.yml and guards.yml on main at that commit, then rerun the release`,
    `Release requires successful Guards (guards.yml) on ${sha40}; dispatch test.yml and guards.yml on main at that commit, then rerun the release`,
    `No successful check runs for test.yml on ${sha40}`,
  ]
  for (const text of apiRefusals) {
    let apiRefused = false
    const api = world({ plan: planOf(apiOnly), files: { api: ["src/Orbit.Api/c.cs"] }, outcomes: { failedLog: `Error: ${text}` } })
    api.ports().waitRelease = async (options) => {
      api.events.push(`verify ${options.repo} ${options.workflow}`)
      if (!apiRefused) { apiRefused = true; return { code: 1, result: { reason: "FAILED" } } }
      return { code: 0, result: { reason: "SUCCESS" } }
    }
    const apiStatus = api.ports().runStatus
    api.ports().runStatus = async (key, runId) => { const status = await apiStatus(key, runId); return status.url.endsWith("5001") ? { ...status, conclusion: "failure" } : status }
    await api.drain()
    same(`release-train: the orbit-api refusal "${text.slice(0, 40)}" dispatches test.yml and guards.yml once on orbit-api, then the API staging release again`,
      [dispatchesOf(api.events).filter((event) => /^dispatch (test|guards)\.yml --repo thomasluizon\/orbit-api/.test(event)).length, releaseDispatches(api.events).slice(0, 2), api.tickets.bugs.length],
      [2, ["orbit-api staging", "orbit-api staging"], 0])
  }

  // The admission texts of the UI workflows come from the workflow files, so a reworded text fails here.
  const workflowRefusals = ["release.yml", "android-release.yml"].flatMap((file) => {
    const source = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), "utf8")
    return [...source.matchAll(/echo "::error::(Selected SHA (?:requires a successful|has missing or failing)[^"]*\$\{workflow\}\.yml[^"]*)"/g)].map((match) => ({ file, text: match[1].replaceAll("${workflow}", "test") }))
  })
  same("release-train: the UI workflows have the two Tests and Guards admission texts each", workflowRefusals.map((entry) => entry.file), ["release.yml", "release.yml", "android-release.yml", "android-release.yml"])
  for (const { file, text } of workflowRefusals) {
    let uiRefused = false
    const ui = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: `::error::${text}` } })
    ui.ports().waitRelease = async (options) => {
      ui.events.push(`verify ${options.repo} ${options.workflow}`)
      if (!uiRefused) { uiRefused = true; return { code: 1, result: { reason: "FAILED" } } }
      return { code: 0, result: { reason: "SUCCESS" } }
    }
    const uiStatus = ui.ports().runStatus
    ui.ports().runStatus = async (key, runId) => { const status = await uiStatus(key, runId); return status.url.endsWith("5001") ? { ...status, conclusion: "failure" } : status }
    await ui.drain()
    same(`release-train: the ${file} refusal "${text.slice(0, 48)}" dispatches test.yml and guards.yml once, then the release again`,
      [dispatchesOf(ui.events).filter((event) => /^dispatch (test|guards)\.yml/.test(event)).length, releaseDispatches(ui.events).slice(0, 2), ui.tickets.bugs.length],
      [2, ["orbit-ui-mobile staging", "orbit-ui-mobile staging"], 0])
  }

  let androidRefused = false
  const mobile = world({ plan: planOf({ api: { needs: false }, web: { needs: false }, landing: { needs: false } }), files: { ui: ["apps/mobile/a.ts"] }, outcomes: { failedLog: refusal } })
  mobile.main.ui = NEW.android
  mobile.ports().waitRelease = async (options) => {
    mobile.events.push(`verify ${options.repo} ${options.workflow}`)
    if (options.workflow === "android" && !androidRefused) { androidRefused = true; return { code: 1, result: { reason: "FAILED" } } }
    return { code: 0, result: { reason: "SUCCESS" } }
  }
  const mobileStatus = mobile.ports().runStatus
  mobile.ports().runStatus = async (key, runId) => { const status = await mobileStatus(key, runId); return status.url.endsWith("5001") ? { ...status, conclusion: "failure" } : status }
  await mobile.drain()
  same("release-train: iOS staging dispatches only after the Android staging run that follows a refusal",
    dispatchesOf(mobile.events).map((event) => event.split(" ").slice(1, 2).concat(event.match(/track=\w+|variant=\w+/)?.slice(0, 1) ?? []).join(" ")),
    ["android-release.yml track=internal", "test.yml", "guards.yml", "android-release.yml track=internal", "ios-release.yml variant=staging", "android-release.yml track=open", "ios-release.yml variant=production"])
  same("release-train: the mobile train that follows a refusal completes with no ticket", [mobile.state().train.status, mobile.tickets.bugs.length], ["complete", 0])

  let again = 0
  const twice = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: refusal } })
  twice.ports().waitRelease = async () => (++again, { code: 1, result: { reason: "FAILED" } })
  const status = twice.ports().runStatus
  twice.ports().runStatus = async (key, runId) => ({ ...(await status(key, runId)), conclusion: "failure" })
  await twice.drain()
  same("release-train: a second refusal of the same step stops the train", [releaseDispatches(twice.events).length, twice.state().train.status, twice.tickets.bugs.length], [2, "stopped", 1])

  /** A web train whose runs end as cancelled while `cancelled(url)` is true. The wait port answers a cancelled run with FAILED, as wait-release.mjs does. */
  const cancelledRuns = async (cancelled, plan = { api: { needs: false }, landing: { needs: false }, android: { needs: false } }, files = { ui: ["apps/web/a.ts"] }, outcomes = {}) => {
    const train = world({ plan: planOf(plan), files, outcomes })
    train.ports().waitRelease = async (options) => {
      train.events.push(`verify ${options.repo} ${options.workflow}`)
      return cancelled(`https://github.com/run/${options.run}`) ? { code: 1, result: { reason: "FAILED" } } : { code: 0, result: { reason: "SUCCESS" } }
    }
    const read = train.ports().runStatus
    train.ports().runStatus = async (key, runId) => { const status = await read(key, runId); return cancelled(status.url) ? { ...status, conclusion: "cancelled" } : status }
    await train.drain()
    return train
  }
  const cancelledOnce = await cancelledRuns((url) => url.endsWith("5001"))
  same("release-train: a release run that ends as cancelled dispatches the same step once more and the train completes with no ticket",
    [releaseDispatches(cancelledOnce.events), cancelledOnce.state().train.status, cancelledOnce.tickets.bugs.length],
    [["orbit-ui-mobile staging", "orbit-ui-mobile staging", "orbit-ui-mobile production"], "complete", 0])
  const cancelledTwice = await cancelledRuns((url) => url.endsWith("5001") || url.endsWith("5002"))
  same("release-train: a second cancelled run of the same step stops the train with one ticket",
    [releaseDispatches(cancelledTwice.events).length, cancelledTwice.state().train.status, cancelledTwice.tickets.bugs.length], [2, "stopped", 1])
  // A job that ran a step past the pre-deploy jobs means a deploy, a test or an app publish began, so the delivery stops.
  const job = (name, conclusion, steps = 1) => ({ name, conclusion, steps: Array.from({ length: steps }, () => ({ name: "step", conclusion })) })
  const began = (name) => cancelledRuns((url) => url.endsWith("5001"), undefined, undefined, { jobs: () => [job("Select the release commit", "success"), job("build", "success"), job("admission", "success"), job(name, "cancelled")] })
  for (const name of ["production", "staging", "Post-deploy smoke", "desktop-release / publish"]) {
    const started = await began(name)
    same(`release-train: a release run cancelled after its "${name}" job began stops the train and never dispatches the release again`,
      [releaseDispatches(started.events).length, started.state().train.status, started.tickets.bugs.length], [1, "stopped", 1])
  }
  const skipped = await cancelledRuns((url) => url.endsWith("5001"), undefined, undefined, { jobs: () => [job("build", "success"), job("admission", "cancelled"), job("production", "skipped", 0), job("Post-deploy smoke", "cancelled", 0)] })
  same("release-train: skipped jobs and jobs with no step never count as a begun deploy, so the cancelled run dispatches again", [releaseDispatches(skipped.events).length, skipped.state().train.status], [3, "complete"])
  const unreadable = await cancelledRuns((url) => url.endsWith("5001"), undefined, undefined, { jobs: new Error("gh run view failed") })
  same("release-train: a cancelled run whose jobs cannot be read stops the train and never dispatches again", [releaseDispatches(unreadable.events).length, unreadable.state().train.status], [1, "stopped"])
  const pastApi = await cancelledRuns((url) => url.endsWith("5001"), { web: { needs: false }, landing: { needs: false }, android: { needs: false } }, { api: ["src/Orbit.Api/c.cs"] }, { jobs: () => [job("prepare", "success"), job("production", "cancelled")] })
  same("release-train: an API run cancelled after its production job began stops the train", [releaseDispatches(pastApi.events).length, pastApi.state().train.status], [1, "stopped"])
  const landing = await cancelledRuns((url) => url.endsWith("5001"), { api: { needs: false }, web: { needs: false }, android: { needs: false } }, { landing: ["src/a.ts"] })
  same("release-train: a landing run is one job that deploys, so a cancelled landing run stops the train", [releaseDispatches(landing.events).length, landing.state().train.status], [1, "stopped"])
  const cancelledMobile = await cancelledRuns(() => true, { api: { needs: false }, web: { needs: false }, landing: { needs: false } }, { ui: ["apps/mobile/a.ts"] })
  same("release-train: a cancelled Android run stops the train and never dispatches again, because the build reserved a store version code",
    [dispatchesOf(cancelledMobile.events).filter((event) => event.startsWith("dispatch android-release.yml")).length, cancelledMobile.state().train.status, cancelledMobile.tickets.bugs.length], [1, "stopped", 1])

  const moved = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: refusal } })
  moved.ports().waitRelease = async () => { moved.main.ui = sha("e"); return { code: 1, result: { reason: "FAILED" } } }
  const movedStatus = moved.ports().runStatus
  moved.ports().runStatus = async (key, runId) => ({ ...(await movedStatus(key, runId)), conclusion: "failure" })
  await moved.drain(260)
  same("release-train: a refusal while main moved past the planned SHA dispatches no tests and stops the train at the wait ceiling when no run exists at the planned SHA",
    [dispatchesOf(moved.events).filter((event) => event.startsWith("dispatch test.yml")).length, moved.state().train.status, moved.state().train.steps.find((step) => step.state === "failed")?.reason],
    [0, "stopped", "the Tests and Guards runs did not finish before the wait ceiling of 360 minutes"])

  const late = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: refusal } })
  const lateDispatch = late.ports().dispatch
  late.ports().dispatch = async (args) => { if (args[2] !== "release.yml") late.main.ui = sha("e"); return lateDispatch(args) }
  late.ports().waitRelease = async () => ({ code: 1, result: { reason: "FAILED" } })
  const lateStatus = late.ports().runStatus
  late.ports().runStatus = async (key, runId) => ({ ...(await lateStatus(key, runId)), conclusion: "failure" })
  late.ports().listMainRuns = async () => [{ ...FIXTURE.run, event: "push", headSha: NEW.web, status: "completed", conclusion: "failure" }]
  await late.drain()
  same("release-train: a main that moves before the dispatched Tests and Guards runs start makes the step read the runs of main at the planned SHA",
    [dispatchesOf(late.events).filter((event) => /^dispatch (test|guards)\.yml/.test(event)).length, late.state().train.steps.find((step) => step.state === "failed")?.reason],
    [2, "the Tests or Guards run at the planned SHA failed"])

  /** A mobile train whose Android staging run is refused while main moves. The push runs at the recorded commit have the status that `pushAt` gives for the minutes since the refusal. */
  const pushed = async (pushAt) => {
    let androidRefused = null
    const train = world({ plan: planOf({ api: { needs: false }, web: { needs: false }, landing: { needs: false } }), files: { ui: ["apps/mobile/a.ts"] }, outcomes: { failedLog: refusal } })
    train.ports().waitRelease = async (options) => {
      train.events.push(`verify ${options.repo} ${options.workflow}`)
      if (options.workflow === "android" && androidRefused === null) { androidRefused = train.clock.now; train.main.ui = sha("e"); return { code: 1, result: { reason: "FAILED" } } }
      return { code: 0, result: { reason: "SUCCESS" } }
    }
    const status = train.ports().runStatus
    train.ports().runStatus = async (key, runId) => { const entry = await status(key, runId); return entry.url.endsWith("5001") ? { ...entry, conclusion: "failure" } : entry }
    // The push runs started when the commit merged, before the train dispatched anything. The workflow list is not cut at a dispatch time.
    train.ports().listMainRuns = async (key, workflow) => androidRefused === null ? [] : asListed([
      { ...FIXTURE.run, databaseId: 9000, event: "push", headSha: NEW.android, createdAt: "2026-11-25T11:00:00Z", ...pushAt((train.clock.now - androidRefused) / 60000, workflow) },
      { ...FIXTURE.run, databaseId: 9001, event: "push", headSha: sha("e"), createdAt: "2026-11-25T12:30:00Z", status: "queued", conclusion: "" },
    ])
    await train.drain(260)
    return train
  }
  const green = await pushed((minutes) => minutes < 10 ? { status: "queued", conclusion: "" } : { status: "completed", conclusion: "success" })
  const androidSources = dispatchesOf(green.events).filter((event) => event.startsWith("dispatch android-release.yml")).map((event) => [event.match(/track=\w+/)[0], event.match(/source_sha=(\w+)/)[1]])
  same("release-train: a refusal while main moved dispatches no tests and waits for the push runs at the recorded commit",
    [dispatchesOf(green.events).filter((event) => event.startsWith("dispatch test.yml") || event.startsWith("dispatch guards.yml")).length, green.state().train.status, green.tickets.bugs.length], [0, "complete", 0])
  same("release-train: Android staging dispatches again with the same source_sha after the push runs turn green", androidSources.slice(0, 2), [["track=internal", NEW.android], ["track=internal", NEW.android]])
  same("release-train: every Android dispatch of the train builds the planned commit", androidSources.every(([, source]) => source === NEW.android), true)
  const red = await pushed((minutes) => minutes < 10 ? { status: "queued", conclusion: "" } : { status: "completed", conclusion: "failure" })
  same("release-train: a push run at the recorded commit that fails stops the train", [red.state().train.status, red.state().train.steps.find((step) => step.state === "failed")?.reason], ["stopped", "the Tests or Guards run at the planned SHA failed"])
  same("release-train: each unfinished run of a gh run list port has the empty conclusion that gh prints", [...unfinishedConclusions], [""])

  /** A web release that is refused `refusals` times while the planned commit already has green push runs. */
  const alreadyGreen = async (head, refusals) => {
    let count = 0
    const train = world({ plan: planOf({ api: { needs: false }, landing: { needs: false }, android: { needs: false } }), files: { ui: ["apps/web/a.ts"] }, outcomes: { failedLog: refusal } })
    train.main.ui = head
    train.ports().waitRelease = async () => (count++ < refusals ? { code: 1, result: { reason: "FAILED" } } : { code: 0, result: { reason: "SUCCESS" } })
    train.ports().listMainRuns = async () => [{ ...FIXTURE.run, databaseId: 9000, event: "push", headSha: NEW.web, createdAt: "2026-11-25T11:00:00Z", status: "completed", conclusion: "success" }]
    const status = train.ports().runStatus
    train.ports().runStatus = async (key, runId) => { const entry = await status(key, runId); return count < refusals || entry.url.endsWith("5001") ? { ...entry, conclusion: "failure" } : entry }
    await train.drain()
    return train
  }
  for (const [label, head] of [["main is at", NEW.web], ["main moved past", sha("e")]]) {
    const train = await alreadyGreen(head, 1)
    same(`release-train: a refusal while ${label} a planned commit with green runs dispatches no tests, only the release again`,
      [dispatchesOf(train.events).filter((event) => /^dispatch (test|guards)\.yml/.test(event)).length, releaseDispatches(train.events), train.state().train.status, train.tickets.bugs.length],
      [0, ["orbit-ui-mobile staging", "orbit-ui-mobile staging", "orbit-ui-mobile production"], "complete", 0])
  }
  const refusedTwice = await alreadyGreen(NEW.web, 2)
  same("release-train: a second refusal of a commit with green runs stops the train", [releaseDispatches(refusedTwice.events).length, refusedTwice.state().train.status, refusedTwice.tickets.bugs.length], [2, "stopped", 1])
}

/** A run whose jobs started no step ran no code, so its step dispatches again once. The recorded run of the incident concludes failure, and only its job concludes cancelled. */
const lostRunCases = async () => {
  const webOnly = { api: { needs: false }, landing: { needs: false }, android: { needs: false } }
  /** The first `lost` runs of the train end with the recorded conclusion `conclusion`; `started` says whether a step of a job began. */
  const cancelled = async ({ plan, files, lost, started, conclusion = FIXTURE.lostRun.run.conclusion }) => {
    const train = world({ plan, files, outcomes: { started } })
    const status = train.ports().runStatus
    train.ports().runStatus = async (key, runId) => ({ ...(await status(key, runId)), conclusion: runId - 5001 < lost ? conclusion : "success" })
    const verdict = async (options) => {
      train.events.push(`verify ${options.repo} ${options.workflow}`)
      return (await train.ports().runStatus("ui", options.run)).conclusion === "success" ? { code: 0, result: { reason: "SUCCESS" } } : { code: 1, result: { reason: "FAILED" } }
    }
    train.ports().waitRelease = verdict
    await train.drain()
    return train
  }
  const web = { plan: planOf(webOnly), files: { ui: ["apps/web/a.ts"] } }
  const once = await cancelled({ ...web, lost: 1, started: false })
  same("release-train: a run with no started step dispatches the step again and the train completes", [releaseDispatches(once.events), once.state().train.status, once.tickets.bugs.length], [["orbit-ui-mobile staging", "orbit-ui-mobile staging", "orbit-ui-mobile production"], "complete", 0])
  T("release-train: the log names the run that dispatches again", once.lines.some((line) => line.includes("no job of the run started a step")), once.lines.join("\n"))
  same("release-train: the fixture of the incident has a failed run and no started step in any job", [FIXTURE.lostRun.run.conclusion, FIXTURE.lostRun.jobs.flatMap((job) => job.steps).length], ["failure", 0])
  const cancelledRun = await cancelled({ ...web, lost: 1, started: false, conclusion: "cancelled" })
  same("release-train: a run that concludes cancelled with no started step dispatches again too", [releaseDispatches(cancelledRun.events).length, cancelledRun.state().train.status], [3, "complete"])
  const twice = await cancelled({ ...web, lost: 2, started: false })
  same("release-train: a second run with no started step stops the train", [releaseDispatches(twice.events).length, twice.state().train.status, twice.tickets.bugs.length], [2, "stopped", 1])
  const ran = await cancelled({ ...web, lost: 1, started: true })
  same("release-train: a failed run after a step started stops the train with no second dispatch", [releaseDispatches(ran.events).length, ran.state().train.status, ran.tickets.bugs.length], [1, "stopped", 1])
  const mobilePlan = planOf({ api: { needs: false }, web: { needs: false }, landing: { needs: false } })
  const ios = world({ plan: mobilePlan, files: { ui: ["apps/mobile/a.ts"] }, outcomes: { started: false } })
  const iosStatus = ios.ports().runStatus
  const firstIosProduction = () => [...ios.runs.values()].flat().filter((entry) => entry.displayTitle.startsWith("ios-release.yml production")).map((entry) => entry.databaseId).sort()[0]
  ios.ports().runStatus = async (key, runId) => ({ ...(await iosStatus(key, runId)), conclusion: runId === firstIosProduction() ? FIXTURE.lostRun.run.conclusion : "success" })
  await ios.drain()
  same("release-train: the recorded iOS production run of the incident dispatches again and the train completes", [dispatchesOf(ios.events).filter((event) => event.includes("ios-release.yml") && event.includes("variant=production")).length, ios.state().train.status, ios.tickets.bugs.length], [2, "complete", 0])
}

const noGreenCases = async () => {
  const reason = "no main commit with green test.yml and guards.yml push runs"
  const skipped = planOf()
  for (const index of [1, 3]) skipped.services[index] = { name: skipped.services[index].name, repo: "orbit-ui-mobile", branch: "main", headSha: sha("e"), baselineError: reason }
  const w = world({ plan: skipped })
  await w.drain()
  same("release-train: a UI service with no green commit is skipped, and the other services release",
    [w.state().train.status, releaseDispatches(w.events), dispatchesOf(w.events).length],
    ["complete", ["orbit-api staging", "orbit-api production", "orbit-landing-page staging", "orbit-landing-page production"], 4])
  T("release-train: the start line names why web and mobile are skipped", w.lines.some((line) => line.includes(` start: `) && line.includes(`web: ${reason}`) && line.includes(`mobile: ${reason}`)), w.lines.join("\n"))

  const broken = planOf()
  broken.services[0] = { name: "api", repo: "orbit-api", branch: "main", headSha: NEW.api, baselineError: "API health failed" }
  const held = world({ plan: broken })
  await held.tick()
  same("release-train: any other unreadable baseline still starts no train", [held.state().train, dispatchesOf(held.events)], [null, []])
}

/** A world whose web staging verification fails while `failing.on` is true. The API has nothing to release, as after the API train released it. */
const webStopWorld = () => {
  const failing = { on: true }
  const w = world({
    plan: planOf({ api: { needs: false } }),
    outcomes: { wait: (options) => (failing.on && options.serviceUrl?.includes("orbit-web-staging") ? { code: 1, result: { reason: "FAILED", error: "the Render service pulled the old image" } } : null) },
  })
  return { w, failing }
}
const MINUTES = 60 * 1000

const stoppedCases = async () => {
  const { w, failing } = webStopWorld()
  await w.drain()
  const stoppedAt = w.state().train.endedAt
  same("release-train: a train stops at web staging with one Bug ticket", [w.state().train.status, w.state().train.stoppedAt, w.tickets.bugs.length], ["stopped", "web-staging", 1])
  const planned = w.state().train.planned
  const dispatches = () => dispatchesOf(w.events).length
  const before = dispatches()
  w.clock.now = stoppedAt + 59 * MINUTES
  await w.tick()
  same("release-train: a stopped train with no later merge starts no train 59 minutes after the stop", [w.state().train.status, w.state().train.endedAt, dispatches()], ["stopped", stoppedAt, before])
  T("release-train: the waiting line names the retry time", w.lines.some((line) => line.includes("release train waits") && line.includes(new Date(stoppedAt + RETRY_MS).toISOString())), w.lines.at(-1))
  failing.on = false
  w.clock.now = stoppedAt + 60 * MINUTES
  await w.tick()
  same("release-train: the retry starts at the same planned commits 60 minutes after the stop and dispatches the stopped service first", [w.state().train.status, w.state().train.steps.map((step) => step.id).slice(0, 2), releaseDispatches(w.events).at(-1), w.state().train.steps[0].plannedSha === planned.web], ["running", ["web-staging", "web-production"], "orbit-ui-mobile staging", true])
  await w.drain()
  same("release-train: the retry that the fixed cause lets pass completes the web release and files no ticket", [w.state().train.status, w.tickets.bugs.length], ["complete", 1])

  const again = webStopWorld()
  await again.w.drain()
  const first = again.w.state().train
  again.w.clock.now = first.endedAt + 60 * MINUTES
  await again.w.tick()
  await again.w.drain()
  const second = again.w.state().train
  same("release-train: a retry that stops at the same service with the same error files no second Bug ticket", [again.w.tickets.bugs.length, second.status, second.stoppedAt, second.bug, second.id === first.id], [1, "stopped", "web-staging", first.bug, false])
  T("release-train: the repeated stop writes one line with the ticket and the next retry time", again.w.lines.filter((line) => line.includes("stopped again at web-staging with the same error") && line.includes(`#${first.bug}`) && line.includes(new Date(second.endedAt + RETRY_MS).toISOString())).length === 1, again.w.lines.at(-1))
  const dispatchesAfterSecond = dispatchesOf(again.w.events).length
  again.w.clock.now = second.endedAt + 59 * MINUTES
  await again.w.tick()
  same("release-train: the next retry waits 60 minutes after the second stop", [again.w.state().train.id, dispatchesOf(again.w.events).length], [second.id, dispatchesAfterSecond])
  again.w.clock.now = second.endedAt + 60 * MINUTES
  await again.w.tick()
  same("release-train: the second retry starts 60 minutes after the second stop", [again.w.state().train.status, again.w.state().train.id === second.id], ["running", false])
  await again.w.drain()
  same("release-train: a third stop with the same error still files no ticket", [again.w.tickets.bugs.length, again.w.state().train.bug], [1, first.bug])

  const other = webStopWorld()
  await other.w.drain()
  const changed = other.w.state().train
  other.failing.on = false
  other.w.clock.now = changed.endedAt + 60 * MINUTES
  const wait = other.w.ports().waitRelease
  other.w.ports().waitRelease = async (options) => (options.serviceUrl?.includes("orbit-web-staging") ? { code: 1, result: { reason: "FAILED", error: "a different error" } } : wait(options))
  await other.w.tick()
  await other.w.drain()
  same("release-train: a retry that stops with another error files its own Bug ticket", [other.w.tickets.bugs.length, other.w.state().train.bug], [2, 902])

  const merged = webStopWorld()
  await merged.w.drain()
  const stop = merged.w.state().train
  const plan = merged.w.ports().plan
  merged.w.ports().plan = async () => { const result = await plan(); result.services[1].plannedSha = sha("e"); result.services[1].dispatchCommand = result.services[1].dispatchCommand.replace(NEW.web, sha("e")); return result }
  merged.w.clock.now = stop.endedAt + 10 * MINUTES
  await merged.w.tick()
  same("release-train: a merge that changes a planned commit 10 minutes after the stop starts a train on that tick", [merged.w.state().train.status, merged.w.state().train.steps[0].plannedSha, dispatchesOf(merged.w.events).at(-1)?.includes(sha("e"))], ["running", sha("e"), true])
  await merged.w.drain()
  same("release-train: a train that a merge starts at a new commit and that stops with the same error files its own Bug ticket", [merged.w.tickets.bugs.length, merged.w.state().train.bug, merged.w.state().train.stoppedAt], [2, 902, "web-staging"])
  T("release-train: that train writes no stopped again line", !merged.w.lines.some((line) => line.includes("stopped again")), merged.w.lines.at(-1))

  const mergeTimes = webStopWorld()
  await mergeTimes.w.drain()
  const wasStopped = mergeTimes.w.state().train
  mergeTimes.w.clock.now = wasStopped.endedAt + 30 * MINUTES
  const count = dispatchesOf(mergeTimes.w.events).length
  for (let index = 0; index < 3; index++) await mergeTimes.w.tick()
  same("release-train: a stopped train with no merge dispatches nothing inside the hour", [mergeTimes.w.state().train.id, dispatchesOf(mergeTimes.w.events).length], [wasStopped.id, count])

  const idle = world({ outcomes: { wait: (options) => (options.serviceUrl?.includes("api-staging") ? { code: 1, result: { reason: "FAILED" } } : null) } })
  await idle.drain()
  const apiStop = idle.state().train
  idle.clock.now = apiStop.endedAt + 30 * MINUTES
  const plansBefore = idle.events.filter((event) => event === "plan").length
  await idle.tick()
  same("release-train: a stopped train reads the plan inside the 4 hour cadence, so a merge starts a train at once", idle.events.filter((event) => event === "plan").length, plansBefore + 1)
}

/** A world whose train files its tickets through the ticket port of the driver, on a GitHub that keeps each ticket open. */
const drivenWorld = (options) => {
  const w = world(options)
  const open = []
  let made = 0
  const { env, release } = scenario({ releasePorts: w.ports(), routes: [["issue list", () => JSON.stringify(open)]] })
  env.now = () => w.clock.now
  env.github.createTicket = async ({ title }) => {
    open.push({ number: 901 + made++, title })
    return { number: open.at(-1).number }
  }
  /** Releases until the next train ends. Returns the step where it stopped or held, and the ticket that it names. */
  const nextTrain = async () => {
    const previous = readTrainState(env.stateDir).train?.id
    w.clock.now += CADENCE_MS
    for (let count = 0; count < 10; count++) {
      await release()
      w.clock.now += TICK
      const { train } = readTrainState(env.stateDir)
      if (train.id !== previous && (train.status === "complete" || train.bug !== null)) {
        const step = train.steps.find((entry) => entry.id === train.stoppedAt || entry.ticket !== undefined)
        return [step.id, train.bug ?? step.ticket]
      }
    }
    return null
  }
  /** The merge that moves the planned commit closes the open tickets. */
  const closeAll = () => open.splice(0)
  return { ports: w.ports(), nextTrain, closeAll }
}

const moveCommits = (plan, letter) => {
  for (const service of plan.services) {
    service.dispatchCommand = service.dispatchCommand?.replace(service.plannedSha, sha(letter))
    service.plannedSha = sha(letter)
  }
}

/** The plan in which only `name` has a release to make. */
const planOnly = (name) => planOf(Object.fromEntries(["api", "web", "landing", "android"].filter((other) => other !== name).map((other) => [other, { needs: false }])))

/** A release ticket stays only while it names the cause. The cause of a stop is unknown, so a new planned commit is a new cause. */
const ticketReuseCases = async () => {
  for (const [service, planned, workflow] of [["api", "api", "release.yml"], ["web", "web", "release.yml"], ["landing", "landing", "release.yml"], ["android", "android", "android-release.yml"], ["ios", "android", "ios-release.yml"]]) {
    const plan = planOnly(planned)
    const driven = drivenWorld({ plan })
    const { dispatch } = driven.ports
    driven.ports.dispatch = async (args) => {
      if (args[2] === workflow) throw new Error("HTTP 422")
      return dispatch(args)
    }
    const first = await driven.nextTrain()
    moveCommits(plan, "e")
    driven.closeAll()
    const atNewCommit = await driven.nextTrain()
    const retry = await driven.nextTrain()
    same(`release-train: a stop of ${service} at a new planned commit files its own Bug ticket, and a retry at that commit keeps it`,
      [first, atNewCommit, retry], [[`${service}-staging`, 901], [`${service}-staging`, 902], [`${service}-staging`, 902]])
  }

  const terraform = (number) => ({ number, text: "- Run terraform apply for the Render service" })
  const plan = planOnly("api")
  const manual = {}
  const driven = drivenWorld({ plan, manual })
  const held = []
  for (const [letter, numbers] of [["a", [11]], ["e", [11]], ["f", [12, 11]], ["0", [12]]]) {
    moveCommits(plan, letter)
    manual.api = numbers.map(terraform)
    held.push((await driven.nextTrain())?.[1])
  }
  same("release-train: a hold at a new planned commit keeps its ticket for the same pull requests and files its own for other pull requests", held, [901, 901, 902, 903])
}

const mobileCases = async () => {
  let moves = 0
  const moved = world()
  const movedPorts = moved.ports()
  const original = movedPorts.dispatch
  movedPorts.dispatch = async (args) => { await original(args); if (args[2] !== "release.yml") moved.main.ui = sha(["e", "d", "c", "b"][moves++]) }
  const verified = []
  movedPorts.waitRelease = ((waited) => async (options) => { if (options.workflow === "android") verified.push(options); return waited(options) })(movedPorts.waitRelease)
  await moved.drain()
  const mobile = moved.state().train.steps.filter((step) => ["android", "ios"].includes(step.kind))
  const mobileDispatches = dispatchesOf(moved.events).filter((event) => /^dispatch (android|ios)-release\.yml/.test(event))
  same("release-train: when main moves after every mobile dispatch the four mobile steps still dispatch and the train completes with no ticket", [mobile.map((step) => step.state), moved.state().train.status, moved.tickets.bugs.length], [["verified", "verified", "verified", "verified"], "complete", 0])
  same("release-train: every Android and iOS dispatch carries source_sha set to the commit that the train recorded", mobileDispatches.map((event) => event.match(/ source_sha=(\w+)/)?.[1]), mobileDispatches.map(() => moved.state().train.mobile.sha))
  same("release-train: every mobile step plans the recorded commit while main moves", mobile.map((step) => step.plannedSha), mobile.map(() => moved.state().train.mobile.sha))
  same("release-train: the Android check reads the planned commit and the head of the dispatch ref apart", verified.map((options) => [options.sha === moved.state().train.mobile.sha, options.workflowSha === mobile.find((step) => step.runId !== null && options.run === step.runId).mainSha, options.sha !== options.workflowSha]), [[true, true, true], [true, true, false]])
  same("release-train: the mobile dispatches build the planned commit and not the head of main", moved.state().train.mobile.sha, NEW.android)

  const codes = world({ codes: 900 })
  await codes.drain()
  same("release-train: the Android codes are the newest code plus one for staging and plus two for production", dispatchesOf(codes.events).filter((event) => event.includes("android-release")).map((event) => event.match(/android_version_code=(\d+)/)[1]), ["901", "902"])
  same("release-train: the iOS build numbers come from App Store Connect for each variant", dispatchesOf(codes.events).filter((event) => event.includes("ios-release")).map((event) => event.match(/build_number=(\d+)/)[1]), ["42", "9"])
}

const requestCases = async () => {
  const w = world()
  await w.drain()
  const ended = w.state().lastEndedAt
  w.clock.now = ended + HOUR
  const plans = () => w.events.filter((event) => event === "plan").length
  await w.tick()
  const idle = plans()
  same("release-train: /release writes a request and reports no running train", [requestTrain(w.stateDir), w.state().requested], [null, true])
  await w.tick()
  same("release-train: a request starts a train at once, inside the cadence", [plans(), w.state().train.status, w.state().requested], [idle + 1, "running", false])
  same("release-train: /release while a train runs reports it and changes nothing", [requestTrain(w.stateDir)?.includes("running"), w.state().requested], [true, false])

  const stopped = world({ outcomes: { wait: (options) => (options.serviceUrl?.includes("api-staging") ? { code: 1, result: { reason: "FAILED" } } : null) } })
  await stopped.drain()
  stopped.clock.now += 20 * 60 * 1000
  requestTrain(stopped.stateDir)
  await stopped.tick()
  same("release-train: a request starts a new train after a stop even with no later merge", [stopped.state().train.status, stopped.tickets.bugs.length], ["running", 1])
}

const unitCases = async () => {
  const command = `gh workflow run release.yml --repo thomasluizon/orbit-api --ref main -f environment=production -f branch='main' -f sha=${NEW.api}`
  const slug = slugsOf(OWNER)
  same("release-train: the pinned production command gives the staging arguments", dispatchArguments(command, "staging", NEW.api, slug), ["workflow", "run", "release.yml", "--repo", "thomasluizon/orbit-api", "--ref", "main", "-f", "environment=staging", "-f", "branch=main", "-f", `sha=${NEW.api}`])
  same("release-train: a command with another repository, another ref or another SHA gives null", [dispatchArguments(command.replace("orbit-api", "other"), "staging", NEW.api, slug), dispatchArguments(command.replace("--ref main", "--ref dev"), "staging", NEW.api, slug), dispatchArguments(command, "staging", sha("0"), slug), dispatchArguments(`${command} -f force_unstaged=true`, "staging", NEW.api, slug), dispatchArguments(undefined, "staging", NEW.api, slug)], [null, null, null, null, null])
  same("release-train: the health URLs of the services", [healthUrl("api", "staging"), healthUrl("web", "production"), healthUrl("landing", "staging")], ["https://api-staging.useorbit.org/health", "https://orbit-web-3qmv.onrender.com/api/health", "https://orbit-landing-staging.onrender.com/"])
  same("release-train: manualStepsOf reads the section up to the next heading", [manualStepsOf("## Assumptions\nx\n\n## Manual steps\n- Run terraform apply\n\n## Test evidence\ny"), manualStepsOf("## Manual steps\nNone"), manualStepsOf("no section"), manualStepsOf(null)], ["- Run terraform apply", "None", "", ""])
  const train = { steps: [{ state: "verified", kind: "release" }, { state: "dispatched", kind: "android", runId: 7 }, { state: "pending", kind: "ios" }, { state: "pending", kind: "android" }] }
  same("release-train: the iOS step dispatches while its Android partner builds, once the Android run title carries the version", [nextAction(train).type, nextAction(train).step.kind], ["dispatch", "ios"])
  const untitled = { steps: [{ state: "dispatched", kind: "android", runId: null }, { state: "pending", kind: "ios" }] }
  same("release-train: the iOS step waits while the Android run has no title with the version", [nextAction(untitled).type, nextAction(untitled).step.kind], ["check", "android"])
  train.steps[2].state = "dispatched"
  same("release-train: with both mobile runs dispatched the next action checks the Android run", [nextAction(train).type, nextAction(train).step.kind], ["check", "android"])
  same("release-train: a train with every step done has no next action", nextAction({ steps: [{ state: "verified" }, { state: "skipped" }, { state: "held" }] }), null)
}

const dryRunCases = async () => {
  const w = world()
  await w.tick({ dryRun: true })
  const lines = w.lines.filter((line) => line.includes(" release "))
  T("release-train: a dry run prints each step that the train would take, for every service", ["api", "web", "landing", "android", "ios"].every((service) => lines.some((line) => line.includes(` release ${service} staging `) && line.endsWith("would dispatch"))), lines.join("\n"))
  same("release-train: a dry run writes no state and dispatches nothing", [existsSync(join(w.stateDir, TRAIN_FILE)), dispatchesOf(w.events)], [false, []])
  const live = world()
  await live.tick()
  const before = readFileSync(join(live.stateDir, TRAIN_FILE), "utf8")
  await live.tick({ dryRun: true })
  same("release-train: a dry run of a running train changes neither the file nor the dispatches", [readFileSync(join(live.stateDir, TRAIN_FILE), "utf8"), dispatchesOf(live.events).length], [before, 1])
}

const portCases = async () => {
  const calls = []
  const run = async (file, args, options = {}) => {
    calls.push([file, ...args])
    const text = args.join(" ")
    if (text.includes("commits/main")) return { status: 0, stdout: `${NEW.web}\n`, stderr: "" }
    // The real endpoint returns `files` on the first page only, up to 300 entries. Any later page has `files: null`, and `[.files[].filename]` exits 1 on it.
    if (text.includes("compare/")) {
      if (text.includes("page=") || !text.includes("[.files[]?.filename]")) return { status: 1, stdout: "", stderr: "jq: error: Cannot iterate over null" }
      const count = text.includes(`...${"c".repeat(40)}`) ? 300 : 120
      return { status: 0, stdout: JSON.stringify(Array.from({ length: count }, (_, index) => `f${index}`)), stderr: "" }
    }
    if (args[0]?.endsWith("wait-release.mjs")) return { status: 0, stdout: `${JSON.stringify({ reason: "SUCCESS" })}\n`, stderr: "" }
    if (args[0]?.endsWith("release-plan.mjs")) return { status: 0, stdout: JSON.stringify(planOf()), stderr: "" }
    if (text.includes("workflow run")) return { status: 0, stdout: text.includes("release.yml") ? "https://github.com/acme/orbit-api/actions/runs/6001\n" : "", stderr: "" }
    if (text.includes("run list")) {
      // The newest 30 runs of test.yml are pull request runs. Only the `--event workflow_dispatch` filter reaches the dispatched runs behind them.
      const dispatched = args[args.indexOf("--event") + 1] === "workflow_dispatch"
      // The push runs of main carry the head branch main, and the pull request runs carry the branch of the pull request.
      if (args[args.indexOf("--branch") + 1] === "main" && !args.includes("--event")) return { status: 0, stdout: JSON.stringify([{ databaseId: 8001, event: "push", headBranch: "main", headSha: NEW.web }]), stderr: "" }
      const pulls = Array.from({ length: 30 }, (_, index) => ({ databaseId: 100 + index, event: "pull_request", displayTitle: "other" }))
      const dispatchedRuns = [{ databaseId: 7001, event: "workflow_dispatch", displayTitle: "Android Release 1.4.0 (812) to open on main" }, { databaseId: 7002, event: "workflow_dispatch", displayTitle: "Android Release 1.4.1 (815) to internal on main" }]
      return { status: 0, stdout: JSON.stringify(dispatched ? dispatchedRuns : pulls), stderr: "" }
    }
    if (text.includes("/files?per_page=100")) {
      if (!args.includes("--paginate")) return { status: 1, stdout: "", stderr: "page 1 only" }
      const names = text.includes("pulls/22/") ? Array.from({ length: 3000 }, (_, index) => `src/f${index}.cs`) : ["infra/a.tf", "src/Orbit.Api/b.cs"]
      return { status: 0, stdout: `${names.join("\n")}\n`, stderr: "" }
    }
    if (text.includes("/actions/runs/5/jobs")) return { status: 0, stdout: "3\n", stderr: "" }
    if (text.includes("/pulls/")) return { status: 0, stdout: JSON.stringify({ body: text.includes("pulls/20 ") ? "## Manual steps\nNone" : "## Manual steps\n- Run terraform apply" }), stderr: "" }
    return { status: 1, stdout: "", stderr: "unexpected" }
  }
  const ports = realPorts({ run, toolsDirectory: "/r/tools", environment: {}, fetchText: async () => "", slugOf: slugsOf("acme") })
  const manual = await ports.manualSteps("api", [{ message: "a (#20)" }, { message: "b (#21)" }, { message: "c (#22)" }])
  same("release-train: the real port reads the files of each Terraform pull request over every page, and null for 3000 files", manual.map((entry) => entry.files), [null, ["infra/a.tf", "src/Orbit.Api/b.cs"], null])
  same("release-train: the real port reads no files for a pull request with no Terraform step", calls.filter((entry) => entry.some((part) => part.includes?.("pulls/20/files"))).length, 0)
  same("release-train: the real port reads the main head", await ports.mainHead("ui"), NEW.web)
  same("release-train: the real port reads the main head of the repository under the owner that its slug port gives", calls.find((entry) => entry.join(" ").includes("commits/main"))[2], "repos/acme/orbit-ui-mobile/commits/main")
  const files = await ports.changedFiles("web", OLD.web, NEW.web)
  same("release-train: the real port reads the compare files with one request on the first page", [files.length, calls.filter((entry) => entry.some((part) => part.includes?.("compare/"))).length], [120, 1])
  same("release-train: the real port returns null for a compare that lists 300 files, which is incomplete", await ports.changedFiles("web", OLD.web, "c".repeat(40)), null)
  same("release-train: the real started-step read counts the started steps of every job of the run", [await ports.runStarted("ui", 5), calls.at(-1).slice(-3)], [true, ["repos/acme/orbit-ui-mobile/actions/runs/5/jobs", "--jq", "[.jobs[].steps[]? | select(.started_at != null)] | length"]])
  same("release-train: the real run list read returns the dispatched run behind 30 pull request runs", (await ports.listRuns("ui", "test.yml")).map((entry) => entry.databaseId), [7001, 7002])
  same("release-train: the real main run list read returns the push run of main behind 30 pull request runs", (await ports.listMainRuns("ui", "test.yml")).map((entry) => entry.databaseId), [8001])
  same("release-train: the real main run list read covers the 100 commits that the plan can pick from", calls.at(-1).slice(calls.at(-1).indexOf("--limit"), calls.at(-1).indexOf("--limit") + 2), ["--limit", "100"])
  same("release-train: the newest Android code is the highest code of the run titles", await ports.newestAndroidCode(), 815)
  same("release-train: the real dispatch returns the run id of the URL that gh prints, and null for no URL",
    [await ports.dispatch(["workflow", "run", "release.yml", "--repo", "thomasluizon/orbit-api"]), await ports.dispatch(["workflow", "run", "test.yml", "--repo", "thomasluizon/orbit-api"])], [6001, null])
  await ports.waitRelease({ repo: "acme/orbit-api", workflow: "release", run: 5, sha: NEW.api, workflowSha: NEW.api, serviceUrl: "https://api.useorbit.org" })
  const wait = calls.find((entry) => entry[0] === process.execPath && entry[1].endsWith("wait-release.mjs"))
  same("release-train: the real wait-release call carries the run, the planned SHA, the workflow SHA, the origin and a short ceiling", [wait.slice(2, 14), wait.includes("--ceiling-minutes")], [["--repo", "acme/orbit-api", "--run", "5", "--sha", NEW.api, "--workflow-sha", NEW.api, "--workflow", "release", "--ceiling-minutes", "0.5"], true])
  same("release-train: the real plan port parses the output of release-plan.mjs", (await ports.plan()).services.length, 4)
  const failing = realPorts({ run: async () => ({ status: 1, stdout: "", stderr: "boom" }), toolsDirectory: "/r/tools", environment: {} })
  let message = ""
  try { await failing.plan() } catch (error) { message = error.message }
  T("release-train: a plan with no output is an error that names the exit", message.includes("exit 1") && message.includes("boom"), message)

  const client = { getAll: async (path, query) => { calls.push(["asc", path, JSON.stringify(query)]); return [{ attributes: { version: "7" } }, { attributes: { version: "41" } }, { attributes: { version: "12" } }, { attributes: {} }] } }
  const environment = { APP_STORE_CONNECT_API_KEY_ID: "k", APP_STORE_CONNECT_API_ISSUER_ID: "i", APP_STORE_CONNECT_API_PRIVATE_KEY: "p" }
  same("release-train: the iOS build number is the highest App Store Connect build plus one", await appStoreBuildNumber({ variant: "staging", environment, readVariable: async () => "6760000001\n", client }), 42)
  same("release-train: the App Store Connect read filters by the app and by iOS", JSON.parse(calls.at(-1)[2]), { "filter[app]": "6760000001", "filter[preReleaseVersion.platform]": "IOS", limit: "200" })
  let code = ""
  try { await appStoreBuildNumber({ variant: "staging", environment: {}, readVariable: async () => "1", client }) } catch (error) { code = error.code }
  same("release-train: missing App Store Connect credentials give NO_CREDENTIALS", code, "NO_CREDENTIALS")
}

const skillCases = () => {
  const read = (name) => readFileSync(join(new URL("../..", import.meta.url).pathname, ".claude", "skills", name), "utf8")
  const files = ["release/SKILL.md", "release/reference.md", "android-release/SKILL.md", "ios-release/SKILL.md"]
  for (const file of files) {
    const text = read(file)
    const banned = text.split("\n").filter((line) => /only the owner|Dispatch only after the owner|confirms the exact inputs|Confirm the exact inputs with the owner|Dispatch only when the owner authorized|Then ask for a plain yes|Only `\/release` and `\/android-release` deploy|Nothing deploys on a merge/i.test(line))
    same(`release-train: ${file} has no line that says only the owner deploys`, banned, [])
    T(`release-train: ${file} names the driver release train`, /release train|driver releases/i.test(text), "no train rule")
  }
  T("release-train: the release skill says /release starts the same train at once", /\/release.*(starts|runs).*same train|same train.*\/release/i.test(read("release/SKILL.md")))
  T("release-train: the release skill and reference state that orbit-api release.yml takes the Render export and never say the driver cannot take one", !/cannot take a Render export/i.test(read("release/SKILL.md")) && /release\.yml.*Render export/i.test(read("release/SKILL.md")) && /release\.yml.*Render export/i.test(read("release/reference.md")))
}

/** CodeQL js/incomplete-url-substring-sanitization: a substring check that holds a full URL accepts a URL with any host around it. */
const urlSubstringCases = () => {
  const toolsDir = join(new URL("../..", import.meta.url).pathname, "tools")
  const sources = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules") return []
    const path = join(directory, entry.name)
    return entry.isDirectory() ? sources(path) : /\.(mjs|js|cjs)$/.test(entry.name) ? [path] : []
  })
  const substringOfUrl = /\.(?:includes|indexOf)\(\s*[`'"][^`'"]*:\/\//
  const found = sources(toolsDir).flatMap((path) => readFileSync(path, "utf8").split("\n").flatMap((line, index) => (substringOfUrl.test(line) ? [`${relative(toolsDir, path)}:${index + 1}`] : [])))
  same("release-train: no tools file checks a URL with a substring match, so no host hides inside the URL", found, [])
}

const noMergeHoldCases = async () => {
  const exported = await import("../lib/release-train.mjs")
  same("release-train: the train exports no merge hold", Object.keys(exported).filter((name) => /hold/i.test(name)), [])
}

export const cases = async () => {
  await fullTrainCases()
  await ownerCases()
  await loopCases()
  await cadenceCases()
  await failureCases()
  await lostDispatchCases()
  await restartCases()
  await movedHeadCases()
  await scopeCases()
  await holdCases()
  await evalHoldCases()
  await proofHoldCases()
  await gateCases()
  await refusalCases()
  await lostRunCases()
  await noGreenCases()
  await stoppedCases()
  await ticketReuseCases()
  await mobileCases()
  await noMergeHoldCases()
  await requestCases()
  await unitCases()
  await dryRunCases()
  await portCases()
  skillCases()
  urlSubstringCases()
}
