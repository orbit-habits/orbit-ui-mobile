/**
 * The Gemini runner of the delivery driver's worker slots: its command, its environment, the login of the Antigravity CLI (`agy`),
 * what a `--output-format stream-json` log says about how it stopped, and the weekly reading of `agy -p /usage`.
 * Nothing here starts a process. `agy` has no variable that moves its home, so the home is always `~/.gemini`.
 */

import { closeSync, openSync, readSync, statSync } from "node:fs"
import { join } from "node:path"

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
 */
export const geminiCommand = ({ model }) => ({
  executable: "agy",
  args: ["--input-format", "stream-json", "--output-format", "stream-json", "--model", model, "--dangerously-skip-permissions", "--print-timeout", "45m", "--settings", '{"useG1Credits":false}'],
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
 * remaining share. `resetsAt` is epoch seconds, as in a Codex reading. Null when the group has no weekly line.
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

const LIMIT_TEXT = /RESOURCE_EXHAUSTED|quota (?:is |has been )?(?:exhausted|exceeded|reached)|out of credits|\b429\b/i
const CAPACITY_TEXT = /MODEL_CAPACITY_EXHAUSTED/
const SIGN_IN_TEXT = /not logged in|log in\b|sign in\b|\b401\b|unauthenticated/i

/** True for the text of a reached quota. A model capacity error (503) is a short outage that the CLI retries, so it is no limit. */
export const isGeminiUsageLimit = (message) => typeof message === "string" && LIMIT_TEXT.test(message) && !CAPACITY_TEXT.test(message)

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

/** The same shape as the Claude verdict. A log with no `result` has no failure (the exit code says how it ended), and `SUCCESS` is the only status that is no failure. */
export const geminiFinalResult = (logText) => {
  const result = resultOf(logText)
  const failure = result === null || result.status === "SUCCESS" ? null : String(result.error ?? result.status ?? "the run failed")
  const limit = isGeminiUsageLimit(failure)
  return {
    usageLimitReached: limit,
    authenticationFailed: failure !== null && !limit && SIGN_IN_TEXT.test(failure),
    error: failure,
    needsDecision: result !== null && failure === null ? NEEDS_DECISION_LINE.exec(geminiResultText(logText).trimEnd().split("\n").at(-1))?.[1] ?? null : null,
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
