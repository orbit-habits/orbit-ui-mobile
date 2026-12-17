/**
 * The Gemini runner of the delivery driver's worker slots: its command, its environment, the login of the Antigravity CLI (`agy`),
 * what a `--output-format stream-json` log says about how it stopped, and the weekly reading of `agy -p /usage`.
 * Nothing here starts a process. `agy` has no variable that moves its home, so the home is always `~/.gemini`.
 */

import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { GATE_TIMEOUT_SECONDS } from "./gate-commands.mjs"
import { doneEvidenceOf } from "./order.mjs"

const NEEDS_DECISION_LINE = /^NEEDS_DECISION: (\S.*)$/
const TAIL_BYTES = 2 * 1024 * 1024
/** A key in one of these variables replaces the login of `~/.gemini`. */
const LOGIN_OVERRIDES = new Set(["GEMINI_API_KEY", "GOOGLE_API_KEY"])

/** The home of the Antigravity CLI. The CLI has no setting that moves it. */
export const geminiHomeDirectory = (home) => join(home, ".gemini")

/**
 * The command of a Gemini worker. `useG1Credits: false` keeps paid AI credits off after the plan quota ends, and it is passed
 * for this run only because `agy` rewrites its `settings.json`. The order goes in on stdin as one `user` event (`geminiOrder`):
 * a `-p` prompt is dropped in `stream-json` input mode, and a `-p` that holds the order would show it in the process list.
 * The command sets no `--print-timeout`: `agy` 1.5.29 then waits for the turn, and the clocks of `launch` end the run. That limit counts the gate too.
 */
export const geminiCommand = ({ model }) => ({
  executable: "agy",
  args: ["--input-format", "stream-json", "--output-format", "stream-json", "--model", model, "--dangerously-skip-permissions", "--settings", '{"useG1Credits":false}'],
})

/** The stdin of a Gemini worker: one `user` event. A clean close of stdin ends the run after its turn. */
export const geminiOrder = (order) => `${JSON.stringify({ event: "user", message: { content: order } })}\n`

/** The worker environment without any `CLAUDE_*` or `ORBIT_WORKER_*` variable and without a login override. */
export const geminiEnvironment = (workerEnvironment) => {
  const environment = { ...workerEnvironment }
  for (const key of Object.keys(environment)) if (key.startsWith("CLAUDE_") || key.startsWith("ORBIT_WORKER_") || LOGIN_OVERRIDES.has(key)) delete environment[key]
  return environment
}

/**
 * The login of the newest CLI log, in the shape of `claude auth status --json`: `agy` has no status command and keeps its token in
 * the keyring, and it logs `applyAuthResult: email=<email>, authMethod=<method>` at each start. Null when the log names no login.
 */
export const geminiAccountOf = (logText) => {
  let account = null
  for (const line of logText.split("\n")) {
    const found = /applyAuthResult: email=([^,\s]+), authMethod=(\S+?),/.exec(line)
    if (found !== null) account = { orgId: found[2], email: found[1], subscriptionType: null }
  }
  return account
}

/** The quota group of a model slug: a `gemini-` slug draws on "Gemini Models", and any other slug on the Claude and GPT quota. */
export const geminiQuotaGroup = (model) => (model.startsWith("gemini-") ? "Gemini Models" : "Claude and GPT models")

/**
 * The weekly reading of `agy -p /usage`: tab-separated `<group> <window> <remaining>% <reset>` lines. Utilization is 1 minus the
 * remaining share. `resetsAt` is epoch seconds, as in a Claude reading. Null when the group has no weekly line.
 */
export const geminiUsageReading = (text, group) => {
  for (const line of text.split("\n")) {
    const [name, window, remaining, reset] = line.split("\t")
    if (name !== group || window !== "Weekly Limit Remaining") continue
    const left = /^(\d{1,3})%$/.exec(remaining ?? "")?.[1]
    const resetsAt = Date.parse(reset ?? "")
    if (left === undefined || Number.isNaN(resetsAt) || Number(left) > 100) continue
    return { utilization: (100 - Number(left)) / 100, resetsAt: Math.floor(resetsAt / 1000), status: left === "0" ? "rejected" : "allowed" }
  }
  return null
}

const LIMIT_TEXT = /RESOURCE_EXHAUSTED|quota (?:is |has been )?(?:exhausted|exceeded|reached)|usage limit reached|out of credits|\b429\b/i
const CAPACITY_TEXT = /MODEL_CAPACITY_EXHAUSTED/
const SIGN_IN_TEXT = /not logged in|log in\b|sign in\b|\b401\b|unauthenticated/i

/** True for the text of a reached quota. A model capacity error (503) is a short outage that the CLI retries, so it is no limit. */
export const isGeminiUsageLimit = (message) => typeof message === "string" && LIMIT_TEXT.test(message) && !CAPACITY_TEXT.test(message)

// The duration of `Resets in <t>` has the form of a Go duration (`1h55m7s`). "ms" is no minute.
const RESET_TEXT = /\bResets in (?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?/i

/** The time in ms that `Resets in <t>` of a limit text names, or null when the text names none. */
export const geminiResetIn = (message) => {
  const match = typeof message === "string" ? RESET_TEXT.exec(message) : null
  if (match === null || match.slice(1).every((part) => part === undefined)) return null
  const [hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0))
  return Math.ceil(((hours * 60 + minutes) * 60 + seconds) * 1000)
}

const AGY_ERROR_LINE = /^AGY_ERROR: (\{.*\})\s*$/

/** The text of the last `AGY_ERROR` line of a used up quota (status RESOURCE_EXHAUSTED or code 429, no model capacity error), or null. */
const agyLimitError = (logText) => {
  let found = null
  for (const line of logText.split("\n")) {
    const json = AGY_ERROR_LINE.exec(line)?.[1]
    if (json === undefined || CAPACITY_TEXT.test(json)) continue
    try {
      const error = JSON.parse(json)
      if (error?.status === "RESOURCE_EXHAUSTED" || error?.error_code === 429) found = String(error.short_error ?? `${error.status} (code ${error.error_code})`)
    } catch { /* a cut line */ }
  }
  return found
}

const parseLines = function* (logText) {
  for (const line of logText.split("\n")) {
    if (!line.startsWith("{")) continue
    try { yield JSON.parse(line) } catch { /* a cut first line of a tail */ }
  }
}

/** The `result` of the last `result` event of a log, or null. */
const resultOf = (logText) => {
  let result = null
  for (const record of parseLines(logText)) if (record?.event === "result" && record.result !== null && typeof record.result === "object") result = record.result
  return result
}

/** The conversation id of a log (the `init` event, else a step or the result), or null. */
export const geminiSessionId = (logText) => {
  for (const record of parseLines(logText)) {
    const id = record?.conversation_id ?? record?.step_update?.conversation_id ?? record?.result?.conversation_id
    if (typeof id === "string") return id
  }
  return null
}

/** The response of the final `result`, or "" when the run has none or did not succeed. */
export const geminiResultText = (logText) => {
  const result = resultOf(logText)
  return typeof result?.response === "string" && result.status === "SUCCESS" ? result.response : ""
}

/**
 * The same shape as the Claude verdict. A log with no `result` has no failure (the exit code says how it ended), and `SUCCESS` is the only status that is no failure.
 * A run that did not succeed and logged an `AGY_ERROR` line of a used up quota is a usage limit, and that line is its error.
 */
export const geminiFinalResult = (logText) => {
  const result = resultOf(logText)
  const reported = result === null || result.status === "SUCCESS" ? null : String(result.error ?? result.status ?? "the run failed")
  const agyLimit = result?.status === "SUCCESS" ? null : agyLimitError(logText)
  const limit = isGeminiUsageLimit(reported) || agyLimit !== null
  const failure = limit && !isGeminiUsageLimit(reported) ? agyLimit : reported
  const clean = result !== null && failure === null
  return {
    usageLimitReached: limit,
    authenticationFailed: failure !== null && !limit && SIGN_IN_TEXT.test(failure),
    error: failure,
    needsDecision: clean ? NEEDS_DECISION_LINE.exec(geminiResultText(logText).trimEnd().split("\n").at(-1))?.[1] ?? null : null,
    done: clean ? doneEvidenceOf(geminiResultText(logText)) : null,
  }
}

const readTail = (file) => {
  let descriptor
  try {
    const size = statSync(file).size
    const length = Math.min(size, TAIL_BYTES)
    const buffer = Buffer.alloc(length)
    descriptor = openSync(file, "r")
    readSync(descriptor, buffer, 0, length, size - length)
    return buffer.toString("utf8")
  } catch {
    return ""
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

/** The session id of a log file. The log holds no weekly reading, so the readings are null and the probe of `/usage` supplies them. */
export const geminiLogEvent = (logFile) => ({ sessionId: geminiSessionId(readTail(logFile)), utilization: null, resetsAt: null, status: null })

/** The final result of a log file: the last 2 MiB of it hold its end. */
export const geminiLogFinalResult = (logFile) => geminiFinalResult(readTail(logFile))

/** The name of the one hook group of the driver in `~/.gemini/config/hooks.json`. Every other group belongs to another tool or to the owner. */
export const GEMINI_HOOK_GROUP = "orbit-worker"
/** The variable that marks a process as a driver run. The owner's own `agy` reads the same hooks file and has no such variable. */
export const GEMINI_WORKER_MARK = "ORBIT_WORKER_AGY"
/** The variable that lets a Gemini run read the coding standards, because the ticket of the run names the file and the work edits it. */
export const GEMINI_STANDARDS_VARIABLE = "ORBIT_WORKER_STANDARDS"
/** The tools of `agy` that run a shell command or write a file. A matcher is a regular expression on the tool name. */
export const GEMINI_GUARDED_TOOLS = "run_command|write_to_file|replace_file_content|multi_replace_file_content"
/** The tool of `agy` that reads a file (`AbsolutePath` is its argument). Only the `PreToolUse` hook sees it, to deny the read of the coding standards. */
export const GEMINI_READ_TOOLS = "view_file"
/** The time that a size measure may take, in seconds. */
const SIZE_HOOK_TIMEOUT_SECONDS = 120

/** The hooks file of `agy`. `agy` has no variable that moves it. */
export const geminiHooksFile = (geminiHome) => join(geminiHome, "config", "hooks.json")

/** The file where the hook adapter notes each call that the `gh` hook blocks. */
export const geminiBlockLogFile = (geminiHome) => join(geminiHome, "orbit-hook-blocks.log")

const plainPath = (path) => {
  if (/\s/.test(path)) throw new Error(`the path ${path} holds a space, and an agy hook command cannot quote it`)
  return path
}

/**
 * The hook group of the driver: one adapter command for each event. The adapter reads the environment of the `agy` process, so
 * it does nothing in a run with no `ORBIT_WORKER_AGY`. `agy` runs the command as written, so the paths hold no space.
 */
export const geminiHooksGroup = ({ adapterPath, blockLogPath }) => {
  const command = (event) => `node ${plainPath(adapterPath)} ${event} --block-log ${plainPath(blockLogPath)}`
  return {
    PreToolUse: [{ matcher: `${GEMINI_GUARDED_TOOLS}|${GEMINI_READ_TOOLS}`, hooks: [{ type: "command", command: command("PreToolUse"), timeout: SIZE_HOOK_TIMEOUT_SECONDS }] }],
    PostToolUse: [{ matcher: GEMINI_GUARDED_TOOLS, hooks: [{ type: "command", command: command("PostToolUse"), timeout: SIZE_HOOK_TIMEOUT_SECONDS }] }],
    Stop: [{ type: "command", command: command("Stop"), timeout: GATE_TIMEOUT_SECONDS }],
  }
}

/**
 * The text of the hooks file with the driver group set and every other group kept in its place. A text that is no JSON object
 * throws, so the driver never writes over a file of the owner that it cannot read. An empty or missing file gives the group alone.
 */
export const mergeGeminiHooks = (text, group) => {
  let hooks = {}
  if (text !== null && text.trim() !== "") {
    hooks = JSON.parse(text)
    if (hooks === null || typeof hooks !== "object" || Array.isArray(hooks)) throw new Error("the agy hooks file is no JSON object")
  }
  return `${JSON.stringify({ ...hooks, [GEMINI_HOOK_GROUP]: group }, null, 2)}\n`
}

/** Writes the driver group into the hooks file of `geminiHome` before a launch or a probe. A file that holds the group already is not written again. */
export const writeGeminiHome = ({ geminiHome, adapterPath }) => {
  const file = geminiHooksFile(geminiHome)
  mkdirSync(join(geminiHome, "config"), { recursive: true })
  const before = existsSync(file) ? readFileSync(file, "utf8") : null
  const after = mergeGeminiHooks(before, geminiHooksGroup({ adapterPath, blockLogPath: geminiBlockLogFile(geminiHome) }))
  if (after === before) return
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, after)
  renameSync(temporary, file)
}

/** The newest CLI log of `agy`: `cli.log` links to it. */
export const geminiCliLog = (geminiHome) => join(geminiHome, "antigravity-cli", "cli.log")
