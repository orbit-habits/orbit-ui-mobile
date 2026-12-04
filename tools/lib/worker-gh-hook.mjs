/**
 * The PreToolUse hook of a code worker. It reads one Bash call and blocks each `gh` write, except `gh pr create` and an edit
 * or a comment on the pull request of the worker's own branch. A permission pattern cannot say "my own pull request".
 * It also refuses each blocking wait on CI: `gh pr checks --watch`, `gh run watch` and a loop of `sleep` with `gh pr checks`
 * or `gh run view`. The driver watches CI, so a worker ends its run after its last push.
 * After the first `git push` of a run that moved `origin/<branch>`, it also refuses a local test or build run and a wait loop
 * (`afterPushDenial`). Claude and `agy` workers both run this hook, so the one rule holds for each of them.
 * It reads the command text, so it does not see a `gh` call that a script or a `bash -c` string makes.
 */

import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"

/** Words that can stand before a program, so the program is a later word of the command. */
const PREFIX_WORDS = new Set(["!", "{", "builtin", "command", "do", "elif", "else", "env", "exec", "if", "nice", "nohup", "sudo", "then", "time", "timeout", "until", "while", "xargs"])
const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/

/** The `gh` commands that a code worker may run in each group: the reads, `gh pr create` and the local checkout. */
const GH_ALLOWED = Object.freeze({
  cache: ["list", "ls"],
  issue: ["list", "ls", "status", "view"],
  label: ["list", "ls"],
  pr: ["checkout", "checks", "create", "diff", "list", "ls", "new", "status", "view"],
  release: ["download", "list", "ls", "verify", "verify-asset", "view"],
  repo: ["clone", "list", "ls", "read-dir", "read-file", "view"],
  ruleset: ["check", "list", "ls", "view"],
  run: ["download", "list", "ls", "view"],
  variable: ["get", "list", "ls"],
  workflow: ["list", "ls", "view"],
})
const LOOP_WORDS = new Set(["for", "until", "while"])
const WAIT_REASON = "the driver watches CI and sends an order for a red check, so end your run now and never wait for a check"
const GH_READ_GROUPS = new Set(["help", "search", "status", "version"])

/** The only flags of the two writes on the worker's own pull request. Each one takes a value. */
const OWN_PULL_FLAGS = Object.freeze({
  edit: ["--add-label", "--body-file", "--remove-label", "-F"],
  comment: ["--body", "--body-file", "-F", "-b"],
})

/** Labels that only the driver or the owner may set or remove. */
export const PROTECTED_PULL_LABELS = Object.freeze(["design-system", "flag:approved", "gate", "needs:owner", "parked"])
const PROTECTED_LABEL_SET = new Set(PROTECTED_PULL_LABELS)
const DRIVER_MARKER = "<!-- orbit-drive:"

const API_VALUE_FLAGS = new Set(["--cache", "--field", "--header", "--hostname", "--input", "--jq", "--method", "--preview", "--raw-field", "--template"])
const API_SHORT_FLAGS = Object.freeze({ F: "--field", H: "--header", X: "--method", f: "--raw-field", p: "--preview", q: "--jq", t: "--template" })

/**
 * The simple commands of a shell text as lists of words, in the order they run: a substitution comes before the command
 * that holds it. Quotes are removed, and redirect targets, comments and heredoc bodies are dropped.
 */
export const shellCommands = (text) => {
  const commands = []
  /** Reads from `start` to the unquoted `closer`, and returns the index of that closer or the end of the text. */
  const read = (start, closer) => {
    let words = []
    let word = null
    let target = null
    const heredocs = []
    const add = (part) => { word = (word ?? "") + part }
    const endWord = () => {
      if (word === null) return
      if (target === "heredoc") heredocs.push(word)
      else if (target === null) words.push(word)
      word = null
      target = null
    }
    const endCommand = () => {
      endWord()
      if (words.length > 0) commands.push(words)
      words = []
    }
    const readQuoted = (from) => {
      let index = from
      for (; index < text.length && text[index] !== '"'; index++) {
        if (text[index] === "\\" && '$`"\\\n'.includes(text[index + 1])) add(text[++index].replace("\n", ""))
        else if (text[index] === "`") index = read(index + 1, "`")
        else if (text.startsWith("$(", index)) { add("$"); index = read(index + 2, ")") }
        else add(text[index])
      }
      return index
    }
    const skipHeredocs = (newline) => {
      let index = newline
      while (heredocs.length > 0 && index < text.length) {
        const delimiter = heredocs.shift()
        let line = null
        while (line !== delimiter && index < text.length) {
          const end = text.indexOf("\n", index + 1)
          const stop = end === -1 ? text.length : end
          line = text.slice(index + 1, stop).replace(/^\t+/, "")
          index = stop
        }
      }
      return index
    }
    let index = start
    for (; index < text.length; index++) {
      const character = text[index]
      if (character === closer) break
      if (character === "\\") {
        if (text[index + 1] !== "\n") add(text[index + 1] ?? "")
        index++
      } else if (character === "'") {
        const end = text.indexOf("'", index + 1)
        const stop = end === -1 ? text.length : end
        add(text.slice(index + 1, stop))
        index = stop
      } else if (character === '"') {
        add("")
        index = readQuoted(index + 1)
      } else if (character === "#" && word === null) {
        const end = text.indexOf("\n", index)
        index = (end === -1 ? text.length : end) - 1
      } else if (character === " " || character === "\t") {
        endWord()
      } else if (character === "<" || character === ">" || (character === "&" && text[index + 1] === ">")) {
        if (/^\d+$/.test(word ?? "")) word = null
        else endWord()
        const operator = /^(?:<<<|<<-|<<|&>>|&>|>>|>&|>\||<&|<>|<|>)/.exec(text.slice(index, index + 3))[0]
        target = operator === "<<" || operator === "<<-" ? "heredoc" : "redirect"
        index += operator.length - 1
      } else if (character === "`") {
        add("$")
        index = read(index + 1, "`")
      } else if (character === "(") {
        // `$(` and `<(` belong to the command around them, and a plain `(` starts a subshell.
        if (word?.endsWith("$")) index = read(index + 1, ")")
        else if (target !== null && word === null) { target = null; index = read(index + 1, ")") }
        else { endCommand(); index = read(index + 1, ")") }
      } else if (character === "\n") {
        endCommand()
        index = skipHeredocs(index)
      } else if (";&|)".includes(character)) {
        endCommand()
      } else {
        add(character)
      }
    }
    endCommand()
    return index
  }
  read(0, null)
  return commands
}

/** The place of the program in the words of one command, after the prefix words, the assignments and the flags of a prefix. */
const programAt = (words) => {
  let prefixed = false
  let index = 0
  for (; index < words.length; index++) {
    if (PREFIX_WORDS.has(words[index])) prefixed = true
    else if (!ASSIGNMENT.test(words[index]) && !(prefixed && /^(?:-.*|\d+[smhd]?)$/.test(words[index]))) break
  }
  return index
}

/** The arguments of the `gh` call of one command and the place of `gh` in it, or null when the command runs another program. */
const ghCallOf = (words) => {
  const index = programAt(words)
  return /(?:^|\/)gh$/.test(words[index] ?? "") ? { at: index, args: words.slice(index + 1) } : null
}

/** The first two words of a `gh` call that are no flag and no repository value. */
const commandWords = (args) => {
  const words = []
  for (let index = 0; index < args.length && words.length < 2; index++) {
    if (args[index] === "-R" || args[index] === "--repo") index++
    else if (!args[index].startsWith("-")) words.push(args[index])
  }
  return words
}

/** `gh pr edit --help` prints help. A `--help` after another flag can be the value of that flag, so it does not count. */
const isHelp = (args) => args.at(-1) === "--help" && args.slice(0, -1).every((argument) => !argument.startsWith("-"))

/** Why a `gh api` call is a write, or null for a read: a GET with no body, or a GraphQL query. */
const apiDenial = (args) => {
  const flags = []
  let endpoint = null
  for (let index = 0; index < args.length; index++) {
    const argument = args[index]
    if (argument.startsWith("--")) {
      const [name, ...value] = argument.split("=")
      if (API_VALUE_FLAGS.has(name)) flags.push([name, value.length > 0 ? value.join("=") : args[++index] ?? ""])
    } else if (argument.startsWith("-") && argument.length > 1) {
      const cluster = argument.slice(1).replace(/^i+/, "")
      const name = API_SHORT_FLAGS[cluster[0]]
      if (name !== undefined) flags.push([name, cluster.length > 1 ? cluster.slice(1).replace(/^=/, "") : args[++index] ?? ""])
    } else {
      endpoint ??= argument
    }
  }
  const values = (...names) => flags.filter(([name]) => names.includes(name)).map(([, value]) => value)
  if (values("--method").some((method) => method.toUpperCase() !== "GET") || values("--input").length > 0) return "a `gh api` write is not allowed"
  const fields = values("--field", "--raw-field")
  if (fields.length === 0) return null
  const queries = fields.filter((field) => field.startsWith("query=")).map((field) => field.slice("query=".length).trim())
  const reads = /^\/?graphql$/.test(endpoint ?? "") && queries.length > 0 && queries.every((query) => /^(?:query\b|\{)/.test(query) && !/\bmutation\b/.test(query))
  return reads ? null : "a `gh api` call with a field is a write. Only a GraphQL query that starts with `query` or `{` may have fields"
}

/**
 * The values of a `gh` label flag. `gh` reads each value as one CSV record (spf13/pflag `StringSlice`), so a double quote groups a
 * value and `""` is one quote: `"gate",x` holds `gate` and `x`. `csv.Reader.Read` returns one record, so an unquoted line break ends the
 * list. A quote anywhere toggles the group, and each unquoted line break splits the values, which reads more than Go reads.
 */
const csvValues = (text) => {
  const values = []
  let value = ""
  let quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '"' && quoted && text[index + 1] === '"') { value += '"'; index++ }
    else if (char === '"') quoted = !quoted
    else if (!quoted && (char === "," || char === "\n" || char === "\r")) { values.push(value); value = "" }
    else value += char
  }
  return [...values, value]
}

const protectedLabelIn = (value) => csvValues(String(value ?? ""))
  .map((item) => item.trim().toLowerCase())
  .find((item) => PROTECTED_LABEL_SET.has(item)) ?? null

/** The short flags of `gh pr create` that take a value. A cluster such as `-dl gate` reads the boolean flags, then the first value flag takes the rest. */
const PR_CREATE_VALUE_SHORT_FLAGS = new Set(["B", "F", "H", "T", "a", "b", "l", "m", "p", "r", "t"])

const prCreateDenial = (args) => {
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    // `--recover` fills the form from a file that an earlier failed run saved, and that file holds its labels.
    if (arg === "--recover" || arg.startsWith("--recover=")) return "a worker may not run `gh pr create --recover`, because it restores labels that this hook cannot read"
    let value = null
    if (arg === "--label") value = args[index + 1] ?? ""
    else if (arg.startsWith("--label=")) value = arg.slice("--label=".length)
    else if (/^-[^-]/.test(arg)) {
      for (let at = 1; at < arg.length; at++) {
        if (!PR_CREATE_VALUE_SHORT_FLAGS.has(arg[at])) continue
        // A cluster ends at its first value flag. No word is skipped, not even the value of a label flag: `gh` can read the flag
        // itself as the value of the word before it (`--body -dl --label gate`), so the scan reads the next word as a label and
        // as a flag, which can only refuse more.
        if (arg[at] === "l") value = at + 1 < arg.length ? arg.slice(at + 1).replace(/^=/, "") : args[index + 1] ?? ""
        break
      }
    }
    const locked = value === null ? null : protectedLabelIn(value)
    if (locked !== null) return `a worker may not create a pull request with the protected label \`${locked}\``
  }
  return null
}

/** True for the program `name` in the words of one command. */
const runs = (words, name) => new RegExp(`(?:^|/)${name}$`).test(words[programAt(words)] ?? "")

/** Why the call waits on CI, or null: `gh pr checks --watch`, `gh run watch`, `watch` over `gh`, or a loop of `sleep` with `gh pr checks` or `gh run view`. */
const waitDenial = (commands) => {
  const calls = commands.map((words) => ({ words, call: ghCallOf(words) }))
  const reads = calls.filter(({ call }) => call !== null).map(({ call }) => commandWords(call.args))
  const watching = calls.some(({ call }) => {
    if (call === null) return false
    const [group, verb] = commandWords(call.args)
    return (group === "run" && verb === "watch") || (group === "pr" && verb === "checks" && call.args.some((argument) => argument === "--watch" || argument.startsWith("--watch=")))
  })
  const polling = commands.some((words) => LOOP_WORDS.has(words[0])) && commands.some((words) => runs(words, "sleep")) && reads.some(([group, verb]) => (group === "pr" && verb === "checks") || (group === "run" && verb === "view"))
  const wrapped = commands.some((words) => runs(words, "watch") && words.includes("gh"))
  return watching || polling || wrapped ? WAIT_REASON : null
}

/** Why the worker may not edit or comment here, or null when the target is the pull request of its own branch. */
const ownPullDenial = ({ verb, args, cwd, own, read }) => {
  const flags = OWN_PULL_FLAGS[verb]
  const selectors = []
  for (let index = 0; index < args.length; index++) {
    if (!args[index].startsWith("-")) { selectors.push(args[index]); continue }
    const [flag, ...inline] = args[index].split("=")
    if (!flags.includes(flag)) return `\`gh pr ${verb}\` takes only ${flags.join(", ")} here, not ${args[index]}`
    const value = inline.length > 0 ? inline.join("=") : args[++index] ?? ""
    if (verb === "edit" && (flag === "--add-label" || flag === "--remove-label")) {
      const locked = protectedLabelIn(value)
      if (locked !== null) return `a worker may not add or remove the protected label \`${locked}\``
    }
    if (verb === "comment" && (flag === "--body" || flag === "-b") && value.includes(DRIVER_MARKER)) {
      return "a worker comment may not carry an `orbit-drive` marker"
    }
    if (verb === "comment" && (flag === "--body-file" || flag === "-F")) {
      if (value === "-") return "a worker comment with `--body-file` must name a file, not `-`"
      if (read.file?.(cwd, value)?.includes(DRIVER_MARKER)) return "a worker comment may not carry an `orbit-drive` marker"
    }
  }
  if (own === null) return "this run has no branch of its own, so it may edit no pull request"
  const here = read.checkout(cwd)
  if (here.root !== read.checkout(own.worktree).root) return `run \`gh pr ${verb}\` in your working tree ${own.worktree}`
  if (selectors.length > 1) return `\`gh pr ${verb}\` takes at most one pull request`
  const [selector] = selectors
  if (selector === undefined) return here.branch === own.branch ? null : `your branch is ${own.branch}, and the working tree is on ${here.branch || "no branch"}`
  if (selector === own.branch) return null
  const pull = read.ownPull(own)
  return selector === String(pull.number) || selector === pull.url ? null : `${selector} is not the pull request of your branch ${own.branch}, which is ${pull.number}`
}

/** The test and build tools that a worker may run before its first push and never after it. */
const TEST_PROGRAMS = new Set(["jest", "playwright", "vitest"])
const TEST_PROGRAM_FILE = /(?:^|\/)(?:jest|playwright|vitest)(?:\.m?js)?$/
const SOURCE_FILE = /\.[cm]?[jt]sx?$/
const AFTER_PUSH_REASON = "the driver watches CI and sends an order for a red check. You pushed already, so end your run now and run no local test, no build and no wait loop"
/** The flags of `npm` and `turbo` that take a value, so the value is no verb. */
const VALUE_FLAGS = new Set(["--prefix", "--workspace", "-w", "--cwd", "-C", "--filter", "-F"])
const SOURCE_RUNNERS = new Set(["npm", "pnpm", "yarn", "turbo", "node"])

const baseName = (word) => word.slice(word.lastIndexOf("/") + 1)

/** The words of a call that no flag and no value of a flag hides: `npm --prefix apps/web run test` gives `run`, `test`. */
const plainWords = (args) => {
  const words = []
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--") continue
    if (args[index].startsWith("-")) {
      if (VALUE_FLAGS.has(args[index])) index++
    } else words.push(args[index])
  }
  return words
}

/** True when the command runs a test or build tool, or `tsc` with no source file, which checks the whole project. */
const isLocalRun = (words) => {
  const at = programAt(words)
  const program = baseName(words[at] ?? "")
  const args = words.slice(at + 1)
  const reaches = (name) => args.some((word) => baseName(word) === name)
  if (program === "npx" || program === "bunx") {
    const start = args.findIndex((word) => !word.startsWith("-"))
    return start !== -1 && isLocalRun(args.slice(start))
  }
  if (TEST_PROGRAMS.has(program)) return true
  if (program === "tsc" || (SOURCE_RUNNERS.has(program) && reaches("tsc"))) return !args.some((word) => SOURCE_FILE.test(word))
  if (SOURCE_RUNNERS.has(program) && args.some((word) => TEST_PROGRAM_FILE.test(word))) return true
  if (program === "npm" || program === "pnpm" || program === "yarn") {
    const [verb, script] = plainWords(args)
    return verb === "test" || verb === "t" || ((verb === "run" || verb === "run-script") && /^(?:test|build)/.test(script ?? ""))
  }
  if (program === "turbo") {
    const [verb, ...tasks] = plainWords(args)
    return /^(?:test|build)/.test(verb ?? "") || (verb === "run" && tasks.some((task) => /^(?:test|build)/.test(task)))
  }
  return false
}

/** Why the call is a local run or a wait loop, or null. A loop of `until`, `while` or `for` with a `sleep` waits for a background run. */
const localRunDenial = (commands) => {
  const loops = commands.some((words) => LOOP_WORDS.has(words[0])) && commands.some((words) => runs(words, "sleep"))
  return loops || commands.some(isLocalRun) ? AFTER_PUSH_REASON : null
}

/** The verb of a `git` call: the first word that is no flag, after `-C <path>` and `-c <name=value>`. */
const gitVerb = (words) => {
  const at = programAt(words)
  if (baseName(words[at] ?? "") !== "git") return null
  for (let index = at + 1; index < words.length; index++) {
    if (words[index] === "-C" || words[index] === "-c") index++
    else if (!words[index].startsWith("-")) return words[index]
  }
  return null
}

const stateFile = (stateDir, run) => join(stateDir, "logs", `${run}.push.json`)

const readState = (file) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return { pushed: false, pending: null }
  }
}

const writeState = (file, state) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(`${file}.${process.pid}`, JSON.stringify(state))
  renameSync(`${file}.${process.pid}`, file)
}

/**
 * Why the call may not run after a push, or null. A push succeeded when `origin/<branch>` moved: a call with a `git push` records the
 * value of the ref before it (`pending`), and the next call reads the ref again. The record `<state dir>/logs/<run>.push.json` holds
 * `{ pushed, pending }` for one run, so a resumed session that starts a new run may test before its own push. A call with no
 * run, no state directory or no branch of its own is not judged.
 */
export const afterPushDenial = ({ command, own, run, stateDir, read = SYSTEM_READ }) => {
  if (own === null || !run || !stateDir) return null
  const file = stateFile(stateDir, run)
  const commands = shellCommands(command)
  const before = readState(file)
  let state = before
  if (!state.pushed && state.pending !== null) state = { pushed: read.remote(own) !== state.pending.before, pending: null }
  if (!state.pushed && commands.some((words) => gitVerb(words) === "push")) state = { pushed: false, pending: { before: read.remote(own) } }
  if (JSON.stringify(state) !== JSON.stringify(before)) writeState(file, state)
  return state.pushed ? localRunDenial(commands) : null
}

const run = (executable, args, cwd) => {
  const result = spawnSync(executable, args, { cwd, encoding: "utf8", timeout: 20 * 1000 })
  if (result.status !== 0) throw new Error(`${executable} ${args.join(" ")} failed: ${(result.stderr ?? result.error?.message ?? "").trim()}`)
  return result.stdout.trim()
}

const SYSTEM_READ = Object.freeze({
  checkout: (directory) => ({ root: realpathSync(run("git", ["rev-parse", "--show-toplevel"], directory)), branch: run("git", ["branch", "--show-current"], directory) }),
  ownPull: ({ worktree, branch }) => JSON.parse(run("gh", ["pr", "view", branch, "--json", "number,url"], worktree)),
  file: (directory, file) => { try { return readFileSync(resolve(directory, file), "utf8") } catch { return null } },
  remote: ({ worktree, branch }) => {
    const result = spawnSync("git", ["rev-parse", "--verify", "--quiet", `refs/remotes/origin/${branch}`], { cwd: worktree, encoding: "utf8", timeout: 20 * 1000 })
    return result.status === 0 ? result.stdout.trim() : null
  },
})

/**
 * Why the Bash call may not run, or null. `own` is the working tree and the branch of the worker, or null. An edit or a
 * comment comes before every other command of the call, so no earlier command can move the shell or set its environment.
 */
export const ghDenial = ({ command, cwd, own, read = SYSTEM_READ }) => {
  let onlyOwnWrites = true
  const commands = shellCommands(command)
  const waiting = waitDenial(commands)
  if (waiting !== null) return waiting
  for (const words of commands) {
    const call = ghCallOf(words)
    const [group, verb] = call === null ? [] : commandWords(call.args)
    if (call !== null && group === "pr" && Object.hasOwn(OWN_PULL_FLAGS, verb ?? "") && !isHelp(call.args)) {
      if (!onlyOwnWrites || call.at !== 0 || call.args[0] !== group || call.args[1] !== verb) return `start the Bash call with \`gh pr ${verb}\`, with no command, variable or flag before it`
      const reason = ownPullDenial({ verb, args: call.args.slice(2), cwd, own, read })
      if (reason !== null) return reason
      continue
    }
    onlyOwnWrites = false
    if (group === undefined || isHelp(call.args) || GH_READ_GROUPS.has(group)) continue
    if (group === "api") {
      const reason = apiDenial(call.args.slice(call.args.indexOf("api") + 1))
      if (reason !== null) return reason
    } else if (verb !== undefined && !(Object.hasOwn(GH_ALLOWED, group) && GH_ALLOWED[group].includes(verb))) {
      return `\`gh ${group} ${verb}\` is not allowed for a worker`
    } else if (group === "pr" && (verb === "create" || verb === "new")) {
      const reason = prCreateDenial(call.args)
      if (reason !== null) return reason
    }
  }
  return null
}

/**
 * Reads the hook input on stdin. Exit 0 lets the call run. Exit 2 blocks it and gives stderr to the model.
 */
const main = () => {
  try {
    const { values } = parseArgs({ options: { worktree: { type: "string" }, branch: { type: "string" }, run: { type: "string" }, "state-dir": { type: "string" } } })
    const input = JSON.parse(readFileSync(0, "utf8"))
    const own = values.worktree && values.branch ? { worktree: values.worktree, branch: values.branch } : null
    const command = String(input.tool_input.command)
    const reason = ghDenial({ command, cwd: input.cwd, own }) ?? afterPushDenial({ command, own, run: values.run, stateDir: values["state-dir"] })
    if (reason === null) return
    console.error(`Blocked: ${reason}.`)
  } catch (error) {
    console.error(`Blocked: the GitHub hook could not check this call. ${error.message}`)
  }
  process.exitCode = 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main()
