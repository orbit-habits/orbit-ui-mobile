import { spawnSync } from "node:child_process"
import { EventEmitter } from "node:events"
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

import { checkoutGateMerge, marked, planPull, ticketIsFinished } from "../drive.mjs"
import { readDriveConfig, workerEnvironment } from "../lib/config.mjs"
import { GATE_TIMEOUT_SECONDS, readGate, recordFile } from "../lib/gate-commands.mjs"
import { gate } from "../lib/worker-gate-hook.mjs"
import {
  bodyFindings,
  classLines,
  classifyCheckFailure,
  closeTicket,
  comment,
  createTicket,
  dependabotUpdateTypes,
  deployedAt,
  deployFirstHolds,
  editLabels,
  failedChecks,
  isAncestor,
  merge,
  carriedApproval,
  closePull,
  reopenPull,
  deleteBranch,
  ensureLabel,
  mergeBar,
  fixedBlockingFindings,
  lintCheckOf,
  closesTicket,
  OWNER_BAR_FAILURES,
  BODY_KEYWORD_FAILURE,
  closingLines,
  needsWholeDiff,
  ownerGateReviewsOf,
  pullfrogRuns,
  runsNaming,
  isRateLimited,
  readDependabotUpdateTypes,
  readFailedSteps,
  readRepositoryState,
  readTicket,
  readTickets,
  rerunFailed,
  resolveThreads,
  retarget,
  reviewSection,
  sentryFixRelease,
  sentryResolve,
  setStatus,
  ticketReader,
  trackedMergeSha,
  unmetDeployFirst,
  updateBranch,
  wholeDiffApproved,
} from "../lib/github.mjs"
import { ORDER_KINDS, partOf, renderBrief, renderOrder, renderResumeOrder } from "../lib/order.mjs"
import { parityExemptTerms } from "../lib/parity-scope.mjs"
import { NOTICE_MODEL, QUESTION_PROMPT, REWRITE_PROMPT, questionArguments, rewriteArguments, toPortuguese } from "../lib/notice-text.mjs"
import { QUESTIONS_ROUTINE, answerOf, closeEntry, firstWords, noticeEntry, parseQuestion, parseQuestionsLog, questionEntry, questionId, questionsRunSummary, recordSeams, reportOf, toQuestion, withOwnerDecision } from "../lib/hq-record.mjs"
import {
  finalResult,
  isUsageLimitMessage,
  launch,
  listSkillNames,
  logEvent,
  logFinalResult,
  NO_STOP,
  probe,
  readEvent,
  readWorkerToken,
  readOwnerToken,
  WORKER_DENIED_TOOLS,
  WORKER_DENY,
  WORKER_LIMITS,
  logContextTokens,
  RESUME_TOKEN_LIMIT,
  resumeInvocation,
  sessionExists,
  sessionFile,
  WORKER_SKILLS_OFF,
  workerAccountEnvironment,
  workerConfigDirectory,
  workerEnvironmentFor,
  questionsInvocation,
  harnessReviewInvocation,
  findingInvocation,
  workerInvocation,
  workerSettings,
  worktreeOccupants,
  processCommands,
  processDirectories,
  directoryHolders,
} from "../lib/worker.mjs"
import { FINDING, clean, comment as tickComment, driverUnit, findingRuns, keepWrites, leftBehind, only, pinUnit, pull, queued, resultLine as answerLine, scenario, ticket, writeQueue } from "./_drive-tick.mjs"
import { REPO_ROOT, T, pullComments, realOrchestratorConfig, root, same, toolPath } from "./_harness.mjs"

const FIXTURE = JSON.parse(readFileSync(new URL("../__fixtures__/drive-github.json", import.meta.url), "utf8"))
const TICKETS = realOrchestratorConfig().tickets
const UI = "thomasluizon/orbit-ui-mobile"
const TICKET_REPOSITORY = "thomasluizon/orbit-tickets"
const HEAD = "d77a67c4c0ae619b41e7ffb03316f142aad46606"
const NEWEST_TICKET = 2074
const OLDER_TICKET = 2131
const OPEN_BLOCKER = 2186

const git = (directory, args) => {
  const result = spawnSync("git", ["-C", directory, ...args], { encoding: "utf8" })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`)
  return result.stdout.trim()
}

const stageRepository = (name, slug) => {
  const path = join(root, "drive", name)
  mkdirSync(path, { recursive: true })
  git(path, ["init", "-q", "--initial-branch=main"])
  git(path, ["remote", "add", "origin", `https://github.com/${slug}.git`])
  return path
}

const thrown = async (call) => {
  try {
    await call()
    return null
  } catch (error) {
    return error.message
  }
}

/** A gh runner that answers by route and keeps every call. A route matches when its text is inside the joined arguments. */
const scripted = (routes) => {
  const calls = []
  const run = async (args, options = {}) => {
    calls.push({ args, text: args.join(" "), input: options.input })
    const route = routes.find(([text]) => args.join(" ").includes(text))
    if (!route) throw new Error(`unexpected gh call: ${args.join(" ").slice(0, 160)}`)
    return typeof route[1] === "function" ? route[1](args, options) : route[1]
  }
  return { run, calls }
}

const json = JSON.stringify

const stateResponse = (numbers) => {
  const copy = structuredClone(FIXTURE.pullState.response)
  copy.data.repository.open.nodes = numbers.map((number) => ({ number }))
  return copy
}

/** A gh runner that lists `open` and answers each pull request that a state query names. `requested` keeps the numbers of each query. */
const batchedState = (open, { failOn = [], message = "HTTP 502" } = {}) => {
  const requested = []
  let active = 0
  let mostActive = 0
  const run = async (args) => {
    const numbers = [...args.join(" ").matchAll(/pr(\d+): pullRequest\(number: (\d+)\)/g)].map((match) => Number(match[1]))
    requested.push(numbers)
    const call = requested.length
    mostActive = Math.max(mostActive, ++active)
    await new Promise((resolve) => setImmediate(resolve))
    active -= 1
    if (failOn.includes(call)) throw new Error(`gh api graphql failed: ${message}`)
    const response = stateResponse(open)
    const sample = response.data.repository.pr2509
    delete response.data.repository.pr2509
    delete response.data.repository.pr2510
    for (const number of numbers) response.data.repository[`pr${number}`] = { ...sample, number }
    return json(response)
  }
  return { run, requested, mostActive: () => mostActive }
}

const configCases = () => {
  const keySource = readFileSync(new URL("../lib/config.mjs", import.meta.url), "utf8")
  const keys = [.../const CLAUDE_ACCOUNT_OVERRIDE_KEYS = \[([^\]]*)\]/.exec(keySource)[1].matchAll(/"([A-Z0-9_]+)"/g)].map((match) => match[1])
  T("lib/config.mjs: the override list is written as double-quoted strings that the grader can read from the source", keys.length >= 20 && keys.includes("CLAUDE_CODE_OAUTH_TOKEN") && keys.includes("ANTHROPIC_API_KEY"))
  const environment = { PATH: "/usr/bin", HOME: "/home/x", CLAUDE_CONFIG_DIR: "/somewhere", ...Object.fromEntries(keys.map((key) => [key, "set"])) }
  same("lib/config.mjs: workerEnvironment keeps only the variables that name no account", workerEnvironment(environment), { PATH: "/usr/bin", HOME: "/home/x" })
  T("lib/config.mjs: workerEnvironment leaves the parent environment unchanged", environment.CLAUDE_CONFIG_DIR === "/somewhere" && environment.ANTHROPIC_API_KEY === "set")

  const base = realOrchestratorConfig()
  const stageConfig = (label, config) => {
    const path = join(root, "drive-config", label)
    mkdirSync(join(path, ".claude"), { recursive: true })
    git(path, ["init", "-q", "--initial-branch=main"])
    writeFileSync(join(path, ".claude", "orchestrator.json"), json(config))
    return path
  }
  const minimal = { tickets: base.tickets, repos: base.repos, relay: "ignored", anythingElse: { nested: true } }
  const primary = stageConfig("primary", minimal)
  const read = readDriveConfig({ directory: primary })
  same("lib/config.mjs: the ticket keys come from the file", read.tickets.repository, TICKET_REPOSITORY)
  same("lib/config.mjs: each repository resolves from the primary root", read.repos, { ui: join(primary, base.repos.ui), api: join(primary, base.repos.api), landing: join(primary, base.repos.landing) })
  T("lib/config.mjs: every other key of the file is ignored", !("relay" in read) && !("anythingElse" in read))
  same("lib/config.mjs: a file with no launchTicket reads null", read.launchTicket, null)
  same("lib/config.mjs: a file with no formerRepositories reads an empty list", readDriveConfig({ directory: stageConfig("no-former", { ...minimal, tickets: { ...base.tickets, formerRepositories: undefined } }) }).tickets.formerRepositories, [])
  same("lib/config.mjs: the former ticket repository names of the file are read", read.tickets.formerRepositories, base.tickets.formerRepositories ?? [])
  T("lib/config.mjs: the shipped file lists the former ticket repository name", base.tickets.formerRepositories?.includes(TICKET_REPOSITORY) === true)
  same("lib/config.mjs: the launchTicket of the file is read as a number", readDriveConfig({ directory: stageConfig("launch", { ...minimal, launchTicket: 2220 }) }).launchTicket, 2220)
  same("lib/config.mjs: the shipped file names the store-launch ticket", Number.isInteger(base.launchTicket) && base.launchTicket > 0, true)
  const worktree = join(root, "drive-config", "linked")
  git(primary, ["-c", "user.name=Gate", "-c", "user.email=gate@orbit.test", "commit", "-q", "--allow-empty", "-m", "base"])
  git(primary, ["worktree", "add", "-q", "--detach", worktree])
  same("lib/config.mjs: a linked worktree reads the primary checkout's file and roots", readDriveConfig({ directory: worktree }).repos.ui, join(primary, base.repos.ui))
  T("lib/config.mjs: the shipped file passes", readDriveConfig().tickets.statusOptions.Done === base.tickets.statusOptions.Done)
}

const configRefusals = async () => {
  const base = realOrchestratorConfig()
  const refuse = async (label, change) => {
    const config = structuredClone({ tickets: base.tickets, repos: base.repos })
    change(config)
    const path = join(root, "drive-config", label)
    mkdirSync(join(path, ".claude"), { recursive: true })
    git(path, ["init", "-q", "--initial-branch=main"])
    writeFileSync(join(path, ".claude", "orchestrator.json"), json(config))
    return await thrown(() => readDriveConfig({ directory: path }))
  }
  T("lib/config.mjs: a ticket repository that is not owner/name is refused", /owner\/repository slug/.test(await refuse("slug", (config) => { config.tickets.repository = "orbit-tickets" })))
  T("lib/config.mjs: a former repository name that is not owner/name is refused", /formerRepositories/.test(await refuse("former", (config) => { config.tickets.formerRepositories = ["orbit-tickets"] })))
  T("lib/config.mjs: a formerRepositories value that is not a list is refused", /formerRepositories/.test(await refuse("former-text", (config) => { config.tickets.formerRepositories = "thomasluizon/orbit-tickets" })))
  T("lib/config.mjs: a missing Done option is refused", /statusOptions\.Done/.test(await refuse("done", (config) => { delete config.tickets.statusOptions.Done })))
  T("lib/config.mjs: a project number that is not an integer is refused", /projectNumber/.test(await refuse("number", (config) => { config.tickets.projectNumber = "2" })))
  T("lib/config.mjs: a missing repository path is refused", /repos\.landing/.test(await refuse("repo", (config) => { delete config.repos.landing })))
  T("lib/config.mjs: a launchTicket that is not a positive integer is refused", /launchTicket/.test(await refuse("launch-ticket", (config) => { config.launchTicket = "2220" })))
}

const githubUnit = async () => {
  const config = { tickets: TICKETS, repos: { ui: stageRepository("ui", UI), api: stageRepository("api", "thomasluizon/orbit-api"), landing: stageRepository("landing", "thomasluizon/orbit-landing-page") } }
  const seams = (run) => ({ run, config })

  const readPulls = async (numbers, knownNumbers = [2509, 2510], response = stateResponse(numbers)) => {
    const { run, calls } = scripted([["DriveState", () => json(response)]])
    return { state: await readRepositoryState("ui", { knownNumbers, ...seams(run) }), calls }
  }
  const [open] = (await readPulls([2509])).state.pulls
  const [approved] = (await readPulls([2510])).state.pulls

  const { state: openState, calls: openCalls } = await readPulls([2509])
  same("lib/github.mjs: one read holds every open pull request when at most 8 numbers are known", [openCalls.length, openState.numbers, openState.defaultBranch, openState.slug], [1, [2509], "main", UI])
  same("lib/github.mjs: a pull request keeps its identity fields", [open.number, open.state, open.draft, open.author, open.headRef, open.headSha, open.baseRef, open.mergeState, open.changedFiles, open.files, open.commitMessages], [2509, "OPEN", false, "thomasluizon", "feature/ticket-2181-pace-governor", "a4c62a196324df595f5597e00863abc65f86435f", "main", "DIRTY", 23, null, null])
  T("lib/github.mjs: the pull request query reads additions, deletions and changeType for the first 100 files and keeps pull.files for git", openCalls.every((call) => call.text.includes("files(first: 100) { nodes { path additions deletions changeType } }")) && open.diffFiles.length === 23 && open.files === null)
  const countedSample = stateResponse([2509])
  countedSample.data.repository.pr2509.files = { nodes: [{ path: "tools/a.mjs", additions: 12, deletions: 5, changeType: "MODIFIED" }] }
  same("lib/github.mjs: normalizePull maps GraphQL file counts and changeType to diffFiles while leaving files null", (await readPulls([2509], [2509, 2510], countedSample)).state.pulls[0].diffFiles, [{ path: "tools/a.mjs", status: "MODIFIED", additions: 12, deletions: 5 }])
  const rolled = stateResponse([2509])
  rolled.data.repository.pr2509.commits.nodes = FIXTURE.commitRollups.nodes
  same("lib/github.mjs: a commit keeps the state of its own check rollup, from the recorded answer", (await readPulls([2509], [2509, 2510], rolled)).state.pulls[0].commits.map((commit) => [commit.sha.slice(0, 7), commit.parents, commit.checkState]), [["fffd31f", 1, "FAILURE"], ["21741e7", 1, "SUCCESS"]])
  const authored = stateResponse([2509])
  authored.data.repository.pr2509.commits.nodes = [{ commit: { oid: "50d88bd290799218187bf345833b3e1228d297f9", authoredDate: "2026-12-02T17:20:54Z", parents: { totalCount: 1 }, statusCheckRollup: null } }]
  const authoredRead = await readPulls([2509], [2509, 2510], authored)
  same("lib/github.mjs: a commit keeps its author date, and the query asks for it", [authoredRead.state.pulls[0].commits[0].authoredAt, authoredRead.calls[0].text.includes("commit { oid authoredDate ")], ["2026-12-02T17:20:54Z", true])
  same("lib/github.mjs: a commit with no rollup in the answer has a null check state", open.commits.map((commit) => commit.checkState).every((state) => state === null), true)
  same("lib/github.mjs: a pull request read holds no behind count and the query asks for none", [open.behindBy, /behindBy/.test(JSON.stringify(openCalls))], [undefined, false])
  const labelled = stateResponse([2509])
  labelled.data.repository.pr2509.labels = FIXTURE.pullLabels.response.data.repository.pr7.labels
  same("lib/github.mjs: a pull request keeps the names of its labels", [open.labels, (await readPulls([2509], [2509, 2510], labelled)).state.pulls[0].labels], [[], ["parity:exempt"]])
  same("lib/github.mjs: the short form of a Tracks line names no ticket", open.tracks, null)
  same("lib/github.mjs: the full Tracks line names its ticket", approved.tracks, NEWEST_TICKET)
  const moved = stateResponse([2509])
  moved.data.repository.pr2509.body = `Tracks ${TICKET_REPOSITORY}#7`
  moved.data.repository.pr2509.comments.nodes.push({ id: "IC_g", body: `<!-- orbit-drive:gate-review -->\n${json({ head: moved.data.repository.pr2509.headRefOid, verdict: "pass", summary: "s" })}`, createdAt: "2026-11-20T10:00:00Z", author: { login: "thomasluizon" } })
  const movedConfig = { ...config, tickets: { ...TICKETS, repository: "acme/orbit-tickets", formerRepositories: [TICKET_REPOSITORY], projectOwner: "thomasluizon" } }
  const [movedPull] = (await readRepositoryState("ui", { knownNumbers: [2509], run: async () => json(moved), config: movedConfig })).pulls
  same("lib/github.mjs: a read pull request carries the former names and the project owner of the config, so a former Tracks line and the owner gate review count", [movedPull.tracks, movedPull.formerTicketRepositories, movedPull.projectOwner, ownerGateReviewsOf(movedPull).length], [7, [TICKET_REPOSITORY], "thomasluizon", 1])
  same("lib/github.mjs: the required checks of branch protection carry their app ids", [open.requiredChecks.length, open.requiredChecks.find((check) => check.context === "SonarCloud Code Analysis")], [12, { context: "SonarCloud Code Analysis", appId: 12526 }])
  same("lib/github.mjs: Pullfrog reviews keep state, commit, time and author", open.reviews.map((review) => [review.state, review.commit, review.author, review.blocking.length]), [["COMMENTED", open.headSha, "pullfrog", 0]])
  same("lib/github.mjs: threads keep their ids, state and first author", open.threads.map((thread) => [thread.id, thread.resolved, thread.author]), [["PRRT_kwDOR5Siws650OlW", false, "pullfrog"], ["PRRT_kwDOR5Siws650Olc", false, "pullfrog"], ["PRRT_kwDOR5Siws650Oll", false, "pullfrog"]])
  same("lib/github.mjs: only a request for a Pullfrog review stays of the issue comments", open.comments.map((entry) => [entry.author, entry.kind, entry.body]), [["thomasluizon", null, "@pullfrog review"]])
  T("lib/github.mjs: a rollup that holds every check reads as complete", open.checksComplete && open.threadsComplete && open.checks.length === 26)


  const synthetic = stateResponse([2509])
  const reviewComments = synthetic.data.repository.pr2509.reviews.nodes[0].comments.nodes
  reviewComments.push({ body: "BLOCKING: a class\n\nsrc/a.mjs:4, src/b.mjs:9", path: "src/a.mjs", line: 4 })
  synthetic.data.repository.pr2509.comments.nodes.push({ id: "IC_x", body: "<!-- orbit-drive:request -->\n@pullfrog review whole diff", createdAt: "2026-11-20T10:00:00Z", author: { login: "thomasluizon" } })
  const { state: syntheticState } = await readPulls([2509], [2509, 2510], synthetic)
  same("lib/github.mjs: a review comment that starts with BLOCKING: is kept with its path and line", syntheticState.pulls[0].reviews[0].blocking.map((entry) => [entry.path, entry.line, entry.body.split("\n")[0]]), [["src/a.mjs", 4, "BLOCKING: a class"]])
  same("lib/github.mjs: a driver comment is kept with its marker kind", syntheticState.pulls[0].comments.map((entry) => entry.kind), [null, "request"])

  const guarded = stateResponse([2509])
  guarded.data.repository.pr2509.comments.nodes.push({ id: "IC_g", body: `<!-- deleted-test-guard:${"c".repeat(40)} -->\nitems`, createdAt: "2026-11-20T10:00:00Z", author: { login: "github-actions" } }, { id: "IC_h", body: "plain chat", createdAt: "2026-11-20T10:01:00Z", author: { login: "github-actions" } })
  const guardedComments = (await readPulls([2509], [2509, 2510], guarded)).state.pulls[0].comments
  same("lib/github.mjs: a Deleted test guard comment is kept with the head sha of its marker", guardedComments.filter((entry) => entry.guardHead !== null).map((entry) => [entry.author, entry.guardHead]), [["github-actions", "c".repeat(40)]])
  T("lib/github.mjs: other chat of the guard author is dropped", !guardedComments.some((entry) => entry.body === "plain chat"))
  const badgedFixture = JSON.parse(readFileSync(join(REPO_ROOT, "tools/__tests__/fixtures/pullfrog-review-6184298344.json"), "utf8")).review
  const withBadge = stateResponse([2509])
  withBadge.data.repository.pr2509.reviews.nodes = [{
    ...badgedFixture,
    commit: { oid: withBadge.data.repository.pr2509.headRefOid },
    comments: { nodes: [...badgedFixture.comments.nodes, { path: "tools/drive.mjs", line: 10, body: "<a href=\"https://pullfrog.com/docs/pr-reviews#severity\"><img align=\"absmiddle\" alt=\"P2\" src=\"https://pullfrog.com/badges/p2.svg\"></a> Non-blocking note." }] },
  }]
  const badgedBlocking = (await readPulls([2509], [2509, 2510], withBadge)).state.pulls[0].reviews[0].blocking
  same("lib/github.mjs: normalizePull reads badged inline and parenthetical body findings starting at BLOCKING and skips non-blocking badged comments", badgedBlocking.map((entry) => [entry.path, entry.line, entry.body.startsWith("BLOCKING"), entry.body.includes("<img")]), [["tools/drive.mjs", 3536, true, false], [null, null, true, false]])

  const withBody = stateResponse([2509])
  const bodyReviews = withBody.data.repository.pr2509.reviews.nodes
  bodyReviews.length = 0
  bodyReviews.push(...FIXTURE.bodyBlockingReviews.nodes.map((node) => ({ ...node, commit: { oid: FIXTURE.bodyBlockingReviews.head } })))
  const bodyState = (await readPulls([2509], [2509, 2510], withBody)).state.pulls[0].reviews
  same("lib/github.mjs: a BLOCKING paragraph of a review body is a finding with no path and no line, and its text runs to the Pullfrog divider", bodyState.map((review) => [review.blocking.length, review.blocking[0].path, review.blocking[0].line, review.blocking[0].body.startsWith("BLOCKING: missed requirement"), review.blocking[0].body.includes("Smallest fix:"), review.blocking[0].body.includes("PULLFROG_DIVIDER")]), [[1, null, null, true, true, false], [1, null, null, true, true, false]])
  same("lib/github.mjs: bodyFindings splits at the next BLOCKING line, stops at a heading, and ignores a BLOCKING word inside a line", bodyFindings("Two classes. BLOCKING: not at a line start.\n\nBLOCKING: first\nmore of first\n\nBLOCKING: second\n\n## Outside this change\n\nnot a finding").map((entry) => entry.body), ["BLOCKING: first\nmore of first", "BLOCKING: second"])
  same("lib/github.mjs: a body with no BLOCKING line gives no finding", [bodyFindings("").length, bodyFindings("No BLOCKING finding remains.").length], [0, 0])

  const sectionReviews = [{ body: "Verdict\n\n## Outside this change   \n\nsrc/x.mjs:4 loses data.\n\n## Class checks\n\n- a | type | x:1 | s\n" }, { body: "## Outside this change\n\n   \n## Class checks\n- b | test | y:2 | t" }, { body: "No section here." }]
  same("lib/github.mjs: reviewSection reads the Outside section of each review as the driver did", reviewSection(sectionReviews, "Outside this change"), ["src/x.mjs:4 loses data."])
  same("lib/github.mjs: reviewSection stops at the next heading and leaves out an empty section", [reviewSection(sectionReviews, "Class checks"), reviewSection([{ body: "## A\none\n## B\ntwo" }], "A"), reviewSection([{ body: "## Outside this change extra\ntext" }], "Outside this change")], [["- a | type | x:1 | s", "- b | test | y:2 | t"], ["one"], []])
  same("lib/github.mjs: classLines reads two good lines, skips a line with three fields and a line with the check docs, and keeps the first line of a key", classLines([{ body: "## Class checks\n- Rule-One | lint rule | a.mjs:3 | First.\n- two-key | type | b.mjs:9 | Second.\n- three | test | c.mjs:1\n- four | docs | d.mjs:2 | Not a check.\n- rule-one | hook | e.mjs:5 | Same key again." }, { body: "## Class checks\n- TWO-KEY | test | f.mjs:6 | Same key in a second review." }]), [{ key: "rule-one", check: "lint rule", at: "a.mjs:3", sentence: "First." }, { key: "two-key", check: "type", at: "b.mjs:9", sentence: "Second." }])
  same("lib/github.mjs: a review with no Class checks section gives no class line", classLines([{ body: "## Outside this change\n- a | type | x:1 | s" }, { body: "" }]), [])

  const unknown = await readPulls([2509, 2510], [])
  same("lib/github.mjs: a number the last tick did not know costs one more read for those numbers only", [unknown.calls.length, unknown.calls[0].text.includes("pr2509"), unknown.calls[1].text.includes("pr2509"), unknown.calls[1].text.includes("pr2510")], [2, false, true, true])
  same("lib/github.mjs: a known pull request that is no longer open is not returned", (await readPulls([2509], [2509, 2510])).state.pulls.map((pull) => pull.number), [2509])
  const many = Array.from({ length: 35 }, (_, index) => 3035 - index)
  for (const [label, knownNumbers, sizes] of [["no number is known", [], [0, 8, 8, 8, 8, 3]], ["every number is known", many, [8, 8, 8, 8, 3]]]) {
    const gh = batchedState(many)
    const state = await readRepositoryState("ui", { knownNumbers, ...seams(gh.run) })
    same(`lib/github.mjs: no state query holds more than 8 of 35 open pull requests when ${label}`, gh.requested.map((numbers) => numbers.length), sizes)
    same(`lib/github.mjs: 35 open pull requests come back in the order of the open list when ${label}`, [state.numbers, state.pulls.map((pull) => pull.number)], [many, many])
    T(`lib/github.mjs: the state queries run one after the other when ${label}`, gh.mostActive() === 1)
  }

  const known = Array.from({ length: 12 }, (_, index) => 4001 + index)
  const current = [4021, ...known.slice(1), 4022, 4023]
  const mixed = batchedState(current)
  const mixedState = await readRepositoryState("ui", { knownNumbers: known, ...seams(mixed.run) })
  const read = mixed.requested.flat()
  same("lib/github.mjs: known and new numbers make one merged state", mixedState.pulls.map((pull) => pull.number), current)
  same("lib/github.mjs: no number is read twice, and each open number is read", [read.length, new Set(read).size, current.every((number) => read.includes(number))], [15, 15, true])

  const failing = batchedState(many, { failOn: [3, 4] })
  const failure = await thrown(() => readRepositoryState("ui", { knownNumbers: many, ...seams(failing.run) }))
  same("lib/github.mjs: a batch that fails again at half size fails the whole read and stops the later batches", [/HTTP 502/.test(failure), failing.requested.map((numbers) => numbers.length)], [true, [8, 8, 8, 4]])
  const half = batchedState(many, { failOn: [3] })
  const halved = await readRepositoryState("ui", { knownNumbers: many, ...seams(half.run) })
  same("lib/github.mjs: a failed batch reads again as two halves and the read goes on with the later batches", half.requested.map((numbers) => numbers.length), [8, 8, 8, 4, 4, 8, 3])
  same("lib/github.mjs: the halves of a failed batch fill the state in the order of the open list", halved.pulls.map((pull) => pull.number), many)
  const lone = batchedState(many.slice(0, 9), { failOn: [3] })
  await readRepositoryState("ui", { knownNumbers: [], ...seams(lone.run) })
  same("lib/github.mjs: a failed batch of one pull request reads that one again", lone.requested.map((numbers) => numbers.length), [0, 8, 1, 1])
  const firstFail = batchedState(many, { failOn: [1] })
  const recovered = await readRepositoryState("ui", { knownNumbers: many, ...seams(firstFail.run) })
  const firstRead = firstFail.requested.slice(1).flat()
  same("lib/github.mjs: a failed first read goes on with half of the known numbers and the rest read in later batches", [firstFail.requested[1].length, recovered.pulls.length, firstRead.length, new Set(firstRead).size], [4, 35, 35, 35])
  const limited = batchedState(many, { failOn: [3], message: "HTTP 403: API rate limit exceeded" })
  same("lib/github.mjs: a rate limit on a batch fails at once with no read at half size", [/rate limit/.test(await thrown(() => readRepositoryState("ui", { knownNumbers: many, ...seams(limited.run) }))), limited.requested.length], [true, 3])
  const limitedFirst = batchedState(many, { failOn: [1], message: "HTTP 403" })
  same("lib/github.mjs: a rate limit on the first read fails at once", [/HTTP 403/.test(await thrown(() => readRepositoryState("ui", { knownNumbers: many, ...seams(limitedFirst.run) }))), limitedFirst.requested.length], [true, 1])
  same("lib/github.mjs: HTTP 403 and a rate limit message are rate limits and HTTP 502 is not", ["gh api graphql failed: HTTP 403: Forbidden", "You have exceeded a secondary rate limit", "gh api graphql failed: HTTP 502"].map((message) => isRateLimited(new Error(message))), [true, true, false])

  T("lib/github.mjs: more than 100 open pull requests is refused", /more than 100 open/.test(await thrown(() => {
    const response = stateResponse([2509])
    response.data.repository.open.pageInfo.hasNextPage = true
    return readPulls([2509], [2509], response)
  })))
  T("lib/github.mjs: a known number that is not a positive integer is refused before any call", /positive integers/.test(await thrown(() => readRepositoryState("ui", { knownNumbers: [1, "2) { id } x: pullRequest(number: 3"], ...seams(scripted([]).run) }))))
  T("lib/github.mjs: a GraphQL error is refused with its text", /errors: .*boom/.test(await thrown(() => readRepositoryState("ui", { knownNumbers: [], ...seams(async () => json({ errors: [{ message: "boom" }] })) }))))
  T("lib/github.mjs: output that is not JSON is refused", /invalid JSON/.test(await thrown(() => readRepositoryState("ui", { knownNumbers: [], ...seams(async () => "<html>") }))))

  const ticketRoute = (response) => scripted([["DriveTickets", () => json(response)]])
  const ticketRun = ticketRoute(FIXTURE.tickets.response)
  const tickets = await readTickets(seams(ticketRun.run))
  same("lib/github.mjs: every open ticket comes back in one read", [ticketRun.calls.length, tickets.map((ticket) => ticket.number)], [1, [2183, 2186, 2187, 2191, 2125]])
  T("lib/github.mjs: the ticket page reads 20 blockers of each ticket", ticketRun.calls[0].text.includes("blockedBy(first: 20)") && !ticketRun.calls[0].text.includes("blockedBy(first: 100)"))
  const blockerNode = (number) => ({ number, state: number % 2 === 0 ? "OPEN" : "CLOSED", labels: { nodes: [{ name: "repo:ui" }] } })
  const crowded = structuredClone(FIXTURE.tickets.response)
  crowded.data.repository.issues.nodes[0].blockedBy.nodes = Array.from({ length: 20 }, (_, index) => blockerNode(index + 1))
  crowded.data.repository.issues.nodes[1].blockedBy.nodes = Array.from({ length: 19 }, (_, index) => blockerNode(index + 1))
  const crowdedRun = scripted([
    ["DriveBlockers", () => json({ data: { repository: { issue: { blockedBy: { nodes: Array.from({ length: 34 }, (_, index) => blockerNode(index + 1)) } } } } })],
    ["DriveTickets", () => json(crowded)],
  ])
  const crowdedTickets = await readTickets(seams(crowdedRun.run))
  const blockerReads = crowdedRun.calls.filter((call) => call.text.includes("DriveBlockers"))
  same("lib/github.mjs: a ticket with a full page of 20 blockers reads all of its blockers in one more query", [blockerReads.length, blockerReads[0].text.includes("number=2183"), blockerReads[0].text.includes("blockedBy(first: 100)"), crowdedTickets[0].blockedBy.length], [1, true, true, 34])
  same("lib/github.mjs: a ticket with 19 blockers reads no more", crowdedTickets[1].blockedBy.length, 19)
  same("lib/github.mjs: the blockers of the second read keep their state and repository", crowdedTickets[0].blockedBy.slice(0, 2).map((blocker) => [blocker.number, blocker.open, blocker.repoKey]), [[1, false, "ui"], [2, true, "ui"]])
  const byNumber = Object.fromEntries(tickets.map((ticket) => [ticket.number, ticket]))
  same("lib/github.mjs: a ticket keeps its labels and its one repo: label", [byNumber[2186].labels, byNumber[2186].repoKey], [["repo:ui", "Improvement", "parity:no", "harness"], "ui"])
  same("lib/github.mjs: a blocker keeps its state, labels and repository", byNumber[2191].blockedBy.map((blocker) => [blocker.number, blocker.open, blocker.repoKey]), [[2187, true, "ui"], [2190, true, "api"]])
  same("lib/github.mjs: a closed blocker is not open", byNumber[2125].blockedBy.map((blocker) => [blocker.number, blocker.open]), [[2117, false], [2123, true]])
  same("lib/github.mjs: the owner's part comments keep their first line", byNumber[2186].comments.slice(0, 3).map((entry) => entry.body.split("\n")[0].slice(0, 11)), ["Part 1 of 3", "Part 2 of 3", "Part 3 of 3"])
  T("lib/github.mjs: a ticket with two repo: labels has no repository", (await readTickets(seams(ticketRoute((() => {
    const response = structuredClone(FIXTURE.tickets.response)
    response.data.repository.issues.nodes[0].labels.nodes.push({ name: "repo:api" })
    return response
  })()).run)))[0].repoKey === null)
  const paged = structuredClone(FIXTURE.tickets.response)
  paged.data.repository.issues.nodes[1].comments.pageInfo = { hasNextPage: true, endCursor: "cursor-1" }
  paged.data.repository.issues.pageInfo = { hasNextPage: true, endCursor: "issues-1" }
  const extraComment = { ...structuredClone(paged.data.repository.issues.nodes[1].comments.nodes[0]), id: "IC_more" }
  const pagedRun = scripted([
    ["DriveComments", () => json({ data: { repository: { issue: { comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [extraComment] } } } } })],
    ["after=issues-1", () => json(FIXTURE.tickets.response)],
    ["DriveTickets", () => json(paged)],
  ])
  const pagedTickets = await readTickets(seams(pagedRun.run))
  same("lib/github.mjs: a ticket whose comments run past one page reads the rest", pagedTickets[1].comments.map((entry) => entry.id).slice(-1), ["IC_more"])
  same("lib/github.mjs: a second page of tickets is read after the first", [pagedTickets.length, pagedRun.calls.filter((call) => call.text.includes("after=issues-1")).length], [10, 1])
  same("lib/github.mjs: deploy-first labels become environment and task pairs", deployFirstHolds(byNumber[2191].labels), [{ environment: "production", task: "deploy" }, { environment: "production", task: "android-release" }, { environment: "production", task: "ios-release" }])
  same("lib/github.mjs: a label that only starts like a hold is no hold", deployFirstHolds(["deploy-first:production", "deploy-first:", "repo:ui"]), [])

  // The recorded response has no edit time. The fake adds one to a ticket and to a comment only when the query text names lastEditedAt, as GitHub does.
  const editTimes = (response, named) => {
    const copy = structuredClone(response)
    for (const node of copy.data.repository.issues.nodes) for (const entry of node.comments.nodes) entry.lastEditedAt = null
    if (named) { copy.data.repository.issues.nodes[1].lastEditedAt = "2026-11-20T21:15:00Z"; copy.data.repository.issues.nodes[1].comments.nodes[0].lastEditedAt = "2026-11-20T21:40:00Z" }
    return copy
  }
  const editedRun = scripted([["DriveTickets", (args) => json(editTimes(FIXTURE.tickets.response, args.join(" ").includes("lastEditedAt")))]])
  const editedTickets = await readTickets(seams(editedRun.run))
  same("lib/github.mjs: readTickets reads the edit time of a body and of a comment, and null for the rest", [editedTickets.map((ticket) => ticket.bodyEditedAt), editedTickets[1].comments.map((entry) => entry.editedAt).slice(0, 2)], [[null, "2026-11-20T21:15:00Z", null, null, null], ["2026-11-20T21:40:00Z", null]])
  const oneTicket = (args) => {
    const named = args.join(" ").includes("lastEditedAt")
    const node = (id, at) => ({ id, url: "u", body: id, createdAt: "2026-11-20T00:00:00Z", author: { login: "a" }, ...(named ? { lastEditedAt: at } : {}) })
    return json({ data: { repository: { issue: { number: 7, title: "T", body: "B", state: "OPEN", createdAt: "2026-11-01T00:00:00Z", ...(named ? { lastEditedAt: "2026-11-22T09:30:00Z" } : {}), labels: { nodes: [] }, comments: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node("C1", "2026-11-21T08:00:00Z"), node("C2", null)] } } } } })
  }
  const single = await readTicket(7, seams(scripted([["DriveTicket", oneTicket]]).run))
  same("lib/github.mjs: readTicket reads the edit time of the body and of a comment, and null for a comment nobody edited", [single.bodyEditedAt, single.comments.map((entry) => entry.editedAt)], ["2026-11-22T09:30:00Z", ["2026-11-21T08:00:00Z", null]])

  await ticketReaderCases(seams)
  mergeBarCases(approved)
  await pullfrogAndDeploymentCases(seams)
  await writeCases(seams)
  await dependabotCases(seams)
  ciCases(open, approved)
  await failureStepCases(seams)
}

const mergeBarCases = (approved) => {
  const ready = { ...approved, state: "OPEN", mergeState: "CLEAN", behindBy: 0, files: ["tools/README.md"], commitMessages: ["docs(tools): explain the bar"], threads: approved.threads.map((thread) => ({ ...thread, resolved: true })) }
  const barOf = (changes, context) => mergeBar({ ...ready, ...changes }, context)
  same("lib/github.mjs: the bar holds for an approved head with green checks, no thread, no lag", barOf({}), [])
  same("lib/github.mjs: a merged pull request is not open", barOf({ state: "MERGED" }), ["not-open"])
  same("lib/github.mjs: a draft fails the bar", barOf({ draft: true }), ["draft"])
  same("lib/github.mjs: a pull request with no Tracks line fails the bar", barOf({ tracks: null }), ["untracked"])
  same("lib/github.mjs: a head that is not a full sha fails the bar", barOf({ headSha: "d77a67c" }), ["head-unknown", "review-not-approved-at-head"])
  const failing = ready.checks.map((check) => (check.name === "Lint" ? { ...check, conclusion: "FAILURE" } : check))
  same("lib/github.mjs: a failed check fails the bar", barOf({ checks: failing }), ["check-not-green:Lint"])
  const pending = ready.checks.map((check) => (check.name === "Lint" ? { ...check, status: "IN_PROGRESS", conclusion: null } : check))
  same("lib/github.mjs: a pending check fails the bar", barOf({ checks: pending }), ["check-not-green:Lint"])
  same("lib/github.mjs: a required check that never ran fails the bar", barOf({ checks: ready.checks.filter((check) => check.name !== "Guards") }), ["required-check-missing:Guards"])
  const wrongApp = ready.checks.map((check) => (check.name === "Guards" ? { ...check, checkSuite: { app: { databaseId: 12526 } } } : check))
  same("lib/github.mjs: a check from the wrong app id does not satisfy the required check", barOf({ checks: wrongApp }), ["required-check-missing:Guards"])
  const pullfrogRed = { ...ready.checks[0], name: "Pullfrog", status: "COMPLETED", conclusion: "FAILURE", checkSuite: { app: { databaseId: 1768019 } } }
  same("lib/github.mjs: a red check of the Pullfrog app fails no bar, its review owns it", barOf({ checks: [...ready.checks, pullfrogRed] }), [])
  const rerun = ready.checks.filter((check) => check.name === "PR Metadata")
  const older = rerun.reduce((first, second) => (first.startedAt < second.startedAt ? first : second))
  const markedOlder = ready.checks.map((check) => (check === older ? { ...check, conclusion: "FAILURE" } : check))
  same("lib/github.mjs: the newest rerun of a check replaces its earlier failed run", barOf({ checks: markedOlder }), [])
  const markedNewer = ready.checks.map((check) => (check !== older && check.name === "PR Metadata" ? { ...check, conclusion: "FAILURE" } : check))
  same("lib/github.mjs: a failed newest rerun fails the bar", barOf({ checks: markedNewer }), ["check-not-green:PR Metadata"])
  same("lib/github.mjs: the failed checks of a pull request leave out a run that a newer run replaced", failedChecks({ checks: markedOlder }), [])
  same("lib/github.mjs: the failed checks of a pull request name the newest run when it failed", failedChecks({ checks: markedNewer }).map((check) => [check.name, check.conclusion]), [["PR Metadata", "FAILURE"]])
  same("lib/github.mjs: the failed checks and the bar agree on every check of the recorded rollup", failedChecks({ checks: failing }).map((check) => `check-not-green:${check.name}`), barOf({ checks: failing }))
  same("lib/github.mjs: a check list that ends early fails the bar", barOf({ checksComplete: false }), ["checks-incomplete"])
  const review = ready.reviews.at(-1)
  same("lib/github.mjs: a review that is not APPROVED fails the bar", barOf({ reviews: [{ ...review, state: "COMMENTED" }] }), ["review-not-approved-at-head"])
  same("lib/github.mjs: a dismissed newest review fails the bar", barOf({ reviews: [...ready.reviews, { ...review, state: "DISMISSED", submittedAt: "2026-11-20T09:30:00Z" }] }), ["review-not-approved-at-head"])
  same("lib/github.mjs: an approval at an earlier commit fails the bar", barOf({ reviews: [{ ...review, commit: ready.commits[3].sha }] }), ["review-not-approved-at-head"])
  same("lib/github.mjs: no review fails the bar", barOf({ reviews: [] }), ["review-not-approved-at-head"])
  const blockedEarlier = { ...review, state: "CHANGES_REQUESTED", commit: ready.commits[3].sha, blocking: [{ path: "a", line: 1, body: "BLOCKING: x" }] }
  const answered = { fixLaunches: 1, answeredReviews: [blockedEarlier.submittedAt] }
  const gated = (verdict) => ({ projectOwner: "owner", reviews: [blockedEarlier], comments: pullComments([{ kind: "gate-review", author: "owner", body: `<!-- orbit-drive:gate-review -->\n${JSON.stringify({ head: ready.headSha, verdict, summary: "s" })}` }], "drive.mjs gated") })
  same("lib/github.mjs: a fixed head with a passing gate review needs no Pullfrog approval", barOf(gated("pass"), answered), [])
  same("lib/github.mjs: a fixed head with no gate review at the head fails the bar", barOf({ reviews: [blockedEarlier] }, answered), ["gate-review-missing"])
  same("lib/github.mjs: a fixed head whose gate review asks for rework fails the bar", barOf(gated("rework"), answered), ["gate-review-missing"])
  same("lib/github.mjs: a blocking review that no fix launch carried fails the bar", barOf(gated("pass"), { fixLaunches: 1 }), ["review-not-approved-at-head", "whole-diff-review-missing"])
  same("lib/github.mjs: a blocking review at the head is never fixed", fixedBlockingFindings({ ...ready, reviews: [{ ...blockedEarlier, commit: ready.headSha }] }, [blockedEarlier.submittedAt]), null)
  same("lib/github.mjs: a review with no BLOCKING finding opens no blocking round", fixedBlockingFindings({ ...ready, reviews: [{ ...blockedEarlier, blocking: [] }] }, [blockedEarlier.submittedAt]), null)
  same("lib/github.mjs: an approval of an earlier commit with the diff of the head carries to the bar", [barOf({ reviews: [{ ...review, commit: ready.commits[3].sha }], sameDiffAs: [ready.commits[3].sha] }), carriedApproval({ ...ready, reviews: [{ ...review, commit: ready.commits[3].sha }], sameDiffAs: [ready.commits[3].sha] })?.commit], [[], ready.commits[3].sha])
  same("lib/github.mjs: an earlier approval whose diff differs from the head does not carry", carriedApproval({ ...ready, reviews: [{ ...review, commit: ready.commits[3].sha }], sameDiffAs: [] }), null)
  same("lib/github.mjs: a carried approval does not replace a newer review that is not an approval", barOf({ reviews: [{ ...review, commit: ready.commits[3].sha }, { ...review, state: "CHANGES_REQUESTED", body: "x", submittedAt: "2026-11-20T09:30:00Z" }], sameDiffAs: [ready.commits[3].sha] }), ["review-not-approved-at-head"])
  same("lib/github.mjs: an unresolved thread fails the bar", barOf({ threads: [...ready.threads, { id: "t", resolved: false, author: "pullfrog" }] }), ["threads-unresolved:1"])
  same("lib/github.mjs: an unresolved thread of any author fails the bar", barOf({ threads: [{ id: "t", resolved: false, author: "someone" }] }), ["threads-unresolved:1"])
  same("lib/github.mjs: a thread list that ends early fails the bar", barOf({ threadsComplete: false }), ["threads-incomplete"])
  same("lib/github.mjs: a pull request that is behind its base passes the bar", [barOf({ behindBy: 2 }), barOf({ behindBy: null }), barOf({})], [[], [], []])
  same("lib/github.mjs: a merge state that is not CLEAN fails the bar", barOf({ mergeState: "BLOCKED" }), ["merge-state:BLOCKED"])
  same("lib/github.mjs: an open blocker of the tracked ticket fails the bar", barOf({}, { blockers: [3, 4] }), ["blocked-by:3,4"])
  same("lib/github.mjs: a pull request that carries needs:owner fails the bar", barOf({ labels: ["parity:exempt", "needs:owner"] }), ["needs-owner"])
  same("lib/github.mjs: a tracked ticket that carries needs:owner fails the bar", barOf({}, { ticketLabels: ["repo:ui", "needs:owner"] }), ["needs-owner"])
  same("lib/github.mjs: needs:owner on both the pull request and its ticket is one failed condition", barOf({ labels: ["needs:owner"] }, { ticketLabels: ["needs:owner"] }), ["needs-owner"])
  same("lib/github.mjs: a pull request that its needs-owner report holds fails the bar", barOf({}, { reportHeld: true }), ["needs-owner"])
  same("lib/github.mjs: a tracked ticket that carries owner-work fails the bar", barOf({}, { ticketLabels: ["repo:ui", "owner-work"] }), ["owner-work"])
  same("lib/github.mjs: other labels on the pull request and its ticket leave the bar alone", barOf({ labels: ["parity:exempt"] }, { ticketLabels: ["repo:ui", "needs:conversation"] }), [])
  same("lib/github.mjs: a pull request whose diff the driver did not read fails the bar", [barOf({ files: null }), barOf({ commitMessages: null })], [["diff-unknown"], ["diff-unknown"]])
  const green = (name) => ({ ...ready.checks[0], name, status: "COMPLETED", conclusion: "SUCCESS", startedAt: "2026-11-20T09:00:00Z", databaseId: 777 })
  const without = (name) => ready.checks.filter((check) => check.name !== name)
  const lintCheck = "Checks"
  const lintBar = (changes) => barOf(changes, { lintCheck })
  const lintOf = (conclusion, status = "COMPLETED") => [...without(lintCheck), { ...green(lintCheck), conclusion, status }]
  const lintable = (list) => ({ files: ["tools/README.md", ...list] })
  const manyFiles = Array.from({ length: 120 }, (_, index) => (index === 109 ? "apps/web/late.tsx" : `docs/page${index}.md`))
  same("lib/github.mjs: a lintable path at file 110 of 120 fails the bar when the lint check was skipped", lintBar({ ...lintable(manyFiles), changedFiles: 120, checks: lintOf("SKIPPED") }), ["lint-missing", "whole-diff-review-missing"])
  same("lib/github.mjs: the merge bar keeps the size cap for a pull request with no review pass", lintBar({ ...lintable(manyFiles), changedFiles: 120, checks: lintOf("SKIPPED"), reviews: [] }).includes("files-over-cap:120"), true)
  same("lib/github.mjs: a SKIPPED lint check fails the bar for a lintable path", lintBar({ ...lintable(["apps/web/a.ts"]), checks: lintOf("SKIPPED") }), ["lint-missing"])
  for (const extension of ["ts", "tsx", "js", "jsx", "mjs", "cjs"]) {
    same(`lib/github.mjs: a .${extension} path needs a green lint check`, lintBar({ ...lintable([`apps/web/a.${extension}`]), checks: lintOf("SKIPPED") }), ["lint-missing"])
  }
  same("lib/github.mjs: a path that is no lintable extension needs no lint check", lintBar({ ...lintable(["apps/web/a.json", "apps/web/a.tsx.md", "apps/web/b.d.mts"]), checks: lintOf("SKIPPED") }), [])
  same("lib/github.mjs: a SUCCESS lint check passes the bar for a lintable path", lintBar({ ...lintable(["apps/web/a.ts"]), checks: lintOf("SUCCESS") }), [])
  same("lib/github.mjs: a NEUTRAL lint check fails the bar for a lintable path", lintBar({ ...lintable(["apps/web/a.ts"]), checks: lintOf("NEUTRAL") }), ["lint-missing"])
  same("lib/github.mjs: a lintable path with no lint check at all fails the bar", lintBar({ ...lintable(["apps/web/a.ts"]), checks: without(lintCheck) }), ["lint-missing"])
  same("lib/github.mjs: a lint check that still runs is one failed check and no lint-missing", lintBar({ ...lintable(["apps/web/a.ts"]), checks: lintOf(null, "IN_PROGRESS") }), [`check-not-green:${lintCheck}`])
  const status = (state) => ({ __typename: "StatusContext", context: lintCheck, state, createdAt: "2026-11-20T09:00:00Z" })
  same("lib/github.mjs: a lint status that is pending or expected is one failed check and no lint-missing", ["PENDING", "EXPECTED"].map((state) => lintBar({ ...lintable(["apps/web/a.ts"]), checks: [...without(lintCheck), status(state)] })), [[`check-not-green:${lintCheck}`], [`check-not-green:${lintCheck}`]])
  same("lib/github.mjs: a failed lint status fails the bar for a lintable path", lintBar({ ...lintable(["apps/web/a.ts"]), checks: [...without(lintCheck), status("FAILURE")] }), [`check-not-green:${lintCheck}`, "lint-missing"])
  same("lib/github.mjs: an absent lint check is not final while another check runs", lintBar({ ...lintable(["apps/web/a.ts"]), checks: [...without(lintCheck), { ...green("Plan"), status: "IN_PROGRESS", conclusion: null }] }), ["check-not-green:Plan"])
  same("lib/github.mjs: an absent lint check is not final while a required check did not report", lintBar({ ...lintable(["apps/web/a.ts"]), checks: without(lintCheck), requiredChecks: [...ready.requiredChecks, { context: "Gained", appId: 15368 }] }), ["required-check-missing:Gained"])
  same("lib/github.mjs: an absent required lint check is final when every other required check reported", lintBar({ ...lintable(["apps/web/a.ts"]), checks: without(lintCheck), requiredChecks: [...ready.requiredChecks, { context: lintCheck, appId: 15368 }] }), [`required-check-missing:${lintCheck}`, "lint-missing"])
  same("lib/github.mjs: a check list that ends early settles no lint-missing", lintBar({ ...lintable(["apps/web/a.ts"]), checks: without(lintCheck), checksComplete: false }), ["checks-incomplete"])
  same("lib/github.mjs: a repository with no lint check asks for none, whatever its paths", [barOf({ ...lintable(["apps/web/a.ts"]), checks: without(lintCheck) }, { lintCheck: null }), barOf({ ...lintable(["tools/a.mjs"]), checks: without(lintCheck) }, {}), barOf({ ...lintable(["tools/a.mjs"]), checks: without(lintCheck) }, { lintCheck: lintCheckOf("api") })], [[], [], []])
  same("lib/github.mjs: the lint check of each repository", ["ui", "api", "landing", "other"].map(lintCheckOf), ["Checks", null, null, null])

  const closing = (text) => closesTicket(text, "thomasluizon/orbit-tickets")
  for (const text of ["Closes thomasluizon/orbit-tickets#1", "Closes: thomasluizon/orbit-tickets#1", "closed thomasluizon/orbit-tickets#12", "FIXES thomasluizon/orbit-tickets#3", "fix: thomasluizon/orbit-tickets#3", "Fixed\tthomasluizon/orbit-tickets#3", "resolve thomasluizon/orbit-tickets#4", "Resolved: thomasluizon/orbit-tickets#4", "Resolves https://github.com/thomasluizon/orbit-tickets/issues/9", "close: https://github.com/thomasluizon/orbit-tickets/issues/9", "done.\nCloses thomasluizon/orbit-tickets#1"]) {
    T(`lib/github.mjs: closing grammar "${text.replace(/\s+/g, " ")}" matches`, closing(text))
  }
  for (const text of ["Tracks thomasluizon/orbit-tickets#2066", "cut fixed context. Tracks thomasluizon/orbit-tickets#2066", "Closes thomasluizon/orbit-ui-mobile#1", "Closes #1", "prefixes thomasluizon/orbit-tickets#1", "Closes the thomasluizon/orbit-tickets#1 ticket", "see thomasluizon/orbit-tickets#1", "Fixes thomasluizon/orbit-tickets", "closer thomasluizon/orbit-tickets#1"]) {
    T(`lib/github.mjs: "${text.replace(/\s+/g, " ")}" does not match the closing grammar`, !closing(text))
  }
  const tracks = "Tracks thomasluizon/orbit-tickets#2066"
  same("lib/github.mjs: a commit message with Closes: thomasluizon/orbit-tickets#1 fails the bar", barOf({ commitMessages: ["feat: a change", "Closes: thomasluizon/orbit-tickets#1"] }), ["closing-keyword"])
  same("lib/github.mjs: a body with a closing line fails the bar on the body failure only", barOf({ body: `${tracks}\n\nFixes thomasluizon/orbit-tickets#2066` }), ["closing-keyword-body"])
  const FORMER = { ticketRepository: "acme/orbit-tickets", formerTicketRepositories: ["thomasluizon/orbit-tickets"] }
  same("lib/github.mjs: a body with a closing line under a former ticket repository name fails the bar on the body failure only", [barOf({ ...FORMER, body: "Tracks acme/orbit-tickets#7\n\nCloses thomasluizon/orbit-tickets#7" }), barOf({ ...FORMER, body: "Tracks acme/orbit-tickets#7\n\nCloses acme/orbit-tickets#7" }), barOf({ ticketRepository: "acme/orbit-tickets", formerTicketRepositories: [], body: "Tracks acme/orbit-tickets#7\n\nCloses thomasluizon/orbit-tickets#7" })], [["closing-keyword-body"], ["closing-keyword-body"], []])
  same("lib/github.mjs: a commit message with a closing line under a former ticket repository name fails the bar", barOf({ ...FORMER, body: "Tracks acme/orbit-tickets#7", commitMessages: ["Closes thomasluizon/orbit-tickets#7"] }), ["closing-keyword"])
  same("lib/github.mjs: a body and a commit message with a closing line fail the bar on both", barOf({ body: `${tracks}\n\nFixes thomasluizon/orbit-tickets#2066`, commitMessages: ["Fixes thomasluizon/orbit-tickets#2066"] }), ["closing-keyword", "closing-keyword-body"])
  same("lib/github.mjs: closingLines returns each closing match and none for a Tracks line", [closingLines("Closes thomasluizon/orbit-tickets#1 and fixed: https://github.com/thomasluizon/orbit-tickets/issues/2", "thomasluizon/orbit-tickets"), closingLines(tracks, "thomasluizon/orbit-tickets"), closingLines(null, "thomasluizon/orbit-tickets")], [["Closes thomasluizon/orbit-tickets#1", "fixed: https://github.com/thomasluizon/orbit-tickets/issues/2"], [], []])
  same("lib/github.mjs: a commit message with fixed context and a Tracks line passes the bar", barOf({ commitMessages: [`cut fixed context. ${tracks}`], body: tracks }), [])
  same("lib/github.mjs: a closing line of the 101st commit message fails the bar", barOf({ commitMessages: [...Array.from({ length: 100 }, () => "chore: step"), "Resolves thomasluizon/orbit-tickets#5"] }), ["closing-keyword"])
  same("lib/github.mjs: a lint failure and a closing line are both listed", lintBar({ ...lintable(["apps/web/a.ts"]), checks: lintOf("SKIPPED"), commitMessages: ["Closes thomasluizon/orbit-tickets#1"] }), ["lint-missing", "closing-keyword"])
  same("lib/github.mjs: the failures that no worker order clears are the three that the diff settles, and the body keyword is outside them", [[...OWNER_BAR_FAILURES].sort(), OWNER_BAR_FAILURES.has(BODY_KEYWORD_FAILURE)], [["closing-keyword", "diff-unknown", "lint-missing"], false])
  same("lib/github.mjs: every failed condition is listed, not only the first", barOf({ draft: true, mergeState: "DIRTY" }), ["draft", "merge-state:DIRTY"])

  const dependabot = { author: "dependabot", tracks: null }
  same("lib/github.mjs: a Dependabot patch and minor update passes the bar with no Tracks line", barOf(dependabot, { updateTypes: ["patch", "minor"] }), [])
  same("lib/github.mjs: a Dependabot major update fails the bar", barOf(dependabot, { updateTypes: ["patch", "major"] }), ["dependabot-major"])
  same("lib/github.mjs: a Dependabot update of unknown type fails the bar", barOf(dependabot, { updateTypes: [null] }), ["dependabot-update-type-unknown"])
  same("lib/github.mjs: a Dependabot pull request with no type read fails the bar", barOf(dependabot, {}), ["dependabot-update-type-unknown"])
  same("lib/github.mjs: another author's patch types do not change the bar", barOf({}, { updateTypes: ["major"] }), [])

  const files = (count) => Array.from({ length: count }, (_, index) => `src/file${index}.mjs`)
  T("lib/github.mjs: a pull request with a fix launch needs the whole-diff pass", needsWholeDiff({ changedFiles: 3, files: files(3) }, { fixLaunches: 1 }))
  T("lib/github.mjs: 31 changed files need the whole-diff pass", needsWholeDiff({ changedFiles: 31, files: files(31) }))
  T("lib/github.mjs: 30 changed files do not", !needsWholeDiff({ changedFiles: 30, files: files(30) }))
  T("lib/github.mjs: a 3-file pull request with no fix launch does not", !needsWholeDiff({ changedFiles: 3, files: files(3) }, { fixLaunches: 0 }))
  for (const path of ["package-lock.json", "apps/web/package.json", "Directory.Packages.props", "src/Orbit.Api/Orbit.Api.csproj", "src/packages.lock.json"]) {
    T(`lib/github.mjs: a change to ${path} needs the whole-diff pass`, needsWholeDiff({ changedFiles: 1, files: [path] }))
  }
  for (const path of ["docs/package.json.md", "my-package.json", "src/Directory.Packages.props.bak", "csproj.txt"]) {
    T(`lib/github.mjs: a change to ${path} is not a manifest`, !needsWholeDiff({ changedFiles: 1, files: [path] }))
  }

  const wholeDiffReview = (body, changes = {}) => ({ ...review, body, ...changes })
  const requests = { [HEAD]: "2026-11-20T09:00:00Z" }
  const wholeDiffCases = [
    ["a body that starts with a quote line and holds Whole diff: in its first 200 bytes counts", wholeDiffReview("> ✅ Whole diff: no new issues.\n\nmore"), true],
    ["a lower case whole diff: does not count", wholeDiffReview("> ✅ No new issues. See the whole diff: none."), false],
    ["a marker after the first 200 bytes does not count", wholeDiffReview(`${"x".repeat(195)} Whole diff:`), false],
    ["a review submitted before the request does not count", wholeDiffReview("Whole diff: ok", { submittedAt: "2026-11-20T08:59:59Z" }), false],
    ["a review submitted at the request time does not count", wholeDiffReview("Whole diff: ok", { submittedAt: "2026-11-20T09:00:00Z" }), false],
    ["a review that is not APPROVED does not count", wholeDiffReview("Whole diff: ok", { state: "COMMENTED" }), false],
  ]
  for (const [name, entry, want] of wholeDiffCases) {
    T(`lib/github.mjs: ${name}`, wholeDiffApproved({ ...ready, reviews: [entry] }, { wholeDiffRequests: requests }) === want)
  }
  T("lib/github.mjs: a whole-diff review with no recorded request does not count", !wholeDiffApproved({ ...ready, reviews: [wholeDiffReview("Whole diff: ok")] }, {}))
  same("lib/github.mjs: a fix-launch pull request with no whole-diff review fails the bar", barOf({}, { fixLaunches: 1 }), ["whole-diff-review-missing"])
  same("lib/github.mjs: a fix-launch pull request with a whole-diff approval at its head passes the bar", barOf({ reviews: [wholeDiffReview("> Whole diff: ok")] }, { fixLaunches: 1, wholeDiffRequests: requests }), [])

  const guardComment = ({ head = ready.headSha, ...changes } = {}) => pullComments([{ id: "IC_guard", url: "https://example.test/guard", author: "github-actions", body: `<!-- deleted-test-guard:${head} -->\nreview items`, createdAt: "2026-11-20T08:50:00Z", kind: null, guardHead: head, ...changes }], "drive.mjs guardComment")[0]
  T("lib/github.mjs: a guard comment by github-actions at the head needs the whole-diff pass", needsWholeDiff({ ...ready, comments: [guardComment()] }))
  T("lib/github.mjs: a guard comment at an older head does not", !needsWholeDiff({ ...ready, comments: [guardComment({ head: "a".repeat(40) })] }))
  T("lib/github.mjs: a guard comment by another author does not", !needsWholeDiff({ ...ready, comments: [guardComment({ author: "someone" })] }))
  same("lib/github.mjs: a guard comment at the head with no whole-diff review fails the bar", barOf({ comments: [guardComment()] }), ["whole-diff-review-missing"])
  const gatedGuard = { ...gated("pass"), comments: [...gated("pass").comments, guardComment()] }
  same("lib/github.mjs: a fixed head with a passing gate review and a guard comment at the head fails the bar", barOf(gatedGuard, answered), ["whole-diff-review-missing"])
  same("lib/github.mjs: a fixed head with a guard comment at the head and a whole-diff approval passes the bar", barOf({ ...gatedGuard, reviews: [blockedEarlier, wholeDiffReview("> Whole diff: ok")] }, { ...answered, wholeDiffRequests: requests }), [])
  same("lib/github.mjs: a fixed head with a guard comment at an older head leaves the bar as it was", barOf({ ...gated("pass"), comments: [...gated("pass").comments, guardComment({ head: "a".repeat(40) })] }, answered), [])
  same("lib/github.mjs: a guard comment at the head with a whole-diff approval after the request passes the bar", barOf({ comments: [guardComment()], reviews: [wholeDiffReview("> Whole diff: ok")] }, { wholeDiffRequests: requests }), [])

  const [first, second, last] = [ready.commits.at(-3), ready.commits.at(-2), ready.commits.at(-1)]
  const merges = ready.commits.map((commit) => ([second.sha, last.sha].includes(commit.sha) ? { ...commit, parents: 2 } : commit))
  const earlier = wholeDiffReview("> Whole diff: ok", { commit: first.sha, submittedAt: "2026-11-20T09:10:00Z" })
  const checkOnly = { ...review, submittedAt: "2026-11-20T09:20:00Z" }
  const earlierContext = (cleanMerges) => ({ fixLaunches: 1, wholeDiffRequests: { [first.sha]: "2026-11-20T09:00:00Z" }, cleanMerges })
  same("lib/github.mjs: a whole-diff approval at an earlier commit holds when only clean base merges follow", barOf({ commits: merges, reviews: [earlier, checkOnly] }, earlierContext([second.sha, last.sha])), [])
  same("lib/github.mjs: a base merge that resolved a conflict breaks the earlier approval", barOf({ commits: merges, reviews: [earlier, checkOnly] }, earlierContext([second.sha])), ["whole-diff-review-missing"])
  same("lib/github.mjs: a later commit with one parent breaks the earlier approval", barOf({ reviews: [earlier, checkOnly] }, earlierContext([second.sha, last.sha])), ["whole-diff-review-missing"])
  same("lib/github.mjs: an earlier approval at a commit that left the branch breaks it", barOf({ commits: merges.slice(0, 3), reviews: [earlier, checkOnly] }, earlierContext([second.sha, last.sha])), ["whole-diff-review-missing"])
  same("lib/github.mjs: an earlier whole-diff approval without a head approval fails the bar", barOf({ commits: merges, reviews: [earlier] }, earlierContext([second.sha, last.sha])), ["review-not-approved-at-head"])
}

const pullfrogAndDeploymentCases = async (seams) => {
  const named = { ...FIXTURE.pullfrogRuns.response[0], databaseId: 1, displayTitle: `Respond to mention on #${7 * 10} [zzzzz]` }
  const { run, calls } = scripted([["--workflow pullfrog.yml", () => json([...FIXTURE.pullfrogRuns.response, named])]])
  const all = await pullfrogRuns("ui", seams(run))
  const runs = runsNaming(all, 7)
  same("lib/github.mjs: one read of the Pullfrog runs serves every pull request of the repository", [calls.length, all.length, runsNaming(all, 70).map((entry) => entry.databaseId)], [1, FIXTURE.pullfrogRuns.response.length + 1, [1]])
  same("lib/github.mjs: the Pullfrog runs of a pull request are the runs that name it", runs.map((entry) => entry.databaseId), FIXTURE.pullfrogRuns.response.map((entry) => entry.databaseId))
  same("lib/github.mjs: the run list asks for pullfrog.yml with the recorded fields", calls[0].args.slice(0, 7), ["run", "list", "--repo", UI, "--workflow", "pullfrog.yml", "--json"])
  same("lib/github.mjs: a run keeps its status, conclusion and times", [runs[0].status, runs[0].conclusion, runs[0].createdAt, runs[0].updatedAt], ["completed", "success", "2026-11-20T08:59:18Z", "2026-11-20T09:05:30Z"])

  const deploymentRoutes = (statusByDeployment) => [
    ["deployments?environment=production&task=deploy", () => json(FIXTURE.deployments.deploy.list)],
    ["deployments?environment=production&task=android-release", () => json(FIXTURE.deployments["android-release"].list)],
    ...Object.entries(statusByDeployment).map(([id, state]) => [`deployments/${id}/statuses`, () => json([{ ...FIXTURE.deployments.deploy.latestStatus[0], state }])]),
  ]
  const [newest, older] = FIXTURE.deployments.deploy.list
  const latest = async (statuses) => deployedAt("ui", "production", "deploy", seams(scripted(deploymentRoutes(statuses)).run))
  same("lib/github.mjs: the newest deployment whose latest status is success is returned", (await latest({ [newest.id]: "success" })).sha, newest.sha)
  same("lib/github.mjs: a newest deployment whose latest status is failure is skipped", (await latest({ [newest.id]: "failure", [older.id]: "success" })).sha, older.sha)
  same("lib/github.mjs: a deployment that is still in progress is skipped", (await latest({ [newest.id]: "in_progress", [older.id]: "success" })).sha, older.sha)
  same("lib/github.mjs: no successful deployment gives null", await latest({ [newest.id]: "failure", [older.id]: "inactive" }), null)
  const recorded = scripted([...deploymentRoutes({}).slice(0, 2), [`deployments/${newest.id}/statuses`, () => json(FIXTURE.deployments.deploy.latestStatus)], [`deployments/${older.id}/statuses`, () => json(FIXTURE.deployments.deploy.supersededLatestStatus)]])
  same("lib/github.mjs: the newest deployment wins, and a superseded one reads as inactive in the recorded answers", [(await deployedAt("ui", "production", "deploy", seams(recorded.run))).id, FIXTURE.deployments.deploy.supersededLatestStatus[0].state, recorded.calls.length], [newest.id, "inactive", 2])
  const unsorted = scripted([["deployments?environment=production&task=deploy", () => json([older, newest])], ...deploymentRoutes({ [newest.id]: "success", [older.id]: "success" })])
  same("lib/github.mjs: the newest deployment wins when the API lists the older one first", (await deployedAt("ui", "production", "deploy", seams(unsorted.run))).sha, newest.sha)
  const failedNewest = scripted([...deploymentRoutes({}).slice(0, 2), [`deployments/${newest.id}/statuses`, () => json([{ ...FIXTURE.deployments.deploy.latestStatus[0], state: "failure" }])], [`deployments/${older.id}/statuses`, () => json(FIXTURE.deployments.deploy.supersededLatestStatus)]])
  same("lib/github.mjs: a failed newest deployment and a superseded older one leave no successful deployment", await deployedAt("ui", "production", "deploy", seams(failedNewest.run)), null)
  const askedFor = scripted(deploymentRoutes({ [newest.id]: "success", [FIXTURE.deployments["android-release"].list[0].id]: "success" }))
  await deployedAt("ui", "production", "android-release", seams(askedFor.run))
  same("lib/github.mjs: the deployment read filters by environment and task", askedFor.calls[0].args[1], `repos/${UI}/deployments?environment=production&task=android-release&per_page=100`)

  const compareRun = (answer) => scripted([["/compare/", () => answer]])
  for (const [status, want] of [["ahead", true], ["identical", true], ["behind", false], ["diverged", false]]) {
    const { run, calls } = compareRun(`${status}\n`)
    T(`lib/github.mjs: a compare status of ${status} means ${want ? "deployed" : "not deployed"}`, (await isAncestor("ui", "a".repeat(40), "b".repeat(40), seams(run))) === want && calls[0].args[1] === `repos/${UI}/compare/${"a".repeat(40)}...${"b".repeat(40)}`)
  }
  T("lib/github.mjs: a sha that is not 40 hex characters is refused before any call", /40-character/.test(await thrown(() => isAncestor("ui", "../x", "b".repeat(40), seams(scripted([]).run)))))
  T("lib/github.mjs: the recorded compare answers read as the recorded facts", (await isAncestor("ui", "a".repeat(40), "b".repeat(40), seams(compareRun(FIXTURE.compare.ahead).run))) && !(await isAncestor("ui", "a".repeat(40), "b".repeat(40), seams(compareRun(FIXTURE.compare.behind).run))) && (await isAncestor("ui", "a".repeat(40), "b".repeat(40), seams(compareRun(FIXTURE.compare.identical).run))))

  const trackedRun = (merges) => scripted([["pr list", () => json(merges)]])
  const newestRun = trackedRun(FIXTURE.trackedMerges.newest)
  same("lib/github.mjs: the merge commit of the newest merged pull request that tracks the ticket", await trackedMergeSha("ui", NEWEST_TICKET, seams(newestRun.run)), "7947f08946e43df08d7182a337a882f9cef61e07")
  same("lib/github.mjs: the search names the ticket and the body", newestRun.calls[0].args.slice(0, 8), ["pr", "list", "--repo", UI, "--state", "merged", "--search", `"Tracks ${TICKET_REPOSITORY}#${NEWEST_TICKET}" in:body`])
  same("lib/github.mjs: a ticket that no merged body names gives null", await trackedMergeSha("ui", 3, seams(newestRun.run)), null)
  same("lib/github.mjs: a ticket number that only starts like another does not match", await trackedMergeSha("ui", 207, seams(newestRun.run)), null)
  const unindexed = scripted([["--search", () => "[]"], ["pr list", () => json(FIXTURE.trackedMerges.newest)]])
  same("lib/github.mjs: a merged pull request that only the plain list shows still gives its merge commit", await trackedMergeSha("ui", NEWEST_TICKET, seams(unindexed.run)), "7947f08946e43df08d7182a337a882f9cef61e07")
  same("lib/github.mjs: the plain list reads the 100 recent merged pull requests with no search", unindexed.calls[1].args, ["pr", "list", "--repo", UI, "--state", "merged", "--json", "number,body,mergedAt,mergeCommit", "--limit", "100"])

  const holdRoutes = (tracked, compareByDeployment) => [
    ["pr list", () => json(tracked)],
    ...deploymentRoutes({ [newest.id]: "success", [FIXTURE.deployments["android-release"].list[0].id]: "success" }),
    ["/compare/", (args) => compareByDeployment[args[1].split("...")[1]]],
  ]
  const [deploy, android] = [newest.sha, FIXTURE.deployments["android-release"].list[0].sha]
  const blocker = { number: OLDER_TICKET, repoKey: "ui", labels: ["deploy-first:production/deploy", "deploy-first:production/android-release"] }
  const answers = (deployAnswer, androidAnswer) => ({ [deploy]: deployAnswer, [android]: androidAnswer })
  same("lib/github.mjs: a blocker merged before both deployments has no unmet hold", await unmetDeployFirst(blocker, seams(scripted(holdRoutes(FIXTURE.trackedMerges.older, answers(FIXTURE.compare.ahead, FIXTURE.compare.identical))).run)), [])
  same("lib/github.mjs: a hold is unmet when only one of two tasks contains the merge", await unmetDeployFirst(blocker, seams(scripted(holdRoutes(FIXTURE.trackedMerges.older, answers(FIXTURE.compare.ahead, FIXTURE.compare.behind))).run)), [{ environment: "production", task: "android-release" }])
  same("lib/github.mjs: a blocker merged after both deployments has both holds unmet", (await unmetDeployFirst({ ...blocker, number: NEWEST_TICKET }, seams(scripted(holdRoutes(FIXTURE.trackedMerges.newest, answers(FIXTURE.compare.behind, FIXTURE.compare.behind))).run))).length, 2)
  same("lib/github.mjs: a blocker with no merged pull request has every hold unmet", (await unmetDeployFirst({ ...blocker, number: 3 }, seams(scripted(holdRoutes(FIXTURE.trackedMerges.newest, {})).run))).length, 2)
  same("lib/github.mjs: a blocker with no repository label has every hold unmet", (await unmetDeployFirst({ ...blocker, repoKey: null }, seams(scripted([]).run))).length, 2)
  const noHold = scripted([])
  same("lib/github.mjs: a blocker with no deploy-first label has no hold and reads nothing", [await unmetDeployFirst({ ...blocker, labels: ["repo:ui"] }, seams(noHold.run)), noHold.calls.length], [[], 0])

  // The deployment rows were read from the production deployments of orbit-ui-mobile and orbit-api on 2026-12-11. The release names are the version of the newest releases of the Sentry projects.
  const SHIPPED = { api: "aab18735d69018b108c0aedac3afbfff40749b84", web: "75b7b725e9d11ad00ed7f1abe724ed42cc570ab4" }
  const shipping = { "orbit-api": { task: "deploy", deployment: { id: 11, sha: SHIPPED.api, created_at: "2026-12-08T20:30:00Z" } }, "orbit-web": { task: "deploy", deployment: { id: 12, sha: SHIPPED.web, created_at: "2026-12-11T00:30:00Z" } }, "orbit-mobile": { task: "android-release", deployment: { id: 13, sha: SHIPPED.web, created_at: "2026-12-11T18:22:22Z", payload: { android_version_code: "263", app_version: "1.3.182", track: "open" } } } }
  const fixRoutes = (project, compare) => [
    ["pr list", () => json(compare === null ? [] : [{ number: 9, body: `Tracks ${TICKET_REPOSITORY}#${NEWEST_TICKET}`, mergedAt: "2026-12-08T10:00:00Z", mergeCommit: { oid: "c".repeat(40) } }])],
    [`task=${shipping[project].task}`, () => json([shipping[project].deployment])],
    [`deployments/${shipping[project].deployment.id}/statuses`, () => json([{ state: "success" }])],
    ["/compare/", () => compare],
  ]
  for (const [project, release] of [["orbit-api", `Orbit.Api@${SHIPPED.api}`], ["orbit-web", SHIPPED.web], ["orbit-mobile", "org.useorbit.app@1.3.182+263"]]) {
    same(`lib/github.mjs: the fix release of a ${project} issue is the Sentry release of the production deployment that carries the merge`, await sentryFixRelease(project, NEWEST_TICKET, seams(scripted(fixRoutes(project, "ahead\n")).run)), { merged: true, release })
  }
  same("lib/github.mjs: a production deployment that does not carry the merge gives no fix release", await sentryFixRelease("orbit-web", NEWEST_TICKET, seams(scripted(fixRoutes("orbit-web", "behind\n")).run)), { merged: true, release: null })
  const unmerged = scripted(fixRoutes("orbit-web", null))
  same("lib/github.mjs: a ticket with no merged pull request has no fix, apart from a merged fix that no deployment carries, and reads no deployment", [await sentryFixRelease("orbit-web", NEWEST_TICKET, seams(unmerged.run)), unmerged.calls.some((call) => call.text.includes("deployments"))], [{ merged: false, release: null }, false])
  same("lib/github.mjs: a Sentry project with no repository gives no fix release and reads nothing", [await sentryFixRelease("orbit-docs", NEWEST_TICKET, seams(noHold.run)), noHold.calls.length], [{ merged: false, release: null }, 0])
  const sent = []
  await sentryResolve(async (url, options) => { sent.push([url, options.method, options.headers.Authorization, JSON.parse(options.body)]); return { body: {}, link: null } }, "token", { id: "7881309699" }, "org.useorbit.app@1.3.182+263")
  same("lib/github.mjs: the Sentry resolve is a PUT of status resolved with the release in statusDetails.inRelease", sent, [["https://sentry.io/api/0/organizations/orbit-ai-habit-tracker/issues/7881309699/", "PUT", "Bearer token", { status: "resolved", statusDetails: { inRelease: "org.useorbit.app@1.3.182+263" } }]])
}

const writeCases = async (seams) => {
  const { threadId, response } = FIXTURE.resolveThread
  const resolveRun = scripted([["resolveReviewThread", () => json(response)]])
  await resolveThreads([threadId], seams(resolveRun.run))
  const mutation = resolveRun.calls[0].args.find((argument) => argument.startsWith("query="))
  same("lib/github.mjs: the thread mutation names each thread id from the caller", [mutation.includes(`resolveReviewThread(input: { threadId: "${threadId}" })`), resolveRun.calls.length], [true, 1])
  const two = scripted([["resolveReviewThread", () => json({ data: { t0: response.data.t0, t1: { thread: { id: "other", isResolved: true } } } })]])
  await resolveThreads([threadId, "other"], seams(two.run))
  T("lib/github.mjs: two threads are two aliases of one call", two.calls.length === 1 && two.calls[0].text.includes("t0: resolveReviewThread") && two.calls[0].text.includes("t1: resolveReviewThread"))
  T("lib/github.mjs: a thread that stays unresolved is refused", /left 1 thread/.test(await thrown(() => resolveThreads([threadId], seams(scripted([["resolveReviewThread", () => json({ data: { t0: { thread: { id: threadId, isResolved: false } } } })]]).run)))))
  const none = scripted([])
  await resolveThreads([], seams(none.run))
  same("lib/github.mjs: no thread makes no call", none.calls.length, 0)

  const head = "f".repeat(40)
  const mergeRun = scripted([["pr merge", () => ""]])
  await merge("ui", 8, head, seams(mergeRun.run))
  same("lib/github.mjs: the merge is one squash merge that matches the exact head", mergeRun.calls.map((call) => call.args), [["pr", "merge", "8", "--repo", UI, "--squash", "--match-head-commit", head]])
  T("lib/github.mjs: a merge never carries --admin", !mergeRun.calls[0].text.includes("--admin"))
  T("lib/github.mjs: a short head sha is refused before any call", /40-character/.test(await thrown(() => merge("ui", 8, "f".repeat(7), seams(scripted([]).run)))))
  const branchRun = scripted([["pr ", () => ""], ["run rerun", () => ""]])
  await updateBranch("api", 3, seams(branchRun.run))
  await retarget("landing", 4, "main", seams(branchRun.run))
  await rerunFailed("ui", 99, seams(branchRun.run))
  same("lib/github.mjs: update, retarget and rerun are one command each", branchRun.calls.map((call) => call.args), [
    ["pr", "update-branch", "3", "--repo", "thomasluizon/orbit-api"],
    ["pr", "edit", "4", "--repo", "thomasluizon/orbit-landing-page", "--base", "main"],
    ["run", "rerun", "99", "--failed", "--repo", UI],
  ])

  const commentRun = scripted([["issues/", () => ""]])
  await comment("tickets", 12, "<!-- orbit-drive:notice -->\nbody", seams(commentRun.run))
  await comment("ui", 8, "text", seams(commentRun.run))
  same("lib/github.mjs: a comment is one POST of a JSON body on stdin", commentRun.calls.map((call) => [call.args, call.input]), [
    [["api", `repos/${TICKET_REPOSITORY}/issues/12/comments`, "--method", "POST", "--input", "-"], json({ body: "<!-- orbit-drive:notice -->\nbody" })],
    [["api", `repos/${UI}/issues/8/comments`, "--method", "POST", "--input", "-"], json({ body: "text" })],
  ])
  T("lib/github.mjs: an empty comment is refused", /non-empty/.test(await thrown(() => comment("ui", 8, " ", seams(commentRun.run)))))

  const labelRoutes = [["label list", () => json(FIXTURE.ticketOperations.labels)], ["edit", () => ""]]
  const labelRun = scripted(labelRoutes)
  await editLabels("tickets", 12, { add: ["needs:owner"], remove: ["owner-work"] }, seams(labelRun.run))
  await editLabels("ui", 8, { add: ["needs:owner"] }, seams(labelRun.run))
  same("lib/github.mjs: a ticket and a pull request each get their own edit command", labelRun.calls.filter((call) => call.args[1] === "edit").map((call) => call.args), [
    ["issue", "edit", "12", "--repo", TICKET_REPOSITORY, "--add-label", "needs:owner", "--remove-label", "owner-work"],
    ["pr", "edit", "8", "--repo", UI, "--add-label", "needs:owner"],
  ])
  const unknownRun = scripted(labelRoutes)
  T("lib/github.mjs: an unknown label is refused before any edit", /Unknown label\(s\): nope/.test(await thrown(() => editLabels("tickets", 12, { add: ["nope"] }, seams(unknownRun.run)))) && unknownRun.calls.every((call) => call.args[1] !== "edit"))
  T("lib/github.mjs: an edit with nothing to change is refused", /at least one label/.test(await thrown(() => editLabels("tickets", 12, {}, seams(unknownRun.run)))))

  const parkedLabel = { name: "parked", color: "FBCA04", description: "A parked item." }
  const missingLabel = scripted([["label list", () => json(FIXTURE.ticketOperations.labels)], ["labels", () => ""]])
  same("lib/github.mjs: a label that is missing is created with one POST of a JSON body", [await ensureLabel("ui", parkedLabel, seams(missingLabel.run)), missingLabel.calls.at(-1).args, missingLabel.calls.at(-1).input], [true, ["api", `repos/${UI}/labels`, "--method", "POST", "--input", "-"], json(parkedLabel)])
  const knownLabel = scripted([["label list", () => json([...FIXTURE.ticketOperations.labels, { name: "parked" }])]])
  same("lib/github.mjs: a label that exists is not created again", [await ensureLabel("tickets", parkedLabel, seams(knownLabel.run)), knownLabel.calls.length], [false, 1])
  const closePullRun = scripted([["pulls/", () => ""], ["git/refs", () => ""]])
  await closePull("ui", 8, seams(closePullRun.run))
  await deleteBranch("ui", "chore/ticket-7-part-2", seams(closePullRun.run))
  same("lib/github.mjs: a close is one PATCH of the state and a branch delete is one DELETE of its ref", closePullRun.calls.map((call) => [call.args, call.input]), [
    [["api", `repos/${UI}/pulls/8`, "--method", "PATCH", "--input", "-"], json({ state: "closed" })],
    [["api", `repos/${UI}/git/refs/heads/chore/ticket-7-part-2`, "--method", "DELETE"], undefined],
  ])
  const reopenRun = scripted([["pulls/", () => ""]])
  await reopenPull("ui", 8, seams(reopenRun.run))
  same("lib/github.mjs: a reopen is one PATCH of the state to open", reopenRun.calls.map((call) => [call.args, call.input]), [[["api", `repos/${UI}/pulls/8`, "--method", "PATCH", "--input", "-"], json({ state: "open" })]])
  T("lib/github.mjs: an empty branch name is refused before any call", /non-empty/.test(await thrown(() => deleteBranch("ui", " ", seams(scripted([]).run)))))

  const statusRoutes = (items) => [["DriveProjectItems", () => json(items)], ["DriveStatus", () => json(FIXTURE.ticketStatus.update)]]
  const statusRun = scripted(statusRoutes(FIXTURE.ticketStatus.projectItems))
  await setStatus(4, "In Review", seams(statusRun.run))
  const update = statusRun.calls[1].args
  same("lib/github.mjs: the Status write sends the project, item, field and option ids that the configuration and the read name", update.filter((argument) => /^(project|item|field|option)=/.test(argument)), [
    `project=${TICKETS.projectId}`,
    `item=${FIXTURE.ticketStatus.projectItems.data.repository.issue.projectItems.nodes[0].id}`,
    `field=${TICKETS.statusFieldId}`,
    `option=${TICKETS.statusOptions["In Review"]}`,
  ])
  T("lib/github.mjs: the project read passes the ticket number as a number", statusRun.calls[0].args.includes("number=4") && statusRun.calls[0].args[statusRun.calls[0].args.indexOf("number=4") - 1] === "-F")
  T("lib/github.mjs: an unknown Status is refused", /Unknown ticket status/.test(await thrown(() => setStatus(4, "Nope", seams(statusRun.run)))))
  const offBoard = structuredClone(FIXTURE.ticketStatus.projectItems)
  offBoard.data.repository.issue.projectItems.nodes[0].project.id = "PVT_other"
  T("lib/github.mjs: a ticket that is not on the configured project is refused", /not on the configured project/.test(await thrown(() => setStatus(4, "Done", seams(scripted(statusRoutes(offBoard)).run)))))

  const closeRun = scripted([["issue close", () => ""], ...statusRoutes(FIXTURE.ticketStatus.projectItems)])
  await closeTicket(4, seams(closeRun.run))
  same("lib/github.mjs: a close is the completed close, then Status Done", [closeRun.calls[0].args, closeRun.calls.at(-1).args.includes(`option=${TICKETS.statusOptions.Done}`)], [["issue", "close", "4", "--repo", TICKET_REPOSITORY, "--reason", "completed"], true])

  const created = (extra = []) => scripted([
    ...extra,
    ["label list", () => json(FIXTURE.ticketOperations.labels)],
    ["issues/2186", () => FIXTURE.ticketOperations.blockerNumber],
    ["issue create", () => `https://github.com/${TICKET_REPOSITORY}/issues/77\n`],
    ["DriveProjectItems", () => json(FIXTURE.ticketStatus.projectItems)],
    ["DriveAddItem", () => json({ data: FIXTURE.ticketOperations.addItem.data })],
    ["DriveStatus", () => json(FIXTURE.ticketStatus.update)],
    ["--add-blocked-by", () => ""],
  ])
  const createRun = created()
  const ticket = await createTicket({ title: "A bug", body: "Body text", labels: ["Bug", "repo:ui", "Bug"], blockedBy: [`#${OPEN_BLOCKER}`, String(OPEN_BLOCKER)] }, seams(createRun.run))
  same("lib/github.mjs: a created ticket returns its number, url, title and Status", ticket, { number: 77, url: `https://github.com/${TICKET_REPOSITORY}/issues/77`, title: "A bug", milestone: null, status: "Todo", failed: [] })
  const createCall = createRun.calls.find((call) => call.args[1] === "create")
  same("lib/github.mjs: the create call sends the body on stdin and each label once", [createCall.args, createCall.input], [["issue", "create", "--repo", TICKET_REPOSITORY, "--title", "A bug", "--body-file", "-", "--label", "Bug", "--label", "repo:ui"], "Body text"])
  T("lib/github.mjs: the new ticket gets its card, then Status Todo, then one blocker edit", createRun.calls.findIndex((call) => call.text.includes("DriveAddItem")) < createRun.calls.findIndex((call) => call.text.includes("DriveStatus")) && createRun.calls.at(-1).args.join(" ") === `issue edit 77 --repo ${TICKET_REPOSITORY} --add-blocked-by ${OPEN_BLOCKER}`)
  T("lib/github.mjs: the card add and the Status write use the configured ids", createRun.calls.find((call) => call.text.includes("DriveAddItem")).args.includes(`project=${TICKETS.projectId}`) && createRun.calls.find((call) => call.text.includes("DriveStatus")).args.includes(`option=${TICKETS.statusOptions.Todo}`))
  const refused = [
    ["an unknown label", { labels: ["nope"] }, /Unknown ticket label/],
    ["a blocker that is not a number", { labels: ["Bug"], blockedBy: ["one"] }, /#N or N/],
    ["a milestone", { labels: ["Bug"], milestone: "M1" }, /milestones/],
    ["the Done Status", { labels: ["Bug"], status: "Done" }, /cannot start at/],
    ["no label", { labels: [] }, /non-empty array/],
    ["an empty title", { labels: ["Bug"], title: " " }, /Ticket title/],
  ]
  for (const [name, change, pattern] of refused) {
    const run = created()
    T(`lib/github.mjs: createTicket refuses ${name} before it creates anything`, pattern.test(await thrown(() => createTicket({ title: "A bug", body: "Body", ...change }, seams(run.run)))) && run.calls.every((call) => call.args[1] !== "create"))
  }
  T("lib/github.mjs: a create that prints no issue URL is refused", /printed no issue URL/.test(await thrown(() => createTicket({ title: "A bug", body: "Body", labels: ["Bug"] }, seams(created([["issue create", () => "oops"]]).run)))))
}

const dependabotCases = async (seams) => {
  same("lib/github.mjs: a grouped update names the type of each dependency", dependabotUpdateTypes(FIXTURE.dependabotCommits.group), ["patch", "minor"])
  same("lib/github.mjs: an update with no update-type compares the versions that its message prints", dependabotUpdateTypes(FIXTURE.dependabotCommits.patch), ["patch"])
  same("lib/github.mjs: a NuGet bump with no update-type reads as patch", dependabotUpdateTypes(FIXTURE.dependabotCommits.nuget), ["patch"])
  same("lib/github.mjs: a bump of the minor number reads as minor", dependabotUpdateTypes(FIXTURE.dependabotCommits.minor), ["minor"])
  const major = FIXTURE.dependabotCommits.minor.map((message) => message.replaceAll("7.4.12", "8.0.0"))
  same("lib/github.mjs: a bump of the first number reads as major", dependabotUpdateTypes(major), ["major"])
  same("lib/github.mjs: a commit with no updated-dependencies block adds no type", dependabotUpdateTypes(["fix: a change by a person\n\nTracks a ticket"]), [])
  same("lib/github.mjs: a version that its message never prints reads as unknown", dependabotUpdateTypes(FIXTURE.dependabotCommits.minor.map((message) => message.replaceAll("from 7.3.5 to 7.4.12", "from nothing"))), [null])
  const read = scripted([["pulls/134/commits", () => json(FIXTURE.dependabotCommits.minor)]])
  same("lib/github.mjs: the update types of a pull request come from its commit messages", await readDependabotUpdateTypes("landing", 134, seams(read.run)), ["minor"])
  same("lib/github.mjs: the commit read is one REST call for 100 commits", read.calls[0].args.slice(0, 2), ["api", "repos/thomasluizon/orbit-landing-page/pulls/134/commits?per_page=100"])
}

const ciCases = (open, approved) => {
  const pullfrogRed = { ...open.checks[0], name: "Pullfrog", status: "COMPLETED", conclusion: "FAILURE", startedAt: "2026-11-20T02:53:21Z", detailsUrl: "https://github.com/thomasluizon/orbit-ui-mobile/actions/runs/44663065457", checkSuite: { app: { databaseId: 1768019 } } }
  same("lib/github.mjs: a failed check of the Pullfrog app is no failed check, its review owns it", failedChecks({ ...open, checks: [...open.checks, pullfrogRed] }), [])
  const unitTests = { ...pullfrogRed, name: "Unit Tests", databaseId: 5, checkSuite: { app: { databaseId: 15368 } } }
  same("lib/github.mjs: a failed check names its run and its job beside a failed Pullfrog check", failedChecks({ ...open, checks: [...open.checks, pullfrogRed, unitTests] }).map((check) => [check.name, check.conclusion, check.runId, check.jobId]), [["Unit Tests", "FAILURE", "44663065457", 5]])
  same("lib/github.mjs: a pull request with green checks has no failed check", failedChecks(approved), [])
  const stepsOf = (jobName, change = (steps) => steps) => FIXTURE.failedJobs.response.jobs.find((job) => job.name === jobName).steps.map((step) => ({ ...step })).map((step, position, steps) => change(steps)[position])
  const barrierSteps = stepsOf("Guard Migrations").filter((step) => step.conclusion === "failure").map((step) => step.name)
  same("lib/github.mjs: the recorded barrier failure is one failed step", barrierSteps, ["Require deployment barriers for schema contractions"])
  same("lib/github.mjs: a failed barrier step of Guard Migrations goes to the owner", classifyCheckFailure({ name: "Guard Migrations", failedSteps: barrierSteps }), "needs-owner")
  const movedSteps = FIXTURE.movedBarrierJob.response.steps.filter((step) => step.conclusion === "failure").map((step) => step.name)
  same("lib/github.mjs: the barrier failure of Unit Tests is one failed step", movedSteps, barrierSteps)
  same("lib/github.mjs: a failed barrier step of Unit Tests goes to the owner", classifyCheckFailure({ name: FIXTURE.movedBarrierJob.response.name, failedSteps: movedSteps }), "needs-owner")
  same("lib/github.mjs: a failed Set up job step gets a rerun", classifyCheckFailure({ name: "Lint", failedSteps: ["Set up job"] }), "rerun")
  const checkoutTable = [
    ["the default name of a checkout step", ["Run actions/checkout@v7"], "rerun"],
    ["the default name of a checkout step pinned to a commit", ["Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1"], "rerun"],
    ["the checkout step that Guards names", ["Checkout", "Set up Node"], "rerun"],
    ["only the cleanup step of a checkout", ["Post Run actions/checkout@v7"], "ci-fix"],
    ["a repository step whose name starts with Checkout", ["Checkout flow tests"], "ci-fix"],
  ]
  for (const [label, failedSteps, verdict] of checkoutTable) same(`lib/github.mjs: ${label} gives ${verdict}`, classifyCheckFailure({ name: "Lint", failedSteps }), verdict)
  same("lib/github.mjs: any other failure is a fix order", classifyCheckFailure({ name: "Unit Tests", failedSteps: ["Run Domain Tests"] }), "ci-fix")
  same("lib/github.mjs: another step of Guard Migrations is a fix order", classifyCheckFailure({ name: "Guard Migrations", failedSteps: ["Fail on edits to applied migrations"] }), "ci-fix")
  same("lib/github.mjs: the barrier step under another check name is a fix order", classifyCheckFailure({ name: "Guards", failedSteps: barrierSteps }), "ci-fix")
  const workflowSteps = readFileSync(toolPath("../.github/workflows/test.yml"), "utf8").split(/^ {6}- /m)
  const gateSteps = workflowSteps.filter((step) => /\$\{\{ needs\.[\w-]+\.result \}\}/.test(step)).map((step) => /^name: (.+)$/m.exec(step)?.[1])
  T("lib/github.mjs: test.yml has steps that read the result of a needed job", gateSteps.length > 0)
  same("lib/github.mjs: each test.yml step that reads the result of a needed job is a gate step, which gets a rerun", gateSteps.filter((step) => classifyCheckFailure({ name: "Gate", failedSteps: [step] }) !== "rerun"), [])
}

const failureStepCases = async (seams) => {
  // The recorded response of the job endpoint, which answers for the job id of any attempt, so the read never depends on which attempt is the newest.
  const read = FIXTURE.jobRead
  const jobOf = (job) => scripted([[`actions/jobs/${job.id}`, () => json(job)]])
  const recorded = jobOf(read.response)
  same("lib/github.mjs: the failed steps of the recorded job come from the job endpoint", await readFailedSteps("ui", 47243023614, read.jobId, seams(recorded.run)), read.failedSteps)
  same("lib/github.mjs: the job read asks for the job by its id", recorded.calls[0].args, ["api", `repos/thomasluizon/orbit-ui-mobile/actions/jobs/${read.jobId}`])
  same("lib/github.mjs: a job of an older attempt keeps its failed steps, whatever run list the newest attempt has", await readFailedSteps("ui", 47243023614, read.jobId, seams(scripted([["run view", () => json({ jobs: [] })], [`actions/jobs/${read.jobId}`, () => json(read.response)]]).run)), read.failedSteps)
  const passing = structuredClone(read.response)
  for (const step of passing.steps) if (step.conclusion === "failure") step.conclusion = "success"
  same("lib/github.mjs: a job with no failed step has none", await readFailedSteps("ui", 47243023614, read.jobId, seams(jobOf(passing).run)), [])
  const setup = structuredClone(passing)
  setup.steps[0].conclusion = "failure"
  same("lib/github.mjs: a failed Set up job step is read by its recorded name", await readFailedSteps("ui", 47243023614, read.jobId, seams(jobOf(setup).run)), ["Set up job"])
  const claimsFailed = scripted([["run rerun", () => ""]])
  await rerunFailed("ui", 5, seams(claimsFailed.run))
  T("lib/github.mjs: a rerun reruns only the failed jobs", claimsFailed.calls[0].args.includes("--failed"))
}

const configUnit = async () => {
  configCases()
  await configRefusals()
}

const WORKER_FIXTURE = JSON.parse(readFileSync(new URL("../__fixtures__/drive-worker.json", import.meta.url), "utf8"))
const HOME = "/home/driver"
const TOKEN = "worker-token-value"

/** A clock that runs its timers in time order when a test advances it. */
const fakeClock = () => {
  let now = 0
  let nextId = 0
  const timers = new Map()
  const add = (callback, ms, repeat) => {
    timers.set(++nextId, { callback, at: now + ms, ms, repeat })
    return nextId
  }
  return {
    now: () => now,
    setTimeout: (callback, ms) => add(callback, ms, false),
    clearTimeout: (handle) => timers.delete(handle),
    setInterval: (callback, ms) => add(callback, ms, true),
    clearInterval: (handle) => timers.delete(handle),
    pending: () => timers.size,
    advance: async (ms) => {
      const target = now + ms
      for (let due = nextTimer(timers, target); due !== null; due = nextTimer(timers, target)) {
        const [key, timer] = due
        now = timer.at
        if (timer.repeat) timer.at += timer.ms
        else timers.delete(key)
        await timer.callback()
      }
      now = target
    },
  }
}

const nextTimer = (timers, target) => [...timers.entries()].filter(([, timer]) => timer.at <= target).sort((left, right) => left[1].at - right[1].at)[0] ?? null

/** A child process that records its stdin, and ends when the test says so. */
const fakeChild = (pid = 4242) => {
  const child = new EventEmitter()
  child.pid = pid
  child.stdinText = null
  child.stdin = { on: () => {}, end: (text) => { child.stdinText = text } }
  return child
}

const sortedKeys = (record) => Object.fromEntries(Object.entries(record).sort(([left], [right]) => left.localeCompare(right)))

const resultLine = (record) => JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "done", session_id: "fixture-session", ...record })

const workerLaunchHarness = (name, { logText = "", fingerprint = () => "same", logSize = () => 0, limits } = {}) => {
  const directory = join(root, "drive-worker", name)
  mkdirSync(directory, { recursive: true })
  const logFile = join(directory, "worker.log")
  const pidFile = join(directory, "worker.pid")
  writeFileSync(logFile, logText)
  const child = fakeChild()
  const clock = fakeClock()
  const spawned = []
  const signals = []
  const invocation = { command: { executable: "claude", args: ["-p"] }, environment: { GH_TOKEN: TOKEN } }
  const run = launch({
    invocation, worktree: directory, order: "the order", logFile, pidFile, clock, limits,
    spawnChild: (...call) => { spawned.push(call); return child },
    kill: (pid, signal) => signals.push([pid, signal]),
    fingerprint, logSize,
  })
  return { run, child, clock, spawned, signals, logFile, pidFile, invocation, directory, ends: (code = 0, signal = null) => child.emit("exit", code, signal) }
}

const skillAndEnvironmentCases = async () => {
  const skills = join(root, "drive-worker", "skills")
  const make = (path, withSkill = true) => {
    mkdirSync(join(skills, path), { recursive: true })
    if (withSkill) writeFileSync(join(skills, path, "SKILL.md"), "---\nname: x\n---\n")
  }
  make("brain")
  make("humanizer")
  make("synced/account-a/pdf")
  make("synced/account-b/pdf")
  make("synced/account-a/xlsx")
  make("empty-folder", false)
  mkdirSync(join(root, "drive-worker", "linked-target"), { recursive: true })
  writeFileSync(join(root, "drive-worker", "linked-target", "SKILL.md"), "x")
  symlinkSync(join(root, "drive-worker", "linked-target"), join(skills, "linked"))
  symlinkSync(join(root, "drive-worker", "missing-target"), join(skills, "broken"))
  writeFileSync(join(skills, "README.md"), "not a skill")
  same("lib/worker.mjs: skill names come from every folder with a SKILL.md, synced folders and links included, once each", listSkillNames(skills), ["brain", "humanizer", "linked", "pdf", "xlsx"])

  const parent = { PATH: "/usr/bin", HOME, CLAUDE_CONFIG_DIR: "/other", ANTHROPIC_API_KEY: "key", CLAUDE_CODE_OAUTH_TOKEN: "oauth", CLAUDE_CODE_TMPDIR: "/scratch/claude", GH_TOKEN: "owner-token" }
  const environment = workerEnvironmentFor(parent, TOKEN)
  same("lib/worker.mjs: the worker environment holds no account override and the worker token", sortedKeys(environment), sortedKeys({
    PATH: "/usr/bin", HOME, CLAUDE_CODE_TMPDIR: "/scratch/claude", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_BUNDLED_SKILLS: "1", BRAIN_SESSION_CAPTURE: "1", CLAUDE_CODE_PROMPT_CACHE_TTL: "1h", GH_TOKEN: TOKEN,
  }))
  T("lib/worker.mjs: the parent environment stays unchanged", parent.GH_TOKEN === "owner-token" && parent.ANTHROPIC_API_KEY === "key")
  T("lib/worker.mjs: a parent with no temporary directory gives the worker none", !("CLAUDE_CODE_TMPDIR" in workerEnvironmentFor({ PATH: "/usr/bin" }, TOKEN)))
  T("lib/worker.mjs: an empty token is refused", /needs a GitHub token/.test(await thrown(() => workerEnvironmentFor(parent, ""))))
  T("lib/worker.mjs: a missing token is refused", /needs a GitHub token/.test(await thrown(() => workerEnvironmentFor(parent, null))))

  const keychain = async (answer) => {
    const calls = []
    const token = await readWorkerToken({ owner: "orbit-habits", run: async (...call) => { calls.push(call); return answer } })
    return { token, calls }
  }
  const found = await keychain({ status: 0, stdout: `${TOKEN}\n` })
  same("lib/worker.mjs: the token is the Keychain item without its line end", found.token, TOKEN)
  same("lib/worker.mjs: the Keychain read asks for the item of the owner by name", [found.calls[0][0], found.calls[0][1]], ["security", ["find-generic-password", "-s", "orbit-worker-github-token-orbit-habits", "-w"]])
  same("lib/worker.mjs: a missing Keychain item gives null", (await keychain({ status: 44, stdout: "", stderr: "could not be found" })).token, null)
  same("lib/worker.mjs: an empty Keychain answer gives null", (await keychain({ status: 0, stdout: "\n" })).token, null)

  const ownerCalls = []
  const owner = async (answer, parentEnvironment = { PATH: "/usr/bin", GH_TOKEN: "worker-token", GITHUB_TOKEN: "x", GH_ENTERPRISE_TOKEN: "y", GITHUB_ENTERPRISE_TOKEN: "z" }) => readOwnerToken({ parentEnvironment, run: async (...call) => { ownerCalls.push(call); return answer } })
  same("lib/worker.mjs: the owner token is the gh keyring login without its line end", await owner({ status: 0, stdout: "gho_owner\n" }), "gho_owner")
  same("lib/worker.mjs: the owner read runs gh auth token for github.com", [ownerCalls[0][0], ownerCalls[0][1]], ["gh", ["auth", "token", "--hostname", "github.com"]])
  same("lib/worker.mjs: the owner read drops every token variable and keeps the rest", ownerCalls[0][2].env, { PATH: "/usr/bin" })
  same("lib/worker.mjs: no gh login gives null", await owner({ status: 1, stdout: "", stderr: "no oauth token found for github.com" }), null)
  same("lib/worker.mjs: an empty gh answer gives null", await owner({ status: 0, stdout: "\n" }), null)

  const home = join(root, "drive-worker", "home")
  mkdirSync(join(home, ".claude", "skills", "pdf"), { recursive: true })
  mkdirSync(join(home, ".claude", "skills", "humanizer"), { recursive: true })
  writeFileSync(join(home, ".claude", "skills", "pdf", "SKILL.md"), "x")
  writeFileSync(join(home, ".claude", "skills", "humanizer", "SKILL.md"), "x")
  const invocation = workerInvocation({ home, parentEnvironment: parent, token: TOKEN })
  const settings = JSON.parse(invocation.command.args.at(-1))
  same("lib/worker.mjs: the invocation excludes the hot file of the home folder and turns off the listed skills", [settings.claudeMdExcludes, settings.skillOverrides], [[join(home, "Developer", "brain", "hot.md")], { pdf: "off", ...Object.fromEntries(WORKER_SKILLS_OFF.map((name) => [name, "off"])) }])
  same("lib/worker.mjs: the invocation carries the worker environment", invocation.environment.GH_TOKEN, TOKEN)
  const questionsHome = join(root, "drive-worker", "questions-home")
  for (const name of ["pdf", "humanizer", "questions"]) {
    mkdirSync(join(questionsHome, ".claude", "skills", name), { recursive: true })
    writeFileSync(join(questionsHome, ".claude", "skills", name, "SKILL.md"), "x")
  }
  const questions = questionsInvocation({ home: questionsHome, parentEnvironment: parent, token: "owner-login-token" })
  const questionsSettings = JSON.parse(questions.command.args.at(-1))
  same("lib/worker.mjs: the questions run uses the coordinator model at the worker effort and no other argument changes", [questions.command.args.slice(0, 5), questions.command.args.slice(5, -1)], [["-p", "--model", "claude-opus-5-5", "--effort", "high"], invocation.command.args.slice(5, -1)])
  same("lib/worker.mjs: the questions run keeps the questions skill on and turns off the rest", questionsSettings.skillOverrides, { pdf: "off", ...Object.fromEntries(WORKER_SKILLS_OFF.filter((name) => name !== "questions").map((name) => [name, "off"])) })
  same("lib/worker.mjs: the questions run keeps the shared deny list and environment, with the owner token", [questionsSettings.permissions.deny, questions.environment], [[...WORKER_DENY], { ...invocation.environment, GH_TOKEN: "owner-login-token" }])
  T("lib/worker.mjs: the questions run writes ticket bodies, so it gets no GitHub hook and no code worker rule", !("hooks" in questionsSettings) && !questionsSettings.permissions.deny.includes("Bash(gh issue edit*)"))
  const reviewHome = join(root, "drive-worker", "review-home")
  for (const name of ["pdf", "humanizer", "ticket"]) {
    mkdirSync(join(reviewHome, ".claude", "skills", name), { recursive: true })
    writeFileSync(join(reviewHome, ".claude", "skills", name, "SKILL.md"), "x")
  }
  const review = harnessReviewInvocation({ home: reviewHome, parentEnvironment: parent, token: "owner-login-token" })
  const reviewSettings = JSON.parse(review.command.args.at(-1))
  same("lib/worker.mjs: the harness review uses claude-opus-5-5 at effort high and no other argument changes", [review.command.args.slice(0, 5), review.command.args.slice(5, -1)], [["-p", "--model", "claude-opus-5-5", "--effort", "high"], invocation.command.args.slice(5, -1)])
  same("lib/worker.mjs: the harness review keeps the ticket skill and the humanizer skill on and turns off the rest", reviewSettings.skillOverrides, { pdf: "off", ...Object.fromEntries(WORKER_SKILLS_OFF.filter((name) => name !== "ticket").map((name) => [name, "off"])) })
  same("lib/worker.mjs: the harness review keeps the shared deny list and environment, with the owner token", [reviewSettings.permissions.deny, review.environment], [[...WORKER_DENY], { ...invocation.environment, GH_TOKEN: "owner-login-token" }])
  T("lib/worker.mjs: the harness review writes tickets and labels, so it gets no GitHub hook", !("hooks" in reviewSettings))
  const finding = findingInvocation({ home: reviewHome, parentEnvironment: parent, token: "owner-login-token" })
  const findingArgs = finding.command.args
  const findingSettings = JSON.parse(findingArgs.at(-1))
  same("lib/worker.mjs: a coordinator run sets CLAUDE_CONFIG_DIR to the login of its row, and sets none for the default login", [questionsInvocation, harnessReviewInvocation, findingInvocation].map((make) => [make({ home: reviewHome, parentEnvironment: parent, token: "owner-login-token", configDirectory: "/home/x/.claude-row" }).environment.CLAUDE_CONFIG_DIR, make({ home: reviewHome, parentEnvironment: parent, token: "owner-login-token" }).environment.CLAUDE_CONFIG_DIR]), [["/home/x/.claude-row", undefined], ["/home/x/.claude-row", undefined], ["/home/x/.claude-row", undefined]])
  same("lib/worker.mjs: a finding run uses the worker model at effort high and allows Task, and no other denied tool changes", [findingArgs.slice(0, 5), findingArgs.slice(findingArgs.indexOf("--disallowed-tools") + 1, -2)], [["-p", "--model", "claude-sonnet-5-5", "--effort", "high"], WORKER_DENIED_TOOLS.filter((name) => name !== "Task")])
  same("lib/worker.mjs: a finding run keeps the ticket skill on, takes the owner token and gets no GitHub hook", [findingSettings.skillOverrides.ticket, finding.environment.GH_TOKEN, "hooks" in findingSettings], [undefined, "owner-login-token", false])
  const bestHome = join(root, "drive-worker", "best-home")
  for (const name of ["pdf", "g-best-implementation", "humanizer", "ticket"]) {
    mkdirSync(join(bestHome, ".claude", "skills", name), { recursive: true })
    writeFileSync(join(bestHome, ".claude", "skills", name, "SKILL.md"), "x")
  }
  const bestSettings = (invocationOf) => JSON.parse(invocationOf({ home: bestHome, parentEnvironment: parent, token: "owner-login-token" }).command.args.at(-1))
  same("lib/worker.mjs: a finding run and the harness review keep g-best-implementation on", [bestSettings(findingInvocation).skillOverrides["g-best-implementation"], bestSettings(harnessReviewInvocation).skillOverrides["g-best-implementation"]], [undefined, undefined])
  same("lib/worker.mjs: the questions run keeps g-best-implementation on and a code worker turns it off", [bestSettings(questionsInvocation).skillOverrides["g-best-implementation"], workerSettings({ hotPath: "/hot.md", skillNames: ["g-best-implementation"], codeWorker: false }).skillOverrides["g-best-implementation"]], [undefined, "off"])
  const ownSettings = JSON.parse(workerInvocation({ home, parentEnvironment: parent, token: TOKEN, own: { worktree: "/work/tree", branch: "chore/ticket-9" } }).command.args.at(-1))
  T("lib/worker.mjs: the invocation of a launch names its working tree and branch to the hook", ownSettings.hooks.PreToolUse[0].hooks[0].command.endsWith("--worktree '/work/tree' --branch 'chore/ticket-9' || exit 2"), ownSettings.hooks.PreToolUse[0].hooks[0].command)
  same("lib/worker.mjs: the worker, questions and worker account environments all carry BRAIN_SESSION_CAPTURE=1", [invocation.environment.BRAIN_SESSION_CAPTURE, questions.environment.BRAIN_SESSION_CAPTURE, workerInvocation({ home, parentEnvironment: parent, token: TOKEN, configDirectory: workerConfigDirectory(home) }).environment.BRAIN_SESSION_CAPTURE], ["1", "1", "1"])
  same("lib/worker.mjs: a parent that sets BRAIN_SESSION_CAPTURE to 0 does not turn the capture back on", workerInvocation({ home, parentEnvironment: { ...parent, BRAIN_SESSION_CAPTURE: "0" }, token: TOKEN }).environment.BRAIN_SESSION_CAPTURE, "1")
  T("lib/worker.mjs: the questions environment holds no worker token", !Object.values(questions.environment).includes(TOKEN))
  const workerDirectory = workerConfigDirectory(home)
  const onWorker = workerInvocation({ home, parentEnvironment: { ...parent, CLAUDE_CONFIG_DIR: "/somewhere/else" }, token: TOKEN, configDirectory: workerDirectory })
  same("lib/worker.mjs: the worker account sets CLAUDE_CONFIG_DIR to its directory and the main account sets none", [workerDirectory, onWorker.environment.CLAUDE_CONFIG_DIR, "CLAUDE_CONFIG_DIR" in invocation.environment], [join(home, ".claude-orbit-workers"), workerDirectory, false])
  const { CLAUDE_CONFIG_DIR: _directory, ...onWorkerRest } = onWorker.environment
  same("lib/worker.mjs: the worker account changes nothing else in the invocation", [onWorkerRest, onWorker.command], [invocation.environment, invocation.command])
  same("lib/worker.mjs: the account status call of the worker account has the config directory and no account override", [workerAccountEnvironment({ ...parent, CLAUDE_CODE_OAUTH_TOKEN: "x" }, workerDirectory).CLAUDE_CONFIG_DIR, "CLAUDE_CODE_OAUTH_TOKEN" in workerAccountEnvironment({ ...parent, CLAUDE_CODE_OAUTH_TOKEN: "x" }, workerDirectory)], [workerDirectory, false])
}

const eventCases = () => {
  const recorded = readEvent(`{"type":"system"}\nnot json\n${WORKER_FIXTURE.rateLimitEvent.line}\n`)
  same("lib/worker.mjs: the recorded event gives the session id, the utilization, the reset time and the status", recorded, { sessionId: "2b299b6a-be9f-4eec-b671-10dc5e21bca4", utilization: 0.4, resetsAt: 1794391200, status: "allowed" })
  const warning = readEvent(WORKER_FIXTURE.rateLimitEventWarning.line)
  same("lib/worker.mjs: a warning event reads the window of seven days, not the line's top level", [warning.utilization, warning.resetsAt, warning.status], [0.58, 1795676400, "allowed_warning"])
  const newest = readEvent([WORKER_FIXTURE.rateLimitEvent.line, WORKER_FIXTURE.rateLimitEventWarning.line].join("\n"))
  same("lib/worker.mjs: the newest event wins", newest.utilization, 0.58)
  same("lib/worker.mjs: a log with no event reads null for the reading", readEvent(WORKER_FIXTURE.signInStop.lines.join("\n")), { sessionId: JSON.parse(WORKER_FIXTURE.signInStop.lines[0]).session_id, utilization: null, resetsAt: null, status: null })
  const other = JSON.parse(WORKER_FIXTURE.rateLimitEvent.line)
  other.rate_limit_info.unifiedWindows = { five_hour: other.rate_limit_info.unifiedWindows.seven_day }
  same("lib/worker.mjs: an event with no seven_day window gives no reading", readEvent(JSON.stringify(other)).utilization, null)
  same("lib/worker.mjs: an empty log gives no session and no reading", readEvent(""), { sessionId: null, utilization: null, resetsAt: null, status: null })

  const logFile = join(root, "drive-worker", "big-event.log")
  const filler = `${JSON.stringify({ type: "user", session_id: "later", message: "x".repeat(900) })}\n`
  writeFileSync(logFile, [WORKER_FIXTURE.signInStop.lines[0], "\n", filler.repeat(1500), WORKER_FIXTURE.rateLimitEvent.line, "\n", filler.repeat(900), WORKER_FIXTURE.rateLimitEventWarning.line].join(""))
  const big = logEvent(logFile)
  T("lib/worker.mjs: a log of over two chunks gives the first session id and the newest event, even with no final line end", big.sessionId === JSON.parse(WORKER_FIXTURE.signInStop.lines[0]).session_id && big.utilization === 0.58, JSON.stringify(big))
  same("lib/worker.mjs: a log that cannot be read gives no reading", logEvent(join(root, "drive-worker", "no-such.log")).utilization, null)
}

const resultCases = () => {
  const { assistantLine, resultLine: limitLine } = WORKER_FIXTURE.limitStop
  const limit = finalResult([assistantLine, limitLine].join("\n"))
  same("lib/worker.mjs: a result with the weekly limit text is a usage limit", [limit.usageLimitReached, limit.authenticationFailed, limit.error, limit.needsDecision], [true, false, "You've hit your weekly limit · resets 4am (America/Sao_Paulo)", null])
  const transientText = "API Error: Server is temporarily limiting requests (not your usage limit) · this may be a temporary capacity issue."
  const transient = JSON.parse(limitLine)
  transient.result = transientText
  delete transient.api_error
  const transientVerdict = finalResult(JSON.stringify(transient))
  same("lib/worker.mjs: a transient 429 is not a usage limit and keeps its text", [transientVerdict.usageLimitReached, transientVerdict.error], [false, transientText])
  const success = resultLine({})
  same("lib/worker.mjs: a later success line clears an earlier limit", finalResult([limitLine, success].join("\n")), { ...NO_STOP })
  const signIn = finalResult(WORKER_FIXTURE.signInStop.lines.join("\n"))
  same("lib/worker.mjs: the recorded sign-in failure is authenticationFailed, not a limit", [signIn.authenticationFailed, signIn.usageLimitReached, signIn.error], [true, false, "Not logged in · Please run /login"])
  same("lib/worker.mjs: a limit text in a successful result is no limit", finalResult(resultLine({ result: "You've hit your weekly limit" })).usageLimitReached, false)
  same("lib/worker.mjs: a start that a hook refused is marked, so it counts as no run", finalResult(resultLine({ result: "UserPromptSubmit operation blocked by hook:\n[node token-meter.mjs]: this work does not start now." })).refusedStart?.until, null)
  same("lib/worker.mjs: a log with no result gives no stop", finalResult(`${assistantLine}\nnot json\n`), { ...NO_STOP })
  const decision = finalResult(WORKER_FIXTURE.needsDecision.resultLine)
  T("lib/worker.mjs: the last line of a result that says NEEDS_DECISION gives the question", decision.needsDecision?.startsWith("The API branch of #7") && decision.needsDecision.endsWith("the name of its kind."), JSON.stringify(decision))
  same("lib/worker.mjs: NEEDS_DECISION that is not the last line gives no question", finalResult(resultLine({ result: "NEEDS_DECISION: a question\nthen more text" })).needsDecision, null)
  same("lib/worker.mjs: NEEDS_DECISION with no question gives none", finalResult(resultLine({ result: "NEEDS_DECISION: " })).needsDecision, null)
  same("lib/worker.mjs: an error result gives no question", finalResult(resultLine({ is_error: true, result: "NEEDS_DECISION: a question" })).needsDecision, null)
  T("lib/worker.mjs: the usage limit rules read a prefix, a pattern, and nothing else", isUsageLimitMessage("You're out of extra usage") && isUsageLimitMessage("Opus requires usage credits. Switch.") && !isUsageLimitMessage("Opus is experiencing high load.") && !isUsageLimitMessage(undefined) && !isUsageLimitMessage(`prefix ${"You've hit your"}`))

  const logFile = join(root, "drive-worker", "long-result.log")
  const filler = `${JSON.stringify({ type: "user", message: "y".repeat(1000) })}\n`
  writeFileSync(logFile, [limitLine, "\n", filler.repeat(400), success].join(""))
  same("lib/worker.mjs: a log read from its tail sees the last result and ignores an earlier one", logFinalResult(logFile), { ...NO_STOP })
  writeFileSync(logFile, [limitLine, "\n", filler.repeat(400)].join(""))
  same("lib/worker.mjs: a limit line more than 256 KiB from the end is not read", logFinalResult(logFile), { ...NO_STOP })
  writeFileSync(logFile, [filler.repeat(400), limitLine].join(""))
  same("lib/worker.mjs: a limit line inside the last 256 KiB is read", logFinalResult(logFile).usageLimitReached, true)
  same("lib/worker.mjs: a log that cannot be read gives no stop", logFinalResult(join(root, "drive-worker", "no-such.log")), { ...NO_STOP })
}

const probeCases = async () => {
  const invocation = { command: { executable: "claude", args: ["-p", "--settings", "{}"] }, environment: { GH_TOKEN: TOKEN } }
  const calls = []
  const answer = (stdout) => async (...call) => { calls.push(call); return { status: 0, stdout, stderr: "" } }
  const reading = await probe({ invocation, cwd: "/tmp/probe", run: answer(`${WORKER_FIXTURE.signInStop.lines[0]}\n${WORKER_FIXTURE.rateLimitEventWarning.line}\n`) })
  same("lib/worker.mjs: the probe reads the event of its output", reading, { sessionId: JSON.parse(WORKER_FIXTURE.signInStop.lines[0]).session_id, utilization: 0.58, resetsAt: 1795676400, status: "allowed_warning" })
  const [file, args, options] = calls[0]
  same("lib/worker.mjs: the probe runs the worker command with one turn", [file, args], ["claude", ["-p", "--settings", "{}", "--max-turns", "1"]])
  same("lib/worker.mjs: the probe sends the prompt on stdin with the worker environment and a bound", [options.input, options.env, options.cwd, options.timeoutMs], ["reply ok", { GH_TOKEN: TOKEN }, "/tmp/probe", 120000])
  same("lib/worker.mjs: a probe with no event gives null", await probe({ invocation, run: answer(WORKER_FIXTURE.signInStop.lines.join("\n")) }), null)
  same("lib/worker.mjs: a probe with no output gives null", await probe({ invocation, run: async () => ({ status: 1, stdout: "", stderr: "" }) }), null)
}

const launchCases = async () => {
  T("lib/worker.mjs: the clocks are the ones the order names", WORKER_LIMITS.hardCeilingMs === 45 * 60000 && WORKER_LIMITS.noProgressMs === 10 * 60000 && WORKER_LIMITS.logCapBytes === 512 * 1024 * 1024)

  const normal = workerLaunchHarness("normal")
  same("lib/worker.mjs: the worker starts detached in the worktree with its stdin open and its log on stdout and stderr", [normal.spawned[0][0], normal.spawned[0][1], normal.spawned[0][2].cwd, normal.spawned[0][2].detached, normal.spawned[0][2].env, normal.spawned[0][2].stdio.slice(0, 1), normal.spawned[0][2].stdio[1] === normal.spawned[0][2].stdio[2]], ["claude", ["-p"], normal.directory, true, { GH_TOKEN: TOKEN }, ["pipe"], true])
  same("lib/worker.mjs: the order goes to the worker on stdin", normal.child.stdinText, "the order")
  T("lib/worker.mjs: the pid file names the worker while it runs", existsSync(normal.pidFile) && JSON.parse(readFileSync(normal.pidFile, "utf8")).pid === 4242)
  writeFileSync(normal.logFile, [WORKER_FIXTURE.rateLimitEventWarning.line, WORKER_FIXTURE.needsDecision.resultLine].join("\n"))
  normal.ends(0)
  const facts = await normal.run
  same("lib/worker.mjs: a worker that exits gives its exit, session, reading and verdict", [facts.exitCode, facts.killed, facts.sessionId, facts.utilization, facts.resetsAt, facts.result.usageLimitReached, typeof facts.result.needsDecision], [0, null, "6e8fb04c-31b7-4d70-af4e-05ffb45ee449", 0.58, 1795676400, false, "string"])
  T("lib/worker.mjs: the pid file is gone when the worker is", !existsSync(normal.pidFile))
  same("lib/worker.mjs: the worker's group gets a last kill when the worker exits", normal.signals.at(-1), [4242, "SIGKILL"])
  same("lib/worker.mjs: a worker that exits clears every timer", normal.clock.pending(), 0)

  let tick = 0
  const moving = workerLaunchHarness("ceiling-moving", { fingerprint: () => `step-${tick++}` })
  await moving.clock.advance(44 * 60000)
  same("lib/worker.mjs: a worker that moves is not killed before the hard ceiling", moving.signals, [])
  await moving.clock.advance(60000)
  same("lib/worker.mjs: the hard ceiling kills the process group with TERM", moving.signals, [[4242, "SIGTERM"]])
  await moving.clock.advance(10000)
  same("lib/worker.mjs: the group gets KILL after the grace time", moving.signals.at(-1), [4242, "SIGKILL"])
  moving.ends(null, "SIGKILL")
  const hard = await moving.run
  same("lib/worker.mjs: a ceiling kill names its clock", [hard.killed, hard.killReason, hard.exitCode, hard.signal], ["hard-ceiling", "passed its hard ceiling", null, "SIGKILL"])

  const gateWorktree = (directory) => {
    for (const path of ["apps/web/package.json", "tools/check-dashes.mjs"]) { mkdirSync(dirname(join(directory, path)), { recursive: true }); writeFileSync(join(directory, path), JSON.stringify({ scripts: { "type-check": "x", lint: "x" } })) }
    const git = (...args) => spawnSync("git", ["-c", "user.email=g@o.test", "-c", "user.name=G", "-c", "commit.gpgsign=false", ...args], { cwd: directory })
    for (const args of [["init", "-q", "--initial-branch=main"], ["add", "-A"], ["commit", "-q", "-m", "base"], ["update-ref", "refs/remotes/origin/main", "HEAD"]]) git(...args)
    writeFileSync(join(directory, "apps/web/a.ts"), "export {}\n")
    for (const args of [["add", "-A"], ["commit", "-q", "-m", "work"]]) git(...args)
    return join(directory, ".git")
  }
  // The real gate runs at once on its own clock. The test shows its start record to the worker for `ms`, then its end record.
  const gateFor = async ({ directory, clock }, gitDir, ms, ok = true) => {
    let now = clock.now()
    let during = null
    gate({ cwd: directory, run: "worker", clock: () => now, execute: () => {
      if (during === null) { during = readFileSync(recordFile(gitDir), "utf8"); now += ms }
      return { command: "c", ok, tail: "" }
    } })
    const after = readFileSync(recordFile(gitDir), "utf8")
    writeFileSync(recordFile(gitDir), during)
    await clock.advance(ms)
    writeFileSync(recordFile(gitDir), after)
  }
  // The log grows at each sample, so only the hard ceiling can end these runs.
  const gatedLaunch = (name) => { let bytes = 0; const scene = workerLaunchHarness(name, { logSize: () => (bytes += 10) }); return { ...scene, gitDir: gateWorktree(scene.directory) } }

  const gated = gatedLaunch("ceiling-gated")
  await gated.clock.advance(44 * 60000)
  await gateFor(gated, gated.gitDir, 10 * 60000)
  gated.ends(0)
  const gatedFacts = await gated.run
  const { run, green, startedAt, endedAt } = readGate(gated.gitDir)
  same("lib/worker.mjs: a 44-minute run whose Stop gate takes 10 minutes exits 0 with its gate record", [gatedFacts.exitCode, gatedFacts.killed, run, green, startedAt, endedAt], [0, null, "worker", true, new Date(44 * 60000).toISOString(), new Date(54 * 60000).toISOString()])

  const twice = gatedLaunch("ceiling-two-gates")
  await twice.clock.advance(20 * 60000)
  await gateFor(twice, twice.gitDir, 10 * 60000, false)
  await twice.clock.advance(24 * 60000)
  await gateFor(twice, twice.gitDir, 10 * 60000, false)
  same("lib/worker.mjs: the time of two gates of one run stays outside the ceiling", [twice.signals, readGate(twice.gitDir).blocks], [[], 2])
  await twice.clock.advance(60000)
  same("lib/worker.mjs: 45 minutes of work around two gates end the run", twice.signals, [[4242, "SIGTERM"]])
  twice.ends(null, "SIGTERM")
  await twice.run

  const startRecord = { head: "a", green: false, failures: [], blocks: 0, earlierMs: 0, startedAt: new Date(44 * 60000).toISOString(), endedAt: null, at: null }
  const hung = gatedLaunch("ceiling-hung-gate")
  await hung.clock.advance(44 * 60000)
  writeFileSync(recordFile(hung.gitDir), JSON.stringify({ ...startRecord, run: "worker" }))
  await hung.clock.advance(GATE_TIMEOUT_SECONDS * 1000)
  same("lib/worker.mjs: a live gate holds the ceiling up to its 1500 s limit", hung.signals, [])
  await hung.clock.advance(60000)
  same("lib/worker.mjs: a gate that passes 1500 s counts again, and the ceiling ends the run", hung.signals, [[4242, "SIGTERM"]])
  hung.ends(null, "SIGTERM")
  same("lib/worker.mjs: that run names the hard ceiling", (await hung.run).killed, "hard-ceiling")

  const stale = gatedLaunch("ceiling-stale-gate")
  writeFileSync(recordFile(stale.gitDir), JSON.stringify({ ...startRecord, run: "other-run" }))
  await stale.clock.advance(45 * 60000)
  same("lib/worker.mjs: the gate record of another run does not hold the ceiling", stale.signals, [[4242, "SIGTERM"]])
  stale.ends(null, "SIGTERM")
  await stale.run

  const long = join(root, "drive-worker", "gate-26m")
  const longGit = gateWorktree(long)
  let longClock = 0
  const limits = []
  const longOutput = gate({ cwd: long, run: "worker", clock: () => longClock, execute: (_top, _entry, limitMs) => {
    limits.push(limitMs)
    longClock += 13 * 60000
    return { command: "c", ok: true, tail: "" }
  } })
  same("lib/worker-gate-hook.mjs: a 26-minute gate is stopped by its own limit and writes a red record with its end", [limits.slice(0, 2), longOutput.reason.includes("not run: the gate spent the time limit of the Stop hook"), readGate(longGit).green, readGate(longGit).endedAt], [[600000, 600000], true, false, new Date(26 * 60000).toISOString()])

  const stalled = workerLaunchHarness("stalled")
  await stalled.clock.advance(9 * 60000)
  same("lib/worker.mjs: a silent worker is not killed before ten minutes", stalled.signals, [])
  await stalled.clock.advance(2 * 60000)
  same("lib/worker.mjs: ten minutes with no change in the files, HEAD or log kill the group", stalled.signals[0], [4242, "SIGTERM"])
  stalled.ends(null, "SIGTERM")
  same("lib/worker.mjs: a stall kill names its clock", (await stalled.run).killed, "no-progress")

  let size = 0
  const growing = workerLaunchHarness("growing", { logSize: () => (size += 10) })
  await growing.clock.advance(30 * 60000)
  same("lib/worker.mjs: a log that grows counts as progress", growing.signals, [])
  growing.ends(0)
  await growing.run

  let changes = 0
  const editing = workerLaunchHarness("editing", { fingerprint: () => `files-${Math.floor(changes++ / 10)}` })
  await editing.clock.advance(30 * 60000)
  same("lib/worker.mjs: a change in the files or HEAD counts as progress", editing.signals, [])
  editing.ends(0)
  await editing.run

  const flood = workerLaunchHarness("flood", { logSize: () => 512 * 1024 * 1024 + 1 })
  await flood.clock.advance(30000)
  same("lib/worker.mjs: a log past the cap kills the group", flood.signals[0], [4242, "SIGTERM"])
  flood.ends(null, "SIGTERM")
  same("lib/worker.mjs: a cap kill names its clock", (await flood.run).killed, "log-cap")

  const dir = join(root, "drive-worker", "refused")
  mkdirSync(dir, { recursive: true })
  const refused = await launch({ invocation: { command: { executable: "claude", args: [] }, environment: {} }, worktree: dir, order: "x", logFile: join(dir, "a.log"), pidFile: join(dir, "a.pid"), clock: fakeClock(), spawnChild: () => { throw new Error("spawn failed") } })
  same("lib/worker.mjs: a spawn that throws gives a spawn error and no exit", [refused.spawnError, refused.exitCode], ["spawn failed", null])
  const errored = workerLaunchHarness("errored")
  errored.child.emit("error", new Error("ENOENT"))
  same("lib/worker.mjs: an error event of the child gives a spawn error", [(await errored.run).spawnError], ["ENOENT"])
}

const occupantCases = () => {
  const stateDirectory = join(root, "occupant-state")
  const worktree = join(root, "occupant-worktrees", "chore-ticket-7")
  mkdirSync(stateDirectory, { recursive: true })
  mkdirSync(worktree, { recursive: true })
  const listing = (...rows) => ({ status: 0, stdout: `  PID COMMAND\n${rows.join("\n")}\n`, stderr: "" })
  const occupants = (rows, extra = {}) => worktreeOccupants(worktree, { stateDirectory, run: () => listing(...rows), alive: () => false, ownPid: 1, ...extra })
  same("lib/worker.mjs: a worktree with no process on its path has no occupant", occupants(["  10 /usr/bin/vim notes.txt"]), [])
  same("lib/worker.mjs: a process whose command names the worktree is an occupant", occupants([` 4242 claude --add-dir ${worktree}`, " 10 /usr/bin/vim notes.txt"]), [4242])
  same("lib/worker.mjs: a process that names a file under the worktree is an occupant", occupants([` 4243 node ${join(worktree, "a.mjs")}`]), [4243])
  same("lib/worker.mjs: a sibling path that starts with the same text is no occupant", occupants([` 4244 node ${worktree}-b/a.mjs`, ` 4245 node ${worktree}2`]), [])
  same("lib/worker.mjs: the driver's own process is never an occupant", occupants([` 77 node ${worktree}`], { ownPid: 77 }), [])
  writeFileSync(join(stateDirectory, "chore-ticket-7.pid"), `${JSON.stringify({ pid: 555, worktree })}\n`)
  writeFileSync(join(stateDirectory, "chore-ticket-8.pid"), `${JSON.stringify({ pid: 556, worktree: join(root, "other") })}\n`)
  writeFileSync(join(stateDirectory, "broken.pid"), "not json")
  same("lib/worker.mjs: a live pid file of the worktree is an occupant and a pid file of another worktree is not", occupants([], { alive: () => true }), [555])
  same("lib/worker.mjs: a dead pid file is no occupant", occupants([], { alive: () => false }), [])
  writeFileSync(join(stateDirectory, "chore-ticket-7.pid"), `${JSON.stringify({ pid: process.pid, worktree })}\n`)
  same("lib/worker.mjs: worktreeOccupants forwards run to its default alive check", worktreeOccupants(worktree, { stateDirectory, run: (_file, args) => (args[0] === "-p" ? { status: 0, stdout: "claude\n", stderr: "" } : listing()), ownPid: 1 }), [process.pid])
  const failed = (() => { try { worktreeOccupants(worktree, { stateDirectory, run: () => ({ status: 1, stdout: "", stderr: "denied" }), alive: () => false }); return "" } catch (error) { return error.message } })()
  same("lib/worker.mjs: a ps that fails is an error, so the launch waits", failed, "ps failed: denied")
  const processes = processCommands({ run: () => listing(` ${process.pid} claude`, ` 4242 node ${worktree}/a.mjs`) })
  same("lib/worker.mjs: a shared process read answers the command match and the pid file with no ps of its own", worktreeOccupants(worktree, { stateDirectory, processes, ownPid: 1, run: () => { throw new Error("a second ps") } }), [4242, process.pid].sort((left, right) => left - right))
}

/** The sweep over the real occupant check: `tableOf(read)` gives the process rows of each `ps` read. */
const sweepProcessCases = async () => {
  const head = "m".repeat(40)
  const paths = ["a", "b", "c"].map((name) => `/r/orbit-worktrees/ui/chore-${name}`)
  const listed = ["worktree /r/ui\nHEAD abc\nbranch refs/heads/main", ...paths.map((path) => `worktree ${path}\nHEAD abc\nbranch refs/heads/chore/${path.slice(-1)}`)].join("\n\n") + "\n"
  const sweep = async (merged, tableOf = () => []) => {
    const pullsOf = (args) => {
      const fields = [...args.join(" ").matchAll(/b\d+: pullRequests\(headRefName:/g)]
      return JSON.stringify({ data: { repository: Object.fromEntries(fields.map((_, index) => [`b${index}`, { nodes: merged ? [{ number: 1, state: "MERGED", headRefOid: head }] : [] }])) } })
    }
    const scene = scenario({ driver: {}, routes: [["pullRequests(headRefName", pullsOf]] })
    const commands = []
    const run = (file, args) => {
      commands.push([file, ...args].join(" "))
      return { status: 0, stderr: "", stdout: ["  PID COMMAND", ...tableOf(commands.length)].join("\n") }
    }
    scene.env.worker.processCommands = () => processCommands({ run })
    scene.env.worker.worktreeOccupants = (path, options) => worktreeOccupants(path, { ...options, run })
    const { git } = scene.env
    scene.env.git = async (cwd, args) => {
      if (args[0] === "worktree" && args[1] === "list") return { status: 0, stderr: "", stdout: cwd === "/r/ui" ? listed : "" }
      const result = await git(cwd, args)
      return args.join(" ") === "rev-parse HEAD" ? { ...result, stdout: head } : result
    }
    await scene.run()
    return { commands, removed: scene.calls.filter((entry) => entry[0] === "trash").map((entry) => entry[1]), messages: scene.messages }
  }
  const kept = await sweep(false)
  same("drive: a sweep of 3 worktrees that removes nothing runs ps once", [kept.commands, kept.removed], [["ps -axo pid,command"], []])
  // The holder starts after the shared read: only a later read of the table names it.
  const held = await sweep(true, (read) => (read === 1 ? [] : [` 4242 node ${paths[0]}/a.mjs`]))
  same("drive: a process that starts after the shared read still keeps its worktree from the removal", [held.removed, held.messages.some((line) => line.includes(`${paths[0]}: removal refused: a process holds it: pid 4242`))], [paths.slice(1), true])
  same("drive: the sweep reads the process table once for its checks and once for each removal", held.commands.length, 1 + paths.length)
}

const directoryCases = () => {
  const worktree = join(root, "directory-worktrees", "chore-ticket-9")
  // The shape is the real output of `lsof -d cwd -Fpn`: a p line, an fcwd line and an n line for each process.
  const output = `p178\nfcwd\nn/\np5151\nfcwd\nn${worktree}/apps/web\np5152\nfcwd\nn${worktree}\np5153\nfcwd\nn${worktree}-b\np77\nfcwd\nn${worktree}\n`
  const read = (extra = {}) => processDirectories({ run: () => ({ status: 0, stdout: output, stderr: "" }), ...extra })
  same("lib/worker.mjs: lsof output gives one pid and one path for each process", read().slice(0, 3), [{ pid: 178, path: "/" }, { pid: 5151, path: `${worktree}/apps/web` }, { pid: 5152, path: worktree }])
  same("lib/worker.mjs: a process whose cwd is the worktree or a path under it holds it", directoryHolders(read(), worktree, { ownPid: 1 }), [77, 5151, 5152])
  same("lib/worker.mjs: a sibling path with the same prefix and the driver's own process hold nothing", directoryHolders(read(), worktree, { ownPid: 77 }), [5151, 5152])
  same("lib/worker.mjs: an lsof that exits 1 with output is read", read({ run: () => ({ status: 1, stdout: output, stderr: "can't stat" }) }).length, 5)
  const failed = (() => { try { processDirectories({ run: () => ({ status: 1, stdout: "", stderr: "denied" }) }); return "" } catch (error) { return error.message } })()
  same("lib/worker.mjs: an lsof that gives nothing is an error, so the worktree stays", failed, "lsof failed: denied")
  const real = processDirectories()
  T("lib/worker.mjs: the real lsof lists the cwd of this process", real.some(({ pid, path }) => pid === process.pid && path === realpathSync(process.cwd())), JSON.stringify(real.filter(({ pid }) => pid === process.pid)))
}

const resumeCases = () => {
  const invocation = { command: { executable: "claude", args: ["-p", "--model", "m"] }, environment: { A: "1" } }
  same("lib/worker.mjs: a resume adds --resume and the session id to the worker arguments and changes nothing else", resumeInvocation(invocation, "sess-9"), { command: { executable: "claude", args: ["-p", "--model", "m", "--resume", "sess-9"] }, environment: { A: "1" } })
  same("lib/worker.mjs: a resume leaves the invocation that it reads unchanged", invocation.command.args, ["-p", "--model", "m"])
  mkdirSync(join(root, "resume-home", ".claude", "skills"), { recursive: true })
  const real = workerInvocation({ home: join(root, "resume-home"), parentEnvironment: {}, token: "t" })
  const resumed = resumeInvocation(real, "sess-9")
  same("lib/worker.mjs: a resumed worker keeps the worker model, effort and settings", [resumed.command.args.slice(0, -2), resumed.command.args.slice(-2), resumed.environment], [real.command.args, ["--resume", "sess-9"], real.environment])
  T("lib/worker.mjs: the resume token limit is 200000", RESUME_TOKEN_LIMIT === 200000)

  const usage = (input, write, read, extra = {}) => JSON.stringify({ type: "assistant", message: { usage: { input_tokens: input, cache_creation_input_tokens: write, cache_read_input_tokens: read, ...extra } } })
  const logOf = (name, lines) => { const path = join(root, name); writeFileSync(path, lines.join("\n")); return path }
  const result = JSON.stringify({ type: "result", usage: { input_tokens: 9, cache_creation_input_tokens: 9, cache_read_input_tokens: 9999999 } })
  same("lib/worker.mjs: the context is the usage of the last assistant record and not the usage of the result", logContextTokens(logOf("context-a.log", [usage(2, 300, 1000), usage(3, 400, 5000), result, ""])), 5403)
  same("lib/worker.mjs: a usage with only some counts sums those counts", logContextTokens(logOf("context-b.log", [usage(10, undefined, 20)])), 30)
  same("lib/worker.mjs: a log with no assistant usage gives null", [logContextTokens(logOf("context-c.log", [result])), logContextTokens(logOf("context-d.log", [JSON.stringify({ type: "assistant", message: {} })])), logContextTokens(join(root, "context-missing.log"))], [null, null, null])
  same("lib/worker.mjs: an assistant record with a count that is no number gives null", logContextTokens(logOf("context-e.log", [usage("x", 1, 2)])), null)
  const big = JSON.stringify({ type: "user", message: { content: "x".repeat(1024 * 1024 + 50) } })
  same("lib/worker.mjs: the last assistant record is found across read chunks, with no final line end", logContextTokens(logOf("context-f.log", [usage(1, 1, 1), big, usage(5, 6, 7)])), 18)

  const worktree = join(root, "resume-worktree")
  mkdirSync(worktree, { recursive: true })
  const real1 = realpathSync(worktree)
  const file = sessionFile({ configDirectory: "/c", worktree, sessionId: "sess-1" })
  same("lib/worker.mjs: the transcript is under the config directory, in the real working path with each other character as a dash", file, `/c/projects/${real1.replace(/[^A-Za-z0-9]/g, "-")}/sess-1.jsonl`)
  same("lib/worker.mjs: a path over 200 characters has no known transcript", sessionFile({ configDirectory: "/c", worktree: `/${"a".repeat(201)}`, sessionId: "s" }), null)
  const config = join(root, "resume-config")
  const transcript = sessionFile({ configDirectory: config, worktree, sessionId: "sess-1" })
  const before = sessionExists({ configDirectory: config, worktree, sessionId: "sess-1" })
  mkdirSync(dirname(transcript), { recursive: true })
  writeFileSync(transcript, "{}\n")
  same("lib/worker.mjs: a session exists when its transcript is on disk", [before, sessionExists({ configDirectory: config, worktree, sessionId: "sess-1" }), sessionExists({ configDirectory: config, worktree, sessionId: "sess-2" })], [false, true, false])
}

const workerUnit = async () => {
  resumeCases()
  occupantCases()
  await sweepProcessCases()
  directoryCases()
  await skillAndEnvironmentCases()
  eventCases()
  resultCases()
  await probeCases()
  await launchCases()
}

const RETIRED_NAMES = ["ast", "ra"].join("")
const BANNED_TEXT = new RegExp(`(^|[^&\\w])#[0-9]{2,5}(?![0-9A-Fa-f])|ORB-[0-9]|\\b(${RETIRED_NAMES}|re${"design"}|re${"brand"})\\b`, "im")

const PLACE = { repoKey: "ui", repoPath: "/work/orbit-ui-mobile", worktree: "/work/orbit-worktrees/ui/chore-ticket-9-part-2", branch: "chore/ticket-9-part-2", base: "main" }
const TICKET = { number: 9, title: "A ticket title", body: "The ticket body, in the owner's words.\n\nSecond paragraph.", repository: TICKET_REPOSITORY }
const ownerComment = (body, kind = null) => ({ id: `c-${body.length}`, author: "owner", createdAt: "2026-11-20T10:00:00Z", body, kind })
const PART_COMMENTS = [
  ownerComment("Part 1 of 3: the first behaviour\n\nSECRET-BODY-OF-PART-1 with details."),
  ownerComment("## Part 2 of 3: the second behaviour\n\nBODY-OF-PART-2 holds the paths.\nPaths: a/, b"),
  ownerComment("Part 3 of 3: the third behaviour\n\nSECRET-BODY-OF-PART-3."),
  ownerComment("An owner note that is no part.\n\nNOTE-WITHOUT-PART."),
  ...["launch", "record", "request", "needs-owner", "notice", "close"].map((kind) => ownerComment(`<!-- orbit-drive:${kind} -->\nDRIVER-${kind.toUpperCase()}`, kind)),
]
const FINDINGS = [ownerComment("<!-- orbit-drive:findings -->\nFindings, part 1\n\nsrc/a.ts:4 | class | fix", "findings")]
const REVIEW = {
  blocking: [
    { path: "src/a.ts", line: 10, body: "BLOCKING: correctness bug. Instances: `src/a.ts:10`, `src/b.ts:22`." },
    { path: "src/c.ts", line: 3, body: "BLOCKING: broken contract.\nInstances: `src/c.ts:3`." },
    { path: "src/d.ts", line: 8, body: "BLOCKING: missed requirement. Instances: `src/d.ts:8`." },
  ],
}
const PULL = { number: 50, headSha: "d77a67c4c0ae619b41e7ffb03316f142aad46606" }
const FAILURE = { checks: [{ name: "Unit Tests", failedSteps: ["Run Domain Tests"], logLines: Array.from({ length: 80 }, (_, index) => `log line ${index}`) }, { name: "Lint", failedSteps: [], logLines: [] }], conflicts: ["a.ts", "b.ts"] }
const order = (kind, extra = {}) => renderOrder({ kind, ticket: TICKET, comments: PART_COMMENTS, place: PLACE, ...extra })

const orderCases = async () => {
  same("lib/order.mjs: the order kinds are the nine of the spec", ORDER_KINDS, ["build", "build part", "fix", "ci-fix", "body-fix", "merge-forward", "apply-comment", "find", "replan"])
  same("lib/order.mjs: a part comment is read with or without its heading marks", [PART_COMMENTS[0], PART_COMMENTS[1], PART_COMMENTS[3]].map(partOf), [{ number: 1, total: 3 }, { number: 2, total: 3 }, null])
  same("lib/order.mjs: a line that only starts like a part is no part", ["Parts of speech", "Part 1 of", "Part 5 is complete", "See Part 1 of 3"].map((body) => partOf({ body })), [null, null, null, null])
  same("lib/order.mjs: two digits and a colon after the total still read as a part", partOf({ body: "Part 12 of 14: a" }), { number: 12, total: 14 })

  for (const kind of ORDER_KINDS) {
    const brief = renderBrief({ kind, place: PLACE, ticket: TICKET })
    const longPlace = { ...PLACE, repoPath: `/${"long-directory-name/".repeat(12)}orbit`, worktree: `/${"worktree-directory/".repeat(12)}branch`, branch: `chore/${"x".repeat(80)}` }
    const longest = Buffer.byteLength(renderBrief({ kind, place: longPlace, ticket: TICKET }))
    T(`lib/order.mjs: the ${kind} brief is at most 6,000 bytes (${Buffer.byteLength(brief)} with a short place, ${longest} with a long one)`, Buffer.byteLength(brief) <= 6000 && longest <= 6000)
    T(`lib/order.mjs: the ${kind} brief matches no name of a ticket, a feature or a project`, !BANNED_TEXT.test(brief), (BANNED_TEXT.exec(brief) ?? [])[0])
    T(`lib/order.mjs: the ${kind} brief names the place and no draft`, brief.includes(PLACE.worktree) && brief.includes(PLACE.branch) && !brief.includes("--draft ") && (!kind.startsWith("build") || brief.includes("non-draft")))
  }

  const noted = order("fix", { pull: PULL, review: { blocking: [{ path: null, line: null, body: "BLOCKING: body finding" }] } })
  T("lib/order.mjs: a fix order names a body finding by the review body and holds no owner comment section", noted.includes("- the review body\n\n  BLOCKING: body finding") && !noted.includes("## Owner comment") && !noted.includes("## Earlier launches"))

  const launch = (index, extra = {}) => ({ kind: "fix", model: "claude-sonnet-5-5", at: `2026-11-19T0${index}:00:00.000Z`, exitCode: index, killReason: null, headBefore: "a".repeat(40), headAfter: "b".repeat(40), blocking: [{ path: "a.mjs", line: index, body: `BLOCKING: finding ${index}` }], checks: [], result: `RESULT-${index}`, ...extra })
  const earlier = order("fix", { pull: PULL, review: { blocking: [{ path: "a.mjs", line: 1, body: "BLOCKING: x" }] }, history: [launch(2, { model: "claude-opus-5-5", killReason: "made no progress" }), launch(1, { checks: FAILURE.checks })] })
  const section = earlier.slice(earlier.indexOf("## Earlier launches"), earlier.indexOf("## Brief"))
  T("lib/order.mjs: an order with a history holds the section Earlier launches before the brief, newest first, with the closing line", earlier.indexOf("## This order") < earlier.indexOf("## Earlier launches") && earlier.indexOf("## Earlier launches") < earlier.indexOf("## Brief") && section.indexOf("claude-opus-5-5") < section.indexOf("claude-sonnet-5-5") && section.trimEnd().endsWith("The launches above failed. Find why before you change code."))
  T("lib/order.mjs: each earlier launch names its model, exit, kill reason, heads, findings, failing checks and result", ["fix on claude-opus-5-5, started 2026-11-19T02:00:00.000Z", "Exit: 2, killed: made no progress.", `Head: ${"a".repeat(40)} to ${"b".repeat(40)}.`, "- a.mjs:2: BLOCKING: finding 2", "#### Unit Tests (failed steps: Run Domain Tests)", "log line 79", "RESULT-1"].every((text) => section.includes(text)) && !section.includes("log line 19\n"))
  const bulky = Array.from({ length: 9 }, (_, index) => launch(index + 1, { blocking: [{ path: "a.mjs", line: index, body: `BLOCKING: ${"x".repeat(3000)} OLD${index + 1}` }] }))
  const capped = order("fix", { pull: PULL, review: { blocking: [{ path: "a.mjs", line: 1, body: "BLOCKING: x" }] }, history: [...bulky].reverse() })
  const cappedSection = capped.slice(capped.indexOf("## Earlier launches"), capped.indexOf("## Brief"))
  T("lib/order.mjs: the earlier launches stay under 16,000 bytes and the oldest launch drops first", Buffer.byteLength(cappedSection) <= 16000 + 200 && cappedSection.includes("OLD9") && !cappedSection.includes("OLD1 ") && !cappedSection.includes("OLD1\n"), `${Buffer.byteLength(cappedSection)} bytes`)
  T("lib/order.mjs: the tail of a worker result is cut to 2,000 bytes", order("fix", { pull: PULL, review: { blocking: [{ path: "a.mjs", line: 1, body: "BLOCKING: x" }] }, history: [launch(1, { result: `CUT-AWAY${"y".repeat(2500)}END-OF-RESULT` })] }).includes("END-OF-RESULT") && !order("fix", { pull: PULL, review: { blocking: [{ path: "a.mjs", line: 1, body: "BLOCKING: x" }] }, history: [launch(1, { result: `CUT-AWAY${"y".repeat(2500)}END-OF-RESULT` })] }).includes("CUT-AWAY"))
  const longChecks = ["Unit Tests", "Web Tests"].map((name, index) => ({ name, failedSteps: ["Run tests"], logLines: Array.from({ length: 120 }, (_, line) => `${name} LOG LINE ${line} ${"z".repeat(110)}`) }))
  const oneLong = order("ci-fix", { pull: PULL, failure: FAILURE, history: [launch(1, { checks: longChecks, result: `CUT-AWAY${"y".repeat(2500)}RESULT-TAIL-KEPT` })] })
  const longSection = oneLong.slice(oneLong.indexOf("## Earlier launches"), oneLong.indexOf("## Brief"))
  const fenceLines = longSection.split("\n").filter((line) => /^`{3,}$/.test(line))
  T("lib/order.mjs: one earlier launch that is over 16,000 bytes drops its oldest check-log lines and keeps the result tail and every fence", Buffer.byteLength(longSection.slice(0, longSection.indexOf("\n\nThe launches above failed."))) <= 16000 + 40 && longSection.includes("RESULT-TAIL-KEPT") && !longSection.includes("CUT-AWAY") && fenceLines.length > 0 && fenceLines.length % 2 === 0 && longSection.indexOf("The launches above failed. Find why before you change code.") >= 0 && oneLong.indexOf("The launches above failed. Find why before you change code.") < oneLong.indexOf("## Brief") && longSection.includes("LOG LINE 119"), `${Buffer.byteLength(longSection)} bytes, ${fenceLines.length} fence lines`)

  const resumed = renderResumeOrder({ kind: "fix", pull: PULL, review: { blocking: [{ path: "a.mjs", line: 4, body: "BLOCKING: x" }] } })
  T("lib/order.mjs: a resumed fix order holds the findings, the findings rule and the one delivery change, and no ticket, part or brief", resumed.startsWith("## This order (fix, resumed)") && resumed.includes("- a.mjs:4") && resumed.includes("Fix only the findings below") && !resumed.includes("whole tree") && resumed.includes("Your first order and its brief still hold. One delivery rule changes: commit the fix on the branch of the open pull request, push nothing and open no pull request.") && !resumed.includes("except for the delivery") && !resumed.includes("## Brief") && !resumed.includes("The ticket body") && !resumed.includes("## Parts"))
  T("lib/order.mjs: a resumed ci-fix and a resumed merge-forward order hold their own work", renderResumeOrder({ kind: "ci-fix", pull: PULL, failure: { checks: [{ name: "Unit Tests", logLines: ["boom"] }] } }).includes("### Unit Tests") && renderResumeOrder({ kind: "merge-forward", pull: PULL }).includes("conflicts with `origin/main`"))
  T("lib/order.mjs: a resumed merge-forward order holds no owner section", !renderResumeOrder({ kind: "merge-forward", pull: PULL }).includes("## Owner comment"))
  for (const [label, call, message] of [
    ["a build order", () => renderResumeOrder({ kind: "build" }), /does not resume a session/],
    ["a fix order with no blocking class", () => renderResumeOrder({ kind: "fix", pull: PULL, review: { blocking: [] } }), /needs its pull request/],
  ]) T(`lib/order.mjs: a resumed order refuses ${label}`, message.test(String(((() => { try { call() } catch (error) { return error.message } return "" })()))))

  const build = order("build", { comments: [] })
  T("lib/order.mjs: a build order holds the title, the ticket body and the brief, and no part section", build.startsWith("# A ticket title\n\nThe ticket body") && build.includes("Second paragraph.") && build.includes("## Brief") && !build.includes("## Parts"))
  T("lib/order.mjs: a build order tells the worker to rebase before its first commit", /Rebase on `origin\/main` before the first commit/.test(build))
  const stackedPlace = { ...PLACE, base: "chore/ticket-5" }
  const stackedBuild = renderOrder({ kind: "build", ticket: TICKET, comments: [], place: stackedPlace })
  const stackedPart = renderOrder({ kind: "build part", ticket: TICKET, comments: PART_COMMENTS, place: stackedPlace, partNumber: 2, partTotal: 3 })
  const stackedForward = renderOrder({ kind: "merge-forward", ticket: TICKET, comments: [], place: stackedPlace, pull: PULL })
  T("lib/order.mjs: a build, a build part and a merge-forward order of a stacked pull request name origin/<base> and never origin/main as the branch to rebase or merge", /Rebase on `origin\/chore\/ticket-5` before the first commit/.test(stackedBuild) && /Rebase on `origin\/chore\/ticket-5` before the first commit/.test(stackedPart) && /conflicts with `origin\/chore\/ticket-5`/.test(stackedForward) && /Merge `origin\/chore\/ticket-5` into the branch/.test(stackedForward) && ![stackedBuild, stackedPart].some((text) => text.includes("Rebase on `origin/main`")) && !stackedForward.includes("Merge `origin/main`"), stackedForward)
  T("lib/order.mjs: a resumed merge-forward order of a stacked pull request names origin/<base>", /conflicts with `origin\/chore\/ticket-5`/.test(renderResumeOrder({ kind: "merge-forward", pull: PULL, base: "chore/ticket-5" })))
  const delivery = build.slice(build.indexOf("**Delivery.**"))
  T("lib/order.mjs: the delivery rules name the Tracks line, the three sections, the Remaining line and the attribution ban", delivery.includes(`Tracks ${TICKET_REPOSITORY}#9`) && !delivery.includes("never `Closes`") && ["## Assumptions", "## Manual steps", "## Test evidence", "`Remaining:`", "`Co-Authored-By`", "`Generated with`", "git rm", "rmSync", "Stage named paths only", "Never merge the pull request and never force-push"].every((text) => delivery.includes(text)))
  T("lib/order.mjs: the Remaining rule gives owner: only to a step that needs the owner's hands and names the list in the questions skill", ["only for a step that needs the owner's hands", ".claude/skills/questions/SKILL.md", "Write a technical step that stays open as a plain item"].every((part) => delivery.includes(part)))
  T("lib/order.mjs: an opening order names the parity:exempt label, the ## Parity line and every term that the PR Metadata gate accepts", ["build", "build part"].every((kind) => {
    const opening = order(kind, { partNumber: 2 })
    return opening.includes("`parity:exempt`") && opening.includes("`## Parity`") && parityExemptTerms.every((term) => opening.includes(term))
  }))
  T("lib/order.mjs: the brief tells the worker to decide with the recommended option and to end with NEEDS_DECISION only for the four owner matters", /Decide every choice with the recommended option/.test(build) && /NEEDS_DECISION: <question>.*money.*model or effort.*standing owner order.*irreversible/.test(build))
  T("lib/order.mjs: the brief bans a browser, a dev server and the production CLI, and names the two barrier files", /Open no browser\. Start no dev server\. Run no production CLI/.test(build) && build.includes(".github/migration-contracts.json") && build.includes(".github/migration-locks.json"))
  T("lib/order.mjs: the brief names the copy rule", build.includes("`/humanizer`") && build.includes("`/second-opinion`") && !build.includes("`BRAND.md`"))

  const part = order("build part", { partNumber: 2, findings: [] })
  T("lib/order.mjs: a part order holds the full comment of its part under a title, with the heading marks cut", part.includes("### Part 2 of 3: the second behaviour (this order)") && part.includes("BODY-OF-PART-2 holds the paths.") && part.includes("Paths: a/, b"))
  T("lib/order.mjs: a part order holds only the first line of each other part", part.includes("- Part 1 of 3: the first behaviour") && part.includes("- Part 3 of 3: the third behaviour") && !part.includes("SECRET-BODY-OF-PART-1") && !part.includes("SECRET-BODY-OF-PART-3"))
  T("lib/order.mjs: an order holds none of the comments of the driver, and holds an owner note that is no part under Other comments on the ticket", ["launch", "record", "request", "needs-owner", "notice", "close"].every((kind) => !part.includes(`DRIVER-${kind.toUpperCase()}`)) && part.includes("## Other comments on the ticket\n\nAn owner note that is no part.\n\nNOTE-WITHOUT-PART.") && !part.includes("orbit-drive:"))
  T("lib/order.mjs: a part order names its part and the part-only rule", part.includes("## This order (build part)") && part.includes("Build Part 2 of this ticket and no other part"))
  const apply = order("build part", { partNumber: 2, findings: FINDINGS })
  T("lib/order.mjs: an apply part holds the findings it applies, in full and without the marker", apply.includes("## Findings to apply") && apply.includes("src/a.ts:4 | class | fix") && !apply.includes("<!-- orbit-drive:findings -->") && !apply.includes("DRIVER-LAUNCH"))

  const fix = order("fix", { pull: PULL, review: REVIEW })
  T("lib/order.mjs: a fix order lists every finding of the review", ["src/a.ts:10", "src/b.ts:22", "src/c.ts:3", "src/d.ts:8", "BLOCKING: correctness bug", "BLOCKING: broken contract", "BLOCKING: missed requirement"].every((text) => fix.includes(text)), fix)
  T("lib/order.mjs: a fix order names the head and asks for one commit, one red test per behaviour finding and no push", fix.includes(PULL.headSha) && /in one commit/.test(fix) && /fails without the fix, and run it red before the fix/.test(fix) && /Commit the fix and push nothing: the driver pushes it\./.test(fix) && !/Push once/.test(fix) && /Do not merge `origin\/main`/.test(fix))
  const ciFix = order("ci-fix", { pull: PULL, failure: FAILURE })
  T("lib/order.mjs: a ci-fix order names each failed check, its failed steps and the last 60 log lines", ciFix.includes("### Unit Tests (failed steps: Run Domain Tests)") && ciFix.includes("### Lint\n") && ciFix.includes("log line 79") && ciFix.includes("log line 20") && !ciFix.includes("log line 19\n"))
  T("lib/order.mjs: a fix order and a ci-fix order never tell the worker to merge origin/main", [fix, ciFix].every((text) => /Do not merge `origin\/main`\. Commit the fix and push nothing/.test(text) && !/(^|[.] )Merge `origin\/main`/.test(text)))
  const bodyFix = order("body-fix", { pull: PULL, failure: { lines: ["Closes owner/tickets#9"] } })
  T("lib/order.mjs: a body-fix order quotes each closing line, edits the body and asks for no commit and no push", bodyFix.includes("- `Closes owner/tickets#9`") && /gh pr edit --body-file/.test(bodyFix) && /needs no commit and no push/.test(bodyFix) && /Change only the body of the open pull request\. Push no commit/.test(bodyFix) && !/Push once/.test(bodyFix) && !bodyFix.includes("Add a test that fails without the fix"))
  T("lib/order.mjs: a resumed body-fix order holds its own work and its own delivery rule", /Change each line above/.test(renderResumeOrder({ kind: "body-fix", pull: PULL, failure: { lines: ["Closes owner/tickets#9"] } })) && renderResumeOrder({ kind: "body-fix", pull: PULL, failure: { lines: ["Closes owner/tickets#9"] } }).includes("push no commit"))
  const asked = { request: "Name a real workflow." }
  T("lib/order.mjs: a body-fix order with a request holds the request and no closing line text, cold and resumed", [order("body-fix", { pull: PULL, failure: asked }), renderResumeOrder({ kind: "body-fix", pull: PULL, failure: asked })].every((text) => text.includes("Name a real workflow.") && /gh pr edit --body-file/.test(text) && /needs no commit and no push/.test(text) && !text.includes("closing line")))
  const forward = order("merge-forward", { pull: PULL, failure: FAILURE })
  T("lib/order.mjs: a merge-forward order names the conflicts and asks for one commit and no push", forward.includes("in: a.ts, b.ts") && /Merge `origin\/main` into the branch/.test(forward) && /Commit the merge and push nothing/.test(forward) && !/Push once/.test(forward))
  T("lib/order.mjs: a merge-forward order without a conflict list still reads", /conflicts with `origin\/main`\. Merge/.test(order("merge-forward", { pull: PULL, failure: null })))
  const find = order("find", { partNumber: 1 })
  T("lib/order.mjs: a find order is read only and ends with the findings table", /path:line \| class \| fix/.test(find) && /Commit nothing, push nothing and open no pull request/.test(find) && /read-only order/.test(find) && !find.includes("gh pr create"))

  const orders = {
    build: build,
    "build part": part,
    fix,
    "ci-fix": ciFix,
    "merge-forward": forward,
    find,
  }
  for (const [kind, text] of Object.entries(orders)) {
    const reads = kind === "find"
    const pushes = kind === "fix" || kind === "ci-fix" || kind === "merge-forward"
    const opens = !reads && !pushes
    T(`lib/order.mjs: the ${kind} brief gives the final message the rule of its own kind`, reads
      ? !text.includes("at most 12 lines") && /final message is the area list and the findings table of "This order", with nothing after the table/.test(text)
      : /final message is at most 12 lines/.test(text) && (opens ? text.includes("the path of `orbit-pull.md`") : !text.includes("pull request URL")))
    T(`lib/order.mjs: the ${kind} brief puts the decisions where its kind can write`, reads
      ? !text.includes("pull request body") && !text.includes("commit message") && !text.includes("NEEDS_DECISION")
      : text.includes(pushes ? "in the commit message" : "in the pull request body") && !text.includes(pushes ? "in the pull request body" : "in the commit message"))
    T(`lib/order.mjs: the ${kind} brief names only the GitHub writes that its kind may make`, text.includes("orbit-pull.md") === opens && !text.includes("Write to GitHub only with") && (reads || text.includes("Write to GitHub only on the pull request of your own branch")))
    T(`lib/order.mjs: the ${kind} brief asks for verification evidence only when the order makes a change`, reads
      ? !text.includes("Report each command") && !text.includes("Spend at most 25 minutes")
      : text.includes("Report each command with its exit code") && text.includes("Spend at most 25 minutes"))
  }

  for (const [label, call, message] of [
    ["an unknown kind", () => renderOrder({ kind: "review", ticket: TICKET, place: PLACE }), /unknown order kind/],
    ["a part order with no part number", () => order("build part"), /needs the number of its part/],
    ["a part order whose part has no comment", () => order("build part", { partNumber: 7 }), /no comment for part 7/],
    ["a fix order with no blocking class", () => order("fix", { pull: PULL, review: { blocking: [] } }), /needs its pull request/],
    ["a ci-fix order with no failed check", () => order("ci-fix", { pull: PULL, failure: { checks: [] } }), /needs its pull request/],
    ["a body-fix order with no closing line", () => order("body-fix", { pull: PULL, failure: { lines: [] } }), /needs its pull request/],
    ["a merge-forward order with no pull request", () => order("merge-forward"), /needs its pull request/],
  ]) T(`lib/order.mjs: ${label} is refused`, message.test(await thrown(call)))
  T("lib/order.mjs: a brief over the limit is refused", /over the 6000 byte limit/.test(await thrown(() => renderBrief({ kind: "build", place: { ...PLACE, repoPath: "x".repeat(7000) }, ticket: TICKET }))))
}

const selfSufficiencyCases = () => {
  const files = ["drive.mjs", "__tests__/_drive-tick.mjs", "lib/driver-pin.mjs", "lib/driver-health.mjs", "lib/driver-review.mjs", "__tests__/driver-review.mjs", "lib/hq-record.mjs", "lib/notice-text.mjs", "lib/worker.mjs", "lib/worker-gh-hook.mjs", "lib/order.mjs", "lib/github.mjs", "lib/config.mjs", "__tests__/drive.mjs", "__fixtures__/drive-github.json", "__fixtures__/drive-worker.json"]
  for (const file of files) {
    const path = toolPath(file)
    const found = readFileSync(path, "utf8").split("\n").map((line, index) => [index + 1, line]).filter(([, line]) => BANNED_TEXT.test(line))
    T(`${file}: names no ticket, feature, rename or one-time project`, found.length === 0, found.slice(0, 3).map(([number, line]) => `${number}: ${line.slice(0, 120)}`).join("\n"))
  }
}

const skillText = (name) => readFileSync(join(REPO_ROOT, ".claude", "skills", name, "SKILL.md"), "utf8")

const skillMarkerCases = () => {
  const questions = skillText("questions")
  // The driver reads a comment's kind only from "<!-- orbit-drive:<kind> -->". A bare marker has the kind null, so the driver reads it as an owner comment.
  const bare = [...questions.matchAll(/<!-- (?!orbit-drive:)([a-z-]+) -->/g)].map((match) => match[1])
  same("skills/questions: the only bare marker is the owner-review decision, which is no driver kind", [...new Set(bare)], ["owner-review"])
  same("skills/questions: the queued question and its reader use the orbit-drive:owner-question marker", questions.split("<!-- orbit-drive:owner-question -->").length - 1, 2)
  // An order carries the ticket body, the part comments and the findings. A plain answer comment reaches no worker, so the body holds every answer.
  T("skills/questions: section 4 writes each answer into the ticket body with gh issue edit --body-file under ## Owner decisions", questions.includes(`gh issue edit <number> --repo ${TICKET_REPOSITORY} --body-file <file>`) && questions.includes("`## Owner decisions`"), "section 4 has no body write")
  T("skills/questions: section 4 also records each answer with update-ticket.mjs note --decision", questions.includes("node tools/update-ticket.mjs note --decision --ticket <number> --body-file <file>"), "section 4 has no note call")
  same("skills/questions: no step records an answer by a reference to the old comment-only step", questions.match(/as in step 4|comment of step 4/g) ?? [], [])
  same("skills/questions: the manual answer and the owner change both record through section 4", questions.split("as in section 4").length - 1, 2)
  // A pull request with no open ticket gets no label, so a skill finds it by its report, and only the owner-answer comment ends its hold.
  const listing = questions.split("\n").find((line) => line.startsWith("2. ") && line.includes("pull request")) ?? ""
  T("skills/questions: step 1 lists a pull request with no open ticket by its needs-owner report", listing.includes("no open ticket") && listing.includes("<!-- orbit-drive:needs-owner -->"), listing)
  T("skills/questions: section 4 ends the hold of such a pull request with the orbit-drive:owner-answer marker", questions.includes("<!-- orbit-drive:owner-answer -->"), "no step writes the answer marker")
  const drivers = skillText("driver")
  const unlink = drivers.split("\n").find((line) => line.includes("fs.unlinkSync")) ?? ""
  T("skills/driver: a worktree skill link is deleted only when the pull request of its branch is merged", unlink.includes("--state merged") && unlink.includes("--head"), unlink)
  // Run from a code checkout, gh reads the issues of that repository, so each issue command of a skill names the ticket repository.
  const skillNames = readdirSync(join(REPO_ROOT, ".claude", "skills"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  const issueCommands = skillNames.flatMap((name) => [...skillText(name).matchAll(/`(gh issue [^`]*)`/g)].map((match) => [name, match[1]]))
  same("skills: every gh issue command names the ticket repository", issueCommands.filter(([, command]) => !command.includes(`--repo ${TICKET_REPOSITORY}`)), [])
  // Sleep mode is gone: no skill names it, and the worker settings name no dead skill.
  const retired = "sleep"
  const retiredSleep = [`${retired}.json`, `${retired}-items`, `/${retired}`, `${retired} held`]
  const skillFiles = readdirSync(join(REPO_ROOT, ".claude", "skills"), { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
  same("skills: no skill file names the retired sleep mode", skillFiles.filter((file) => retiredSleep.some((word) => readFileSync(file, "utf8").includes(word))), [])
  const sleepFreeSkills = skillFiles.filter((file) => ["driver", "morning", "questions"].some((name) => file.startsWith(`${join(REPO_ROOT, ".claude", "skills", name)}/`)) || file === join(REPO_ROOT, ".claude", "skills", "release", "SKILL.md"))
  same("skills: driver, morning, questions and release/SKILL.md hold no sleep word", sleepFreeSkills.filter((file) => new RegExp(retired, "i").test(readFileSync(file, "utf8"))), [])
  same("lib/worker.mjs: each skill name in WORKER_SKILLS_OFF is a skill directory", WORKER_SKILLS_OFF.filter((name) => !skillNames.includes(name)), [])
  const ticketSkill = skillText("ticket")
  const autoRun = (ticketSkill.split("\n## --auto\n")[1] ?? "").split("\n## --auto --parked\n")[0]
  T("skills/ticket: the best way comes from /g-best-implementation, with no copy of its method steps and no run of its section 10", ticketSkill.includes("Run `/g-best-implementation` in its default mode") && ticketSkill.includes("Never run its section 10") && !ticketSkill.includes("Write 3 to 5 candidates") && !ticketSkill.includes("Use web research subagents"))
  T("skills/ticket: the --auto run uses only the researcher agent, at most 3 calls, and the parked run starts no agent", autoRun.includes("`researcher` agent only") && autoRun.includes("at most 3 calls") && (ticketSkill.split("\n## --auto --parked\n")[1] ?? "").includes("start no agent"))
  T("skills/ticket: priority:first is the owner label and a filed ticket gets no priority label", ticketSkill.includes("Only the owner sets it. Add no priority label to a ticket that you file.") && !ticketSkill.includes("--stops-use"))
  T("skills/ticket: a missing g-best-implementation ends the run with one line and files nothing", ticketSkill.includes("If the skill `g-best-implementation` is not available, end with one line that names it, and file nothing."))
  T("skills/questions: the decision of how to build runs /g-best-implementation", skillText("questions").includes("run `/g-best-implementation` in its default mode"))
  const questionsStep = skillText("questions").split("\n").find((line) => line.startsWith("1. **Is it already answered?**")) ?? ""
  T("skills/questions: the own-searches-only limit names the driver --auto run, and the manual run keeps the subagent tool", questionsStep.includes("In the driver's `--auto` run, which has no subagent tool, use its own searches only.") && !questionsStep.includes("This run has no subagent tool"), questionsStep)
  const parkedRun = skillText("ticket").split("\n## --auto --parked\n")[1] ?? ""
  T("skills/ticket: the --auto --parked section writes an owner step with the needs-owner marker that the driver reads, and names the owner list of the vault file", parkedRun.includes("<!-- orbit-drive:needs-owner -->") && parkedRun.includes("factory/owner-steps.json"), "the section is missing or incomplete")
  T("skills/ticket: the --auto --parked section removes parked from pull requests and tickets as its last step", /8\. Remove `parked` last.*gh pr edit .*--remove-label parked.*gh issue edit .*--remove-label parked/.test(parkedRun), parkedRun)
  const progress = skillText("progress")
  // A part is a comment of its ticket, and `partNumber` is the number in its first line, never an issue number.
  T("skills/progress: the part title comes from the part comment of the ticket", progress.includes(`gh issue view <ticketNumber> --repo ${TICKET_REPOSITORY} --json title,comments`) && progress.includes("Part <partNumber> of <m>") && !/for the part\b/.test(progress), "the skill reads the part as an issue")
  T("skills/progress: the next ticket in line comes from the next ticket line of the dry run", progress.includes("`next ticket `") && progress.includes("`next ticket none`") && !progress.includes("action is `admit`"), "the skill reads another line")
}

const hqRecordUnit = async () => {
  const GOOD = "Preço do plano\n🎯 Decidir se o preço sobe.\n💡 Manter o preço atual.\n⚠️ Sim: o preço sobe no próximo ciclo."
  same("lib/hq-record.mjs: a good answer gives the title and the 3 emoji lines", parseQuestion(GOOD), { title: "Preço do plano", lines: ["🎯 Decidir se o preço sobe.", "💡 Manter o preço atual.", "⚠️ Sim: o preço sobe no próximo ciclo."] })
  same("lib/hq-record.mjs: a title with the label Título: reads the same", parseQuestion(`Título: ${GOOD}`)?.title, "Preço do plano")
  same("lib/hq-record.mjs: a warning mark without its variation selector still reads", parseQuestion(GOOD.replace("⚠️", "⚠"))?.lines[2], "⚠️ Sim: o preço sobe no próximo ciclo.")
  const bad = { "a missing title": GOOD.replace("Preço do plano\n", ""), "a 9 word title": GOOD.replace("Preço do plano", "um dois três quatro cinco seis sete oito nove"), "a 13 word line": GOOD.replace("Manter o preço atual.", "um dois três quatro cinco seis sete oito nove dez onze doze treze"), "an extra line": `${GOOD}\n🎯 outra`, "a missing line": GOOD.split("\n").slice(0, 3).join("\n"), "an empty line": GOOD.replace("Manter o preço atual.", ""), "lines in another order": "Preço\n💡 a\n🎯 b\n⚠️ c", "no text": null }
  for (const [label, answer] of Object.entries(bad)) same(`lib/hq-record.mjs: ${label} gives null`, parseQuestion(answer), null)
  const frame = { title: "Frame", lines: ["🎯 a", "📌 b", "⚠️ c"] }
  same("lib/hq-record.mjs: the frame goes out for a missing rewrite, a throw and a bad answer", [await toQuestion("x", { frame }), await toQuestion("x", { rewrite: async () => { throw new Error("exit 1") }, frame }), await toQuestion("x", { rewrite: async () => "no", frame })], [frame, frame, frame])
  same("lib/hq-record.mjs: a good answer replaces the frame", (await toQuestion("x", { rewrite: async () => GOOD, frame })).title, "Preço do plano")
  same("lib/hq-record.mjs: firstWords keeps the first words on one line", [firstWords("a  b\nc d", 3), firstWords(null, 3)], ["a b c", ""])
  same("lib/hq-record.mjs: the id of a question holds the ticket and a hash of the key and the time, and a later report of the same key is a new id", [/^t8-[0-9a-f]{10}$/.test(questionId(8, "k", "t1")), questionId(8, "k", "t1") === questionId(8, "k", "t1"), questionId(8, "k", "t1") === questionId(8, "j", "t1"), questionId(8, "k", "t1") === questionId(8, "k", "t2")], [true, true, false, false])
  T("lib/hq-record.mjs: the id fits the id rule of decide.mjs and of Ecliptic", /^[A-Za-z0-9_-]{1,64}$/.test(questionId(12345, "needs-owner ticket#8 a long reason", "2026-11-30T20:00:00.000Z")))
  same("lib/hq-record.mjs: a short notice is a notice line of the thread orbit, with its first line as the title", noticeEntry("⏸️ O Orbit pausou.\nMotivo: limite.\nhttps://x.test/1"), { kind: "notice", who: "machine", via: "machine", thread: "orbit", profile: "orbit", title: "⏸️ O Orbit pausou.", text: "Motivo: limite.\nhttps://x.test/1" })
  same("lib/hq-record.mjs: a first line of more than 8 words is cut with an ellipsis in the title and whole in the text", [noticeEntry("um dois três quatro cinco seis sete oito nove\ndez").title, noticeEntry("um dois três quatro cinco seis sete oito nove\ndez").text], ["um dois três quatro cinco seis sete oito…", "um dois três quatro cinco seis sete oito nove\ndez"])
  same("lib/hq-record.mjs: a one line notice has no text", "text" in noticeEntry("✅ Feito."), false)
  same("lib/hq-record.mjs: a request line holds the id, the 3 lines in the context and the buttons", questionEntry({ id: "t8-a", title: "T", lines: ["🎯 a", "💡 b", "⚠️ c"], text: "full", options: [{ label: "Feito", decision: "done" }] }), { kind: "request", who: "machine", via: "machine", thread: "orbit", profile: "orbit", id: "t8-a", title: "T", context: "🎯 a\n💡 b\n⚠️ c", text: "full", options: [{ label: "Feito", decision: "done" }] })
  same("lib/hq-record.mjs: the closing line is a decision of the same profile and id", closeEntry({ id: "t8-a", decision: "done", note: "n" }), { kind: "decision", thread: "orbit", profile: "orbit", id: "t8-a", decision: "done", note: "n", via: "ecliptic" })
  const entries = [{ kind: "request", profile: "orbit", id: "a" }, { kind: "decision", profile: "iqpay", id: "a", decision: "no" }, { kind: "decision", profile: "orbit", id: "b", decision: "no" }]
  same("lib/hq-record.mjs: the answer is the decision of the profile orbit with the id, and null while open", [answerOf(entries, "a"), answerOf(entries, "b")], [null, { decision: "no", note: null }])
  same("lib/hq-record.mjs: the newest decision wins and a note is trimmed", answerOf([...entries, { kind: "decision", profile: "orbit", id: "b", decision: "change", note: "  web only " }], "b"), { decision: "change", note: "web only" })
  const loads = []
  const seams = recordSeams({ home: "/h", load: async (file) => { loads.push(file); if (loads.length === 1) throw new Error("no module"); return { record: (entry) => entry.kind, readRecord: () => ["line"], writeResult: (entry) => `${entry.routine}:${entry.outcome}` } } })
  const first = await seams.write({ kind: "notice" }).catch((error) => error.message)
  same("lib/hq-record.mjs: the record module is the writer of the brain repository, and a failed load is tried again", [first, await seams.write({ kind: "notice" }), await seams.read(), loads], ["no module", "notice", ["line"], ["/h/Developer/brain/scripts/automations/record.mjs", "/h/Developer/brain/scripts/automations/record.mjs"]])
  same("lib/hq-record.mjs: writeRunResult loads run-result.mjs and stamps the questions routine", [await seams.writeRunResult({ outcome: "sent" }), loads.at(-1)], [`${QUESTIONS_ROUTINE}:sent`, "/h/Developer/brain/scripts/automations/run-result.mjs"])
  same("lib/hq-record.mjs: an owner-question report keeps its whole body as the question", reportOf("Approve the widget?\n\nRecommended: Sim", "t1", "owner-question").question, "Approve the widget?\n\nRecommended: Sim")
  const limitLog = `${JSON.stringify({ type: "result", session_id: "s-limit", total_cost_usd: 0.07, is_error: true, api_error: "usage_limit_reached", result: "You've hit your 5-hour limit" })}\n`
  same("lib/hq-record.mjs: parseQuestionsLog reads session, cost, error state and text", parseQuestionsLog(limitLog), { session: "s-limit", costUsd: 0.07, text: "You've hit your 5-hour limit", isError: true, apiError: "usage_limit_reached", hasResult: true })
  const failedSummary = questionsRunSummary({ startedAt: "2026-11-30T19:48:45.067Z", endedAt: "2026-11-30T19:48:52.000Z", exit: { exitCode: 0 }, logText: limitLog })
  same("lib/hq-record.mjs: a usage-limit result line marks the run failed in both questions.json and Rotinas", [failedSummary.state.outcome, failedSummary.state.failed, failedSummary.runResult.outcome, failedSummary.runResult.did[0]?.status], ["error", ["You've hit your 5-hour limit"], "error", "problem"])
  const okSummary = questionsRunSummary({
    startedAt: "2026-11-30T20:00:00.000Z", endedAt: "2026-11-30T20:02:00.000Z", exit: { exitCode: 0, sessionId: "s-ok" },
    logText: `${JSON.stringify({ type: "result", session_id: "s-ok", total_cost_usd: 0.42, is_error: false, result: "**Answered / decided**\n- #7: confirmed in DESIGN.md\n\n**Queued for the owner**\n- #8: approve widget visual design" })}\n`,
    before: [{ number: 7, title: "Fix copy", answerAt: 0, questionAt: 0 }, { number: 8, title: "Widget design", answerAt: 0, questionAt: 0 }],
    after: [{ number: 7, title: "Fix copy", labels: ["repo:ui"], comments: [{ kind: "owner-answer", author: "o", body: "Confirmed in DESIGN.md", createdAt: "2026-11-30T20:01:00.000Z" }] }, { number: 8, title: "Widget design", labels: ["repo:ui", "needs:owner"], comments: [{ kind: "owner-question", author: "o", body: "Approve widget design?", createdAt: "2026-11-30T20:01:30.000Z" }] }],
    owner: "o", linkOf: (n) => `https://x.test/${n}`,
  })
  same("lib/hq-record.mjs: questionsRunSummary records answered and owner-queued items for Rotinas", [okSummary.state.outcome, okSummary.state.answered, okSummary.state.sentToOwner, okSummary.runResult.did.map((d) => [d.kind, d.status, d.link])], ["sent", ["ticket#7: Fix copy"], ["ticket#8: Widget design"], [["answered", "ok", "https://x.test/7"], ["waiting", "wait", "https://x.test/8"]]])
  same("lib/hq-record.mjs: a body with no section gets the section at the end", withOwnerDecision("Do it.\n", "- a"), "Do it.\n\n## Owner decisions\n- a\n")
  same("lib/hq-record.mjs: a line goes to the end of an existing section, before the next one", withOwnerDecision("Do it.\n\n## Owner decisions\n- a\n\n## Next\nz\n", "- b"), "Do it.\n\n## Owner decisions\n- a\n- b\n\n## Next\nz\n")
  same("lib/hq-record.mjs: a section that ends the body takes the line at its end", withOwnerDecision("Do it.\n\n## Owner decisions\n- a", "- b"), "Do it.\n\n## Owner decisions\n- a\n- b\n")
}

const noticeTextUnit = async () => {
  const SOURCE = "⚠️ O Orbit precisa de você: Fix the widget\nchore/ticket-8: NEEDS_DECISION: Raise the price?\nhttps://github.com/o/r/issues/8"
  same("lib/notice-text.mjs: a missing rewrite gives null", await toPortuguese(SOURCE), null)
  same("lib/notice-text.mjs: an answer keeps its text, trimmed, when it holds every link", await toPortuguese(SOURCE, { rewrite: async () => "  ⚠️ Decida o preço.\nhttps://github.com/o/r/issues/8\n" }), "⚠️ Decida o preço.\nhttps://github.com/o/r/issues/8")
  same("lib/notice-text.mjs: a link that the answer drops goes back on its own line, once", await toPortuguese(`${SOURCE}\nhttps://github.com/o/r/issues/8`, { rewrite: async () => "⚠️ Decida o preço." }), "⚠️ Decida o preço.\nhttps://github.com/o/r/issues/8")
  same("lib/notice-text.mjs: a throw, null, a blank answer and a non-text answer give null", [await toPortuguese(SOURCE, { rewrite: async () => { throw new Error("exit 1") } }), await toPortuguese(SOURCE, { rewrite: async () => null }), await toPortuguese(SOURCE, { rewrite: async () => " \n" }), await toPortuguese(SOURCE, { rewrite: async () => 42 })], [null, null, null, null])
  const args = rewriteArguments()
  same("lib/notice-text.mjs: the call is print mode on the notice model with no tool, no MCP server, no setting file and no saved session", [args[0], args[args.indexOf("--model") + 1], args[args.indexOf("--tools") + 1], args.includes("--strict-mcp-config"), args[args.indexOf("--setting-sources") + 1], args.includes("--no-session-persistence"), args[args.indexOf("--output-format") + 1], args[args.indexOf("--system-prompt") + 1]], ["-p", NOTICE_MODEL, "", true, "", true, "text", REWRITE_PROMPT])
  const questionArgs = questionArguments()
  same("lib/notice-text.mjs: the question call is the same call with the prompt of a question", [questionArgs.filter((_, index) => index !== questionArgs.indexOf("--system-prompt") + 1), questionArgs[questionArgs.indexOf("--system-prompt") + 1]], [args.filter((_, index) => index !== args.indexOf("--system-prompt") + 1), QUESTION_PROMPT])
  T("lib/notice-text.mjs: the question prompt asks for a title of 8 words, 3 emoji lines of 12 words and no ticket number", ["o título, só o título, sem rótulo, no máximo 8 palavras", "🎯", "💡", "⚠️", "no máximo 12 palavras", "Nunca cite número de pull request, ticket"].every((part) => QUESTION_PROMPT.includes(part)), QUESTION_PROMPT)
  T("lib/notice-text.mjs: the prompt asks for Brazilian Portuguese, plain text, BRT first and each link kept", ["português do Brasil", "Texto puro", "BRT primeiro", "Copie cada link exatamente"].every((part) => REWRITE_PROMPT.includes(part)), REWRITE_PROMPT)
}

const orderUnit = async () => {
  await orderCases()
  selfSufficiencyCases()
  skillMarkerCases()
}

const ticketIsFinishedCases = () => {
  const part = (number, total, extra = "") => ({ kind: null, body: `## Part ${number} of ${total}: part ${number}\n${extra}`, createdAt: "2026-11-19T10:00:00.000Z" })
  const merged = (number, headRefName, body) => ({ number, headRefName, body, mergedAt: "2026-11-19T11:00:00.000Z" })
  const threeParts = { number: 7, comments: [part(1, 3), part(2, 3), part(3, 3)] }
  same("drive.mjs: ticketIsFinished is false on a three-part ticket when only part 1 merged with Remaining: none", ticketIsFinished(threeParts, [merged(1, "chore/ticket-7-part-1", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: none`)]), false)
  same("drive.mjs: ticketIsFinished is true when parts 1, 2 and 3 merged and the last says Remaining: none", ticketIsFinished(threeParts, [
    merged(1, "chore/ticket-7-part-1", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: part 2; part 3`),
    merged(2, "chore/ticket-7-part-2", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: part 3`),
    merged(3, "chore/ticket-7-part-3", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: none`),
  ]), true)
  same("drive.mjs: ticketIsFinished is false while a merged part leaves a Part remaining rest", ticketIsFinished(threeParts, [
    merged(1, "chore/ticket-7-part-1", "Remaining: part 2; part 3"),
    merged(2, "chore/ticket-7-part-2", "Remaining: part 3"),
    merged(3, "chore/ticket-7-part-3", "Remaining: none\nPart remaining: the mobile check"),
  ]), false)
  const withFind = (comments = []) => ({ number: 7, comments: [part(1, 2, "Kind: find"), part(2, 2), ...comments] })
  const partTwoDone = [merged(2, "chore/ticket-7-part-2", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: none`)]
  same("drive.mjs: ticketIsFinished is false when a find part has no findings comment and true once it exists", [
    ticketIsFinished(withFind(), partTwoDone),
    ticketIsFinished(withFind([{ kind: "findings", body: marked("findings", "Findings, part 1\nArea: tools"), createdAt: "2026-11-19T10:30:00.000Z" }]), partTwoDone),
  ], [false, true])
  const preSplit = 4
  const namedMerge = { number: 7, comments: [part(1, 2, `Merged in #${preSplit}`), part(2, 2)] }
  same("drive.mjs: ticketIsFinished counts a part with a Merged in line as done when that pull request merged", [
    ticketIsFinished(namedMerge, [merged(preSplit, "chore/ticket-7", "Remaining: part 2"), ...partTwoDone]),
    ticketIsFinished(namedMerge, partTwoDone),
  ], [true, false])
  const replaced = (line, total = 2) => ({ number: 7, comments: [part(1, total), part(2, total, line)] })
  const partOneDone = [merged(1, "chore/ticket-7-part-1", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: none`)]
  same("drive.mjs: ticketIsFinished counts a part that reads Replaced by a part of the set as done", [
    ticketIsFinished(replaced("Replaced by Part 1. This part ships no pull request."), partOneDone),
    ticketIsFinished({ number: 7, comments: [part(1, 4), part(2, 4, "Replaced by Part 3 and Part 4."), part(3, 4), part(4, 4)] }, [
      merged(1, "chore/ticket-7-part-1", "Remaining: part 3; part 4"),
      merged(3, "chore/ticket-7-part-3", "Remaining: part 4"),
      merged(4, "chore/ticket-7-part-4", "Remaining: none"),
    ]),
    ticketIsFinished({ number: 7, comments: [part(1, 4), part(2, 4, "Replaced by Part 3, Part 4"), part(3, 4), part(4, 4)] }, [...partOneDone]),
  ], [true, true, false])
  same("drive.mjs: a replaced part with a merged rest is not done while its replacing part is open", [
    ticketIsFinished({ number: 7, comments: [part(1, 3, "Replaced by Part 3."), part(2, 3), part(3, 3)] }, [merged(1, "chore/ticket-7-part-1", "Remaining: none\nPart remaining: rest"), merged(2, "chore/ticket-7-part-2", "Remaining: none")]),
  ], [false])
  same("drive.mjs: a part that names a missing part or itself in Replaced by stays open", [
    ticketIsFinished(replaced("Replaced by Part 9."), partOneDone),
    ticketIsFinished(replaced("Replaced by Part 1, Part 9"), partOneDone),
    ticketIsFinished(replaced("Replaced by Part 2."), partOneDone),
  ], [false, false, false])
  same("drive.mjs: a part that names a replaced part follows the chain, and only a loop stays open", [
    ticketIsFinished({ number: 7, comments: [part(1, 3), part(2, 3, "Replaced by Part 3."), part(3, 3, "Replaced by Part 2.")] }, partOneDone),
    ticketIsFinished({ number: 7, comments: [part(1, 4), part(2, 4, "Replaced by Part 3."), part(3, 4, "Replaced by Part 4."), part(4, 4, "Replaced by Part 2.")] }, partOneDone),
    ticketIsFinished({ number: 7, comments: [part(1, 3), part(2, 3, "Replaced by Part 3."), part(3, 3, "Replaced by Part 1.")] }, partOneDone),
  ], [false, false, true])
  same("lib/order.mjs: the replan order names the Replaced by Part line", /Replaced by Part <n>/.test(renderOrder({ kind: "replan", ticket: TICKET, comments: PART_COMMENTS, place: PLACE, replan: { stuckBranch: "chore/ticket-7", stuckPull: null, overCap: null, cause: null, openParts: [2], mergedParts: [1], currentTotal: 3, highestTotal: 3 } })), true)
  same("drive.mjs: ticketIsFinished on a ticket with no parts is true with one merged Remaining: none and false without it", [
    ticketIsFinished({ number: 7, comments: [] }, [merged(1, "chore/ticket-7", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: none`)]),
    ticketIsFinished({ number: 7, comments: [] }, [merged(1, "chore/ticket-7", `Tracks ${TICKET_REPOSITORY}#7\n\nRemaining: next step`)]),
  ], [true, false])
}

/** A queued alert finding reads the live state of its alert, so an alert that is not open starts no run and opens no notice. */
const alertFindingCases = async () => {
  const alertOf = (type, number) => ({ path: `repos/${UI}/${type}/alerts/${number}`, finding: { ...FINDING, key: `alert https://github.com/${UI}/security/${type}/${number}` } })
  const dependabot = alertOf("dependabot", 197)
  /** `states` answers the reads of the state in order, and its last entry answers every later read. An Error entry fails the read. */
  const alertScene = (alert, states, queue = [alert.finding]) => {
    const left = [...states]
    const scene = scenario({ driver: {}, routes: [[`api ${alert.path}`, () => {
      const state = left.length > 1 ? left.shift() : left[0]
      if (state instanceof Error) throw state
      return state === "" ? "" : `${state}\n`
    }]] })
    writeQueue(scene, queue)
    scene.env.worker.launch = (options) => { scene.launched.push(options); return Promise.resolve({ exitCode: 0 }) }
    return scene
  }
  const ticks = async (scene, count) => {
    for (let index = 0; index < count; index += 1) {
      await scene.run()
      await scene.mem.finding
    }
  }
  const findingLines = (scene, action) => scene.messages.filter((line) => line.includes(` finding ${action} (`)).map((line) => line.slice(line.indexOf(" finding ") + 1))
  const notices = (scene) => only(scene.calls, "createTicket").length
  const outcome = (scene) => [findingRuns(scene).length, queued(scene).length, notices(scene)]

  for (const [type, state] of [["dependabot", "fixed"], ["dependabot", "dismissed"], ["dependabot", "auto_dismissed"], ["code-scanning", "fixed"], ["secret-scanning", "resolved"]]) {
    const alert = alertOf(type, 197)
    const scene = alertScene(alert, [state], [{ ...alert.finding, tries: 2 }])
    await ticks(scene, 1)
    same(`drive: finding: a ${type} alert with the state ${state} starts no run, opens no notice, leaves the queue and logs the state`, [...outcome(scene), findingLines(scene, "none")], [0, 0, 0, [`finding none (${alert.finding.key}: the alert is ${state})`]])
  }
  const open = alertScene(dependabot, ["open"])
  await ticks(open, 3)
  same("drive: finding: an open alert with two missed runs still opens one notice", [...outcome(open), findingLines(open, "none")], [2, 0, 1, []])
  const fixedMeanwhile = alertScene(dependabot, ["open", "open", "fixed"])
  await ticks(fixedMeanwhile, 2)
  same("drive: finding: an alert that was fixed during its second run opens no notice", [...outcome(fixedMeanwhile), findingLines(fixedMeanwhile, "none").length], [2, 0, 0, 1])
  for (const [label, answer] of [["a failed read", new Error("HTTP 502")], ["an alert with no state", ""]]) {
    const unread = alertScene(dependabot, [answer], [dependabot.finding, FINDING])
    await ticks(unread, 1)
    same(`drive: finding: ${label} starts no run, spends no try, keeps the finding behind the next one and logs it unread`, [findingRuns(unread).length, queued(unread).map((entry) => [entry.key, entry.tries]), notices(unread), findingLines(unread, "unread").length], [0, [[FINDING.key, 0], [dependabot.finding.key, 0]], 0, 1])
    await ticks(unread, 1)
    same(`drive: finding: after ${label} the next finding of the queue runs`, findingRuns(unread).map((entry) => entry.order.includes(`Finding: ${FINDING.key}`)), [true])
  }
  const unreadAtEnd = alertScene(dependabot, ["open", "open", new Error("HTTP 502")])
  await ticks(unreadAtEnd, 2)
  same("drive: finding: a failed read before the notice opens none, keeps the finding and logs it unread", [...outcome(unreadAtEnd), findingLines(unreadAtEnd, "unread").length], [2, 1, 0, 1])
}

/** The plan of a stacked child on a real repository, where the parent branch stays on the remote and main holds none of its lines. */
const retargetSizeCases = async () => {
  const planChild = async (name, parentLines, childLines, routes = []) => {
    const repo = join(root, name)
    mkdirSync(repo, { recursive: true })
    const git = (...args) => spawnSync("git", ["-c", "user.email=g@o.test", "-c", "user.name=G", "-c", "commit.gpgsign=false", ...args], { cwd: repo, encoding: "utf8" }).stdout.trim()
    const commit = (file, count) => {
      writeFileSync(join(repo, file), "line\n".repeat(count))
      git("add", file)
      git("commit", "-q", "-m", file)
      return git("rev-parse", "HEAD")
    }
    for (const args of [["init", "-q", "--initial-branch=main"], ["commit", "-q", "--allow-empty", "-m", "base"], ["update-ref", "refs/remotes/origin/main", "HEAD"], ["checkout", "-q", "-b", "chore/ticket-7-part-1"]]) git(...args)
    const parent = commit("parent.txt", parentLines)
    git("checkout", "-q", "-b", "chore/ticket-7-part-2")
    const head = commit("child.txt", childLines)
    git("checkout", "-q", "main")
    const child = pull(30, { headRef: "chore/ticket-7-part-2", baseRef: "chore/ticket-7-part-1", headSha: head, baseSha: parent, commits: [{ sha: head, parents: 1 }], diffFiles: [{ path: "child.txt", status: "ADDED", additions: childLines, deletions: 0 }], reviews: [], comments: [] })
    const scene = scenario({ tickets: [ticket(7)], pulls: { ui: [child] }, routes })
    scene.env.config.repos.ui = repo
    scene.env.reads = new Map()
    delete scene.env.branchOverCap
    const state = { repositoryKey: "ui", defaultBranch: "main", pulls: [child] }
    return planPull(scene.env, scene.mem, { repoKey: "ui", state, ticketMap: new Map([[7, ticket(7)]]), now: scene.env.now(), runs: [], running: { workers: [], branches: new Set() }, mergedPulls: new Set() }, child)
  }
  const retarget = ["retarget", "update", "request"]
  const over = await planChild("drive-retarget-over", 300, 200)
  same("drive: a child of a parent that closed unmerged, at 500 lines against main, goes to the re-plan and is not retargeted", over.map((action) => [action.type, action.kind, action.overCap, action.closeOverCap]), [["order", "replan", ["size-over-cap:500"], true]])
  const within = await planChild("drive-retarget-within", 50, 50)
  same("drive: a child of a parent that closed unmerged, at 100 lines against main, is retargeted", within.map((action) => action.type), retarget)
  const landed = await planChild("drive-retarget-merged", 300, 200, [["--head chore/ticket-7-part-1 --state merged", JSON.stringify([{ isCrossRepository: false }])]])
  same("drive: a child of a merged parent is retargeted, though its commits still hold the lines of the parent", landed.map((action) => action.type), retarget)
}

/** A real main checkout and its remote, so each git exit code of a queued push whose worktree is gone is the one git gives. */
/** A ticket change reaches a `design-system` locked pull request before its lock report, because the change can take the locked path out. */
const lockedChangeCases = async () => {
  const BRANCH = "chore/ticket-7-30"
  // The clock of `scenario`.
  const NOW = Date.parse("2026-11-19T12:00:00Z")
  const ago = (minutes) => -minutes * 60 * 1000
  const launch = (kind, offset) => tickComment("launch", JSON.stringify({ kind, part: null, branch: BRANCH }), offset)
  const built = launch("build", ago(90))
  const note = tickComment(null, "<!-- orbit-decision -->\nRemove the lint rule.", ago(30))
  const applied = tickComment("applied", JSON.stringify({ branch: BRANCH, through: new Date(NOW + ago(30)).toISOString() }), ago(10))
  const spent = [built, note, launch("apply-comment", ago(20)), launch("apply-comment", ago(10))]
  const replanned = tickComment("replan", JSON.stringify({ plan: "fresh", branch: BRANCH, count: 1 }), ago(5))
  const run = async (comments, { open = {}, fields = {}, ...options } = {}) => {
    const scene = scenario({ tickets: [ticket(7, { comments, ...fields })], pulls: { ui: [pull(30, { files: ["eslint-rules/x.cjs"], ...open })] }, ...options })
    await scene.run()
    const orders = scene.launched.map((entry) => /## This order \((\S+?)\)/.exec(entry.order)?.[1])
    const reports = only(scene.calls, "comment").filter((entry) => entry[2] === 30 && entry[3].startsWith(marked("needs-owner", ""))).length
    return { scene, state: [orders, reports, only(scene.calls, "merge").length] }
  }
  const changed = await run([built, note])
  same("drive: locked change: a newer decision note gives one apply-comment order and no lock report", changed.state, [["apply-comment"], 0, 0])
  same("drive: locked change: green checks and an approval give no merge while the change is open", [changed.scene.launched[0]?.order.includes("Remove the lint rule."), only(changed.scene.calls, "merge").length], [true, 0])
  same("drive: locked change: an applied change that leaves the locked path gives the lock report", (await run([built, note, launch("apply-comment", ago(20)), applied])).state, [[], 1, 0])
  same("drive: locked change: a locked pull request with no ticket change gives the lock report", (await run([built])).state, [[], 1, 0])
  same("drive: locked change: 2 apply-comment rounds that did not apply go to the re-plan", (await run(spent)).state, [["replan"], 0, 0])
  const stuck = await run([...spent, replanned])
  same("drive: locked change: after that re-plan the pull request closes and gets no second re-plan", [stuck.state, only(stuck.scene.calls, "closePull").length], [[[], 0, 0], 1])
  same("drive: locked change: a cross-repository pull request keeps its report and gets no worker", (await run([built, note], { open: { crossRepository: true } })).state, [[], 1, 0])
  const unnamed = await run([built, note], { fields: { labels: ["repo:ui", "Bug", "design-system"], body: "Broken.\n\nClass: clipped\n\n## Permanent fix\n\nLint rule `eslint-rules/y.cjs` holds the class.\n" }, judgeLock: { verdict: "owner", question: "Name it?", recommendation: "Sim", reason: "Unsure." } })
  same("drive: locked change: the change goes before the lock judge reads the head that it replaces", [unnamed.state, only(unnamed.scene.calls, "judgeLock").length], [[["apply-comment"], 0, 0], 0])
}

const missingWorktreePushCases = async () => {
  const run = (cwd, ...args) => {
    const result = spawnSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" })
    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`)
    return result.stdout.trim()
  }
  const gone = join(root, "drive-push-no-worktree")
  const stage = (name, { lines = 1, gate = "gate green", pushed = false, pushFails = false, linked = false } = {}) => {
    const origin = join(root, `drive-rehome-${name}-origin.git`)
    const repo = join(root, `drive-rehome-${name}`)
    const tree = linked ? join(root, `drive-rehome-${name}-tree`) : gone
    mkdirSync(repo, { recursive: true })
    run(root, "init", "--quiet", "--bare", origin)
    run(repo, "init", "--quiet", "-b", "main")
    run(repo, "remote", "add", "origin", origin)
    run(repo, "commit", "--quiet", "--allow-empty", "-m", "base")
    run(repo, "push", "--quiet", "origin", "main")
    run(repo, "checkout", "--quiet", "-b", "chore/ticket-7")
    writeFileSync(join(repo, "work.txt"), "line\n".repeat(lines))
    run(repo, "add", "work.txt")
    run(repo, "commit", "--quiet", "-m", "work")
    const tip = run(repo, "rev-parse", "HEAD")
    if (pushed) run(repo, "push", "--quiet", "origin", "chore/ticket-7")
    run(repo, "checkout", "--quiet", "main")
    if (linked) run(repo, "worktree", "add", "--quiet", tree, "chore/ticket-7")
    const launch = tickComment("launch", json({ kind: "build", part: null, branch: "chore/ticket-7" }))
    const merged = { number: 30, body: "Tracks thomasluizon/orbit-tickets#7\n\nRemaining: none", mergedAt: "2026-11-19T11:00:00.000Z", headRefName: "chore/ticket-7" }
    const scene = scenario({ tickets: [ticket(7, { comments: [launch] })], routes: [["--state merged", json([merged])]] })
    scene.env.config.repos.ui = repo
    scene.env.exists = existsSync
    delete scene.env.branchOverCap
    const fakeGit = scene.env.git
    scene.env.git = async (cwd, args) => {
      if (!cwd.startsWith(root)) return fakeGit(cwd, args)
      scene.calls.push(["git", ...args])
      return spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" })
    }
    const pushes = []
    scene.env.workerRun = async (cwd, file, args) => {
      pushes.push(cwd)
      return pushFails ? { status: 1, stdout: "", stderr: "fatal: unable to access origin" } : spawnSync(file, args, { cwd, encoding: "utf8" })
    }
    writeFileSync(join(scene.env.stateDir, "pushes.json"), json([{ repoKey: "ui", branch: "chore/ticket-7", ticketNumber: 7, partNumber: null, prNumber: 30, head: tip, finishedAt: "2026-12-12T22:00:00.000Z", worktree: tree, sessionId: null, shas: [tip], gate }]))
    const linesOf = (action) => scene.messages.filter((line) => line.includes(` ${action} (`))
    const queue = () => JSON.parse(readFileSync(join(scene.env.stateDir, "pushes.json"), "utf8"))
    const remote = () => run(repo, "ls-remote", "origin", "refs/heads/chore/ticket-7").split("\t")[0]
    const deletions = () => only(scene.calls, "git").filter((call) => call.join(" ").endsWith("branch -D chore/ticket-7")).length
    return { ...scene, repo, tree, tip, pushes, linesOf, queue, remote, deletions }
  }
  const outcome = (live) => [live.queue().map((entry) => entry.worktree), live.pushes, live.linesOf("push-dropped").map((line) => line.slice(line.indexOf("chore/ticket-7"))), live.linesOf("push-rehomed").length, live.linesOf("push-failed").length, live.deletions()]

  const held = stage("held", { pushed: true })
  await held.run()
  same("drive: a queued push with no worktree whose head the remote holds is dropped, and the close deletes the branch", outcome(held), [[], [], [`chore/ticket-7 at ${held.tip}: worktree gone, remote holds head)`], 0, 0, 1])

  const lost = stage("lost")
  run(lost.repo, "update-ref", "refs/heads/chore/ticket-7", "main")
  run(lost.repo, "commit", "--quiet", "--allow-empty", "-m", "after")
  const other = run(lost.repo, "rev-parse", "main")
  writeFileSync(join(lost.env.stateDir, "pushes.json"), json([{ ...lost.queue()[0], head: other }]))
  await lost.run()
  same("drive: a queued push with no worktree whose branch no longer holds its head is dropped", outcome(lost), [[], [], [`chore/ticket-7 at ${other}: worktree gone, local branch no longer holds head)`], 0, 0, 1])

  const missingRef = stage("missing-ref")
  run(missingRef.repo, "branch", "-D", "chore/ticket-7")
  await missingRef.run()
  same("drive: a queued push with no worktree whose local branch ref is gone is dropped", outcome(missingRef), [[], [], [`chore/ticket-7 at ${missingRef.tip}: worktree gone, local branch no longer holds head)`], 0, 0, 1])

  const unpushed = stage("unpushed", { pushFails: true })
  await unpushed.run()
  same("drive: a queued push with no worktree and an unpushed head moves to the main checkout, pushes from it with no cannot-change-to error and keeps the branch", [outcome(unpushed), unpushed.messages.some((line) => line.includes("cannot change to"))], [[[unpushed.repo], [unpushed.repo], [], 1, 1, 0], false])

  const existing = stage("existing", { linked: true, pushFails: true })
  await existing.run()
  same("drive: a queued push whose worktree exists and whose push fails stays at its worktree", outcome(existing), [[existing.tree], [existing.tree], [], 0, 1, 0])

  const landed = stage("landed")
  await landed.run()
  same("drive: the push from the main checkout puts the head on the remote and empties the queue", [landed.remote(), landed.queue(), landed.linesOf("push-failed")], [landed.tip, [], []])

  const large = stage("large", { lines: 401 })
  await large.run()
  await large.run()
  same("drive: a rehomed branch over the size cap is counted by its branch, gets no push and logs push-rehomed once", [large.pushes, large.queue().map((entry) => entry.overCap), large.linesOf("push-rehomed").length], [[], [["size-over-cap:401"]], 1])

  const relaunched = stage("relaunched", { gate: "gate red" })
  await relaunched.run()
  await relaunched.run()
  same("drive: a gate-red push with no worktree and an unpushed head stays in the main checkout with one push-rehomed and one push-refused line, and keeps the branch", [outcome(relaunched), relaunched.linesOf("push-refused").length], [[[relaunched.repo], [], [], 1, 0, 0], 1])
  const worktree = join(root, "drive-rehome-relaunched-tree")
  run(relaunched.repo, "worktree", "add", "--quiet", worktree, "chore/ticket-7")
  leftBehind(relaunched, { worktree, headBefore: relaunched.tip }, `${json({ type: "result", result: "ok" })}\n`)
  await relaunched.run()
  same("drive: a later run with a green gate and no new commit moves a rehomed entry to its worktree, which pushes it", relaunched.pushes, [worktree])
}

const partNeedsCases = async () => {
  const part = (number, total, extra = "") => ({ id: `P${number}`, url: `https://example.test/P${number}`, author: "thomasluizon", kind: null, body: `## Part ${number} of ${total}: part ${number}\n${extra}`, createdAt: "2026-11-19T10:00:00.000Z" })
  const merged = (pullNumber, branch, remaining) => ({ number: pullNumber, body: `Tracks ${TICKET_REPOSITORY}#7\n\n${remaining}`, mergedAt: "2026-11-19T11:00:00.000Z", headRefName: branch })
  const mergedRoute = (history) => ["--state merged", (args) => (args.join(" ").includes("#7\"") ? json(history) : "[]")]
  const started = (scene) => scene.launched.map((entry) => entry.invocation.own?.branch)
  const parkedComments = (scene) => only(scene.calls, "comment").filter((entry) => entry[2] === 7 && entry[3].startsWith(marked("parked", ""))).map((entry) => entry[3])

  const twoParts = [part(1, 2, "Needs: Part 2"), part(2, 2)]
  const firstTick = scenario({ tickets: [ticket(7, { comments: twoParts })] })
  await firstTick.run()
  same("drive.mjs: Part 1 needing Part 2 with no Paths line starts Part 2 first", started(firstTick), ["chore/ticket-7-part-2"])
  T("drive.mjs: no open-part wait appears when no part is open", !firstTick.messages.some((line) => line.includes("the next part waits for an open part")))

  const openSecond = scenario({ tickets: [ticket(7, { comments: twoParts })], pulls: { ui: [pull(30, { headRef: "chore/ticket-7-part-2" })] } })
  const openLines = (await openSecond.run()).lines
  same("drive.mjs: while Part 2 is open, Part 1 waits for the open part", [started(openSecond), openLines.find((line) => line.startsWith(`ticket ${TICKET_REPOSITORY}#7:`))], [[], `ticket ${TICKET_REPOSITORY}#7: wait: the next part waits for an open part`])

  const afterSecond = scenario({ tickets: [ticket(7, { comments: twoParts })], routes: [mergedRoute([merged(40, "chore/ticket-7-part-2", "Remaining: Part 1")])] })
  await afterSecond.run()
  same("drive.mjs: once Part 2 merges, Part 1 starts", started(afterSecond), ["chore/ticket-7-part-1"])

  const chain = [part(1, 3, "Needs: Part 2"), part(2, 3, "Needs: Part 3"), part(3, 3)]
  const chainFirst = scenario({ tickets: [ticket(7, { comments: chain })] })
  await chainFirst.run()
  const chainSecond = scenario({ tickets: [ticket(7, { comments: chain })], routes: [mergedRoute([merged(40, "chore/ticket-7-part-3", "Remaining: Part 2; Part 1")])] })
  await chainSecond.run()
  const chainThird = scenario({ tickets: [ticket(7, { comments: chain })], routes: [mergedRoute([merged(40, "chore/ticket-7-part-3", "Remaining: Part 2; Part 1"), merged(41, "chore/ticket-7-part-2", "Remaining: Part 1")])] })
  await chainThird.run()
  same("drive.mjs: a transitive Needs chain to higher numbers runs in Needs order", [started(chainFirst), started(chainSecond), started(chainThird)], [["chore/ticket-7-part-3"], ["chore/ticket-7-part-2"], ["chore/ticket-7-part-1"]])

  const withMiddle = [part(1, 3, "Needs: Part 3"), part(2, 3), part(3, 3)]
  const middleFirst = scenario({ tickets: [ticket(7, { comments: withMiddle })] })
  await middleFirst.run()
  const middleSecond = scenario({ tickets: [ticket(7, { comments: withMiddle })], routes: [mergedRoute([merged(40, "chore/ticket-7-part-3", "Remaining: Part 1; Part 2")])] })
  await middleSecond.run()
  const middleThird = scenario({ tickets: [ticket(7, { comments: withMiddle })], routes: [mergedRoute([merged(40, "chore/ticket-7-part-3", "Remaining: Part 1; Part 2"), merged(41, "chore/ticket-7-part-1", "Remaining: Part 2")])] })
  await middleThird.run()
  same("drive.mjs: an undone middle part that waits on Part 1 does not stop Part 3, which Part 1 needs", [started(middleFirst), started(middleSecond), started(middleThird)], [["chore/ticket-7-part-3"], ["chore/ticket-7-part-1"], ["chore/ticket-7-part-2"]])

  const cyclicTickets = [ticket(7, { comments: [part(1, 2, "Needs: Part 2"), part(2, 2, "Needs: Part 1")] })]
  const cyclic = scenario({ tickets: cyclicTickets })
  const editLabels = cyclic.env.github.editLabels
  cyclic.env.github.editLabels = async (key, number, change) => {
    await editLabels(key, number, change)
    if (key === "tickets" && number === 7) cyclicTickets[0].labels.push(...(change.add ?? []))
  }
  await cyclic.run()
  await cyclic.run()
  same("drive.mjs: a Needs cycle launches nothing, parks once and names the parts of the cycle", [
    started(cyclic),
    only(cyclic.calls, "editLabels").flatMap((entry) => entry[3].add ?? []),
    parkedComments(cyclic).length,
    /Part 1 -> Part 2 -> Part 1/.test(parkedComments(cyclic)[0] ?? ""),
    cyclic.messages.some((line) => line.includes("the next part waits for an open part")),
  ], [[], ["parked"], 1, true, false])

  const stemCycle = scenario({ tickets: [ticket(7, { comments: [part(1, 3, "Needs: Part 2"), part(2, 3, "Needs: Part 3"), part(3, 3, "Needs: Part 2")] })] })
  await stemCycle.run()
  same("drive.mjs: a Needs cycle after a stem names only the parts of the cycle", [
    started(stemCycle),
    parkedComments(stemCycle).length,
    /Part 2 -> Part 3 -> Part 2/.test(parkedComments(stemCycle)[0] ?? ""),
    /Part 1/.test(parkedComments(stemCycle)[0] ?? ""),
  ], [[], 1, true, false])

  const missingNeed = scenario({ tickets: [ticket(7, { comments: [part(1, 2, "Needs: Part 9"), part(2, 2)] })], routes: [mergedRoute([merged(40, "chore/ticket-7-part-2", "Remaining: Part 1")])] })
  const missingLines = (await missingNeed.run()).lines
  T("drive.mjs: a missing Needed part with no open part does not claim to wait for an open part", !missingLines.some((line) => line.includes("the next part waits for an open part")) && !missingNeed.messages.some((line) => line.includes("the next part waits for an open part")))

  const replacedSet = [part(1, 3, "Replaced by Part 3."), part(2, 3, "Needs: Part 1"), part(3, 3)]
  const replacedOpen = scenario({ tickets: [ticket(7, { comments: replacedSet })] })
  await replacedOpen.run()
  const replacedDone = scenario({ tickets: [ticket(7, { comments: replacedSet })], routes: [mergedRoute([merged(40, "chore/ticket-7-part-3", "Remaining: Part 2\nPart remaining: none")])] })
  await replacedDone.run()
  same("drive.mjs: a part that needs a replaced part waits until the replacing part merges, and the replaced part never starts", [started(replacedOpen), started(replacedDone)], [["chore/ticket-7-part-3"], ["chore/ticket-7-part-2"]])
  const replacedAfterMerge = scenario({ tickets: [ticket(7, { comments: replacedSet })], routes: [mergedRoute([merged(41, "chore/ticket-7-part-1", "Remaining: Part 3\nPart remaining: rest")])] })
  await replacedAfterMerge.run()
  same("drive.mjs: a replaced part with an earlier merged rest stays open while its replacing part is open, so the part that needs it waits", started(replacedAfterMerge), ["chore/ticket-7-part-3"])
  const chainSet = [part(1, 3, "Replaced by Part 2."), part(2, 3, "Replaced by Part 3."), part(3, 3)]
  const chainOpen = scenario({ tickets: [ticket(7, { comments: chainSet })] })
  await chainOpen.run()
  same("drive.mjs: a replaced part that names a replaced part starts neither, and only the last part of the chain starts", started(chainOpen), ["chore/ticket-7-part-3"])

  const replacedReplan = scenario({ tickets: [ticket(7, { comments: replacedSet })], localBranches: ["chore/ticket-7-part-3"] })
  writeFileSync(join(replacedReplan.env.stateDir, "pushes.json"), json([{ repoKey: "ui", branch: "chore/ticket-7-part-3", ticketNumber: 7, partNumber: 3, prNumber: null, overCap: ["size-over-cap:500"], head: HEAD, finishedAt: "2026-11-19T10:30:00.000Z", worktree: null, sessionId: null, shas: [HEAD], gate: null }]))
  await replacedReplan.run()
  same("drive.mjs: the replan order lists no replaced part under Merged parts while its replacing part is open", replacedReplan.launched.map((entry) => [entry.worktree, /Merged parts: ([^.]*)\./.exec(entry.order)?.[1]]), [["/r/orbit-worktrees/ui/chore-ticket-7-replan", "none"]])

  const chainedMissing = scenario({ tickets: [ticket(7, { comments: [part(1, 2, "Needs: Part 2"), part(2, 2, "Needs: Part 9")] })] })
  const chainedLines = (await chainedMissing.run()).lines
  same("drive.mjs: a chain that ends in a missing Needed part names the part that needs it", chainedLines.find((line) => line.startsWith(`ticket ${TICKET_REPOSITORY}#7:`)), `ticket ${TICKET_REPOSITORY}#7: wait: Part 2 waits for missing Part 9`)
}

/** A ticket whose last merged pull request left `remaining`, ticked over runs of release.yml on main. Each wait find gives the next of `answers`. */
const waitScene = (remaining, answers, { number = 7, pullNumber = 30, mergedAt = "2026-11-30T01:45:49Z", sha = HEAD, runIds = [100, 101] } = {}) => {
  const merged = { number: pullNumber, body: `Tracks ${TICKET_REPOSITORY}#${number}\n\nRemaining: ${remaining}`, mergedAt, headRefName: `chore/ticket-${number}`, mergeCommit: { oid: sha } }
  const runs = []
  const addRun = () => runs.unshift({ databaseId: runIds[runs.length], attempt: 1, status: "completed", conclusion: "success", headSha: sha, createdAt: new Date(Date.parse(mergedAt) + (runs.length + 1) * 3600 * 1000).toISOString() })
  const live = [ticket(number, { labels: ["repo:api", "Improvement"], repoKey: "api" })]
  const scene = scenario({ tickets: live, routes: [["--state merged", () => json([merged])], ["actions/workflows", json({ workflows: [{ name: "Release API", path: ".github/workflows/release.yml" }] })], ["--workflow release.yml", () => json(runs)]] })
  keepWrites(scene, live)
  scene.env.github.updatePullBody = async (key, number, body) => { merged.body = body }
  scene.env.worker.launch = (options) => { scene.launched.push(options); writeFileSync(options.logFile, answerLine(answers.shift())); return Promise.resolve(clean) }
  const written = (kind) => only(scene.calls, "comment").filter((entry) => entry[3].startsWith(marked(kind, "")))
  const ticks = async () => {
    while (runs.length < runIds.length) {
      addRun()
      await scene.run()
      await scene.run()
    }
  }
  return { scene, merged, live, written, ticks }
}

const unmeetableWaitCases = async () => {
  const WAIT = "wait: api release.yml: read that the `a; b` eval passes"
  const unmeetable = waitScene(`${WAIT}; owner-work: read the log`, ["Unmeetable: no job runs the eval", "Pending: a second find must not start"])
  await unmeetable.ticks()
  const notes = unmeetable.written("wait-unreadable")
  same("drive: an Unmeetable wait find rewrites the item as owner-work with the same text", unmeetable.merged.body.split("\n").at(-1), `Remaining: ${WAIT.replace("wait:", "owner-work:")}; owner-work: read the log`)
  same("drive: an Unmeetable wait find comments once on the merged pull request with the reason", [notes.length, notes[0]?.[2], notes[0]?.[3].includes("no job runs the eval")], [1, 30, true])
  same("drive: an Unmeetable wait find gives the ticket the label owner-work and starts no find for a new run", [unmeetable.live[0].labels.includes("owner-work"), unmeetable.scene.launched.length], [true, 1])

  const pending = waitScene(WAIT, ["Pending: the job was skipped", "Pending: the job was skipped"])
  await pending.ticks()
  same("drive: a Pending wait find still keeps the wait item and finds again on a new run", [pending.scene.launched.length, pending.merged.body.includes(WAIT), pending.written("wait-pending").length], [2, true, 2])
  const failed = waitScene(WAIT, ["Failed: the eval step failed"])
  await failed.ticks()
  same("drive: a Failed wait find still parks the ticket", [failed.scene.launched.length, failed.live[0].labels.includes("parked"), failed.merged.body.includes(WAIT)], [1, true, true])
  const measured = waitScene(WAIT, ["Measured: passed on run 100"])
  await measured.ticks()
  same("drive: a Measured wait find still closes the ticket", [measured.scene.launched.length, only(measured.scene.calls, "closeTicket").length > 0, measured.merged.body.includes(WAIT)], [1, true, true])

  // A release check that no job runs stays unread on every run, so the finds must stop at the first Unmeetable answer and not at the 14 day window.
  const REAL_WAIT = "wait: api release.yml: after a staging release of the merge commit, the `log-both` must-pass cases pass 3 of 3 attempts on api-staging with the `change-plan` path"
  const real = waitScene(
    REAL_WAIT,
    ["Pending: the eval did not run", "Pending: the eval did not run", "Unmeetable: no `release.yml` job runs it", "Pending: a fourth find must not start"],
    { number: 2707, pullNumber: 1300, mergedAt: "2026-12-12T21:47:47Z", sha: "39f8952a039b6d8f4bacfa9d5b1c5233bd6a8efb", runIds: [49044427067, 49046020624, 49049982810, 49050000000] },
  )
  await real.ticks()
  same("drive: the replay of a release wait that no job runs starts 3 finds, none after the Unmeetable answer", [real.scene.launched.length, real.written("wait-unreadable").length, real.written("wait-pending").length], [3, 1, 2])
  same("drive: the replay moves the real item to owner-work and labels the ticket", [real.merged.body.split("\n").at(-1), real.live[0].labels.includes("owner-work")], [`Remaining: ${REAL_WAIT.replace("wait:", "owner-work:")}`, true])
}

/** A real repository where main deletes a line after the branch starts: the gate review checkout holds the merge that CI tests. */
const gateMergeCases = async () => {
  const name = "drive: checkoutGateMerge"
  const repo = join(root, "drive-gate-merge")
  const worktree = join(root, "drive-gate-merge-wt")
  mkdirSync(repo, { recursive: true })
  const run = (...args) => spawnSync("git", ["-C", repo, "-c", "user.email=g@o.test", "-c", "user.name=G", "-c", "commit.gpgsign=false", ...args], { encoding: "utf8" })
  const ok = (...args) => {
    const result = run(...args)
    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`)
    return result.stdout.trim()
  }
  const commit = (file, text) => {
    writeFileSync(join(repo, file), text)
    ok("add", file)
    ok("commit", "-q", "-m", file)
    return ok("rev-parse", "HEAD")
  }
  ok("init", "-q", "--initial-branch=main")
  commit("a.txt", "keep\nold-field\n")
  ok("checkout", "-q", "-b", "fix/branch")
  const head = commit("b.txt", "added\n")
  ok("checkout", "-q", "main")
  const baseTip = commit("a.txt", "keep\n")
  ok("update-ref", "refs/remotes/origin/main", baseTip)
  const read = (file) => { try { return readFileSync(join(worktree, file), "utf8") } catch { return null } }
  const inTree = (...args) => spawnSync("git", ["-C", worktree, ...args], { encoding: "utf8" })

  const first = await checkoutGateMerge({ repoPath: repo, worktree, listed: false, baseRef: "main", headSha: head })
  same(`${name}: a new worktree holds the branch file and no line that main deleted`, [read("b.txt"), read("a.txt")], ["added\n", "keep\n"])
  same(`${name}: the checkout is a detached merge commit of the head and the base tip`, [inTree("rev-parse", "HEAD").stdout.trim() === first, ok("rev-parse", `${first}^1`), ok("rev-parse", `${first}^2`), inTree("symbolic-ref", "-q", "HEAD").status], [true, head, baseTip, 1])
  same(`${name}: the diff of the base and the head still shows only the change of the branch`, ok("diff", "--name-only", `${ok("merge-base", baseTip, head)}...${head}`), "b.txt")

  // A second head on the listed worktree: the checkout moves to its merge, and an untracked file of the first review is gone.
  ok("checkout", "-q", "-b", "fix/other", head)
  const other = commit("c.txt", "other\n")
  ok("checkout", "-q", "main")
  writeFileSync(join(worktree, "stray.txt"), "left behind\n")
  const second = await checkoutGateMerge({ repoPath: repo, worktree, listed: true, baseRef: "main", headSha: other })
  same(`${name}: a second call on the listed worktree gives the merge of the other head`, [second !== first, read("c.txt"), read("b.txt"), read("a.txt"), read("stray.txt")], [true, "other\n", "added\n", "keep\n", null])

  // A head that conflicts with its base throws an error that names the conflict.
  ok("checkout", "-q", "-b", "fix/conflict", "main~1")
  const clash = commit("a.txt", "keep\nconflicting\n")
  ok("checkout", "-q", "main")
  const failure = await thrown(() => checkoutGateMerge({ repoPath: repo, worktree, listed: true, baseRef: "main", headSha: clash }))
  same(`${name}: a head that conflicts with its base throws and names the conflict`, [/CONFLICT \(content\): Merge conflict in a\.txt/.test(failure), failure.includes(clash), read("c.txt")], [true, true, "other\n"])
}

const driveUnit = async () => {
  await gateMergeCases()
  await missingWorktreePushCases()
  await retargetSizeCases()
  await lockedChangeCases()
  ticketIsFinishedCases()
  await partNeedsCases()
  await driverUnit()
  await alertFindingCases()
  await unmeetableWaitCases()
}

const UNITS = { "drive.mjs": driveUnit, "lib/driver-pin.mjs": pinUnit, "lib/hq-record.mjs": hqRecordUnit, "lib/notice-text.mjs": noticeTextUnit, "lib/config.mjs": configUnit, "lib/github.mjs": githubUnit, "lib/worker.mjs": workerUnit, "lib/order.mjs": orderUnit }

export const cases = async () => {
  for (const unit of Object.values(UNITS)) await unit()
}

/** The incremental ticket read: one full read, then only the tickets that changed, and a full read again after 10 minutes or a restart. */
const ticketReaderCases = async (seams) => {
  const N = "lib/github.mjs"
  const MIN = 60 * 1000
  const fixture = FIXTURE.tickets.response.data.repository.issues.nodes
  const issueOf = (number, extra = {}) => ({ ...structuredClone(fixture.find((node) => node.number === number)), state: "OPEN", ...extra })
  const labelsOf = (...names) => ({ nodes: names.map((name) => ({ name })) })
  const page = (nodes) => json({ data: { repository: { issues: { pageInfo: { hasNextPage: false, endCursor: null }, nodes } } } })
  let changes = []
  let failing = false
  const route = scripted([
    ["DriveChangedTickets", () => { if (failing) throw new Error("gh api graphql failed: HTTP 502"); return page(changes) }],
    ["DriveTickets", () => json(FIXTURE.tickets.response)],
  ])
  const queries = () => route.calls.map((call) => (call.text.includes("DriveChangedTickets") ? "changed" : "full"))
  let clock = Date.parse("2026-12-09T12:00:00Z")
  const read = ticketReader({ now: () => clock })
  const numbers = (tickets) => tickets.map((ticket) => ticket.number)
  const ALL = [2183, 2186, 2187, 2191, 2125]

  same(`${N}: the first ticket read of a reader is a full read`, [numbers(await read(seams(route.run))), queries()], [ALL, ["full"]])
  clock += MIN
  const idle = await read(seams(route.run))
  const idleCall = route.calls.at(-1)
  same(`${N}: a read with no change asks for the changed tickets only and returns the cache`, [numbers(idle), queries().slice(1)], [ALL, ["changed"]])
  same(`${N}: the changed read asks since 2 minutes before the last read, 10 tickets a page, open and closed`, [idleCall.text.includes(`since=${new Date(clock - 3 * MIN).toISOString()}`), idleCall.text.includes("first: 10"), idleCall.text.includes("states: [OPEN, CLOSED]")], [true, true, true])

  clock += MIN
  changes = [issueOf(2183, { title: "Changed title", labels: labelsOf("repo:ui", "Bug", "priority:first") })]
  const labelled = await read(seams(route.run))
  same(`${N}: a ticket that gains a label shows the label at the next read and keeps its place`, [numbers(labelled), labelled[0].title, labelled[0].labels.includes("priority:first")], [ALL, "Changed title", true])
  changes = [issueOf(2183, { labels: labelsOf("repo:ui", "Bug") })]
  same(`${N}: a ticket that loses a label shows the new labels`, (await read(seams(route.run)))[0].labels, ["repo:ui", "Bug"])

  changes = []
  const handed = await read(seams(route.run))
  handed[0].title = "Changed by the caller"
  same(`${N}: a change to the returned list leaves the cache as it was`, (await read(seams(route.run)))[0].title, fixture[0].title)

  changes = [issueOf(2186, { state: "CLOSED" })]
  const closed = await read(seams(route.run))
  same(`${N}: a ticket that closes leaves the cache`, numbers(closed), [2183, 2187, 2191, 2125])
  same(`${N}: a ticket that closed is no open blocker of the tickets that it blocked`, closed.find((ticket) => ticket.number === 2187).blockedBy.map((blocker) => [blocker.number, blocker.open]), [[2186, false]])
  changes = [issueOf(2186, { state: "CLOSED" }), issueOf(2183, { number: 9999, state: "CLOSED" })]
  same(`${N}: a closed ticket that the cache never held, and one that closed again, change nothing`, numbers(await read(seams(route.run))), [2183, 2187, 2191, 2125])

  changes = [issueOf(2186, { number: 2300, createdAt: "2026-12-09T11:00:00Z" })]
  same(`${N}: a new ticket goes last`, numbers(await read(seams(route.run))), [2183, 2187, 2191, 2125, 2300])

  const before = route.calls.length
  failing = true
  const failure = await thrown(() => read(seams(route.run)))
  failing = false
  changes = []
  same(`${N}: a failed changed read throws, and the next read still has the board`, [/HTTP 502/.test(failure), route.calls.length - before, numbers(await read(seams(route.run)))], [true, 1, [2183, 2187, 2191, 2125, 2300]])

  clock += 10 * MIN
  const refreshed = await read(seams(route.run))
  same(`${N}: a read 10 minutes after the last full read is a full read`, [numbers(refreshed), queries().at(-1)], [ALL, "full"])
  clock += 9 * MIN
  await read(seams(route.run))
  same(`${N}: a read 9 minutes after a full read is a changed read`, queries().at(-1), "changed")
  const restarted = ticketReader({ now: () => clock })
  await restarted(seams(route.run))
  same(`${N}: a new reader (a restart) reads every ticket`, queries().at(-1), "full")

  changes = [issueOf(2186, { labels: labelsOf("repo:ui", "Improvement", "priority:first") })]
  const blocker = (await read(seams(route.run))).find((ticket) => ticket.number === 2187).blockedBy[0]
  same(`${N}: a blocker that changed its labels updates the tickets that it blocks`, [blocker.number, blocker.open, blocker.labels.includes("priority:first")], [2186, true, true])

  const manyPages = scripted([
    ["after=changed-1", () => page([issueOf(2186)])],
    ["DriveChangedTickets", () => json({ data: { repository: { issues: { pageInfo: { hasNextPage: true, endCursor: "changed-1" }, nodes: [issueOf(2183, { title: "First page" })] } } } })],
    ["DriveTickets", () => json(FIXTURE.tickets.response)],
  ])
  const paged = ticketReader({ now: () => clock })
  await paged(seams(manyPages.run))
  clock += MIN
  same(`${N}: more than 10 changed tickets read the next page of the changed read`, [(await paged(seams(manyPages.run)))[0].title, manyPages.calls.filter((call) => call.text.includes("DriveChangedTickets")).length], ["First page", 2])
}
