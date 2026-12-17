import { EventEmitter } from "node:events"
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { GEMINI_HOOK_GROUP, GEMINI_GUARDED_TOOLS, GEMINI_READ_TOOLS, geminiAccountOf, geminiBlockLogFile, geminiCommand, geminiEnvironment, geminiFinalResult, geminiHomeDirectory, geminiHooksFile, geminiHooksGroup, geminiLogEvent, geminiLogFinalResult, geminiOrder, geminiQuotaGroup, geminiResetIn, geminiResultText, geminiSessionId, geminiUsageReading, isGeminiUsageLimit, mergeGeminiHooks, writeGeminiHome } from "../lib/gemini-runner.mjs"
import { WORKER_DENY, geminiInvocation, geminiLoginStatus, isWorkerProcess, launch, logOutcome, probe } from "../lib/worker.mjs"
import { agyDecision, denyListReason, hookInputOf, plainPrefixes } from "../lib/worker-agy-hook.mjs"
import { root, same, toolPath } from "./_harness.mjs"

const fixture = (name) => readFileSync(toolPath(`__tests__/fixtures/${name}`), "utf8")
const RUN = fixture("gemini-run.jsonl")
const USAGE = fixture("gemini-usage.txt")
const CONVERSATION = "6d711845-1f09-4a64-92e8-cdbe4f725112"
const result = (fields) => `${JSON.stringify({ event: "result", result: { conversation_id: "c1", ...fields } })}\n`
const LIMIT = "RESOURCE_EXHAUSTED: Quota exhausted for Gemini models"
const flags = (verdict) => [verdict.usageLimitReached, verdict.authenticationFailed, verdict.error]
// The lines of the real log of a five hour limit on 2026-12-15, with the error_id cut.
const FIVE_HOUR = "5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 39m17s."
const agyError = (fields) => `AGY_ERROR: ${JSON.stringify({ short_error: `RESOURCE_EXHAUSTED (code 429): ${FIVE_HOUR}`, status: "RESOURCE_EXHAUSTED", error_code: 429, code_kind: "http", retryable: true, ...fields })}\n`
const FIVE_HOUR_LOG = `error: ${FIVE_HOUR}\n${agyError({})}${result({ status: "ERROR", response: "", error: FIVE_HOUR, finished_reason: "error" })}`

const limitCases = () => {
  same("lib/gemini-runner.mjs: the real log of the five hour limit is a usage limit with its result text", flags(geminiFinalResult(FIVE_HOUR_LOG)), [true, false, FIVE_HOUR])
  const agyOnly = [agyError({}) + result({ status: "ERROR", error: "the run failed" }), agyError({ status: "UNKNOWN" }), agyError({ error_code: 0 }), agyError({})]
  same("lib/gemini-runner.mjs: a failed run with an AGY_ERROR line of RESOURCE_EXHAUSTED or code 429 is a usage limit, with or without a result", agyOnly.map((text) => geminiFinalResult(text).usageLimitReached), [true, true, true, true])
  same("lib/gemini-runner.mjs: the AGY_ERROR text is the error when the result names no limit", geminiFinalResult(agyOnly[0]).error, `RESOURCE_EXHAUSTED (code 429): ${FIVE_HOUR}`)
  const noLimit = [agyError({}) + result({ status: "SUCCESS", response: "ok" }), agyError({ short_error: "MODEL_CAPACITY_EXHAUSTED (code 429)" }), agyError({ status: "UNAVAILABLE", error_code: 503 }) + result({ status: "ERROR", error: "the run failed" })]
  same("lib/gemini-runner.mjs: an AGY_ERROR line in a successful run, a model capacity error and another error are no limit", noLimit.map((text) => geminiFinalResult(text).usageLimitReached), [false, false, false])
  const texts = [FIVE_HOUR, "Individual quota reached. Please upgrade your subscription to increase your limits. Resets in 78h10m40s.", "Resets in 1h6m10s.", "Resets in 2h.", "Resets in 500ms.", "Quota exhausted", null]
  same("lib/gemini-runner.mjs: Resets in <t> gives its time in ms, and a text with no such time gives null", texts.map(geminiResetIn), [2357000, 281440000, 3970000, 7200000, null, null, null])
}

const parseCases = () => {
  const done = geminiFinalResult(RUN)
  same("lib/gemini-runner.mjs: a real SUCCESS log has no failure, and its response and conversation id are read", [flags(done), done.needsDecision, geminiResultText(RUN), geminiSessionId(RUN)], [[false, false, null], null, "banana\n", CONVERSATION])
  same("lib/gemini-runner.mjs: NEEDS_DECISION on the last line of the response is a decision", geminiFinalResult(result({ status: "SUCCESS", response: "Unclear.\nNEEDS_DECISION: Pay for a seat?\n" })).needsDecision, "Pay for a seat?")
  const PROOF = "https://github.com/o/r/pull/1"
  const doneOf = (response, status = "SUCCESS") => { const verdict = geminiFinalResult(result({ status, response })); return [verdict.done, verdict.needsDecision] }
  same("lib/gemini-runner.mjs: DONE gives its URL only as the last line of a successful response with an https URL, and a NEEDS_DECISION last line wins", [doneOf(`Merged.\nDONE: ${PROOF}\n`), doneOf("DONE: merged"), doneOf(`DONE: ${PROOF}\nMore.`), doneOf(`DONE: ${PROOF}\nNEEDS_DECISION: Pay?`), doneOf(`DONE: ${PROOF}`, "ERROR")], [[PROOF, null], [null, null], [null, null], [null, "Pay?"], [null, null]])
  same("lib/gemini-runner.mjs: an ERROR with a quota text is a usage limit and keeps the text", flags(geminiFinalResult(result({ status: "ERROR", error: LIMIT }))), [true, false, LIMIT])
  same("lib/gemini-runner.mjs: the quota texts match, and a model capacity error or other text does not", ["Quota exhausted", "You are out of credits.", "429 Too Many Requests", "5-hour third-party usage limit reached. Switch to Gemini models or wait for your limit to reset. Resets in 49m54s.", "503 MODEL_CAPACITY_EXHAUSTED", "model not found", null].map(isGeminiUsageLimit), [true, true, true, true, false, false, false])
  same("lib/gemini-runner.mjs: a not-logged-in ERROR is a sign-in failure, and an INTERRUPTED status is a plain failure", [result({ status: "ERROR", error: "You are not logged into Antigravity." }), result({ status: "INTERRUPTED" })].map((text) => flags(geminiFinalResult(text))), [[false, true, "You are not logged into Antigravity."], [false, false, "INTERRUPTED"]])
  same("lib/gemini-runner.mjs: a log with no result event has no failure and no text", [geminiFinalResult("{\"event\":\"init\"}\n").error, geminiResultText("")], [null, ""])
}

const readingCases = () => {
  same("lib/gemini-runner.mjs: the weekly line of the Gemini group of a real /usage output is 1 minus the remaining share", geminiUsageReading(USAGE, "Gemini Models"), { utilization: 0.03, resetsAt: 1796569726, status: "allowed" })
  same("lib/gemini-runner.mjs: a model that is no Gemini slug reads the Claude and GPT group, and an unknown group gives null", [geminiUsageReading(USAGE, geminiQuotaGroup("claude-opus-5-5"))?.utilization, geminiQuotaGroup("gemini-3.8-flash-medium"), geminiUsageReading(USAGE, "Other")], [0.08, "Gemini Models", null])
  same("lib/gemini-runner.mjs: 0% remaining is rejected, and a broken line gives no reading", [geminiUsageReading("Gemini Models\tWeekly Limit Remaining\t0%\t2026-12-06T15:08:46Z\n", "Gemini Models")?.status, geminiUsageReading("Gemini Models\tWeekly Limit Remaining\tx\tnow\n", "Gemini Models")], ["rejected", null])
  same("lib/gemini-runner.mjs: the account is the last applyAuthResult line, and a log with none gives null", [geminiAccountOf("I1 a.go:1] applyAuthResult: email=old@example.test, authMethod=consumer, quotaProject=\nI2 a.go:1] applyAuthResult: email=worker@example.test, authMethod=consumer, quotaProject=\n"), geminiAccountOf("nothing\n")], [{ orgId: "consumer", email: "worker@example.test", subscriptionType: null }, null])
  const log = join(root, "gemini-run.log")
  writeFileSync(log, RUN)
  same("lib/gemini-runner.mjs: a log file gives its conversation id with no reading, and its final result", [geminiLogEvent(log), geminiLogFinalResult(log).error], [{ sessionId: CONVERSATION, utilization: null, resetsAt: null, status: null }, null])
}

const commandCases = () => {
  const { executable, args } = geminiCommand({ model: "m-1" })
  same("lib/gemini-runner.mjs: the command reads stream-json on stdin, keeps AI credits off for the run, sets no print timeout and holds no order", [executable, args.slice(0, 5), args.slice(-2), args.includes("-p"), args.includes("--print-timeout")], ["agy", ["--input-format", "stream-json", "--output-format", "stream-json", "--model"], ["--settings", "{\"useG1Credits\":false}"], false, false])
  same("lib/gemini-runner.mjs: the order is one user event on one line", [JSON.parse(geminiOrder("do it\nnow")), geminiOrder("a\nb").split("\n").length], [{ event: "user", message: { content: "do it\nnow" } }, 2])
  same("lib/gemini-runner.mjs: the environment drops the Claude and driver variables and the keys, and keeps the rest", geminiEnvironment({ PATH: "/bin", CLAUDE_CONFIG_DIR: "/c", ORBIT_WORKER_RUN: "r", GEMINI_API_KEY: "k", GOOGLE_API_KEY: "k", GH_TOKEN: "t" }), { PATH: "/bin", GH_TOKEN: "t" })
  same("lib/gemini-runner.mjs: the home is ~/.gemini", geminiHomeDirectory("/home/x"), "/home/x/.gemini")
}

const HOOK_INPUTS = fixture("gemini-hook-inputs.jsonl").split("\n").filter((line) => line.startsWith("{")).map((line) => JSON.parse(line))
const DENY_STEP = JSON.parse(fixture("gemini-hook-deny.jsonl").split("\n").find((line) => line.startsWith("{")))
const ADAPTER = "/repo/tools/lib/worker-agy-hook.mjs"
/** The hooks file of the owner's Mac, with the two groups of other tools, cut to one entry each. */
const OWNER_HOOKS = `${JSON.stringify({ "browser-tabs": { Stop: [{ type: "command", command: "node /x/agy-browser-tabs.mjs Stop", timeout: 10 }] }, "orca-status": { PreInvocation: [{ type: "command", command: "/bin/sh -c 'printf \\'{}\\''", timeout: 10 }] } }, null, 2)}\n`

const hookFileCases = () => {
  const group = geminiHooksGroup({ adapterPath: ADAPTER, blockLogPath: "/home/x/.gemini/orbit-hook-blocks.log" })
  same("lib/gemini-runner.mjs: the driver group runs the adapter on the shell and file tools before and after a call, on the read tool before a call, and at the stop with the 1500 s gate limit", [group.PreToolUse[0].matcher, group.PostToolUse[0].matcher, group.PreToolUse[0].hooks[0].command, group.Stop[0].command, group.Stop[0].timeout], [`${GEMINI_GUARDED_TOOLS}|${GEMINI_READ_TOOLS}`, GEMINI_GUARDED_TOOLS, `node ${ADAPTER} PreToolUse --block-log /home/x/.gemini/orbit-hook-blocks.log`, `node ${ADAPTER} Stop --block-log /home/x/.gemini/orbit-hook-blocks.log`, 1500])
  same("lib/gemini-runner.mjs: a path with a space cannot go in an agy hook command", (() => { try { geminiHooksGroup({ adapterPath: "/a b/hook.mjs", blockLogPath: "/l" }); return "written" } catch (error) { return error.message.includes("holds a space") } })(), true)
  const merged = JSON.parse(mergeGeminiHooks(OWNER_HOOKS, group))
  same("lib/gemini-runner.mjs: the merge sets the driver group and keeps every other group as it was", [Object.keys(merged), JSON.stringify({ "browser-tabs": merged["browser-tabs"], "orca-status": merged["orca-status"] }, null, 2) === JSON.stringify(JSON.parse(OWNER_HOOKS), null, 2), merged[GEMINI_HOOK_GROUP]], [["browser-tabs", "orca-status", GEMINI_HOOK_GROUP], true, group])
  same("lib/gemini-runner.mjs: a second merge gives the same text, so the file is not written again", mergeGeminiHooks(mergeGeminiHooks(OWNER_HOOKS, group), group), mergeGeminiHooks(OWNER_HOOKS, group))
  same("lib/gemini-runner.mjs: an empty or missing file gives the driver group alone, and a file that is no JSON object is never written over", [Object.keys(JSON.parse(mergeGeminiHooks(null, group))), Object.keys(JSON.parse(mergeGeminiHooks(" ", group))), ...["{broken", "[1]"].map((text) => { try { mergeGeminiHooks(text, group); return "merged" } catch { return "refused" } })], [[GEMINI_HOOK_GROUP], [GEMINI_HOOK_GROUP], "refused", "refused"])
  const home = join(root, "gemini-home")
  mkdirSync(join(home, "config"), { recursive: true })
  writeFileSync(geminiHooksFile(home), OWNER_HOOKS)
  writeGeminiHome({ geminiHome: home, adapterPath: ADAPTER })
  const first = readFileSync(geminiHooksFile(home), "utf8")
  const firstTime = statSync(geminiHooksFile(home)).mtimeMs
  writeGeminiHome({ geminiHome: home, adapterPath: ADAPTER })
  same("lib/gemini-runner.mjs: the writer adds the group with the block log of the home and keeps the file when nothing changed", [Object.keys(JSON.parse(first)), JSON.parse(first)[GEMINI_HOOK_GROUP].Stop[0].command.endsWith(geminiBlockLogFile(home)), statSync(geminiHooksFile(home)).mtimeMs === firstTime], [["browser-tabs", "orca-status", GEMINI_HOOK_GROUP], true, true])
}

const MARKED = { ORBIT_WORKER_AGY: "1" }
const WORKER = { ...MARKED, ORBIT_WORKER_WORKTREE: "/w", ORBIT_WORKER_BRANCH: "chore/ticket-7" }
const tool = (name, args, extra = {}) => ({ hookEventName: "PreToolUse", cwd: "/w", conversationId: "c1", toolCall: { name, args }, ...extra })
const noChecks = { gh: () => { throw new Error("gh ran") }, push: () => { throw new Error("push ran") }, size: () => { throw new Error("size ran") }, record: () => { throw new Error("record ran") }, gate: () => { throw new Error("gate ran") } }
const quietChecks = { gh: () => null, push: () => null, size: () => null, record: () => null, gate: () => null }

const adapterCases = () => {
  const [pre, post, stop] = HOOK_INPUTS
  same("lib/worker-agy-hook.mjs: the real inputs of a shell call turn into the Bash input of the Claude hooks, and the stop is no tool call", [hookInputOf(pre), hookInputOf(post).tool_input, hookInputOf(stop), [pre.hookEventName, post.hookEventName, stop.hookEventName]], [{ tool_name: "Bash", tool_input: { command: "echo hi > note.txt" }, cwd: "/tmp/agy-ws", session_id: pre.conversationId }, { command: "echo hi > note.txt" }, null, ["PreToolUse", "PostToolUse", "Stop"]])
  same("lib/worker-agy-hook.mjs: each file tool gives its target file, a Cwd of the call wins over the cwd of the input, and another tool gives null", [hookInputOf(tool("write_to_file", { TargetFile: "/w/a.mjs" })), hookInputOf(tool("replace_file_content", { TargetFile: "/w/b.mjs" })).tool_name, hookInputOf(tool("multi_replace_file_content", { TargetFile: "/w/c.mjs" })).tool_name, hookInputOf(tool("run_command", { CommandLine: "ls", Cwd: "/w/apps" })).cwd, hookInputOf(tool("grep_search", { SearchPath: "/w/a" }))], [{ tool_name: "Write", tool_input: { file_path: "/w/a.mjs" }, cwd: "/w", session_id: "c1" }, "Edit", "Edit", "/w/apps", null])
  same("lib/worker-agy-hook.mjs: the owner's own agy (no ORBIT_WORKER_AGY) gets an allow at once and no check runs", ["PreToolUse", "PostToolUse", "Stop"].map((event) => agyDecision({ event, input: pre, environment: { ORBIT_WORKER_WORKTREE: "/w" }, checks: noChecks })), [{ decision: "allow" }, {}, { decision: "allow" }])
  const notes = []
  const merge = agyDecision({ event: "PreToolUse", input: tool("run_command", { CommandLine: "gh pr merge 1 --repo o/r" }), environment: MARKED, blockLog: "/blocks.log", note: (file, line) => notes.push([file, JSON.parse(line).reason]) })
  same("lib/worker-agy-hook.mjs: a driver run that runs gh pr merge gets the deny of the gh hook, and the block log notes it", [merge, notes], [{ decision: "deny", reason: "Blocked: `gh pr merge` is not allowed for a worker." }, [["/blocks.log", "`gh pr merge` is not allowed for a worker"]]])
  same("lib/worker-agy-hook.mjs: the real deny step of agy names the reason of the adapter", DENY_STEP.step_update.tool_info.error.message, `tool call denied by pre-tool hook: ${merge.reason}`)
  const wait = agyDecision({ event: "PreToolUse", input: tool("run_command", { CommandLine: "gh pr checks --watch" }), environment: MARKED, note: () => {} })
  same("lib/worker-agy-hook.mjs: a driver run that watches CI gets the deny of the gh hook", wait, { decision: "deny", reason: "Blocked: the driver watches CI and sends an order for a red check, so end your run now and never wait for a check." })

  same("lib/worker-agy-hook.mjs: a driver run whose stdin completes a push or a gh workflow call gets the deny of the gh hook, because the gh hook speaks first", ["echo push | xargs git", "echo run | xargs gh workflow"].map((command) => agyDecision({ event: "PreToolUse", input: tool("run_command", { CommandLine: command }), environment: MARKED, note: () => {} }).decision), ["deny", "deny"])
  same("lib/worker-agy-hook.mjs: the plain prefixes of the deny list are the nine plain commands", plainPrefixes(WORKER_DENY).map((words) => words.join(" ")), ["render", "terraform", "aws", "stripe", "gh workflow", "gh secret", "gh pr merge", "gh auth", "security"])
  const listed = (command) => denyListReason(hookInputOf(tool("run_command", { CommandLine: command })))
  same("lib/worker-agy-hook.mjs: a prefix word, with a flag too, hides no denied command", ["timeout 5 terraform apply", "env aws s3 ls", "timeout -s KILL 5 terraform apply", "env -u FOO stripe listen", "xargs -I {} gh secret set {}", "timeout 1e3 terraform apply", "timeout inf aws s3 ls"].map(listed), ["terraform apply", "aws s3 ls", "terraform apply", "stripe listen", "gh secret set", "terraform apply", "aws s3 ls"].map((words) => `\`${words}\` is not allowed for a worker`))
  same("lib/worker-agy-hook.mjs: a lookup and a prefixed call of another program still run", ["command -v aws", "timeout -s KILL 60 npx vitest related x.ts", "timeout 5 grep -rn aws tools"].map(listed), [null, null, null])
  same("lib/worker-agy-hook.mjs: the plain prefixes and the file rules of WORKER_DENY deny a call, also after a variable assignment", [denyListReason(hookInputOf(tool("run_command", { CommandLine: "cd x && TF_LOG=1 terraform apply" }))), denyListReason(hookInputOf(tool("write_to_file", { TargetFile: "/w/.github/migration-locks.json" }))), denyListReason(hookInputOf(tool("run_command", { CommandLine: "git status" })))], ["`terraform apply` is not allowed for a worker", "a worker never writes /w/.github/migration-locks.json", null])
  const standards = tool("view_file", { AbsolutePath: "/w/CODING_STANDARDS.md" })
  const decide = (input, environment) => agyDecision({ event: "PreToolUse", input, environment, checks: quietChecks })
  same("lib/worker-agy-hook.mjs: the read tool gives a Read input with its AbsolutePath", hookInputOf(standards), { tool_name: "Read", tool_input: { file_path: "/w/CODING_STANDARDS.md" }, cwd: "/w", session_id: "c1" })
  same("lib/worker-agy-hook.mjs: a code worker that reads CODING_STANDARDS.md gets a deny, and the read of another file passes with no size check", [decide(standards, WORKER), decide(tool("view_file", { AbsolutePath: "/w/README.md" }), { ...WORKER }), agyDecision({ event: "PreToolUse", input: tool("view_file", { AbsolutePath: "/w/README.md" }), environment: WORKER, checks: noChecks })], [{ decision: "deny", reason: "Blocked: a code worker never reads CODING_STANDARDS.md." }, { decision: "allow" }, { decision: "allow" }])
  same("lib/worker-agy-hook.mjs: a ticket that names CODING_STANDARDS.md and a run with no worktree (a read-only run) can read it", [decide(standards, { ...WORKER, ORBIT_WORKER_STANDARDS: "1" }), decide(standards, MARKED), decide(standards, {})], [{ decision: "allow" }, { decision: "allow" }, { decision: "allow" }])
  same("lib/worker-agy-hook.mjs: a call in the worktree gets the size reason as a deny, and a call under the caps is allowed", [agyDecision({ event: "PreToolUse", input: tool("write_to_file", { TargetFile: "/w/new.mjs" }), environment: WORKER, checks: { ...quietChecks, size: (input, worktree) => `cap ${input.tool_name} ${worktree}` } }), agyDecision({ event: "PreToolUse", input: tool("run_command", { CommandLine: "ls" }), environment: WORKER, checks: quietChecks })], [{ decision: "deny", reason: "cap Write /w" }, { decision: "allow" }])
  same("lib/worker-agy-hook.mjs: a run with no worktree gets no size check, and a check that throws denies the call", [agyDecision({ event: "PreToolUse", input: tool("run_command", { CommandLine: "ls" }), environment: MARKED, checks: { ...quietChecks, size: () => { throw new Error("size ran") } } }), agyDecision({ event: "PreToolUse", input: tool("run_command", { CommandLine: "ls" }), environment: WORKER, checks: { ...quietChecks, size: () => { throw new Error("no git") } } })], [{ decision: "allow" }, { decision: "deny", reason: "Blocked: the worker hook could not check this call. no git." }])
  const recorded = []
  same("lib/worker-agy-hook.mjs: after a call the count of the worktree is recorded and agy gets an empty object", [agyDecision({ event: "PostToolUse", input: post, environment: WORKER, checks: { ...quietChecks, record: (worktree) => recorded.push(worktree) } }), recorded], [{}, ["/w"]])
  const gates = []
  const red = agyDecision({ event: "Stop", input: stop, environment: { ...WORKER, ORBIT_WORKER_RUN: "chore-ticket-7-x", ORBIT_WORKER_HEAD: "abc" }, checks: { ...quietChecks, gate: (options) => { gates.push(options); return { decision: "block", reason: "fix the gate" } } } })
  same("lib/worker-agy-hook.mjs: a red gate at the stop makes agy continue with the reason, with the run and the head of the launch", [red, gates], [{ decision: "continue", reason: "fix the gate" }, [{ cwd: "/w", run: "chore-ticket-7-x", baseline: "abc" }]])
  same("lib/worker-agy-hook.mjs: a green gate, a run with no ORBIT_WORKER_RUN and a gate that throws let the run stop", [agyDecision({ event: "Stop", input: stop, environment: { ...WORKER, ORBIT_WORKER_RUN: "r" }, checks: quietChecks }), agyDecision({ event: "Stop", input: stop, environment: WORKER, checks: noChecks }), agyDecision({ event: "Stop", input: stop, environment: { ...WORKER, ORBIT_WORKER_RUN: "r" }, checks: { ...quietChecks, gate: () => { throw new Error("x") } } })], [{ decision: "allow" }, { decision: "allow" }, { decision: "allow" }])
}

const fakeChild = () => {
  const child = new EventEmitter()
  child.pid = 4242
  child.stdinText = null
  child.stdin = { on: () => {}, end: (text) => { child.stdinText = text } }
  return child
}

const workerCases = async () => {
  const home = join(root, "gemini-worker-home")
  mkdirSync(join(home, ".gemini", "config"), { recursive: true })
  const parent = { PATH: "/usr/bin", HOME: home, CLAUDE_CONFIG_DIR: "/c", ORBIT_WORKER_RUN: "stale", GEMINI_API_KEY: "k" }
  const own = geminiInvocation({ home, parentEnvironment: parent, token: "t", model: "gemini-4-carbon-high", own: { worktree: "/w", branch: "chore/ticket-7" }, gate: { run: "r1", head: "h1" } })
  same("lib/worker.mjs: a Gemini launch runs agy on its model, marks the run, names its worktree, branch and gate and drops the Claude variables and the key", [own.command.executable, own.command.args.includes("gemini-4-carbon-high"), own.environment.ORBIT_WORKER_AGY, own.environment.ORBIT_WORKER_WORKTREE, own.environment.ORBIT_WORKER_BRANCH, own.environment.ORBIT_WORKER_RUN, own.environment.ORBIT_WORKER_HEAD, own.environment.GH_TOKEN, "CLAUDE_CONFIG_DIR" in own.environment, "GEMINI_API_KEY" in own.environment, own.gemini], ["agy", true, "1", "/w", "chore/ticket-7", "r1", "h1", "t", false, false, { home: join(home, ".gemini"), model: "gemini-4-carbon-high", group: "Gemini Models", cwd: "/w" }])
  const editor = geminiInvocation({ home, parentEnvironment: parent, token: "t", model: "gemini-4-carbon-high", own: { worktree: "/w", branch: "chore/ticket-7", standards: true } })
  same("lib/worker.mjs: a Gemini launch whose ticket names CODING_STANDARDS.md sets ORBIT_WORKER_STANDARDS, and another launch does not", [editor.environment.ORBIT_WORKER_STANDARDS, "ORBIT_WORKER_STANDARDS" in own.environment], ["1", false])
  const bare = geminiInvocation({ home, parentEnvironment: parent, token: "t", model: "claude-opus-5-5-high" })
  same("lib/worker.mjs: a Gemini probe names no worktree and no gate, a Claude model on agy reads the Claude and GPT quota, and no model is refused", [bare.environment.ORBIT_WORKER_WORKTREE, bare.environment.ORBIT_WORKER_RUN, bare.gemini.group, (() => { try { geminiInvocation({ home, parentEnvironment: parent, token: "t", model: "" }); return "built" } catch (error) { return error.message.includes("no default Gemini model") } })()], [undefined, undefined, "Claude and GPT models", true])
  const calls = []
  const reading = await probe({ invocation: bare, cwd: home, run: async (executable, args, options) => { calls.push([executable, args, options.env.ORBIT_WORKER_AGY]); return { status: 0, stdout: USAGE } } })
  same("lib/worker.mjs: a Gemini probe reads /usage with no model turn, gives the weekly reading of its quota group and writes the hooks first", [calls, reading, Object.keys(JSON.parse(readFileSync(join(home, ".gemini", "config", "hooks.json"), "utf8")))], [[["agy", ["-p", "/usage"], "1"]], { utilization: 0.08, resetsAt: geminiUsageReading(USAGE, "Claude and GPT models").resetsAt, status: "allowed" }, [GEMINI_HOOK_GROUP]])
  const logs = { "/h/.gemini/antigravity-cli/cli.log": "I1 a.go:1] started\n", "/h/.gemini/antigravity-cli/log/a.log": "I1 a.go:1] applyAuthResult: email=old@example.test, authMethod=consumer, quotaProject=\n", "/h/.gemini/antigravity-cli/log/b.log": "I1 a.go:1] applyAuthResult: email=new@example.test, authMethod=consumer, quotaProject=\n" }
  const times = { "/h/.gemini/antigravity-cli/log/a.log": 1, "/h/.gemini/antigravity-cli/log/b.log": 2 }
  const read = (file) => { if (!(file in logs)) throw new Error("ENOENT"); return logs[file] }
  same("lib/worker.mjs: the Gemini login is the newest log that names one, and no such log is a signed-out login", [geminiLoginStatus({ home: "/h", read, list: () => ["a.log", "b.log", "note.txt"], stat: (file) => ({ mtimeMs: times[file] }) }), geminiLoginStatus({ home: "/h", read: () => "nothing\n", list: () => [], stat: () => ({ mtimeMs: 0 }) })], [{ loggedIn: true, orgId: "consumer", email: "new@example.test", subscriptionType: null }, { loggedIn: false }])
  const log = join(root, "gemini-outcome.log")
  writeFileSync(log, RUN)
  same("lib/worker.mjs: the outcome of a Gemini log is its conversation id and its final result, with no reading", logOutcome(log, { gemini: true }), { sessionId: CONVERSATION, utilization: null, resetsAt: null, status: null, result: geminiFinalResult(RUN) })
  // The command line of a live Gemini worker in `ps -o command=`, read on 2026-11-29 from agy 1.5.20 on the owner's Mac (pid 20122).
  const geminiWorker = "/opt/homebrew/Caskroom/antigravity-cli/1.5.20,6722198040346624/antigravity --input-format stream-json --output-format stream-json --model gemini-4-carbon-high --dangerously-skip-permissions --print-timeout 45m --settings {\"useG1Credits\":false}\n"
  const listed = (stdout) => isWorkerProcess(process.pid, { run: () => ({ status: 0, stdout }) })
  same("lib/worker.mjs: an agy process and the antigravity binary that agy execs are worker processes, and a path that only holds antigravity is not", [listed("/opt/homebrew/bin/agy --input-format stream-json\n"), listed(geminiWorker), listed("/usr/bin/vim /Users/x/.gemini/antigravity-cli/cli.log\n"), listed("/usr/bin/vim myantigravitynotes\n")], [true, true, false, false])
  const child = fakeChild()
  const directory = join(root, "gemini-launch")
  mkdirSync(directory, { recursive: true })
  const clock = { now: () => 0, setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 2, clearInterval: () => {} }
  const running = launch({ invocation: own, worktree: directory, order: "build it", logFile: join(directory, "w.log"), pidFile: join(directory, "w.pid"), clock, spawnChild: () => child, kill: () => {}, fingerprint: () => "same", logSize: () => 0 })
  child.emit("exit", 0, null)
  const ended = await running
  same("lib/worker.mjs: a Gemini launch sends the order as one stream-json user event and reads its log as a Gemini log", [JSON.parse(child.stdinText), ended.exitCode, ended.result.error], [{ event: "user", message: { content: "build it" } }, 0, null])
}

export const cases = async () => {
  parseCases()
  limitCases()
  readingCases()
  commandCases()
  hookFileCases()
  adapterCases()
  await workerCases()
}
