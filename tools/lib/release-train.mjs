/**
 * The release train of the delivery driver. One train releases every service that has unreleased work, staging first and
 * then production, in the order API, web, landing, mobile (Android, then iOS). The train state is one file in the driver
 * state directory. Each tick of the release loop of the driver (each 60 seconds) advances the train by at most one dispatch or one check, and a step is written before it is
 * dispatched, so a restart resumes the train and never dispatches a step twice.
 *
 * Every outward read and write goes through `ports`, so a test runs the whole train with no network.
 */

import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import { GATE_WORKFLOWS, NO_GREEN_COMMIT } from "../release-plan.mjs"
import { apiClient, appStoreToken } from "./app-store-connect.mjs"
import { gatePassed, holdReason, liveHold, liveProof } from "./eval-hold.mjs"
import { repositorySlugOf } from "./github.mjs"

export const TRAIN_FILE = "release-train.json"
export const CADENCE_MS = 4 * 60 * 60 * 1000
/** A stopped train starts again at the same planned commits this long after its stop, so a cause outside the code never holds the release. */
export const RETRY_MS = 60 * 60 * 1000
const MINUTE = 60 * 1000
const PLAN_EVERY_MS = 10 * MINUTE
const RUN_FIND_MS = 10 * MINUTE
const RUN_CEILING_MS = 360 * MINUTE
const TESTS_CEILING_MS = 90 * MINUTE // the run time of one Tests or Guards run: the sum of the intervals between two polls that both read it in_progress
const CLOCK_SKEW_MS = 2 * MINUTE
const VERIFY_ATTEMPTS = 3
const SHA = /^[a-f0-9]{40}$/
const COMPARE_FILE_LIMIT = 300 // GitHub lists at most 300 files of a compare, so a list of this size is incomplete
const WEB_PATHS = [/^apps\/web\//, /^packages\/shared\//]
const MOBILE_PATHS = [/^apps\/mobile\//, /^packages\/shared\//]
/** The text of a release refusal for a missing green Tests or Guards run: `release.yml` and `android-release.yml` of the UI, and `release-admission.mjs` of orbit-api. */
const REFUSAL = /requires a successful \S+\.yml push or workflow_dispatch run|missing or failing checks for|requires successful .+ \((?:test|guards)\.yml\) on [a-f0-9]{40}|No successful check runs for \S+\.yml on/

export const SERVICES = {
  api: { repoKey: "api", repo: "orbit-api", origins: { staging: "https://api-staging.useorbit.org", production: "https://api.useorbit.org" }, preDeployJobs: ["prepare"] },
  web: { repoKey: "ui", repo: "orbit-ui-mobile", origins: { staging: "https://orbit-web-staging-eakn.onrender.com", production: "https://orbit-web-3qmv.onrender.com" }, preDeployJobs: ["Select the release commit", "build", "admission"] },
  landing: { repoKey: "landing", repo: "orbit-landing-page", origins: { staging: "https://orbit-landing-staging.onrender.com", production: "https://useorbit.org" }, preDeployJobs: [] },
  android: { repoKey: "ui", repo: "orbit-ui-mobile" },
  ios: { repoKey: "ui", repo: "orbit-ui-mobile" },
}
/** True when no job of a run began work past the pre-deploy jobs of its service: no deploy, no test and no app publish. A job that the run skipped, or that never ran a step, never began. */
const neverPastPreDeploy = (jobs, service) => jobs.every((job) => job.conclusion === "skipped" || (job.steps ?? []).length === 0 || SERVICES[service].preDeployJobs.includes(job.name))
/** The health URL of a service in one environment. The landing page serves its build tag at the root. */
export const healthUrl = (service, environment) => new URL({ api: "/health", web: "/api/health", landing: "/" }[service], SERVICES[service].origins[environment]).href
/** The `owner/repository` slug of a service, read by the port from the git remote of its checkout. */
const slugOf = (ctx, service) => ctx.ports.slug(SERVICES[service].repoKey)
const ENVIRONMENTS = ["staging", "production"]
const TRACKS = { staging: "internal", production: "open" }

const DISPATCH_COMMAND = /^gh workflow run release\.yml --repo (\S+) --ref main -f environment=(production|staging) -f branch='main' -f sha=([a-f0-9]{40})$/

/** The empty state: no train, no end time, no plan read. */
const emptyState = () => ({ train: null, lastEndedAt: null, lastPlanAt: null, requested: false })

export const readTrainState = (stateDir) => {
  try {
    const saved = JSON.parse(readFileSync(join(stateDir, TRAIN_FILE), "utf8"))
    return { ...emptyState(), ...saved }
  } catch {
    return emptyState()
  }
}

const writeTrainState = (stateDir, state) => writeFileSync(join(stateDir, TRAIN_FILE), `${JSON.stringify(state)}\n`)

/**
 * The `gh workflow run` arguments of a pinned `dispatchCommand` of `release-plan.mjs`, for the wanted environment. Null when the command has another shape.
 * `slug(repoKey)` gives the slug that the checkout of a repository reads, and the command must name one of the three.
 */
export const dispatchArguments = (command, environment, plannedSha, slug) => {
  const match = DISPATCH_COMMAND.exec(command ?? "")
  if (!match || match[3] !== plannedSha || !["api", "ui", "landing"].some((key) => slug(key) === match[1])) return null
  return ["workflow", "run", "release.yml", "--repo", match[1], "--ref", "main", "-f", `environment=${environment}`, "-f", "branch=main", "-f", `sha=${plannedSha}`]
}

const done = (step) => ["verified", "skipped", "held"].includes(step.state)

/** The next action of a train: the first step that is not done. An iOS step dispatches while its Android partner builds, but only while a resolved Android run is live (the step is dispatched and has a run). */
export const nextAction = (train) => {
  for (let index = 0; index < train.steps.length; index++) {
    const step = train.steps[index]
    if (done(step)) continue
    if (step.state === "pending") return { type: "dispatch", step }
    const partner = train.steps[index + 1]
    if (step.kind === "android" && step.state === "dispatched" && step.runId !== null && partner?.kind === "ios" && partner.state === "pending") return { type: "dispatch", step: partner }
    return { type: "check", step }
  }
  return null
}

const releaseSteps = (service, plan) => ENVIRONMENTS.map((environment) => ({
  id: `${service}-${environment}`, service, environment, kind: "release", plannedSha: plan.plannedSha, command: plan.dispatchCommand,
  state: "pending", reason: null, group: null, noted: false, dispatchedAt: null, mainSha: null, runId: null, url: null, checks: 0, retried: false, tests: null, previousRunId: null,
}))

const mobileSteps = (plan) => ENVIRONMENTS.flatMap((environment) => ["android", "ios"].map((service) => ({
  id: `${service}-${environment}`, service, environment, kind: service, plannedSha: plan.plannedSha, command: null,
  state: "pending", reason: null, group: service === "ios" ? "ios" : null, noted: false, dispatchedAt: null, mainSha: null, runId: null, url: null, checks: 0, retried: false, tests: null, previousRunId: null,
})))

const touches = (files, patterns) => files.some((file) => patterns.some((pattern) => pattern.test(file)))

/** True when the web release carries one of the files. Unknown files (null) count. */
export const webChanged = (files) => files === null || touches(files, WEB_PATHS)

/** The text of the `## Manual steps` section of a pull request body, or an empty string. */
export const manualStepsOf = (body) => {
  const match = /^##\s+Manual steps\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(body ?? "")
  return match ? match[1].trim() : ""
}

/** The paths that an API release carries: the image builds from `Dockerfile` and `src/`, and the release runs `release.yml` and its scripts. */
const API_RELEASE_PATHS = [/^src\//, /^Dockerfile$/, /^\.github\/workflows\/release\.yml$/, /^\.github\/scripts\//]
const PULL_FILE_LIMIT = 3000 // GitHub lists at most 3000 files of a pull request, so a list of this size is incomplete

/** True when a line of the Manual steps names a Terraform step and does not deny one. */
const namesTerraform = (text) => text.split("\n").some((line) => /terraform/i.test(line) && !/\b(no|none|not|without|n\/a)\b/i.test(line))

/**
 * True when the Terraform step of one pull request must run before the API release. The step guards only the code that the
 * release carries, so a pull request that changes no such path holds nothing. Unknown files (null or absent) hold.
 */
export const needsTerraformFirst = (entry) => namesTerraform(entry.text) && (!Array.isArray(entry.files) || touches(entry.files, API_RELEASE_PATHS))

/** The reason that the API step holds, or null. It names every unreleased API pull request with a Terraform step for a path that the release carries. */
const apiHoldReason = async (plan, ports) => {
  if (plan.deployedSha === null) return null
  const steps = await ports.manualSteps("api", plan.commits ?? [])
  const numbers = steps.filter(needsTerraformFirst).map((entry) => entry.number).sort((left, right) => left - right)
  if (numbers.length === 0) return null
  return `unreleased API pull requests ${numbers.map((number) => `#${number}`).join(", ")}: a Terraform step under Manual steps and a changed path that the API release carries`
}

/**
 * Holds steps while a run against staging is live, so a release never lands in the middle of a run: each pending API step for an
 * eval run, and each service that still owes its staging release for a proof of the driver. Returns the steps that it held. A held
 * step is not failed: it files no ticket, and the train that follows the end of the run plans it again.
 */
const holdForStagingRun = (ctx, steps) => {
  const proof = liveProof(ctx.stateDir, ctx.now())
  const record = liveHold(ctx.stateDir, ctx.now())
  const pending = steps.filter((step) => step.kind === "release" && step.state === "pending")
  const proved = proof === null ? [] : pending.filter((step) => step.environment === "staging").map((step) => step.service)
  const held = pending.filter((step) => proved.includes(step.service) || (record !== null && step.service === "api"))
  for (const step of held) Object.assign(step, { state: "held", group: step.service, reason: proved.includes(step.service) ? `the staging proof of ticket #${proof.ticket} runs since ${proof.startedAt}` : holdReason(record), noted: true, evalHold: true })
  return held
}

/** The API paths that change what the assistant reads or does. */
const API_AI_PATHS = [/^src\/Orbit\.Application\/Chat\//, /^src\/Orbit\.Infrastructure\/AI\//, /^src\/Orbit\.Infrastructure\/Services\/(Prompts\/|SystemPromptBuilder|AiIntentService|Agent(Catalog|Operation)|Pending|Conversation|ModelToolPayload)/]
const AI_GATE_REASON = "no passing report of the Orbit AI core gate for an API commit of this release, which changes the AI: run the gate on staging and merge it (the ai-eval skill)"

/**
 * The API plan that the core gate allows. A release that changes the AI ships the newest of its commits with a passing
 * report, because production takes only the commit that staging serves. With none, staging takes the planned commit,
 * where the gate runs, and `held` names why production waits.
 */
const gateApi = async (ctx, plan) => {
  if (plan.deployedSha !== null) {
    const files = await ctx.ports.changedFiles("api", plan.deployedSha, plan.plannedSha)
    if (files !== null && !touches(files, API_AI_PATHS)) return { plan, held: null }
  }
  const sha = plan.commits.findLast((commit) => gatePassed(ctx.stateDir, commit.sha))?.sha
  if (sha === undefined) return { plan, held: AI_GATE_REASON }
  return { plan: { ...plan, plannedSha: sha, dispatchCommand: plan.dispatchCommand.replace(plan.plannedSha, sha) }, held: null }
}

/** True when the hold of an earlier train ended: its held steps are cleared, and the next tick plans a new train at once. */
const resumeAfterEvalHold = (ctx, state) => {
  const held = state.train?.steps.filter((step) => step.evalHold === true && step.state === "held") ?? []
  if (held.length === 0 || liveHold(ctx.stateDir, ctx.now()) !== null || liveProof(ctx.stateDir, ctx.now()) !== null) return false
  for (const step of held) step.evalHold = false
  state.requested = true
  save(ctx, state)
  return true
}

/** The steps of a new train from the production plan. Each decision of a skipped service has its own log reason. */
const decideSteps = async (ctx, plan, notes) => {
  const { ports } = ctx
  const byName = Object.fromEntries(plan.services.map((service) => [service.name, service]))
  const steps = []
  if (byName.api?.needsRelease) {
    const gate = await gateApi(ctx, byName.api)
    const added = releaseSteps("api", gate.plan)
    const reason = await apiHoldReason(byName.api, ports)
    if (reason !== null) for (const step of added) Object.assign(step, { state: "held", group: "api", reason })
    else if (gate.held !== null) Object.assign(added[1], { state: "held", group: "api", reason: gate.held })
    steps.push(...added)
  } else notes.push("api: nothing to release")
  if (byName.web?.needsRelease) {
    const files = byName.web.deployedSha === null ? null : await ports.changedFiles("ui", byName.web.deployedSha, byName.web.plannedSha)
    if (webChanged(files)) steps.push(...releaseSteps("web", byName.web))
    else notes.push("web: no apps/web or packages/shared file changed")
  } else notes.push(`web: ${byName.web?.baselineError ?? "nothing to release"}`)
  if (byName.landing?.needsRelease) steps.push(...releaseSteps("landing", byName.landing))
  else notes.push("landing: nothing to release")
  if (byName.android?.needsRelease) {
    const files = byName.android.deployedSha === null ? null : await ports.changedFiles("ui", byName.android.deployedSha, byName.android.plannedSha)
    if (files === null || touches(files, MOBILE_PATHS)) steps.push(...mobileSteps(byName.android))
    else notes.push("mobile: no apps/mobile or packages/shared file changed")
  } else notes.push(`mobile: ${byName.android?.baselineError ?? "nothing to release"}`)
  return steps
}

const plannedShas = (steps) => Object.fromEntries(steps.filter((step) => step.state !== "skipped").map((step) => [step.service === "ios" ? "android" : step.service, step.plannedSha]))

const iso = (ms) => new Date(ms).toISOString()

/** One `release` log line for a step: service, environment, planned SHA, run link and result. */
const stepLine = (ctx, step, result) => ctx.log(`${iso(ctx.now())} release ${step.service} ${step.environment} ${step.plannedSha ?? "-"} ${step.url ?? "-"} ${result}`)

const save = (ctx, state) => { if (!ctx.dryRun) writeTrainState(ctx.stateDir, state) }

const stopTrain = (ctx, state, step, error) => {
  const train = state.train
  step.state = "failed"
  step.reason = error
  train.status = "stopped"
  train.endedAt = ctx.now()
  train.stoppedAt = step.id
  train.planned = plannedShas(train.steps)
  state.lastEndedAt = ctx.now()
  stepLine(ctx, step, `failed: ${error}`)
  save(ctx, state)
}

const endTrain = (ctx, state) => {
  state.train.status = "complete"
  state.train.endedAt = ctx.now()
  state.train.planned = plannedShas(state.train.steps)
  state.lastEndedAt = ctx.now()
  ctx.log(`${iso(ctx.now())} release train ${state.train.id} complete: ${state.train.steps.map((step) => `${step.id} ${step.state}`).join(", ")}`)
  save(ctx, state)
}

/** Files the tickets that a held step or a stopped train owes, once each. A dry run files nothing. */
const fileOwed = async (ctx, state) => {
  if (ctx.dryRun) return
  const train = state.train
  for (const step of train.steps) {
    if (step.state !== "held" || step.noted) continue
    const sibling = train.steps.find((other) => other !== step && other.group === step.group && other.ticket !== undefined)
    const where = step.group === "api" ? "API" : "iOS"
    step.noted = true
    // The driver keeps an open hold ticket with the same title, so the title names the cause. GitHub takes at most 256 characters.
    step.ticket = sibling ? sibling.ticket : await ctx.tickets.hold({ title: `Release train holds the ${where} step: ${step.reason}`.slice(0, 256), repoKey: SERVICES[step.service].repoKey, reason: `The release train holds the ${where} step (${step.id}): ${step.reason}.` })
    stepLine(ctx, step, `held: ${step.reason}`)
    save(ctx, state)
  }
  if (train.status === "stopped" && train.bug === null) {
    const step = train.steps.find((entry) => entry.id === train.stoppedAt)
    // A retry at the same planned commit that stops at the same step with the same error keeps the Bug ticket of the first stop. A train at a new commit files its own ticket, because the merge that changed the commit has closed the old one.
    if (train.retryOf && train.retryOf.stoppedAt === step.id && train.retryOf.plannedSha === step.plannedSha && train.retryOf.error === step.reason) {
      train.bug = train.retryOf.bug
      save(ctx, state)
      return ctx.log(`${iso(ctx.now())} release train ${train.id} stopped again at ${step.id} with the same error: the ticket #${train.bug} stays and the next retry starts at ${iso(train.endedAt + RETRY_MS)}`)
    }
    const body = `The release train ${train.id} stopped at ${step.service} ${step.environment}.\n\nStep: ${step.id}\nPlanned SHA: ${step.plannedSha ?? "none"}\nRun: ${step.url ?? "no run"}\nError: ${step.reason}\n\nLater services did not start. The driver starts the train again at the same planned commits ${RETRY_MS / MINUTE} minutes after the stop, and at once after a later merge changes a planned commit.`
    train.bug = await ctx.tickets.bug({ title: `Release train stopped at ${step.service} ${step.environment}: ${String(step.reason).slice(0, 80)}`, body, repoKey: SERVICES[step.service].repoKey })
    save(ctx, state)
  }
}

const dispatchRelease = async (ctx, state, step) => {
  const args = dispatchArguments(step.command, step.environment, step.plannedSha, ctx.ports.slug)
  if (args === null) return stopTrain(ctx, state, step, "the pinned dispatch command has an unexpected shape")
  await dispatchWith(ctx, state, step, args)
}

/** A 4xx answer proves that GitHub started no run. Any other failure can follow an applied dispatch, so the train looks for the run. */
const refused = (error) => /\bHTTP 4\d\d\b/.test(error.message)

/** Writes the step as dispatching before the dispatch, so a restart never dispatches it twice. */
const dispatchWith = async (ctx, state, step, args) => {
  step.dispatchedAt = ctx.now()
  step.dispatchedRunId = null
  step.dispatchError = null
  step.state = "dispatching"
  save(ctx, state)
  try {
    step.dispatchedRunId = await ctx.ports.dispatch(args) ?? null
  } catch (error) {
    if (refused(error)) return stopTrain(ctx, state, step, `dispatch failed: ${error.message}`)
    step.dispatchError = error.message
  }
  step.state = "dispatched"
  save(ctx, state)
  stepLine(ctx, step, step.dispatchError === null ? "dispatched" : `the dispatch failed with no refusal, so the step looks for its run: ${step.dispatchError}`)
}

/** The shared version and the two Android codes, read when the first mobile step dispatches. Each mobile workflow builds the planned commit through `source_sha`, so `main` can move. */
const prepareMobile = async (ctx, state, plannedSha) => {
  const { ports } = ctx
  const [production, staging] = await Promise.all([ports.mobilePlan("production"), ports.mobilePlan("staging")])
  const newer = [production.nextVersion, staging.nextVersion].filter(Boolean).sort((left, right) => {
    const a = left.split(".").map(Number), b = right.split(".").map(Number)
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2]
  }).at(-1)
  if (!newer) throw new Error("the mobile version plan has no nextVersion")
  const newest = await ports.newestAndroidCode()
  state.train.mobile = { appVersion: newer, sha: plannedSha, stagingCode: newest + 1, productionCode: newest + 2 }
}

const dispatchAndroid = async (ctx, state, step) => {
  const train = state.train
  if (train.mobile === null) {
    try { await prepareMobile(ctx, state, step.plannedSha) } catch (error) { return stopTrain(ctx, state, step, `mobile version unreadable: ${error.message}`) }
    save(ctx, state)
  }
  const code = step.environment === "staging" ? train.mobile.stagingCode : train.mobile.productionCode
  step.plannedSha = train.mobile.sha
  step.version = train.mobile.appVersion
  step.code = code
  await dispatchWith(ctx, state, step, ["workflow", "run", "android-release.yml", "--repo", slugOf(ctx, "android"), "--ref", "main", "-f", `app_version=${train.mobile.appVersion}`, "-f", `android_version_code=${code}`, "-f", `track=${TRACKS[step.environment]}`, "-f", `source_sha=${train.mobile.sha}`])
}

const dispatchIos = async (ctx, state, step) => {
  const train = state.train
  let build
  try {
    build = await ctx.ports.iosBuildNumber(step.environment)
  } catch (error) {
    if (error.code !== "NO_CREDENTIALS") return stopTrain(ctx, state, step, `iOS build number unreadable: ${error.message}`)
    for (const entry of train.steps) if (entry.group === "ios" && !done(entry)) Object.assign(entry, { state: "held", reason: error.message })
    return save(ctx, state)
  }
  step.plannedSha = train.mobile.sha
  step.version = train.mobile.appVersion
  step.build = build
  await dispatchWith(ctx, state, step, ["workflow", "run", "ios-release.yml", "--repo", slugOf(ctx, "ios"), "--ref", "main", "-f", `variant=${step.environment}`, "-f", `app_version=${train.mobile.appVersion}`, "-f", `build_number=${build}`, "-f", `source_sha=${train.mobile.sha}`])
}

const dispatchStep = async (ctx, state, step) => {
  if (step.kind === "release") return dispatchRelease(ctx, state, step)
  if (step.kind === "android") return dispatchAndroid(ctx, state, step)
  return dispatchIos(ctx, state, step)
}

const WORKFLOW_FILES = { release: "release.yml", android: "android-release.yml", ios: "ios-release.yml" }

/**
 * The run of a dispatched step, null while it is not listed yet, or an error text. The id that the dispatch printed names the run.
 * With no id (a restart in the middle of a dispatch), the one new dispatch run is the run of the step. Its head commit proves
 * nothing, because `main` can move between a dispatch and its run. A run that another step of the train holds is never new.
 */
const resolveRun = async (ctx, step, train) => {
  const taken = new Set([step.previousRunId, ...train.steps.filter((other) => other !== step).map((other) => other.runId)])
  const runs = await ctx.ports.listRuns(SERVICES[step.service].repoKey, WORKFLOW_FILES[step.kind])
  const title = step.kind === "android" ? `Android Release ${step.version} (${step.code}) to ${TRACKS[step.environment]} on ` : null
  const id = step.dispatchedRunId ?? null
  const isNew = (run) => run.event === "workflow_dispatch" && run.headBranch === "main" &&
    Date.parse(run.createdAt) >= step.dispatchedAt - CLOCK_SKEW_MS && !taken.has(run.databaseId)
  const matches = runs.filter((run) => (id === null ? isNew(run) : run.databaseId === id) && (title === null || run.displayTitle?.startsWith(title)))
  if (matches.length === 1) return { run: matches[0] }
  if (matches.length > 1) return { error: `${matches.length} new runs match the dispatch, so no run is unique` }
  if (ctx.now() - step.dispatchedAt <= RUN_FIND_MS) return { run: null }
  return { error: step.dispatchError ? `dispatch failed: ${step.dispatchError}` : "no unique new run appeared for the dispatch" }
}

/** The newest listed Tests run and Guards run at the planned commit of a step, null for a workflow with none. */
const runsAtPlanned = (step, list, since = -Infinity) => Promise.all(GATE_WORKFLOWS.map(async (workflow) => (await list(SERVICES[step.service].repoKey, workflow))
  .filter((run) => run.headSha === step.plannedSha && Date.parse(run.createdAt) >= since)
  .sort((left, right) => right.createdAt.localeCompare(left.createdAt))[0] ?? null))

const passed = (run) => run?.status === "completed" && run.conclusion === "success"

/** A refusal dispatches Tests and Guards only while `main` is at a planned commit with no green runs. In every other case the step reads the runs of `main` at that commit, which are never cancelled. */
const startTests = async (ctx, state, step) => {
  const green = (await runsAtPlanned(step, ctx.ports.listMainRuns)).every(passed)
  const head = await ctx.ports.mainHead(SERVICES[step.service].repoKey).catch(() => null)
  let dispatched = !green && head === step.plannedSha
  const startedAt = ctx.now()
  let dispatchError = null
  if (dispatched) {
    const ids = []
    for (const workflow of GATE_WORKFLOWS) {
      try {
        ids.push(await ctx.ports.dispatch(["workflow", "run", workflow, "--repo", slugOf(ctx, step.service), "--ref", "main"]))
      } catch (error) {
        if (refused(error)) return stopTrain(ctx, state, step, `the Tests and Guards dispatch failed: ${error.message}`)
        dispatchError = error.message
      }
    }
    // `main` can move between the head read and a dispatch. A run of a later commit tests nothing here, so the step then reads the runs of `main` at the planned commit.
    const heads = await Promise.all(ids.filter(Boolean).map((id) => ctx.ports.runStatus(SERVICES[step.service].repoKey, id).then((run) => run.headSha, () => step.plannedSha)))
    dispatched = heads.every((sha) => sha === step.plannedSha)
  }
  step.state = "testing"
  step.previousRunId = step.runId
  step.runId = null
  step.tests = { dispatchedAt: startedAt, ran: {}, readRunningAt: {}, dispatched, dispatchError }
  step.retried = true
  save(ctx, state)
  const next = dispatched ? "dispatched test.yml and guards.yml" : green ? "the planned SHA has green runs, so the release dispatches again" : "main moved, so the step waits for the runs at the planned SHA"
  stepLine(ctx, step, `refused for a missing green Tests or Guards run: ${next}`)
}

/** A Tests or Guards run waits in the runner queue behind the pull request runs, so the run ceiling counts the run time and the queue has its own ceiling. */
const checkTests = async (ctx, state, step) => {
  // A train state written before the push wait has no `dispatched` flag and always dispatched.
  const dispatched = step.tests.dispatched !== false
  const runs = dispatched
    ? await runsAtPlanned(step, ctx.ports.listRuns, step.tests.dispatchedAt - CLOCK_SKEW_MS)
    : await runsAtPlanned(step, ctx.ports.listMainRuns)
  if (runs.some((run) => run?.status === "completed" && run.conclusion !== "success")) return stopTrain(ctx, state, step, "the Tests or Guards run at the planned SHA failed")
  if (runs.every(passed)) {
    step.url = null
    step.state = "pending"
    save(ctx, state)
    return stepLine(ctx, step, "Tests and Guards are green: the release dispatches again")
  }
  if (step.tests.dispatchError && runs.includes(null) && ctx.now() - step.tests.dispatchedAt > RUN_FIND_MS) return stopTrain(ctx, state, step, `the Tests and Guards dispatch failed: ${step.tests.dispatchError}`)
  // A run goes back to queued between its job waves, so only the time between two polls that both read in_progress counts.
  step.tests.ran ??= {} // a train state written before the run time clock has no map
  step.tests.readRunningAt ??= {}
  GATE_WORKFLOWS.forEach((workflow, index) => {
    if (runs[index]?.status === "in_progress") {
      const previous = step.tests.readRunningAt[workflow]
      if (typeof previous === "number") step.tests.ran[workflow] = (step.tests.ran[workflow] ?? 0) + ctx.now() - previous
      step.tests.readRunningAt[workflow] = ctx.now()
    } else step.tests.readRunningAt[workflow] = null
  })
  save(ctx, state)
  const slow = GATE_WORKFLOWS.find((workflow, index) => runs[index]?.status !== "completed" && (step.tests.ran[workflow] ?? 0) > TESTS_CEILING_MS)
  if (slow) return stopTrain(ctx, state, step, `the ${slow} run did not finish in 90 minutes of run time`)
  if (ctx.now() - step.tests.dispatchedAt > RUN_CEILING_MS) stopTrain(ctx, state, step, "the Tests and Guards runs did not finish before the wait ceiling of 360 minutes")
}

const verifyExtra = async (ctx, step) => {
  if (step.service === "landing") return (await ctx.ports.landingDeployed(step.plannedSha, step.environment)) ? null : "no successful GitHub Deployment exists for the planned SHA"
  return null
}

/** A run that did not succeed and has no started step in any job ran no code and uploaded nothing, so its step dispatches again once. The run conclusion is no proxy: the lost run of an incident concludes failure while only its job concludes cancelled. */
const redispatchLostRun = (ctx, state, step, reason) => {
  step.previousRunId = step.runId
  step.runId = null
  step.reran = true
  step.state = "pending"
  save(ctx, state)
  stepLine(ctx, step, `${reason}: the step dispatches again once`)
}

const checkStep = async (ctx, state, step) => {
  const { ports } = ctx
  if (step.state === "testing") return checkTests(ctx, state, step)
  const repoKey = SERVICES[step.service].repoKey
  if (step.runId === null) {
    const resolved = await resolveRun(ctx, step, state.train)
    if (resolved.error) return stopTrain(ctx, state, step, resolved.error)
    if (resolved.run === null) return
    step.runId = resolved.run.databaseId
    step.url = resolved.run.url
    step.mainSha = resolved.run.headSha
    save(ctx, state)
    stepLine(ctx, step, "run found")
  }
  const run = await ports.runStatus(repoKey, step.runId)
  if (run.status !== "completed") {
    if (ctx.now() - step.dispatchedAt > RUN_CEILING_MS) stopTrain(ctx, state, step, "the run did not finish before the wait ceiling of 360 minutes")
    return
  }
  step.url = run.url
  if (run.conclusion !== "success" && !step.reran && await ports.runStarted(repoKey, step.runId).catch(() => true) === false) return redispatchLostRun(ctx, state, step, "no job of the run started a step")
  // A runner that never closes a job lets the job timeout end the run as cancelled though every step passed. A release is idempotent by commit and image digest, and only a run whose jobs show that no deploy, test or app publish began dispatches once more. A mobile build reserves a store version code, so it never does.
  if (run.conclusion === "cancelled" && step.kind === "release" && !step.reran && await ports.runJobs(repoKey, step.runId).then((jobs) => neverPastPreDeploy(jobs, step.service)).catch(() => false)) return redispatchLostRun(ctx, state, step, "the run ended as cancelled before any deploy, test or app publish began")
  if (step.kind === "ios") {
    if (run.conclusion !== "success") return stopTrain(ctx, state, step, `the run ended as ${run.conclusion}`)
    step.state = "verified"
    save(ctx, state)
    return stepLine(ctx, step, "verified")
  }
  if (step.environment === "staging" && step.kind === "release") await ports.wake([healthUrl(step.service, "staging")])
  const waited = await ports.waitRelease(step.kind === "android"
    ? { repo: slugOf(ctx, "android"), workflow: "android", run: step.runId, sha: step.plannedSha, workflowSha: step.mainSha }
    : { repo: slugOf(ctx, step.service), workflow: "release", run: step.runId, sha: step.plannedSha, workflowSha: step.mainSha, serviceUrl: SERVICES[step.service].origins[step.environment] })
  if (waited.code === 3 || (waited.code === 1 && waited.result?.reason === "READ_ERROR" && run.conclusion === "success")) {
    step.checks += 1
    save(ctx, state)
    if (step.checks >= VERIFY_ATTEMPTS) return stopTrain(ctx, state, step, `the verification did not settle after ${VERIFY_ATTEMPTS} checks: ${waited.result?.error ?? waited.result?.reason ?? "ceiling"}`)
    return stepLine(ctx, step, `verification not settled (${step.checks} of ${VERIFY_ATTEMPTS})`)
  }
  if (waited.code !== 0) {
    if (run.conclusion !== "success" && !step.retried && await ports.failedLog(repoKey, step.runId).then((text) => REFUSAL.test(text)).catch(() => false)) return startTests(ctx, state, step)
    return stopTrain(ctx, state, step, `${waited.result?.reason ?? "FAILED"}: ${waited.result?.error ?? `the run ended as ${run.conclusion}`}`)
  }
  const extra = await verifyExtra(ctx, step).catch((error) => error.message)
  if (extra !== null) return stopTrain(ctx, state, step, extra)
  step.state = "verified"
  save(ctx, state)
  stepLine(ctx, step, "verified")
}

const startTrain = async (ctx, state, forced) => {
  const { ports } = ctx
  state.lastPlanAt = ctx.now()
  save(ctx, state)
  await ports.wake(["api", "web", "landing"].map((service) => healthUrl(service, "staging")))
  const plan = await ports.plan()
  // A service with no green commit waits for a later train. Any other unreadable baseline holds the whole train, because the services release in order.
  const unreadable = plan.services.filter((service) => service.baselineError && service.baselineError !== NO_GREEN_COMMIT)
  if (unreadable.length > 0) return ctx.log(`${iso(ctx.now())} release plan unreadable: ${unreadable.map((service) => `${service.name} ${service.baselineError}`).join("; ")}`)
  const notes = []
  const steps = await decideSteps(ctx, plan, notes)
  holdForStagingRun(ctx, steps)
  if (steps.length === 0) {
    state.requested = false
    save(ctx, state)
    return ctx.log(`${iso(ctx.now())} release train idle: ${notes.join("; ")}`)
  }
  const previous = state.train
  let retryOf = null
  if (previous?.status === "stopped") {
    const stop = previous.steps.find((step) => step.id === previous.stoppedAt)
    if (previous.bug != null && stop) retryOf = { bug: previous.bug, stoppedAt: stop.id, plannedSha: stop.plannedSha, error: stop.reason }
    const retryAt = (previous.endedAt ?? state.lastEndedAt ?? 0) + RETRY_MS
    // A merge that changes a planned commit starts a train now. With the same commits, the train starts again once the retry time passes.
    if (!forced && Object.entries(plannedShas(steps)).every(([service, sha]) => previous.planned?.[service] === sha) && ctx.now() < retryAt) {
      return ctx.log(`${iso(ctx.now())} release train waits: the train ${previous.id} stopped at ${previous.stoppedAt}, no later merge changed a planned commit, and the retry starts at ${iso(retryAt)}`)
    }
  }
  state.requested = false
  state.train = { id: iso(ctx.now()), status: "running", startedAt: ctx.now(), endedAt: null, steps, mobile: null, bug: null, stoppedAt: null, planned: null, retryOf }
  save(ctx, state)
  ctx.log(`${iso(ctx.now())} release train ${state.train.id} start: ${steps.map((step) => `${step.id} ${step.state === "held" ? "held" : step.plannedSha.slice(0, 9)}`).join(", ")}${notes.length > 0 ? ` (${notes.join("; ")})` : ""}`)
  if (ctx.dryRun) for (const step of steps) stepLine(ctx, step, step.state === "held" ? `would hold: ${step.reason}` : "would dispatch")
  else await advanceTrain(ctx, state)
}

const advanceTrain = async (ctx, state) => {
  const train = state.train
  const heldNow = holdForStagingRun(ctx, train.steps)
  if (heldNow.length > 0) {
    save(ctx, state)
    for (const step of heldNow) stepLine(ctx, step, `held: ${step.reason}`)
  }
  await fileOwed(ctx, state)
  if (train.status === "stopped") return
  const action = nextAction(train)
  if (action === null) return endTrain(ctx, state)
  if (ctx.dryRun) return stepLine(ctx, action.step, `${action.type === "dispatch" ? "would dispatch" : "would check"} (${action.step.state})`)
  if (action.type === "dispatch") await dispatchStep(ctx, state, action.step)
  else await checkStep(ctx, state, action.step)
  await fileOwed(ctx, state)
}

/**
 * One tick of the train. `ctx`: `ports`, `stateDir`, `now()`, `dryRun`, `log(line)` and `tickets` (`hold`, `bug`).
 * A running train advances by one action. With none running, a new train starts when the cadence allows it and the plan
 * has a release to make. A dry run reads and prints, and writes and dispatches nothing.
 */
export const releaseTick = async (ctx) => {
  // Every dispatch and check names its repository through the slug port, so a port set without it stops before any read or write.
  if (typeof ctx.ports?.slug !== "function") throw new Error("the release ports have no slug port: give slug(repoKey), which returns the owner/repository of ui, api or landing")
  const state = readTrainState(ctx.stateDir)
  if (state.train?.status === "running" || (state.train?.status === "stopped" && state.train.bug === null)) return advanceTrain(ctx, state)
  resumeAfterEvalHold(ctx, state)
  const forced = state.requested === true
  // The 4 hour cadence spaces the trains that ended with no stop. A stopped train has its own hourly retry, and a merge starts a train at once.
  if (!forced && state.train?.status !== "stopped" && state.lastEndedAt !== null && ctx.now() - state.lastEndedAt < CADENCE_MS) {
    // Only a dry run prints this, so the loop writes no idle line each tick.
    return ctx.dryRun && ctx.log(`${iso(ctx.now())} release train idle: the previous train ended at ${iso(state.lastEndedAt)}, the next starts after ${iso(state.lastEndedAt + CADENCE_MS)}`)
  }
  // A plan read before the retry time does not count: the retry reads the plan on the first tick after the time.
  const retryDue = state.train?.status === "stopped" && ctx.now() >= (state.train.endedAt ?? 0) + RETRY_MS && (state.lastPlanAt ?? 0) < (state.train.endedAt ?? 0) + RETRY_MS
  if (!forced && !ctx.dryRun && !retryDue && state.lastPlanAt !== null && ctx.now() - state.lastPlanAt < PLAN_EVERY_MS) return
  return startTrain(ctx, state, forced)
}

/**
 * `/release`: asks the driver to start a train on its next release tick, whatever the cadence and the last stop. Returns the summary
 * of a train that already runs, or null after it wrote the request.
 */
export const requestTrain = (stateDir) => {
  const state = readTrainState(stateDir)
  if (state.train?.status === "running" || (state.train?.status === "stopped" && state.train.bug === null)) return trainSummary(stateDir)
  writeTrainState(stateDir, { ...state, requested: true })
  return null
}

/** One line for `/driver`: the newest train, what it released and where it stopped. */
export const trainSummary = (stateDir) => {
  const { train } = readTrainState(stateDir)
  if (train === null) return "no release train yet"
  return `train ${train.id} ${train.status}${train.stoppedAt ? ` at ${train.stoppedAt}` : ""}: ${train.steps.map((step) => `${step.id} ${step.state}`).join(", ")}`
}

/**
 * The next iOS build number of a variant: the highest build of its app in App Store Connect plus one. The credentials are the
 * three variables that `testflight-access.mjs` reads. Without them the error has the code NO_CREDENTIALS.
 */
export const appStoreBuildNumber = async ({ variant, environment, readVariable, client = null }) => {
  const keyId = environment.APP_STORE_CONNECT_API_KEY_ID
  const issuerId = environment.APP_STORE_CONNECT_API_ISSUER_ID
  const privateKey = environment.APP_STORE_CONNECT_API_PRIVATE_KEY
  if (!keyId || !issuerId || !privateKey) throw Object.assign(new Error("the App Store Connect credentials are not in the driver environment"), { code: "NO_CREDENTIALS" })
  const appId = (await readVariable(variant)).trim()
  if (!/^\d+$/.test(appId)) throw new Error(`ORBIT_IOS_APP_STORE_ID of ios-${variant} is not a numeric App Store id`)
  const api = client ?? apiClient(() => appStoreToken({ keyId, issuerId, privateKey }))
  const builds = await api.getAll("/v1/builds", { "filter[app]": appId, "filter[preReleaseVersion.platform]": "IOS", limit: "200" })
  const numbers = builds.map((build) => Number(build.attributes?.version)).filter((number) => Number.isInteger(number) && number > 0)
  return Math.max(0, ...numbers) + 1
}

/** Reads one JSON document from a child process. */
const parseJson = (what, text) => {
  try { return JSON.parse(text) } catch (error) { throw new Error(`${what} returned invalid JSON: ${error.message}`) }
}

/**
 * The real ports. `run(file, args, options)` is `runBounded`; `toolsDirectory` holds `release-plan.mjs` and `wait-release.mjs`;
 * `appStore(variant)` returns the next iOS build number, or throws an error with code NO_CREDENTIALS. It defaults to App Store Connect.
 * `slugOf(repoKey)` gives the `owner/repository` slug of `ui`, `api` or `landing`. It defaults to the git remote of the checkout in `.claude/orchestrator.json`.
 */
export const realPorts = ({ run, toolsDirectory, environment = process.env, appStore = null, slugOf: readSlug = repositorySlugOf, fetchText = (url) => fetch(url, { signal: AbortSignal.timeout(30_000) }).then((response) => response.text()) }) => {
  const gh = async (args, options = {}) => {
    const result = await run("gh", args, { timeoutMs: 120 * 1000, maxBuffer: 16 * 1024 * 1024, ...options })
    if (result.status !== 0) throw new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${(result.stderr || result.error?.message || "").trim().slice(0, 300)}`)
    return result.stdout
  }
  const node = (file, args, options = {}) => run(process.execPath, [join(toolsDirectory, file), ...args], { timeoutMs: 120 * 1000, maxBuffer: 16 * 1024 * 1024, env: environment, ...options })
  const repoOf = (key) => readSlug(key)
  const ports = {
    slug: repoOf,
    plan: async () => {
      const result = await node("release-plan.mjs", [])
      let plan = null
      try { plan = JSON.parse(result.stdout) } catch { /* the error below names the exit */ }
      if (plan === null) throw new Error(`release-plan.mjs gave no plan (exit ${result.status}): ${(result.stderr || "").trim().slice(0, 300)}`)
      return plan
    },
    wake: async (urls) => { await Promise.all(urls.map((url) => fetchText(url).catch(() => null))) },
    mainHead: async (key) => (await gh(["api", `repos/${repoOf(key)}/commits/main`, "--jq", ".sha"])).trim(),
    changedFiles: async (service, base, head) => {
      const key = SERVICES[service]?.repoKey ?? service
      // The compare endpoint returns `files` on the first page only, up to 300 entries, so one request reads them all.
      const names = parseJson("gh api compare", await gh(["api", `repos/${repoOf(key)}/compare/${base}...${head}`, "--jq", "[.files[]?.filename]"]))
      return names.length >= COMPARE_FILE_LIMIT ? null : names
    },
    manualSteps: async (service, commits) => {
      const numbers = [...new Set(commits.flatMap((commit) => { const match = /\(#(\d+)\)\s*$/.exec(commit.message); return match ? [Number(match[1])] : [] }))]
      const found = []
      for (const number of numbers) {
        const pull = `repos/${repoOf(SERVICES[service].repoKey)}/pulls/${number}`
        const text = manualStepsOf(parseJson("gh api pull", await gh(["api", pull, "--jq", "{body}"])).body)
        // Only a Terraform step needs the files. `--paginate` with `--jq` prints one name for each line over every page.
        const names = namesTerraform(text) ? (await gh(["api", `${pull}/files?per_page=100`, "--paginate", "--jq", ".[].filename"])).split("\n").filter(Boolean) : null
        found.push({ number, text, files: names === null || names.length >= PULL_FILE_LIMIT ? null : names })
      }
      return found
    },
    // `gh workflow run` prints the URL of the run that it created. An older gh prints none, and the id is then null.
    dispatch: async (args) => {
      const id = /\/actions\/runs\/(\d+)/.exec(await gh(args))?.[1]
      return id === undefined ? null : Number(id)
    },
    listMainRuns: async (key, workflow) => parseJson("gh run list", await gh(["run", "list", "--repo", repoOf(key), "--workflow", workflow, "--branch", "main", "--limit", "100", "--json", "databaseId,headSha,createdAt,event,status,conclusion,url,displayTitle,headBranch"])),
    listRuns: async (key, workflow) => parseJson("gh run list", await gh(["run", "list", "--repo", repoOf(key), "--workflow", workflow, "--event", "workflow_dispatch", "--limit", "30", "--json", "databaseId,headSha,createdAt,event,status,conclusion,url,displayTitle,headBranch"])),
    runStatus: async (key, runId) => parseJson("gh api run", await gh(["api", `repos/${repoOf(key)}/actions/runs/${runId}`, "--jq", "{status,conclusion,url:.html_url,headSha:.head_sha}"])),
    runStarted: async (key, runId) => parseJson("gh api jobs", await gh(["api", `repos/${repoOf(key)}/actions/runs/${runId}/jobs`, "--jq", "[.jobs[].steps[]? | select(.started_at != null)] | length"])) > 0,
    runJobs: async (key, runId) => parseJson("gh run jobs", await gh(["run", "view", String(runId), "--repo", repoOf(key), "--json", "jobs", "--jq", ".jobs | map({name,conclusion,steps:(.steps | map({name,conclusion}))})"])),
    failedLog: async (key, runId) => (await gh(["run", "view", String(runId), "--repo", repoOf(key), "--log-failed"])).slice(-20000),
    waitRelease: async ({ repo, workflow, run: runId, sha, workflowSha, serviceUrl }) => {
      const args = ["--repo", repo, "--run", String(runId), "--sha", sha, "--workflow-sha", workflowSha, "--workflow", workflow, "--ceiling-minutes", "0.5", "--poll-seconds", "5", ...(serviceUrl ? ["--service-url", serviceUrl] : [])]
      const result = await node("wait-release.mjs", args, { timeoutMs: 90 * 1000 })
      let parsed = null
      try { parsed = JSON.parse(result.stdout.trim().split("\n").at(-1)) } catch { /* no JSON means the exit code alone decides */ }
      return { code: result.status ?? 1, result: parsed }
    },
    landingDeployed: async (sha, deploymentEnvironment) => {
      const deployments = parseJson("gh api deployments", await gh(["api", `repos/${repoOf("landing")}/deployments?sha=${sha}&environment=${deploymentEnvironment}&per_page=100`, "--jq", "[.[].id]"]))
      for (const id of deployments) {
        const latest = parseJson("gh api statuses", await gh(["api", `repos/${repoOf("landing")}/deployments/${id}/statuses?per_page=1`, "--jq", "[.[].state]"]))[0]
        if (latest === "success") return true
      }
      return false
    },
    mobilePlan: async (planEnvironment) => {
      const result = await run(process.execPath, [join(toolsDirectory, "..", "apps", "mobile", "scripts", "mobile-version-pair.js"), "plan", "--environment", planEnvironment], { timeoutMs: 120 * 1000, env: { ...environment, GITHUB_REPOSITORY: repoOf("ui") } })
      if (result.status !== 0) throw new Error(`mobile-version-pair.js plan failed: ${(result.stderr || "").trim().slice(0, 300)}`)
      return parseJson("mobile-version-pair.js plan", result.stdout)
    },
    newestAndroidCode: async () => {
      const runs = await ports.listRuns("ui", "android-release.yml")
      const codes = runs.flatMap((entry) => { const match = /^Android Release \S+ \((\d+)\) to /.exec(entry.displayTitle ?? ""); return match ? [Number(match[1])] : [] })
      if (codes.length === 0) throw new Error("no Android Release run title names a version code")
      return Math.max(...codes)
    },
    iosBuildNumber: async (variant) => (appStore ?? ((name) => appStoreBuildNumber({
      variant: name, environment,
      readVariable: async (variantName) => gh(["api", `repos/${repoOf("ui")}/environments/ios-${variantName}/variables/ORBIT_IOS_APP_STORE_ID`, "--jq", ".value"])
        .catch(() => gh(["api", `repos/${repoOf("ui")}/actions/variables/ORBIT_IOS_APP_STORE_ID`, "--jq", ".value"])),
    })))(variant),
  }
  return ports
}
