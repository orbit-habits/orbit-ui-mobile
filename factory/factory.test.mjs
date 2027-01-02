import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { agentEnvironment, agyQuota, codexWeek, commandOf, inputOf, isLate, isLost, readEvents, runAgent, treeOf } from "./agent.mjs"
import { apiEnvironment, flowRuns, slotOf, startOnce, stop, webEnvironment } from "./app.mjs"
import { apiResults, backToBranches, flowsOf, needsFlow, oldCodeOf, scriptTestsOf, testFilter } from "./proof.mjs"
import { evaluated, inWindow, newestGreen, nextMobile, nightOf, pace, phonePlan, productionTarget, REVIEW_STEP, servedCommit, stagedApp } from "./release.mjs"
import { accountFor, blockersOf, dayLine, decided, findLabels, findsOf, handOver, isAlreadyDone, isRisky, modelsOf, placeFor, poolOf, loadedBy, queueOf, reasonOf, productionDue, restartsNow, verdictOf, weekOf, failedNow, waitsForRelease } from "./run.mjs"
import { config, retryFetch, sleep } from "./shared.mjs"
import { buildLimits, inFlight, parkWork, phoneEnvironment } from "./run.mjs"

test("the phone queue reaches the worker and proof without losing existing options", () => {
  const script = fileURLToPath(import.meta.url)
  assert.deepEqual(phoneEnvironment(""), {})
  assert.throws(() => phoneEnvironment(script + ".absent"))
  const shared = phoneEnvironment(script, "--no-warnings")
  assert.equal(agentEnvironment({}, shared).NODE_OPTIONS, "--no-warnings --import=" + import.meta.url)
  for (const session of [null, "saved"]) {
    const cmd = commandOf({engine: "codex", home: "/tmp", managed: shared, session, slot: 3})
    assert.ok(cmd.args.includes("shell_environment_policy.set.NODE_OPTIONS=" + JSON.stringify(shared.NODE_OPTIONS)))
  }
})

test("local work has a separate limit from jobs waiting for remote checks", () => {
  const limits = { slots: 7, localJobs: 4, used: [0, 1, 2, 3] }
  assert.equal(placeFor(limits), undefined)
  assert.equal(placeFor({ ...limits, waiting: 1 }), 4)
  assert.equal(placeFor({ ...limits, used: [0, 1, 2, 3, 4, 5, 6], waiting: 5 }), undefined)
  assert.equal(placeFor({ ...limits, used: [5, 6, 3], old: 1 }), 1)
  assert.deepEqual(buildLimits(4, 18, { GOMAXPROCS: "2" }), { DOTNET_PROCESSOR_COUNT: "4", GOMAXPROCS: "2", RAYON_NUM_THREADS: "4" })
  assert.equal(buildLimits(4, 2, {}).DOTNET_PROCESSOR_COUNT, "1")
})

test("a technical retry keeps edits, clears stale completion and checks dependencies again", t => {
  const dir = mkdtempSync(join(tmpdir(), "park-work-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const branch = "feature/ticket-1-example"
  writeFileSync(join(dir, "work.json"), JSON.stringify({ branch, attempt: 2, session: { id: "old" } }))
  writeFileSync(join(dir, "result.json"), JSON.stringify({ status: "done" }))
  assert.equal(inFlight(dir), true)
  assert.equal(parkWork(dir, "no checkout"), false)
  for (const name of ["ui", "api", "landing"]) {
    mkdirSync(join(dir, name))
    writeFileSync(join(dir, name, ".git"), "linked")
  }
  writeFileSync(join(dir, "ui", "edit"), "work in progress")
  assert.equal(parkWork(dir, "test timed out"), true)
  const saved = JSON.parse(readFileSync(join(dir, "work.json"), "utf8"))
  assert.equal(saved.branch, branch)
  assert.equal(saved.attempt, 2)
  assert.equal(saved.session, null)
  assert.match(saved.reason, /test timed out/)
  assert.equal(readFileSync(join(dir, "ui", "edit"), "utf8"), "work in progress")
  assert.equal(existsSync(join(dir, "result.json")), false)
  assert.equal(inFlight(dir), false)
  const jobs = [ticket(1, [], "Blocked by #2"), ticket(2)]
  assert.deepEqual(queueOf(jobs, new Set(), () => inFlight(dir)).map(x => x.number), [2])
  assert.deepEqual(queueOf(jobs.slice(0, 1), new Set(), () => inFlight(dir)).map(x => x.number), [1])
  writeFileSync(join(dir, "ship.json"), "{}")
  assert.equal(parkWork(dir, "pending review"), false)
  assert.equal(inFlight(dir), true)
})

const ticket = (number, labels = [], body = "") => ({ number, title: `t${number}`, body, labels: labels.map((name) => ({ name })) })

test("a transient fetch timeout retries, but a denial does not", () => {
  assert.equal(retryFetch({stderr: "Recv failure: Operation timed out"}), true)
  assert.equal(retryFetch({stderr: "cannot lock ref"}), true)
  assert.equal(retryFetch({stderr: "authentication failed"}), false)
})

test("the queue takes priority first, then bugs, then the oldest", () => {
  const queue = queueOf([ticket(1), ticket(2, ["Bug"]), ticket(3, ["priority:first"]), ticket(4)])
  assert.deepEqual(queue.map(({ number }) => number), [3, 2, 1, 4])
})

test("a find goes to the front only when it stops a person", () => {
  assert.deepEqual(findLabels({ repo: "ui", blocks: true }), ["repo:ui", "priority:first"])
  assert.deepEqual(findLabels({ repo: "api", blocks: false }), ["repo:api"])
  assert.deepEqual(findLabels({ repo: "other" }), [])
})

test("a find that is one sentence, or that has no title, is filed all the same", () => {
  assert.deepEqual(findsOf({ found: ["The tray stays disabled", { title: "A", body: "steps", repo: "ui" }, { body: "First line\nmore" }, { title: "B" }, {}, null, ""] }), [
    { title: "The tray stays disabled", body: "The tray stays disabled" },
    { title: "A", body: "steps", repo: "ui" },
    { title: "First line", body: "First line\nmore" },
    { title: "B", body: "B" },
  ])
  assert.deepEqual([findsOf({}), findsOf(undefined), findsOf({ found: "none" })], [[], [], []])
})

test("a ticket that a launch ticket waits for goes first", () => {
  const queue = queueOf([ticket(1, ["Bug"]), ticket(2, ["priority:first"], "Blocked by #3"), ticket(3, [], "Blocked by #4"), ticket(4)])
  assert.deepEqual(queue.map(({ number }) => number), [4, 1])
})

test("work that already began goes to its end, also when a blocker came later", () => {
  const tickets = [ticket(1, ["priority:first"]), ticket(2, [], "Blocked by #1"), ticket(3, [], "Blocked by #1"), ticket(4, ["needs:owner"])]
  assert.deepEqual(queueOf(tickets, new Set(), (number) => number === 2 || number === 4).map(({ number }) => number), [2, 1])
})

test("the queue leaves a ticket that waits for the owner or for an open blocker", () => {
  const queue = queueOf([ticket(1, ["needs:owner"]), ticket(3, [], "Blocked by: #4"), ticket(4), ticket(5, [], "Blocked by: #99")], new Set([4]))
  assert.deepEqual(queue.map(({ number }) => number), [5])
  assert.deepEqual(blockersOf({ body: "text\nBlocked by #7 and #8\nsee #9", blockedBy: { nodes: [{ number: 6 }] } }), [6, 7, 8])
})

test("the queue retries after the scheduler deadline without an owner action", () => {
  const failed = { 1: 1000, 2: 3000 }
  assert.deepEqual(failedNow(failed, 2000), [2])
  const tickets = [ticket(1), ticket(2)]
  assert.deepEqual(queueOf(tickets, new Set(failedNow(failed, 2000))).map(({ number }) => number), [1])
  assert.deepEqual(queueOf(tickets, new Set(failedNow(failed, 4000))).map(({ number }) => number), [1, 2])
})

test("a ticket starts only when the merge that it needs is in the web, in the API and in both public stores", async () => {
  const blocker = (labels, closedAt = "2026-12-27T10:00:00Z") => ({ blockedBy: { nodes: [{ number: 1, closedAt, labels: { nodes: labels.map((name) => ({ name })) } }] } })
  const asked = []
  const released = ({ store = "1.3.240", at = "2026-12-28T01:00:00Z" } = {}) => ({
    store: async () => store,
    commitTime: async (repository, environment, task, version) => {
      asked.push([repository, environment, task, version])
      return at && (version === null || version === "1.3.240") ? Date.parse(at) : null
    },
  })
  const stage = blocker(["repo:ui", "deploy-first:production/deploy", "deploy-first:production/ios-release"])
  assert.equal(await waitsForRelease(stage, released()), false)
  assert.deepEqual(asked, [["orbit-habits/orbit-ui-mobile", "production", "deploy", null], ["orbit-habits/orbit-ui-mobile", "production", "ios-release", "1.3.240"]])
  assert.equal(await waitsForRelease(stage, released({ store: "1.3.231" })), true)
  assert.equal(await waitsForRelease(stage, released({ at: "2026-12-27T09:00:00Z" })), true)
  assert.equal(await waitsForRelease(stage, released({ at: null })), true)
  assert.equal(await waitsForRelease(blocker(["repo:ui"]), released({ at: null })), false)
  assert.equal(await waitsForRelease(blocker(["repo:api", "deploy-first:production/deploy"], null), released({ at: null })), false)
  assert.equal(await waitsForRelease({ blockedBy: null }, released({ at: null })), false)
})

test("only sign-in, money and the database get a second agent", () => {
  assert.equal(isRisky(["src/Orbit.Infrastructure/Migrations/2026_AddX.cs"]), true)
  assert.equal(isRisky(["apps/web/app/(auth)/login/page.tsx"]), true)
  assert.equal(isRisky(["apps/mobile/lib/purchase-store.ts"]), true)
  assert.equal(isRisky(["apps/web/components/habits/habit-row.tsx", "apps/web/__tests__/auth/login.test.tsx"]), false)
})

test("an account at its limit or with no free place is skipped", () => {
  const accounts = [{ name: "a", agents: 2 }, { name: "b", agents: 2 }]
  assert.equal(accountFor(accounts, { a: 1 }, {}).name, "a")
  assert.equal(accountFor(accounts, { a: 2 }, {}).name, "b")
  assert.equal(accountFor(accounts, { a: 1, b: 0 }, { b: 2000 }, 1000).name, "a")
  assert.equal(accountFor(accounts, { a: 2, b: 2 }, {}), null)
})

test("an account rests while it is over one seventh of its week for each day that began", () => {
  const day = 86_400_000
  const resetsAt = 7 * day
  assert.equal(dayLine({ used: 0, resetsAt }), 0)
  assert.equal(dayLine({ used: 0.32, resetsAt }), 2 * day)
  assert.equal(dayLine({ used: 0.71, resetsAt }), 4 * day)
  assert.equal(dayLine({ used: 1, resetsAt }), resetsAt)
})

test("the engine stops an app from a checkout with no installed packages", () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "no-packages-")))
  for (const file of ["factory", "tools/lib"]) cpSync(fileURLToPath(new URL(`../${file}`, import.meta.url)), join(folder, file), { recursive: true })
  const { stderr } = spawnSync("node", [join(folder, "factory", "app.mjs"), "nothing"], { encoding: "utf8", env: { ...process.env, ORBIT_FACTORY_ROOT: folder } })
  assert.match(stderr, /^usage: /)
  rmSync(folder, { recursive: true })
})

test("an account works again at once when the config takes its day line away", async () => {
  const folder = mkdtempSync(join(tmpdir(), "pool-"))
  const chat = join(folder, "chat.json")
  writeFileSync(chat, JSON.stringify({ rateLimits: { seven_day: { used_percentage: 99, resets_at: Math.round(Date.now() / 1000) + 6 * 86_400 } } }))
  const first = { name: "pool-test-first", engine: "claude", agents: 1, chat }
  const second = { name: "pool-test-second", engine: "claude", agents: 1 }
  let accounts = [{ ...first, dayLine: true }, second]
  const said = []
  const pool = poolOf(() => ({ accounts, models: { claude: [{}, {}] } }), (text) => said.push(text))
  assert.equal((await pool.take()).name, second.name)
  assert.match(said.join(), /^pool-test-first used 99% of its week/)
  accounts = [first, second]
  assert.equal((await pool.take()).name, first.name)
  rmSync(folder, { recursive: true })
})

test("a chat of the owner counts only on the same account and in a live week", () => {
  assert.equal(weekOf({ used: 0.6, resetsAt: 9 }, { used: 0.7, resetsAt: 9 }, 1).used, 0.7)
  assert.equal(weekOf({ used: 0.6, resetsAt: 9 }, { used: 0.7, resetsAt: 8 }, 1).used, 0.6)
  assert.equal(weekOf({ used: 0.6, resetsAt: 1 }, { used: 0.1, resetsAt: 8 }, 2).used, 0.1)
  assert.equal(weekOf({ used: 0.6, resetsAt: 1 }, null, 2), null)
})

test("an account with one model takes only first attempts", async () => {
  const accounts = [{ name: "one", engine: "agy", agents: 9 }, { name: "two", engine: "claude", agents: 9 }]
  const settings = { accounts, models: { one: [{ model: "a" }], claude: [{ model: "b" }, { model: "c" }] } }
  assert.equal(modelsOf(settings, accounts[1])[1].model, "c")
  const pool = poolOf(() => settings)
  assert.equal((await pool.take(undefined, 0)).name, "one")
  assert.equal((await pool.take("one", 1)).name, "two")
})

test("each quota of agy gives its week, and an empty window gives the time of its reset", () => {
  const bucket = (window, remaining_fraction, reset_time) => ({ window, remaining_fraction, reset_time })
  const groups = [
    { name: "Gemini Models", buckets: [bucket("weekly", 0.7, "2030-01-05T00:00:00Z"), bucket("5h", 0, "2030-01-01T05:00:00Z")] },
    { name: "Claude and GPT models", buckets: [bucket("weekly", 1), bucket("5h", 1)] },
  ]
  const text = JSON.stringify({ command: { data: { groups } } })
  const gemini = agyQuota(text, "gemini-x")
  assert.equal(gemini.week.used.toFixed(2), "0.30")
  assert.equal(gemini.restUntil, Date.parse("2030-01-01T05:00:00Z"))
  assert.deepEqual(agyQuota(text, "claude-x"), { week: null, restUntil: null })
})

test("agy reads its prompt as an event and gives its answer or its error", () => {
  assert.deepEqual(JSON.parse(inputOf("agy", "go\nnow")), { event: "user", message: { content: "go\nnow" } })
  assert.equal(inputOf("claude", "go"), "go")
  const start = JSON.stringify({ event: "init", conversation_id: "s" })
  const end = (result) => JSON.stringify({ event: "result", result: { conversation_id: "s", ...result } })
  assert.deepEqual(readEvents("agy", [start, end({ status: "SUCCESS", response: "ok" })]), { session: "s", text: "ok", failed: null, restUntil: null, week: null })
  assert.equal(readEvents("agy", [start, end({ status: "ERROR", error: "RESOURCE_EXHAUSTED (code 429)" })], 0).restUntil, 30 * 60 * 1000)
  assert.equal(isLost("MODEL_CAPACITY_EXHAUSTED"), true)
  assert.equal(isLost("NOT_FOUND (code 404): Requested entity was not found."), true)
  assert.equal(isLost("UNAVAILABLE (code 503): The service is currently unavailable."), true)
  assert.equal(isLost("INVALID_ARGUMENT (code 400): The prompt is too long."), false)
})

test("both engines give the used share of the week", () => {
  const event = { type: "rate_limit_event", rate_limit_info: { status: "allowed", unifiedWindows: { seven_day: { utilization: 0.32, resetsAt: 50 } } } }
  assert.deepEqual(readEvents("claude", [JSON.stringify(event)]).week, { used: 0.32, resetsAt: 50_000 })
  const line = '"primary":{"used_percent":84.0,"window_minutes":300,"resets_at":9},"secondary":{"used_percent":14.0,"window_minutes":10080,"resets_at":50}'
  assert.deepEqual(codexWeek(line), { used: 0.14, resetsAt: 50_000 })
  assert.equal(codexWeek(""), null)
})

test("only a required check decides a pull request", () => {
  const pull = (checks, more = {}) => ({ state: "OPEN", mergeable: "MERGEABLE", checks, ...more })
  assert.equal(verdictOf(pull([{ isRequired: false, conclusion: "FAILURE" }])), "waiting")
  assert.equal(verdictOf(pull([{ isRequired: true, conclusion: "FAILURE" }])), "failed")
  assert.equal(verdictOf(pull([], { mergeable: "CONFLICTING" })), "conflict")
  assert.equal(verdictOf(pull([], { state: "MERGED" })), "merged")
})

test("a failed command shows its error output in the reason of a stopped run", () => {
  const failed = Object.assign(new Error(`Command failed: gh pr create --body ${"x".repeat(600)}\n`), { stderr: "a pull request for branch \"b\" already exists:\nhttps://github.com/o/r/pull/1\n" })
  assert.match(reasonOf(failed), /already exists:\nhttps:\/\/github.com\/o\/r\/pull\/1$/)
  assert.ok(reasonOf(failed).length < 420)
  assert.equal(reasonOf(new Error("the review still blocks")), "the review still blocks")
})

test("a pull request is stalled ten minutes after auto-merge is on and its last required check ended", () => {
  const pull = (enabledAt, { mergeStateStatus = "CLEAN", checks = [] } = {}) => ({ state: "OPEN", mergeable: "MERGEABLE", mergeStateStatus, checks, autoMergeRequest: { enabledAt } })
  const now = Date.parse("2026-12-21T07:28:43Z")
  assert.equal(verdictOf(pull("2026-12-21T07:04:53Z"), now), "stalled")
  assert.equal(verdictOf(pull("2026-12-21T07:25:00Z"), now), "waiting")
  assert.equal(verdictOf(pull("2026-12-21T07:04:53Z", { mergeStateStatus: "BLOCKED" }), now), "waiting")
  const lateCheck = [{ isRequired: true, conclusion: "SUCCESS", completedAt: "2026-12-21T07:28:30Z" }, { isRequired: false, conclusion: "SUCCESS", completedAt: "2026-12-21T06:00:00Z" }]
  assert.equal(verdictOf(pull("2026-12-21T07:04:53Z", { checks: lateCheck }), now), "waiting")
  const earlyCheck = [{ isRequired: true, state: "SUCCESS", createdAt: "2026-12-21T07:10:00Z" }]
  assert.equal(verdictOf(pull("2026-12-21T07:04:53Z", { checks: earlyCheck }), now), "stalled")
  assert.equal(verdictOf({ state: "OPEN", mergeable: "MERGEABLE", mergeStateStatus: "CLEAN", checks: [], autoMergeRequest: null }, now), "waiting")
})

test("Claude and Codex return the same result shape", () => {
  const claude = readEvents("claude", [JSON.stringify({ type: "result", session_id: "s", result: "ok", is_error: false })])
  const codex = readEvents("codex", [
    JSON.stringify({ type: "thread.started", thread_id: "s" }),
    JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "ok" } }),
    JSON.stringify({ type: "turn.completed", usage: {} }),
  ])
  assert.deepEqual(claude, codex)
  assert.deepEqual(claude, { session: "s", text: "ok", failed: null, restUntil: null, week: null })
})

test("a met limit rests the account until the reset that the engine names", () => {
  const limited = readEvents("claude", [
    JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 50 } }),
    JSON.stringify({ type: "result", session_id: "s", is_error: true, result: "limit" }),
  ])
  assert.equal(limited.restUntil, 50_000)
  const codex = readEvents("codex", [JSON.stringify({ type: "turn.failed", error: { message: "You've hit your usage limit." } })], 0)
  assert.equal(codex.restUntil, 30 * 60 * 1000)
})

test("an expired login rests the account, so the ticket goes to another account and keeps its attempts", () => {
  const failed = "Failed to authenticate: OAuth session expired and could not be refreshed"
  const signedOut = readEvents("claude", [JSON.stringify({ type: "result", session_id: "s", is_error: true, result: failed })], 0)
  assert.equal(signedOut.restUntil, 30 * 60 * 1000)
  assert.equal(signedOut.failed, failed)
})

test("a lost network or a busy model server does not end the work", () => {
  assert.equal(isLost("API Error: Can't reach the API server \u2014 check your internet or DNS (ENOTFOUND)"), true)
  assert.equal(isLost("API Error: 529 overloaded_error"), true)
  assert.equal(isLost("API Error: 400 the prompt is too long"), false)
  assert.equal(isLost("stopped after 240 minutes"), false)
  assert.equal(isLost(null), false)
})

test("only the time of a run is a late stop", () => {
  assert.equal(isLate("stopped after 240 minutes"), true)
  assert.equal(isLate("stopped after 0.03 minutes"), true)
  assert.equal(isLate("API Error: 529 overloaded_error"), false)
  assert.equal(isLate(null), false)
})

test("an agy agent that answers and never closes ends, and one with a silent command goes on", async () => {
  const folder = mkdtempSync(join(tmpdir(), "agy-"))
  const step = (type, state) => JSON.stringify({ event: "step_update", step_update: { conversation_id: "s", step_type: type, state } })
  const run = (events, end) => {
    writeFileSync(join(folder, "agy"), `#!/bin/sh\n[ "$1" = usage ] && exit 1\nprintf '%s\\n' ${events.map((event) => `'${event}'`).join(" ")}\n${end}\n`)
    chmodSync(join(folder, "agy"), 0o755)
    const account = { name: "agy-gemini", engine: "agy", agents: 1 }
    return runAgent({ account, model: "m", cwd: folder, prompt: "go", log: join(folder, "log.jsonl"), minutes: 0.1, silentMinutes: 0.01 })
  }
  const path = process.env.PATH
  process.env.PATH = `${folder}:${path}`
  try {
    const open = await run([step("tool", "DONE"), step("agent_response", "DONE")], "sleep 60")
    assert.deepEqual([open.session, open.failed], ["s", null])
    const busy = await run([step("agent_response", "DONE"), step("tool", "ACTIVE")], `sleep 2\necho '${JSON.stringify({ event: "result", result: { conversation_id: "s", status: "SUCCESS", response: "ok" } })}'`)
    assert.deepEqual([busy.text, busy.failed], ["ok", null])
  } finally {
    process.env.PATH = path
    rmSync(folder, { recursive: true, force: true })
  }
})

test("an agent on Claude or agy stops no process by a pattern", () => {
  const agy = commandOf({ engine: "agy", model: "m", cwd: "/w", session: "id" }).args
  assert.deepEqual(JSON.parse(agy[agy.indexOf("--settings") + 1]).permissions.deny, ["command(pkill)", "command(killall)"])
  assert.equal(agy.at(-1), "id")
  const { args } = commandOf({ engine: "claude", home: "~/x", model: "m", effort: "high", cwd: "/w", session: null })
  const from = args.indexOf("--disallowedTools")
  assert.deepEqual(args.slice(from + 1, from + 3), ["Bash(pkill:*)", "Bash(killall:*)"])
})

test("both engines resume a session", () => {
  const base = { home: "~/x", model: "m", effort: "high", cwd: "/w", session: "id" }
  assert.ok(commandOf({ ...base, engine: "claude" }).args.join(" ").includes("--resume id"))
  assert.deepEqual(commandOf({ ...base, engine: "codex" }).args.slice(0, 2), ["exec", "resume"])
  assert.equal(commandOf({ ...base, engine: "codex" }).args.at(-2), "id")
})

test("new and resumed Codex jobs get an isolated test browser, and intake has none", () => {
  const base = { engine: "codex", home: "~/x", model: "m", effort: "high", cwd: "/w", slot: "3" }
  for (const session of [null, "resume-id"]) {
    const { args } = commandOf({ ...base, session })
    assert.ok(args.includes("--ignore-user-config"))
    const browser = JSON.parse(args.find(s => s.startsWith("mcp_servers.playwright.args=")).split("args=")[1])
    assert.ok(browser.includes("--isolated") && browser.includes("--headless"))
    const allowed = browser[browser.indexOf("--allowed-origins") + 1].split(";")
    assert.ok(allowed.includes("http://localhost:" + slotOf(3).web))
    assert.ok(!allowed.includes("http://localhost:" + slotOf(4).web))
  }
  assert.deepEqual(commandOf({ ...base, tools: false }).args, ["app-server"])
})

test("an agent gets no GitHub, cloud or payment login", () => {
  const env = agentEnvironment({ PATH: "/bin", GH_TOKEN: "x", AWS_PROFILE: "x", STRIPE_KEY: "x", CLAUDECODE: "1" }, { CLAUDE_CONFIG_DIR: "/c" })
  assert.deepEqual(Object.keys(env).filter((name) => ["GH_TOKEN", "AWS_PROFILE", "STRIPE_KEY", "CLAUDECODE"].includes(name)), [])
  assert.equal(env.CLAUDE_CONFIG_DIR, "/c")
  assert.equal(env.GH_CONFIG_DIR, "/var/empty")
})

test("a run keeps its place, and a smaller number of places moves it or makes it wait", () => {
  assert.equal(placeFor({ slots: 6, used: [0, 1], old: 4 }), 4)
  assert.equal(placeFor({ slots: 6, used: [0, 4], old: 4 }), 1)
  assert.equal(placeFor({ slots: 2, used: [0], old: 5 }), 1)
  assert.equal(placeFor({ slots: 2, used: [], old: undefined }), 0)
  assert.equal(placeFor({ slots: 2, used: [0, 1], old: 5 }), undefined)
  assert.equal(placeFor({ slots: 2, used: [4, 5], old: 0 }), undefined)
})

test("two slots share no port, database or device", () => {
  const [a, b] = [slotOf(1), slotOf(2)]
  for (const key of Object.keys(a)) assert.notEqual(a[key], b[key])
  assert.throws(() => slotOf(10))
  assert.ok(apiEnvironment(a).ConnectionStrings__DefaultConnection.includes("orbit_factory_1"))
})

test("the web app of a slot takes its data and its live events from the API of that slot", () => {
  const slot = slotOf(3)
  const web = webEnvironment(slot)
  assert.equal(web.API_BASE, `http://localhost:${slot.api}`)
  assert.equal(web.NEXT_PUBLIC_EVENT_API_BASE, web.API_BASE)
})

test("a server that ignores the stop signal still stops", async () => {
  const state = mkdtempSync(join(tmpdir(), "factory-stop-"))
  const server = spawn("node", ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); console.log('on')"], { detached: true, stdio: ["ignore", "pipe", "ignore"] })
  await new Promise((on) => server.stdout.once("data", on))
  const ended = new Promise((done) => server.once("exit", (_, signal) => done(signal)))
  writeFileSync(join(state, "web.pid"), String(server.pid))
  stop({ state }, "web")
  assert.equal(await ended, "SIGKILL")
  assert.equal(existsSync(join(state, "web.pid")), false)
  rmSync(state, { recursive: true })
})

test("a stop ends a server that leaves at once, also before its parent reads its end", async () => {
  const state = mkdtempSync(join(tmpdir(), "stop-"))
  const server = spawn("node", ["-e", "setInterval(() => {}, 1000); console.log('on')"], { detached: true, stdio: ["ignore", "pipe", "ignore"] })
  await new Promise((on) => server.stdout.once("data", on))
  const ended = new Promise((done) => server.once("exit", (_, signal) => done(signal)))
  writeFileSync(join(state, "web.pid"), String(server.pid))
  stop({ state }, "web")
  assert.equal(await ended, "SIGTERM")
  assert.equal(existsSync(join(state, "web.pid")), false)
  rmSync(state, { recursive: true })
})

test("a stop ends a server that listens on the slot port with no pid file or a dead pid file", async () => {
  const state = mkdtempSync(join(tmpdir(), "stop-port-"))
  const children = []
  const listen = (ignoreTerm = false) =>
    new Promise((ready) => {
      const code = `${ignoreTerm ? "process.on('SIGTERM', () => {});" : ""} const s = require('node:http').createServer().listen(0, '127.0.0.1', () => console.log(s.address().port))`
      const child = spawn("node", ["-e", code], { detached: true, stdio: ["ignore", "pipe", "ignore"] })
      children.push(child)
      child.stdout.once("data", (chunk) => ready({ child, port: Number(String(chunk).trim()) }))
    })
  try {
    const first = await listen(false)
    const firstEnded = new Promise((done) => first.child.once("exit", (_, signal) => done(signal)))
    stop({ state, ports: { api: first.port } }, "api")
    assert.equal(await Promise.race([firstEnded, sleep(2000).then(() => "still-running")]), "SIGTERM")

    const second = await listen(true)
    const secondEnded = new Promise((done) => second.child.once("exit", (_, signal) => done(signal)))
    writeFileSync(join(state, "api.pid"), "999999")
    stop({ state, ports: { api: second.port } }, "api")
    assert.equal(await Promise.race([secondEnded, sleep(5000).then(() => "still-running")]), "SIGKILL")
    assert.equal(existsSync(join(state, "api.pid")), false)
  } finally {
    for (const child of children) {
      try {
        process.kill(child.pid, "SIGKILL")
      } catch {
        // The test server already exited.
      }
    }
    rmSync(state, { recursive: true, force: true })
  }
})

test("two phones that ask for Metro at once start one Metro", async () => {
  const started = new Map()
  let starts = 0
  const start = async () => { starts += 1; await sleep(5); return "metro" }
  assert.deepEqual(await Promise.all([startOnce(started, 8200, start), startOnce(started, 8200, start)]), ["metro", "metro"])
  assert.equal(starts, 1)
  await startOnce(started, 8201, start)
  assert.equal(starts, 2)
})

test("a stop reaches each process under the agent, also a shell in its own process group", () => {
  const table = ["  1     0", "500     1", "510   500", "520   510", "521   510", "600     1", "610   600"].join("\n")
  assert.deepEqual(treeOf(table, [500]).sort(), [510, 520, 521])
  assert.deepEqual(treeOf(table, [999]), [])
})

test("only a module that the factory loads asks for a restart, not a test, a script or a text file", () => {
  const folder = mkdtempSync(join(tmpdir(), "loaded-"))
  writeFileSync(join(folder, "run.mjs"), 'import { gh } from "./shared.mjs"\nimport { evaluate } from "./evaluate.mjs"\n')
  writeFileSync(join(folder, "evaluate.mjs"), 'import { up } from "./app.mjs"\n')
  writeFileSync(join(folder, "app.mjs"), 'import { gh } from "./shared.mjs"\n')
  writeFileSync(join(folder, "shared.mjs"), 'import { join } from "node:path"\n')
  writeFileSync(join(folder, "proof.mjs"), 'import { up } from "./app.mjs"\n')
  assert.deepEqual([...loadedBy("run.mjs", folder)].sort(), ["app.mjs", "evaluate.mjs", "run.mjs", "shared.mjs"])
})

test("newer factory code waits for a moment with no proof, for at most one hour", () => {
  assert.equal(restartsNow({ newer: true, running: 0, waited: 0 }), true)
  assert.equal(restartsNow({ newer: true, running: 2, waited: 600_000 }), false)
  assert.equal(restartsNow({ newer: true, running: 2, waited: 3_700_000 }), true)
  assert.equal(restartsNow({ newer: false, running: 0, waited: 0 }), false)
})

test("a proof that was killed on the old code leaves its branches, and the next proof puts them back", () => {
  const folder = mkdtempSync(join(tmpdir(), "old-code-"))
  const cwd = join(folder, "ui")
  const git = (...args) => spawnSync("git", args, { cwd, encoding: "utf8" }).stdout.trim()
  mkdirSync(cwd)
  git("init", "-q", "-b", "feature/ticket-1")
  git("-c", "user.email=f@x", "-c", "user.name=f", "commit", "-q", "--allow-empty", "-m", "old")
  git("-c", "user.email=f@x", "-c", "user.name=f", "commit", "-q", "--allow-empty", "-m", "new")
  git("switch", "-q", "--detach", "HEAD~1")
  const file = join(folder, "old-code.json")
  writeFileSync(file, JSON.stringify([{ cwd, head: "feature/ticket-1" }]))
  backToBranches(file)
  assert.equal(git("branch", "--show-current"), "feature/ticket-1")
  assert.equal(existsSync(file), false)
  backToBranches(file)
})

test("a result that changed no file closes as already done, and a change goes to the check", () => {
  assert.equal(isAlreadyDone({ status: "done", summary: "143 attempts, 0 refused" }, 0), true)
  assert.equal(isAlreadyDone({ status: "already-done" }, 0), true)
  assert.equal(isAlreadyDone({ status: "done" }, 1), false)
  assert.equal(isAlreadyDone({ status: "blocked" }, 0), false)
  assert.equal(isAlreadyDone(null, 0), false)
})

test("the scheduler retries incomplete work regardless of the reason the agent gives", async () => {
  const folder = mkdtempSync(join(tmpdir(), "decided-"))
  const write = (result) => writeFileSync(join(folder, "result.json"), JSON.stringify(result))
  const steps = []
  const agentThatWrites = (next) => ({ work: async (step) => { steps.push(step); if (next) write(next) } })
  write({ status: "blocked", summary: "Option A or option B?" })
  assert.deepEqual(await decided(folder, agentThatWrites({ status: "done", summary: "Option A, because it is faster" })), { status: "done", summary: "Option A, because it is faster" })
  assert.deepEqual(await decided(folder, agentThatWrites(null)), { status: "done", summary: "Option A, because it is faster" })
  assert.deepEqual(steps, ["decide"])
  for (const status of ["blocked", "incomplete"]) {
    for (const summary of ["The store password is missing", "Playwright MCP missing", "No implementation", "A payment is required"]) {
      write({ status, summary })
      assert.deepEqual(await decided(folder, agentThatWrites(null)), { status: "retry", summary })
      write({ status, summary })
      assert.deepEqual(await decided(folder, agentThatWrites({ status, summary })), { status: "retry", summary })
    }
  }
})

test("a worker result cannot authorize a manual operation or skip a dependency", () => {
  const all = [ticket(1, ["owner-work"]), ticket(2, ["needs:owner"]), ticket(3, [], "Blocked by #1"), ticket(4)]
  assert.deepEqual(queueOf(all).map(t => t.number), [4])
})

test("a change to the app needs a flow, and a change to tools, texts or tests does not", () => {
  assert.equal(needsFlow({ ui: ["apps/web/components/habits/habit-row.tsx"] }), true)
  assert.equal(needsFlow({ ui: ["packages/shared/src/i18n/en.json"] }), true)
  assert.equal(needsFlow({ api: ["src/Orbit.Api/Controllers/HabitsController.cs"] }), true)
  assert.equal(needsFlow({ ui: ["apps/web/__tests__/a.test.tsx", "apps/web/e2e/flows/a.spec.ts", "apps/web/playwright.flows.config.ts", "factory/run.mjs", "DESIGN.md"], api: ["tests/Orbit.Domain.Tests/HabitTests.cs"] }), false)
})

test("the proof finds the flows of each kind and leaves their shared parts out", () => {
  const sources = {
    "tests/Orbit.Domain.Tests/HabitTests.cs": "public class HabitTests { [Fact] public void Works() {} }",
    "tests/Orbit.Application.Tests/Chat/AiApprovalPathTests.Suggestions.cs": "public sealed partial class AiApprovalPathTests { [Theory] [InlineData(1)] public void Suggests(int count) {} }",
    "tests/Shared/Builder.cs": "public static class Builder { }",
  }
  const flows = flowsOf({
    ui: ["apps/web/e2e/flows/create.spec.ts", "apps/web/e2e/flows/support.ts", ".maestro/flows/create.yaml", ".maestro/flows/parts/sign-in.yaml"],
    api: Object.keys(sources),
  }, (path) => sources[path])
  assert.deepEqual(flows, {
    web: ["apps/web/e2e/flows/create.spec.ts"],
    phone: [".maestro/flows/create.yaml"],
    api: ["tests/Orbit.Domain.Tests/HabitTests.cs", "tests/Orbit.Application.Tests/Chat/AiApprovalPathTests.Suggestions.cs"],
  })
})

test("the old code does not run API test files when the change touches no API code", () => {
  const flows = { web: ["apps/web/e2e/flows/a.spec.ts"], phone: [], api: ["tests/Orbit.Domain.Tests/HabitTests.cs"] }
  const testsOnly = oldCodeOf({ ui: ["apps/web/e2e/flows/a.spec.ts"], api: ["tests/Orbit.Domain.Tests/HabitTests.cs"] }, flows)
  assert.deepEqual(testsOnly.flows, { ...flows, api: [] })
  assert.deepEqual(testsOnly.changed.api, [])
  const withCode = { ui: [], api: ["src/Orbit.Domain/Habit.cs", "tests/Orbit.Domain.Tests/HabitTests.cs"] }
  assert.equal(oldCodeOf(withCode, flows).flows, flows)
  assert.equal(oldCodeOf(withCode, flows).changed, withCode)
})

test("the proof runs the classes of an API test file, not the name of the file", () => {
  assert.equal(testFilter("public sealed partial class AiApprovalPathTests { [Fact] public void A() {} }"), "FullyQualifiedName~.AiApprovalPathTests.|FullyQualifiedName~+AiApprovalPathTests.")
  assert.equal(testFilter("public class Outer { public class Inner { [Fact] public void A() {} } }"), "FullyQualifiedName~.Outer.|FullyQualifiedName~+Outer.|FullyQualifiedName~.Inner.|FullyQualifiedName~+Inner.")
  assert.equal(testFilter("public static class Builder { }"), null)
})

test("one report of dotnet test gives the result of each API test file", () => {
  const entry = (id, name, outcome, message = "") => `<UnitTestResult executionId="e${id}" testId="${id}" testName="A.${name}.Works(text: &quot;x&quot;)" outcome="${outcome}">${message && `<Output><ErrorInfo><Message>${message}</Message></ErrorInfo></Output>`}</UnitTestResult>`
  const definition = (id, name) => `<UnitTest name="A.${name}.Works" storage="a.dll" id="${id}"><Execution id="e${id}" /><TestMethod codeBase="a.dll" className="A.${name}" name="Works" /></UnitTest>`
  const report = `<Results>${entry(1, "GoodTests", "Passed")}${entry(2, "BadTests", "Passed")}${entry(3, "BadTests", "Failed", "Expected 1")}${entry(4, "Outer+InnerTests", "Passed")}${entry(5, "SkippedTests", "NotExecuted")}</Results>`
    + `<TestDefinitions>${definition(1, "GoodTests")}${definition(2, "BadTests")}${definition(3, "BadTests")}${definition(4, "Outer+InnerTests")}${definition(5, "SkippedTests")}</TestDefinitions>`
  const files = ["GoodTests", "BadTests", "InnerTests", "SkippedTests", "AbsentTests"].map((name) => ({ file: name, classes: [name] }))
  const results = apiResults(report, files)
  assert.deepEqual(results.map(({ file, ok }) => [file, ok]), [["GoodTests", true], ["BadTests", false], ["InnerTests", true], ["SkippedTests", false], ["AbsentTests", false]])
  assert.match(results[1].output, /BadTests.*\nExpected 1/)
  assert.match(results[4].output, /no test ran for AbsentTests/)
})

test("a release takes the newest commit that every suite passed", () => {
  assert.equal(newestGreen(["c", "b", "a"], [["a", "b"], ["c", "b"]]), "b")
  assert.equal(newestGreen(["c"], [["c"], []]), null)
  assert.equal(newestGreen(["c", "b"], []), "c")
})

test("production takes the newest app that staging had on both phones", () => {
  const records = (...entries) => entries.map(([environment, sha]) => ({ environment, sha }))
  assert.equal(stagedApp(records(["staging", "c"], ["staging", "b"]), records(["production", "a"], ["staging", "c"])), "c")
  // A staging release that still builds the iPhone, or an iPhone build that failed (#3117).
  assert.equal(stagedApp(records(["staging", "d"], ["production", "c"], ["staging", "c"]), records(["production", "a"], ["staging", "c"], ["staging", "b"])), "c")
  assert.equal(stagedApp(records(["staging", "c"]), records(["staging", "d"], ["staging", "c"])), "c")
  assert.equal(stagedApp(records(["staging", "c"]), records(["staging", "b"], ["production", "c"])), null)
  assert.equal(stagedApp(records(["production", "a"]), records(["production", "a"])), null)
})

test("a suspended staging service is known at once, and a service that sleeps gets more tries", async () => {
  const sha = "a".repeat(40)
  const answers = [new Error("network"), new Response("Too many requests", { status: 429 }), new Response(`{"commit":"${sha}"}`)]
  const get = async () => {
    const answer = answers.shift()
    if (answer instanceof Error) throw answer
    return answer
  }
  assert.equal(await servedCommit("https://staging.test", { get, pause: async () => {} }), sha)
  const suspended = async () => new Response("This service has been suspended.", { status: 503, headers: { "x-render-routing": "suspend" } })
  assert.equal(await servedCommit("https://staging.test", { get: suspended, pause: () => assert.fail("no second try") }), null)
})

test("with staging suspended, the web takes the commit of the phones and the API waits", () => {
  assert.equal(productionTarget({ name: "web", staged: "b", app: "c" }), "b")
  assert.equal(productionTarget({ name: "web", staged: null, app: "c" }), "c")
  assert.equal(productionTarget({ name: "web", staged: null, app: null }), null)
  assert.equal(productionTarget({ name: "api", staged: null, app: "c" }), null)
})

test("Android and iPhone share the next version, and each store keeps its counter", () => {
  const android = [{ app_version: "1.3.9", android_version_code: "40" }, { app_version: "1.3.10", android_version_code: "41" }]
  assert.deepEqual(nextMobile(android, [{ app_version: "1.3.9", ios_build_number: "7" }]), { version: "1.3.11", code: 42, build: 8 })
})

test("a refused change keeps its files and its branch for the stronger model, and its old result no longer counts", () => {
  const folder = mkdtempSync(join(tmpdir(), "refused-"))
  writeFileSync(join(folder, "result.json"), JSON.stringify({ status: "done" }))
  writeFileSync(join(folder, "change.cs"), "the work of the first attempt")
  const work = handOver(folder, { branch: "feature/ticket-1-a", attempt: 2, session: null, reason: "the review still blocks" })
  assert.deepEqual(readdirSync(folder).sort(), ["change.cs", "work.json"])
  assert.deepEqual(JSON.parse(readFileSync(join(folder, "work.json"), "utf8")), work)
  rmSync(folder, { recursive: true })
})

test("a production release reuses a passed evaluation while the AI code is the same", () => {
  const changes = {
    "old...new": { status: "ahead", files: ["src/Orbit.Api/RateLimiting/SendCodeQuotaAttribute.cs", "tests/Orbit.Application.Tests/Chat/X.cs"] },
    "old...ai": { status: "ahead", files: ["src/Orbit.Application/Chat/ChangeListCompiler.cs"] },
    "newer...new": { status: "behind", files: [] },
  }
  const compare = (from, to) => changes[`${from}...${to}`]
  assert.equal(evaluated("old", ["old"], compare), true)
  assert.equal(evaluated("new", ["old"], compare), true)
  assert.equal(evaluated("ai", ["old"], compare), false)
  assert.equal(evaluated("new", ["newer"], compare), false)
  assert.equal(evaluated("new", [], compare), false)
})

test("an already-works close of a ticket with no screen can show it with a node test of a script, a tool or the factory", () => {
  const paths = [".github/scripts/staging-reseed.test.mjs", "tools/lib/lines.test.mjs", "factory/evaluate.test.mjs", "apps/web/lib/a.test.ts", "factory/run.mjs"]
  assert.deepEqual(scriptTestsOf(paths), paths.slice(0, 3))
})

// Brasilia is UTC-3 all year, so 01:00 UTC is 22:00 of the day before.
const at = (text) => Date.parse(`${text}-03:00`)
const RULES = config().release

test("production starts only between 22:00 and 06:00 in Sao Paulo", () => {
  assert.deepEqual(["2026-12-22T21:59", "2026-12-22T22:00", "2026-12-23T00:00", "2026-12-23T05:59", "2026-12-23T06:00", "2026-12-23T12:00"].map((time) => inWindow(at(time), RULES)), [false, true, true, true, false, false])
  assert.equal(nightOf(at("2026-12-23T02:00"), RULES), "2026-12-22")
  assert.equal(nightOf(at("2026-12-22T23:00"), RULES), "2026-12-22")
  assert.equal(nightOf(at("2026-12-22T12:00"), RULES), null)
})

test("outside the window production stops and says when the next release can start", () => {
  const noon = pace({ now: at("2026-12-22T12:00"), deployments: [], rules: RULES })
  assert.equal(noon.go, false)
  assert.equal(noon.next, at("2026-12-22T22:00"))
  assert.match(noon.why, /2026-12-22 22:00 America\/Sao_Paulo/)
  const morning = pace({ now: at("2026-12-23T06:00"), deployments: [], rules: RULES })
  assert.equal(morning.next, at("2026-12-23T22:00"))
  assert.equal(pace({ now: at("2026-12-22T23:30"), deployments: [], rules: RULES }).go, true)
})

test("a second release in one night stops, also when it comes after midnight, and the next night is free", () => {
  const first = { environment: "production", at: at("2026-12-22T23:00") }
  const staged = { environment: "staging", at: at("2026-12-22T14:00") }
  const second = (time) => pace({ now: at(time), deployments: [first, staged, { environment: "staging", at: at("2026-12-23T01:00") }], rules: RULES })
  assert.equal(second("2026-12-23T03:00").go, false)
  assert.equal(second("2026-12-23T03:00").next, at("2026-12-23T22:00"))
  assert.match(second("2026-12-23T03:00").why, /released at 2026-12-22 23:00/)
  assert.equal(second("2026-12-23T22:00").go, true)
})

test("a release that stopped half way goes on in the same night while staging holds the same version", () => {
  const stopped = [{ environment: "staging", at: at("2026-12-22T14:00") }, { environment: "production", at: at("2026-12-22T22:40") }]
  const later = pace({ now: at("2026-12-23T04:00"), deployments: stopped, rules: RULES })
  assert.equal(later.go, true)
  assert.equal(later.resumed, true)
  assert.equal(pace({ now: at("2026-12-22T22:00"), deployments: [], rules: RULES }).resumed, undefined)
})

test("a release at noon for a critical bug does not use the release of the night", () => {
  const noon = { environment: "production", at: at("2026-12-22T12:00") }
  assert.equal(pace({ now: at("2026-12-22T23:00"), deployments: [noon], rules: RULES }).go, true)
})

test("a critical bug goes at any time, again and again, and the reason is in the answer", () => {
  const deployments = [{ environment: "production", at: at("2026-12-22T23:00") }, { environment: "staging", at: at("2026-12-23T01:00") }]
  for (const time of ["2026-12-22T12:00", "2026-12-23T03:00"]) {
    const answer = pace({ now: at(time), critical: "nobody can sign in", deployments, rules: RULES })
    assert.equal(answer.go, true)
    assert.match(answer.why, /nobody can sign in/)
  }
})

test("an iPhone that waited for the App Store takes the version of Android, and a newer app goes to both phones", () => {
  const record = (environment, sha, app_version, code, build) => ({ environment, sha, payload: { app_version, android_version_code: code, ios_build_number: build } })
  const android = [record("staging", "c", "1.3.227", "341"), record("production", "b", "1.3.226", "340"), record("production", "a", "1.3.224", "338")]
  const waited = [record("staging", "c", "1.3.227", null, "69"), record("production", "a", "1.3.224", null, "66")]
  const plan = (app, ios = waited) => phonePlan({ android, ios, environment: "production", app, changed: (from, to) => from !== to })
  assert.deepEqual(plan("b"), { sha: "b", version: "1.3.226", code: null, build: 70 })
  assert.deepEqual(plan("c"), { sha: "c", version: "1.3.228", code: 342, build: 70 })
  assert.equal(plan("b", [record("production", "b", "1.3.226", null, "69")]), null)
})

test("the iPhone workflow has the step that tells the release to wait for the App Store", () => {
  const workflow = readFileSync(new URL("../.github/workflows/ios-release.yml", import.meta.url), "utf8")
  assert.ok(workflow.includes(`- name: ${REVIEW_STEP}\n`))
})

test("the factory starts production once each night, after staging got a version, and a stopped release tries again the next night", () => {
  const staged = { at: at("2026-12-22T14:00") }
  assert.equal(productionDue({ now: at("2026-12-22T12:00"), staged, production: {} }), false)
  assert.equal(productionDue({ now: at("2026-12-22T22:05"), staged, production: {} }), true)
  assert.equal(productionDue({ now: at("2026-12-22T22:05"), staged: null, production: {} }), false)
  const tried = { night: "2026-12-22" }
  assert.equal(productionDue({ now: at("2026-12-23T03:00"), staged, production: tried }), false)
  assert.equal(productionDue({ now: at("2026-12-23T22:05"), staged, production: tried }), true)
  const completed = { night: "2026-12-22", completed: at("2026-12-22T23:30") }
  assert.equal(productionDue({ now: at("2026-12-23T22:05"), staged, production: completed }), false)
  assert.equal(productionDue({ now: at("2026-12-23T22:05"), staged: { at: at("2026-12-23T10:00") }, production: completed }), true)
})

test("the flow machines of ci.yml together run each flow one time", () => {
  const ui = join(dirname(fileURLToPath(import.meta.url)), "..")
  const ci = readFileSync(join(ui, ".github", "workflows", "ci.yml"), "utf8")
  const shards = JSON.parse(/^ {2}flows:\n[\s\S]*?matrix: \{ shard: (\[[^\]]+\]) \}/m.exec(ci)[1])
  const total = shards.length
  assert.deepEqual(shards, Array.from({ length: total }, (_, index) => index + 1))
  assert.ok(ci.includes('FLOW_SHARD: "${{ matrix.shard }}/${{ strategy.job-total }}"'))
  const flowsOfRun = (selection) => {
    const { status, stdout, stderr } = spawnSync(join(ui, "node_modules", ".bin", "playwright"), ["test", "-c", "playwright.flows.config.ts", "--list", ...selection], { cwd: join(ui, "apps", "web"), encoding: "utf8", env: { ...process.env, CI: "" } })
    assert.equal(status, 0, stderr)
    return stdout.split("\n").filter((line) => line.includes(" › "))
  }
  const whole = flowsOfRun([])
  assert.ok(whole.length > 0)
  assert.deepEqual(shards.flatMap((shard) => flowRuns(`${shard}/${total}`)).flatMap(flowsOfRun).sort(), whole.sort())
})
