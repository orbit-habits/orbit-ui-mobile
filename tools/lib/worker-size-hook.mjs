/**
 * The size hooks of a code worker. `pre` is the PreToolUse hook: it denies a new non-test file at the soft cap and any new
 * file at the file cap. At the hard cap it denies every change. `post` is the PostToolUse hook: it records the count and blocks
 * a call that added a disallowed new file.
 * Both measure the worktree against `origin/main` (the base of a stacked branch, `baseRefOf`) with the one count of `diff-size.mjs`.
 * The hook measures the worktree that holds the `cwd` of the call.
 */

import { spawnSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"

import { MAX_CHANGED_FILES, MAX_CHANGED_LINES, SOFT_CHANGED_LINES, baseRefOf, changedFiles, changedLines, gitFiles, provedPaths } from "./diff-size.mjs"
import { CHECK_SCRIPT, GATE_PROGRAMS, GATE_SCRIPTS } from "./gate-commands.mjs"
import { shellCommands } from "./worker-gh-hook.mjs"

const FILE_TOOLS = new Set(["Edit", "Write"])
const SHELL_TOOLS = new Set(["Bash", "Monitor"])
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/
/** The `gh pr` verbs of a worker delivery: it opens, edits and comments on its own pull request and reads its checks. */
const DELIVERY_VERBS = new Set(["create", "edit", "comment", "checks", "view", "diff", "list", "status"])
const TEST_PATH = /(?:^|\/)(?:__tests__|tests)\/|\.(?:test|spec)\.(?:[jt]sx?|[cm]js)$|Tests\.cs$/

/** True for a test path: a `__tests__` or `tests` directory segment, a `.test.<ext>` or `.spec.<ext>` name, or `Tests.cs`. */
export const isTestPath = (path) => TEST_PATH.test(String(path).split("\\").join("/"))

const git = (cwd, args) => {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true })
  if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${String(result.stderr || result.error?.message || "").trim()}`)
  return result.stdout.trim()
}

/**
 * The count of the worktree that holds `cwd`: its lines, its added lines (`additions`), its counted files, every path of the
 * diff, the top directory, the git directory, the commit of a merge in progress (`merge`, else null) and its unmerged paths.
 * Git lists a path as unmerged until the worker stages it.
 */
export const measure = (cwd) => {
  const top = realpathSync(git(cwd, ["rev-parse", "--show-toplevel"]))
  const base = baseRefOf(top)
  const gitDir = git(top, ["rev-parse", "--absolute-git-dir"])
  const merge = existsSync(join(gitDir, "MERGE_HEAD")) ? readFileSync(join(gitDir, "MERGE_HEAD"), "utf8").trim() : null
  const files = gitFiles({ cwd: top, base })
  const options = { proved: provedPaths({ cwd: top, base }) }
  const counted = changedFiles(files, options)
  return {
    top,
    base,
    gitDir,
    lines: changedLines(files, options),
    additions: changedLines(files.map((file) => ({ ...file, deletions: 0 })), options),
    files: counted.length,
    paths: [...new Set(files.map(({ path }) => path))],
    merge,
    unmerged: merge === null ? [] : git(top, ["diff", "--name-only", "-z", "--diff-filter=U"]).split("\0").filter(Boolean),
  }
}

/** The path of a file tool call relative to the top directory, or null for a path outside the worktree. Links in the part that exists resolve first. */
const worktreePath = (top, cwd, filePath) => {
  let existing = resolve(cwd, filePath)
  const rest = []
  while (!existsSync(existing) && dirname(existing) !== existing) {
    rest.unshift(existing.slice(dirname(existing).length + 1))
    existing = dirname(existing)
  }
  const path = relative(top, join(realpathSync(existing), ...rest))
  return path === "" || path.startsWith("..") || isAbsolute(path) ? null : path.split("\\").join("/")
}

const capText = ({ lines, files, unmerged = [] }) =>
  `The diff is at ${lines} lines and ${files} files. The cap is ${MAX_CHANGED_LINES} lines and ${MAX_CHANGED_FILES} files. Commit the finished work and end the run. Name the rest in the pull request text with the line "Part remaining: <what is left>" for a part, or in the Remaining line for a ticket with no parts.${
    unmerged.length === 0 ? "" : ` During the merge, an Edit or a Write that adds no changed lines can still resolve these unmerged paths: ${unmerged.join(", ")}.`
  }`

const MERGE_RULE = "During a merge, a write may not add changed lines."

const growthText = ({ lines, files }) =>
  `The diff is at ${lines} lines and ${files} files. ${MERGE_RULE} Resolve each conflict with the lines of either side or both sides and remove its markers in one edit.`

/** The lines that one file text adds over the base of the merge in progress. Dropping a side's lines adds nothing. */
const fileCount = (top, base, path, text) => {
  const mergeBase = git(top, ["merge-base", base, "HEAD", "MERGE_HEAD"])
  const shown = spawnSync("git", ["show", `${mergeBase}:${path}`], { cwd: top, encoding: "utf8", windowsHide: true })
  const scratch = mkdtempSync(join(tmpdir(), "orbit-size-"))
  try {
    writeFileSync(join(scratch, "base"), shown.status === 0 ? shown.stdout : "")
    writeFileSync(join(scratch, "file"), text)
    const result = spawnSync("git", ["diff", "--no-index", "--numstat", "base", "file"], { cwd: scratch, encoding: "utf8", windowsHide: true })
    if (result.status !== 0 && result.status !== 1) throw new Error(`git diff --no-index failed: ${String(result.stderr || result.error?.message || "").trim()}`)
    const [additions = "0"] = result.stdout.split("\t")
    return additions === "-" ? 0 : Number(additions)
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * True when an Edit or a Write of `path` raises its additions over the merge base, and null when the call names no text to
 * measure (an `agy` call names only the path). An Edit whose `old_string` is not in the file changes nothing, because the tool fails.
 */
const addsLines = (input, top, base, path) => {
  const full = join(top, path)
  const before = existsSync(full) ? readFileSync(full, "utf8") : ""
  const { content, old_string: from, new_string: to, replace_all: all } = input.tool_input
  if (input.tool_name === "Write" ? typeof content !== "string" : typeof from !== "string" || typeof to !== "string" || from === "") return null
  const after = input.tool_name === "Write" ? content : all === true ? before.split(from).join(to) : before.replace(from, () => to)
  return fileCount(top, base, path, after) > fileCount(top, base, path, before)
}

/** The words of a command with its leading variable assignments removed. */
const programWords = (words) => {
  const start = words.findIndex((word) => !ASSIGNMENT.test(word))
  return start === -1 ? [] : words.slice(start)
}

/**
 * True for `git`, a gate command and a `gh pr` delivery call. `worker-gh-hook.mjs` denies `git push` and `gh pr create` for a worker,
 * and it polices every other `gh` write.
 */
const isAllowedAtCap = (words) => {
  const [program, first, second] = words
  if (program === "git") return true
  if (program === "gh") return first === "pr" && DELIVERY_VERBS.has(second)
  if (program === "npx") {
    const name = words.slice(1).find((word) => !word.startsWith("-"))
    return GATE_PROGRAMS.includes(name)
  }
  if (program === "npm") return first === "run" && GATE_SCRIPTS.includes(second)
  return program === "node" && CHECK_SCRIPT.test(first ?? "")
}

/** True when the text has an output redirect outside quotes. `2>&1` and a redirect to `/dev/null` do not count. */
const writesAFile = (text) => {
  const bare = text.replace(/\d*>&\d+/g, "").replace(/&?\d*>>?\s*\/dev\/null\b/g, "")
  let quote = null
  for (let index = 0; index < bare.length; index++) {
    const character = bare[index]
    if (quote !== null) {
      if (character === "\\" && quote === '"') index++
      else if (character === quote) quote = null
    } else if (character === "\\") index++
    else if (character === "'" || character === '"') quote = character
    else if (character === ">") return true
  }
  return false
}

/** True when each command of the shell text is allowed at the hard cap and no redirect writes a file. */
const shellAllowedAtCap = (command) => {
  const commands = shellCommands(command).map(programWords)
  return !writesAFile(command) && commands.length > 0 && commands.every(isAllowedAtCap)
}

/**
 * Why the call may not run, or null. `input` is the PreToolUse input and `counted` is the measure of its worktree, with
 * every path that it held. A new path is a path that the worktree never held. At the soft cap only a new test path is allowed,
 * and at the file cap no new path is allowed. At the hard cap no file in the worktree changes, and only `git`, a gate command
 * and a `gh pr` delivery call run. A file outside the worktree adds nothing to the diff, so a worker can still write the text
 * of its pull request there. During a merge, an Edit or a Write that raises a file's additions over the merge base is denied at
 * every size. At each cap, an Edit or a Write whose every path is an unmerged path is allowed when the hook measures no added
 * lines. The post hook measures every other call of a merge.
 */
export const preDenial = (input, counted) => {
  const tool = input.tool_name
  const atHardCap = counted.lines >= MAX_CHANGED_LINES
  const atFileCap = counted.files >= MAX_CHANGED_FILES
  const atSoftCap = counted.lines >= SOFT_CHANGED_LINES || atFileCap
  if (FILE_TOOLS.has(tool)) {
    const merging = counted.merge !== null
    if (!atSoftCap && !merging) return null
    const inside = [worktreePath(counted.top, input.cwd, String(input.tool_input.file_path))].filter((path) => path !== null)
    const growth = merging ? inside.map((path) => addsLines(input, counted.top, counted.base, path)) : []
    if (growth.includes(true)) return growthText(counted)
    if (!atSoftCap) return null
    if (growth.length > 0 && growth.every((adds) => adds === false) && inside.every((path) => counted.unmerged.includes(path))) return null
    const testExempt = !atFileCap && !atHardCap
    return inside.some((path) => atHardCap || (!counted.paths.includes(path) && !(testExempt && isTestPath(path)))) ? capText(counted) : null
  }
  if (SHELL_TOOLS.has(tool) && atHardCap && !shellAllowedAtCap(String(input.tool_input.command))) return capText(counted)
  return null
}

const recordFile = (counted) => join(counted.gitDir, "orbit-size.json")

const readRecord = (counted) => {
  try {
    return JSON.parse(readFileSync(recordFile(counted), "utf8"))
  } catch {
    return null
  }
}

/** Every path that this worktree held in the diff: the paths of the record and the paths of the diff now. */
const heldPaths = (previous, counted) => [...new Set([...(previous?.paths ?? []), ...counted.paths])]

/**
 * The block reason of a PostToolUse call, or null. `before` is every path that this worktree held in the diff before the call.
 * At the soft cap a new non-test path blocks, and at the file cap or the hard cap any new path blocks. The block reason names
 * each disallowed path and tells the worker to shrink the module. `previous` is the record before the call: during the same
 * merge, a call that raised `additions` gets the reason that names the growth.
 */
export const postReason = (counted, before, previous = null) => {
  if (before === null) return null
  const atHardCap = counted.lines >= MAX_CHANGED_LINES
  const atFileCap = counted.files >= MAX_CHANGED_FILES
  const testExempt = !atFileCap && !atHardCap
  const added = counted.paths.filter((path) => !before.includes(path) && !(testExempt && isTestPath(path)))
  const atCap = counted.lines >= SOFT_CHANGED_LINES || atFileCap
  if (added.length > 0 && atCap) {
    return `The diff is at ${counted.lines} lines and ${counted.files} files. Undo the change to ${added.join(", ")}. Change only files that are already in the diff. A new module ships with its test: cut lines from the module until both fit under ${MAX_CHANGED_LINES} lines, and name the rest in the Remaining line.`
  }
  const grew = counted.merge !== null && previous?.merge === counted.merge && counted.additions > previous.mergeLines
  return grew ? `The diff grew from ${previous.mergeLines} to ${counted.additions} lines during the merge. Undo the lines that the call added. ${MERGE_RULE}` : null
}

/**
 * Writes the count to `<git dir>/orbit-size.json` (`{ lines, files, head, at, paths }`, and `merge` and `mergeLines` during a merge)
 * and returns the block reason, or null. `mergeLines` holds `additions`, and after a block during a merge it keeps the earlier count.
 * The record keeps every path that the diff held, so a path that leaves the diff for a call (a stash, a checkout of another
 * commit) and comes back is not new scope. After a block the record keeps the earlier paths, so each later call blocks until
 * the worker undoes the new path.
 * The rename is atomic, so a hook that runs at the same time never reads half a file.
 */
export const recordCount = (counted, now = new Date()) => {
  const previous = readRecord(counted)
  const reason = postReason(counted, previous?.paths ?? null, previous)
  const head = git(counted.top, ["rev-parse", "HEAD"])
  const record = { lines: counted.lines, files: counted.files, head, at: now.toISOString(), paths: reason === null ? heldPaths(previous, counted) : previous.paths }
  if (counted.merge !== null) Object.assign(record, { merge: counted.merge, mergeLines: reason !== null && previous?.merge === counted.merge ? previous.mergeLines : counted.additions })
  writeFileSync(`${recordFile(counted)}.${process.pid}`, JSON.stringify(record))
  renameSync(`${recordFile(counted)}.${process.pid}`, recordFile(counted))
  return reason
}

/**
 * The PreToolUse reason of a call in `worktree`, or null. The measure holds every path that the worktree held, so a path that a
 * stash or a restore took out of the diff for now is not new scope. The Claude and `agy` hooks use this one rule.
 */
export const preReasonOf = (input, worktree) => {
  const counted = measure(worktree)
  return preDenial(input, { ...counted, paths: heldPaths(readRecord(counted), counted) })
}

/** The PreToolUse output that denies a call. Exit 0 with this JSON is the deny form of claude 2.1.332. */
export const denyOutput = (reason) => ({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: reason } })

/** The PostToolUse output that blocks. `decision: "block"` and `reason` are the top-level fields of claude 2.1.332. */
export const blockOutput = (reason) => ({ decision: "block", reason })

/** The value after `name` in `args`, or null when the flag is missing or its value is empty. */
export const argumentOf = (args, name) => {
  const index = args.indexOf(name)
  const value = index === -1 ? null : args[index + 1] ?? null
  return value === "" ? null : value
}

/** Reads the hook input on stdin. Exit 0 lets the call run. Exit 2 blocks it when the hook cannot measure. */
const main = () => {
  try {
    const [event] = process.argv.slice(2)
    if (event !== "pre" && event !== "post") throw new Error(`the first argument is pre or post, not ${event}`)
    const input = JSON.parse(readFileSync(0, "utf8"))
    const reason = event === "pre" ? preReasonOf(input, input.cwd) : recordCount(measure(input.cwd))
    if (reason !== null) process.stdout.write(`${JSON.stringify(event === "pre" ? denyOutput(reason) : blockOutput(reason))}\n`)
    return
  } catch (error) {
    console.error(`Blocked: the size hook could not measure this call. ${error.message}`)
  }
  process.exitCode = 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main()
