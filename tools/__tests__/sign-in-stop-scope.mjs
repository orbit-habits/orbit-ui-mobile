import { readFileSync } from "node:fs"
import { join } from "node:path"

import { accountFrom, claudeHomeOf } from "../drive.mjs"
import { FINDING, comment, findingRuns, only, pull, scenario, ticket, writeQueue } from "./_drive-tick.mjs"
import { T, same } from "./_harness.mjs"

/**
 * Class `account-stop-cause-spread`: a sign-in stop of row X changes nothing for another row Y of the same login.
 * Precedents: Hritcu et al., QuickCheck noninterference (https://arxiv.org/pdf/1409.0393), and CLIProxyAPI separate
 * authentication vs quota cooldown scopes (https://raw.githubusercontent.com/router-for-me/CLIProxyAPI/main/sdk/cliproxy/auth/conductor_cooldown.go).
 */
const NOW = Date.parse("2026-11-19T12:00:00Z")
const HOUR = 60 * 60 * 1000
const RESETS_AT = Math.floor((NOW + 84 * HOUR) / 1000)
const SIGN_IN_UNTIL = new Date(NOW + HOUR).toISOString()
const LIMIT_UNTIL = new Date(RESETS_AT * 1000).toISOString()
const FIRST_HOME = "/home/x/.claude-first"
const SECOND_HOME = "/home/x/.claude-second"
const THIRD_HOME = "/home/x/.claude-third"

const MAIN_AUTH = JSON.parse(readFileSync(new URL("../__fixtures__/drive-github.json", import.meta.url), "utf8")).driverReads.claudeAuthStatus.output
const SHARED_AUTH = { ...MAIN_AUTH, email: "shared.account@example.test", orgId: "00000000-0000-4000-8000-000000000009" }
const THIRD_AUTH = { ...MAIN_AUTH, email: "third.account@example.test", orgId: "00000000-0000-4000-8000-000000000003" }
const SHARED_KEY = accountFrom(SHARED_AUTH).key

const SIGN_IN_EXIT = {
  exitCode: 1, killed: null, sessionId: "s1", utilization: null, resetsAt: null,
  result: { usageLimitReached: false, authenticationFailed: true, error: "Please run /login", needsDecision: null },
}
const USAGE_LIMIT_EXIT = {
  exitCode: 1, killed: null, sessionId: "s1", utilization: 0.1, resetsAt: RESETS_AT,
  result: { usageLimitReached: true, authenticationFailed: false, error: "You've hit your limit. Resets 4am (America/Sao_Paulo)", needsDecision: null },
}
const CLEAN_EXIT = {
  exitCode: 0, killed: null, sessionId: "s2", utilization: 0.1, resetsAt: RESETS_AT,
  result: { usageLimitReached: false, authenticationFailed: false, error: null, needsDecision: null },
}

const unaskedPull = (number, tracks) => pull(number, {
  tracks, headRef: `chore/ticket-${tracks}-${number}`,
  body: `Tracks thomasluizon/orbit-tickets#${tracks}\n\nRemaining: none`,
  reviews: [], comments: [comment("ticket", "T")],
})

const configDirOf = (options) => options.invocation.environment.CLAUDE_CONFIG_DIR ?? null

/** Builds a tick scene where `first` (3 slots) and `second` (2 slots) share one login, and `third` (1 slot) holds another login. */
const buildSharedScene = ({ declared, tickets, pulls, stateDirectory = null, tokens = { first: "t-first", second: "t-second", third: "t-third" }, rejectedHomes = [FIRST_HOME], onLaunch }) => {
  const scene = scenario({ driver: {}, tickets, pulls: { ui: pulls }, stateDirectory })
  const row = (name, home, account, workers) => ({
    name, account, runner: "claude", home, workers, pace: "off", model: null, from: null, until: null, reviewer: name === declared,
  })
  scene.env.accountTable = () => ({
    status: "ok",
    rows: [
      row("main", "/home/x/.claude", MAIN_AUTH.email, 0),
      row("first", FIRST_HOME, SHARED_AUTH.email, 3),
      row("second", SECOND_HOME, SHARED_AUTH.email, 2),
      row("third", THIRD_HOME, THIRD_AUTH.email, 1),
    ],
    errors: [],
  })
  const baseAuth = scene.env.authStatus
  scene.env.authStatus = async (name, runner) => (
    name === "first" || name === "second" ? structuredClone(SHARED_AUTH)
      : name === "third" ? structuredClone(THIRD_AUTH)
        : baseAuth(name, runner)
  )
  const baseInvocation = scene.env.invocation
  scene.env.invocation = async (token, name, own, model, runner, gate, tableRow) => {
    const built = await baseInvocation(token, name, own, model, runner, gate, tableRow)
    const dir = claudeHomeOf(scene.env.home, name, tableRow)
    return dir === null ? built : { ...built, environment: { ...built.environment, CLAUDE_CONFIG_DIR: dir } }
  }
  scene.env.worker.probe = async ({ invocation } = {}) => ({
    utilization: 0.1, resetsAt: RESETS_AT, status: rejectedHomes.includes(configDirOf({ invocation })) ? "rejected" : "allowed",
  })
  for (const [name, value] of Object.entries(tokens)) scene.env.reviewerSecret.save(name, value)
  scene.env.worker.launch = (options) => {
    scene.launched.push(options)
    return Promise.resolve(onLaunch(options))
  }
  return scene
}

const requestedOn = (scene, numbers) => numbers.filter((number) =>
  scene.calls.some((call) => call[0] === "comment" && call[2] === number && call[3].includes("@pullfrog review")))
const moveLinesOf = (scene) => scene.messages.filter((line) => line.includes(" reviewer move (")).map((line) => line.slice(line.indexOf("reviewer move")))
const stoppedLogsOf = (scene) => scene.messages.filter((line) => line.includes(" first-stopped (")).map((line) => line.slice(line.indexOf("account first-stopped")))
const noticeWorksLine = (scene) => only(scene.calls, "notify").map((call) => call[1].split("\n")[1])[0] ?? null
const paceSegmentOf = (scene, rowName) => (scene.messages.findLast((line) => line.includes(" pace ")) ?? "")
  .split("; ").find((part) => part.includes(`${rowName} ${SHARED_KEY}:`)) ?? ""

/** Runs tick 1 to fail on `first`, then sets `second` as the Pullfrog holder and runs tick 2 to observe every output on `second`. */
const runStopCase = async ({ declared, caller, exit, tokens }) => {
  const tickets = caller === "worker" ? [ticket(7)] : []
  const pulls = []
  const scene = buildSharedScene({
    declared, tickets, pulls, tokens,
    rejectedHomes: exit === USAGE_LIMIT_EXIT ? [FIRST_HOME, SECOND_HOME] : [FIRST_HOME],
    onLaunch: (options) => (configDirOf(options) === FIRST_HOME ? exit : CLEAN_EXIT),
  })
  if (caller === "finding") writeQueue(scene, [FINDING])
  await scene.run()
  if (scene.mem.finding) await scene.mem.finding
  scene.env.reviewerSecret.setHolder("second")
  tickets.splice(0, tickets.length, ticket(7), ticket(10), ticket(11))
  pulls.push(unaskedPull(30, 10), unaskedPull(31, 11))
  const before = scene.launched.length
  await scene.run()
  if (scene.mem.finding) await scene.mem.finding
  return { scene, afterStopLaunches: scene.launched.slice(before) }
}

const assertSecondUnaffected = (label, { scene, afterStopLaunches }, { source, caller }) => {
  same(`sign-in-stop-scope: ${label}: stop log names row first and not the account`, stoppedLogsOf(scene), [
    `account first-stopped (${source}, no worker starts on row first until ${SIGN_IN_UNTIL})`,
  ])
  same(`sign-in-stop-scope: ${label}: stop notice names second as still working`, noticeWorksLine(scene), "✅ Seguem trabalhando: main, second, third.")
  const secondPace = paceSegmentOf(scene, "second")
  const firstPace = paceSegmentOf(scene, "first")
  T(`sign-in-stop-scope: ${label}: pace line shows second with stop no and all 2 slots free`,
    secondPace.includes("slots 2, running 0, free 2, stop no") && firstPace.includes(`stop yes (sign-in stop until ${SIGN_IN_UNTIL})`),
    `first=${firstPace} | second=${secondPace}`)
  const buildDirs = afterStopLaunches.filter((entry) => !entry.order.startsWith("/ticket --auto\n")).map(configDirOf)
  same(`sign-in-stop-scope: ${label}: build launch goes to second`, buildDirs, [SECOND_HOME])
  if (caller === "finding") same(`sign-in-stop-scope: ${label}: retried finding run also launches on second`, findingRuns({ launched: afterStopLaunches }).map(configDirOf), [SECOND_HOME])
  same(`sign-in-stop-scope: ${label}: no reviewer move leaves second and no hold stops Pullfrog requests on second`, [
    scene.env.reviewerSecret.holder(),
    moveLinesOf(scene),
    requestedOn(scene, [30, 31]),
    scene.env.lines.filter((line) => line.startsWith("pull ui#") && line.includes("wait")),
  ], ["second", [], [30, 31], []])
}

const assertRestartKeepsScope = async (label, stateDirectory, declared) => {
  const restarted = buildSharedScene({
    declared, stateDirectory,
    tickets: [ticket(9), ticket(12), ticket(13)],
    pulls: [unaskedPull(32, 12), unaskedPull(33, 13)],
    onLaunch: () => CLEAN_EXIT,
  })
  const saved = JSON.parse(readFileSync(join(stateDirectory, "pace.json"), "utf8"))
  same(`sign-in-stop-scope: ${label}: pace.json saved signInStop on first`, [saved.rows?.first?.signInStop, saved.rows?.first?.stoppedUntil], [true, NOW + HOUR])
  await restarted.run()
  const secondPace = paceSegmentOf(restarted, "second")
  const firstPace = paceSegmentOf(restarted, "first")
  T(`sign-in-stop-scope: ${label}: after restart pace line keeps first on sign-in stop and second open with 2 free slots`,
    secondPace.includes("slots 2, running 0, free 2, stop no") && firstPace.includes(`stop yes (sign-in stop until ${SIGN_IN_UNTIL})`),
    `first=${firstPace} | second=${secondPace}`)
  same(`sign-in-stop-scope: ${label}: after restart launch goes to second and Pullfrog stays on second with no hold`, [
    restarted.launched.map(configDirOf),
    restarted.env.reviewerSecret.holder(),
    moveLinesOf(restarted),
    requestedOn(restarted, [32, 33]),
  ], [[SECOND_HOME], "second", [], [32, 33]])
}

export const cases = async () => {
  for (const [caller, source] of [["worker", "a worker sign-in failed"], ["finding", "a finding run sign-in failed"]]) {
    for (const declared of ["first", "second"]) {
      const label = `${caller} exit, declared=${declared}`
      const outcome = await runStopCase({ declared, caller, exit: SIGN_IN_EXIT })
      assertSecondUnaffected(label, outcome, { source, caller })
      if (caller === "worker") await assertRestartKeepsScope(`restart, declared=${declared}`, outcome.scene.env.stateDir, declared)
    }
  }

  // Control cases: the same scene with a usage limit omits `second` from the notice, logs the account key, and closes `second` for Reviewer.
  for (const declared of ["first", "second"]) {
    const label = `control usage limit, declared=${declared}`
    const { scene } = await runStopCase({ declared, caller: "worker", exit: USAGE_LIMIT_EXIT })
    same(`sign-in-stop-scope: ${label}: stop log names the account key`, stoppedLogsOf(scene), [
      `account first-stopped (a worker hit a usage limit, no worker starts on account ${SHARED_KEY} until ${LIMIT_UNTIL})`,
    ])
    same(`sign-in-stop-scope: ${label}: stop notice omits second`, noticeWorksLine(scene), "✅ Seguem trabalhando: main, third.")
    same(`sign-in-stop-scope: ${label}: Reviewer role closes second and moves to third`, [
      scene.env.reviewerSecret.holder(),
      moveLinesOf(scene),
    ], ["third", [`reviewer move (the Pullfrog login moves from second to third (usage limit of first until ${LIMIT_UNTIL}))`]])

    const heldControl = await runStopCase({ declared, caller: "worker", exit: USAGE_LIMIT_EXIT, tokens: {} })
    same(`sign-in-stop-scope: ${label} without tokens: Pullfrog requests hold when second cannot move`,
      requestedOn(heldControl.scene, [30, 31]), [])
  }

  // A sign-in failure on `first` under a live usage limit keeps `state.signInStop` false, logs the account key, and keeps `second` closed for Reviewer.
  const tickets = [ticket(7), ticket(8)]
  const pulls = []
  const underLimit = buildSharedScene({
    declared: "second", tickets, pulls, rejectedHomes: [FIRST_HOME, SECOND_HOME],
    onLaunch: (options) => (configDirOf(options) !== FIRST_HOME ? CLEAN_EXIT : options.worktree.endsWith("ticket-7") ? USAGE_LIMIT_EXIT : SIGN_IN_EXIT),
  })
  await underLimit.run()
  tickets.splice(0, tickets.length, ticket(10), ticket(11))
  pulls.push(unaskedPull(30, 10), unaskedPull(31, 11))
  await underLimit.run()
  same("sign-in-stop-scope: a sign-in failure under a live usage limit keeps the account stop log and closes second for Reviewer", [
    stoppedLogsOf(underLimit),
    noticeWorksLine(underLimit),
    underLimit.env.reviewerSecret.holder(),
    moveLinesOf(underLimit),
  ], [
    [
      `account first-stopped (a worker hit a usage limit, no worker starts on account ${SHARED_KEY} until ${LIMIT_UNTIL})`,
      `account first-stopped (a worker sign-in failed, no worker starts on account ${SHARED_KEY} until ${LIMIT_UNTIL})`,
    ],
    "✅ Seguem trabalhando: main, third.",
    "third",
    [`reviewer move (the Pullfrog login moves from second to third (usage limit of first until ${LIMIT_UNTIL}))`],
  ])
}
