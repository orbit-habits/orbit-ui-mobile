/**
 * The hook adapter of a Gemini (`agy`) worker. `agy` runs one command for each hook event, gives it its own input on stdin
 * (`toolCall.name`, `toolCall.args`, `cwd`, `conversationId`) and reads its decision as JSON on stdout. The adapter turns the input
 * into the shape that the `gh`, size and gate hooks read, runs their checks, and prints the `agy` decision.
 * The owner's own `agy` reads the same hooks file, so a process with no `ORBIT_WORKER_AGY` gets an allow at once.
 * It runs the `gh` hook of the same file on each shell command of a driver run. It runs the size hooks while `ORBIT_WORKER_WORKTREE` names a
 * worktree, and the gate hook at the stop while `ORBIT_WORKER_RUN` names a launch. The plain prefixes and the file rules of
 * `WORKER_DENY` refuse the denied commands and file writes. A read of `STANDARDS_FILE` is denied too, as the `CODE_WORKER_DENY` of a
 * Claude worker does, only in a run with a worktree (a code worker), unless `ORBIT_WORKER_STANDARDS` says that the ticket edits the file.
 */

import { appendFileSync, readFileSync, realpathSync } from "node:fs"
import { pathToFileURL } from "node:url"

import { GEMINI_READ_TOOLS, GEMINI_STANDARDS_VARIABLE, GEMINI_WORKER_MARK } from "./gemini-runner.mjs"
import { STANDARDS_FILE, WORKER_DENY } from "./worker.mjs"
import { gate } from "./worker-gate-hook.mjs"
import { ghDenial, shellCommands } from "./worker-gh-hook.mjs"
import { argumentOf, measure, preReasonOf, recordCount } from "./worker-size-hook.mjs"

/** The `agy` tool of a shell command, and the tools that write a file with the tool name that the size hook reads for each. */
const SHELL_TOOL = "run_command"
const FILE_TOOLS = Object.freeze({ write_to_file: "Write", replace_file_content: "Edit", multi_replace_file_content: "Edit" })
const ALLOW = Object.freeze({ decision: "allow" })
const EVENTS = new Set(["PreToolUse", "PostToolUse", "Stop"])
const READ_TOOL = GEMINI_READ_TOOLS
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/

/** The plain command prefixes of a deny list of `Bash(<words> *)` patterns: lower-case words only, so a flag, a variable or a wildcard inside the prefix drops the rule. */
export const plainPrefixes = (denyPatterns) => denyPatterns.flatMap((pattern) => {
  const prefix = /^Bash\((.*?)[ ]?\*?\)$/.exec(pattern)?.[1]
  return prefix !== undefined && /^[a-z]+( [a-z]+)*$/.test(prefix) ? [prefix.split(" ")] : []
})

/** The file suffixes that `WORKER_DENY` keeps out of reach of an edit: `Edit(**\/<suffix>)` and `Write(**\/<suffix>)`. */
const DENIED_FILES = [...new Set(WORKER_DENY.flatMap((pattern) => /^(?:Edit|Write)\(\*\*\/(.+)\)$/.exec(pattern)?.[1] ?? []))]
const DENIED_PREFIXES = plainPrefixes(WORKER_DENY)

/**
 * The input of the Claude hooks for one `agy` call: `tool_name` `Bash` with `tool_input.command` for a shell command, `Write` or
 * `Edit` with `tool_input.file_path` for a file tool, `Read` with `tool_input.file_path` for the read tool, and null for any other tool. The `cwd` is the `Cwd` of the call, else the
 * `cwd` of the input. The session is the conversation id.
 */
export const hookInputOf = (input) => {
  const name = input?.toolCall?.name
  const args = input?.toolCall?.args ?? {}
  const cwd = typeof args.Cwd === "string" && args.Cwd !== "" ? args.Cwd : input?.cwd ?? null
  const session = input?.conversationId ?? null
  if (name === SHELL_TOOL) return { tool_name: "Bash", tool_input: { command: String(args.CommandLine ?? "") }, cwd, session_id: session }
  if (Object.hasOwn(FILE_TOOLS, name)) return { tool_name: FILE_TOOLS[name], tool_input: { file_path: String(args.TargetFile ?? "") }, cwd, session_id: session }
  if (name === READ_TOOL) return { tool_name: "Read", tool_input: { file_path: String(args.AbsolutePath ?? "") }, cwd, session_id: session }
  return null
}

/** Why `WORKER_DENY` refuses the call, or null: a shell command that starts with a plain prefix of the list, or a file that the list names. */
export const denyListReason = (hookInput, environment = {}) => {
  if (hookInput.tool_name === "Read") {
    const read = hookInput.tool_input.file_path
    return (read === STANDARDS_FILE || read.endsWith(`/${STANDARDS_FILE}`)) && environment.ORBIT_WORKER_WORKTREE && environment[GEMINI_STANDARDS_VARIABLE] !== "1" ? `a code worker never reads ${STANDARDS_FILE}` : null
  }
  if (hookInput.tool_name === "Bash") {
    const programs = shellCommands(hookInput.tool_input.command).map((words) => words.slice(Math.max(0, words.findIndex((word) => !ASSIGNMENT.test(word)))))
    const hit = programs.find((words) => DENIED_PREFIXES.some((prefix) => prefix.every((word, index) => words[index] === word)))
    return hit === undefined ? null : `\`${hit.slice(0, 3).join(" ")}\` is not allowed for a worker`
  }
  const file = hookInput.tool_input.file_path
  return DENIED_FILES.some((suffix) => file === suffix || file.endsWith(`/${suffix}`)) ? `a worker never writes ${file}` : null
}

/**
 * The `agy` decision for one hook call. `environment` is the environment of the `agy` process, and `checks` holds the seams of the
 * three hooks. A check that throws blocks the call, as the exit 2 of a Claude hook does. The gate never blocks on its own failure:
 * the driver reads a missing gate record as a red gate.
 */
export const agyDecision = ({ event, input, environment, blockLog = null, checks = HOOK_CHECKS, note = appendNote }) => {
  if (!EVENTS.has(event)) throw new Error(`the event is PreToolUse, PostToolUse or Stop, not ${event}`)
  if (environment[GEMINI_WORKER_MARK] !== "1") return event === "PostToolUse" ? {} : ALLOW
  const worktree = environment.ORBIT_WORKER_WORKTREE || null
  const branch = environment.ORBIT_WORKER_BRANCH || null
  if (event === "Stop") {
    const run = environment.ORBIT_WORKER_RUN || null
    if (worktree === null || run === null) return ALLOW
    try {
      const output = checks.gate({ cwd: worktree, run, baseline: environment.ORBIT_WORKER_HEAD || null })
      return output === null ? ALLOW : { decision: "continue", reason: output.reason }
    } catch (error) {
      process.stderr.write(`The gate hook could not run the gate. ${error.message}\n`)
      return ALLOW
    }
  }
  const hookInput = hookInputOf(input)
  if (hookInput === null) return event === "PostToolUse" ? {} : ALLOW
  if (event === "PostToolUse") {
    if (hookInput.tool_name === "Read") return {}
    // `agy` reads no decision after a call, so the record of the count is all that this event writes.
    if (worktree !== null) {
      try { checks.record(worktree) } catch (error) { process.stderr.write(`The size hook could not record this call. ${error.message}\n`) }
    }
    return {}
  }
  const deny = (reason) => ({ decision: "deny", reason: `Blocked: ${reason}.` })
  try {
    // The `gh` hook speaks first, so a denied `gh` call names its own rule. Each denied shell command goes in the block log.
    const shell = hookInput.tool_name === "Bash"
    const own = worktree !== null && branch !== null ? { worktree, branch } : null
    const reason = (shell ? checks.gh({ command: hookInput.tool_input.command, cwd: hookInput.cwd, own }) : null) ?? denyListReason(hookInput, environment)
    if (reason !== null) {
      if (shell && blockLog !== null) note(blockLog, `${JSON.stringify({ at: new Date().toISOString(), cwd: hookInput.cwd, reason })}\n`)
      return deny(reason)
    }
    if (worktree === null || hookInput.tool_name === "Read") return ALLOW
    const sized = checks.size(hookInput, worktree)
    return sized === null ? ALLOW : { decision: "deny", reason: sized }
  } catch (error) {
    return deny(`the worker hook could not check this call. ${error.message}`)
  }
}

const appendNote = (file, line) => appendFileSync(file, line)

const HOOK_CHECKS = Object.freeze({
  gh: (options) => ghDenial(options),
  size: (hookInput, worktree) => preReasonOf(hookInput, worktree),
  record: (worktree) => recordCount(measure(worktree)),
  gate: (options) => gate(options),
})

/** Reads the `agy` input on stdin and prints the decision. A failure to read the input denies a tool call and allows a stop. */
const main = () => {
  const args = process.argv.slice(2)
  const [event] = args
  let text = ""
  try { text = readFileSync(0, "utf8") } catch { /* an empty stdin is no input */ }
  let output
  try {
    output = agyDecision({ event, input: text.trim() === "" ? null : JSON.parse(text), environment: process.env, blockLog: argumentOf(args, "--block-log") })
  } catch (error) {
    process.stderr.write(`The worker hook could not read its input. ${error.message}\n`)
    output = event === "PreToolUse" && process.env[GEMINI_WORKER_MARK] === "1" ? { decision: "deny", reason: `Blocked: the worker hook could not read this call. ${error.message}.` } : event === "PostToolUse" ? {} : ALLOW
  }
  process.stdout.write(`${JSON.stringify(output)}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main()
