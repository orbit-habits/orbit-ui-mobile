/**
 * The PreToolUse hook of a code worker. It reads one Bash call and blocks each `gh` write, except an edit or a comment on the pull
 * request of the worker's own branch. A permission pattern cannot say "my own pull request". It blocks `git push` and `gh pr create`
 * too: the driver pushes the commits of a worker and opens its pull request. A permission pattern misses `git -C . push`.
 * It also refuses each blocking wait on CI: `gh pr checks --watch`, `gh run watch` and a loop of `sleep` with `gh pr checks`
 * or `gh run view`. The driver watches CI, so a worker ends its run after its last commit.
 * Claude and `agy` workers both run this hook, so the one rule holds for each of them.
 * It reads the command text, so it does not see a `gh` call that a script or a `bash -c` string makes.
 * It copies no flag table of `env`, `sudo`, `timeout` or `xargs`: it blocks a `gh`, `git`, `sleep` or `watch` word behind their flags.
 * No list of wrappers is complete, so it fails closed: a `gh` or `git` word behind another program is denied, unless that program runs none.
 */

import { spawnSync } from "node:child_process"
import { readFileSync, realpathSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parseArgs } from "node:util"

/** Words that can stand before a program, so the program is a later word of the command. */
const PREFIX_WORDS = new Set(["!", "{", "builtin", "command", "do", "elif", "else", "env", "exec", "if", "nice", "nohup", "sudo", "then", "time", "timeout", "until", "while", "xargs"])
const ASSIGNMENT = /^[A-Za-z_]\w*(?:\[.*\])?\+?=/
const DURATION = /^(?:\d+(?:\.\d*)?|\.\d+)[smhd]?$/
/** The programs that this hook rules on, so a flag of a prefix word may not stand before one. */
const GUARDED_PROGRAMS = new Set(["gh", "git", "sleep", "watch"])
const CALL_PROGRAMS = new Set(["gh", "git"])
/** Programs that start no other program from their arguments, so a `gh` or `git` word after one of them is data. */
const NON_RUNNING_PROGRAMS = new Set(["cat", "chmod", "cp", "echo", "egrep", "fgrep", "file", "grep", "head", "ls", "printf", "stat", "strings", "tail", "type", "wc", "whereis", "which"])

/** The `gh` commands that a code worker may run in each group: the reads and the local checkout. */
const GH_ALLOWED = Object.freeze({
  cache: ["list", "ls"],
  issue: ["list", "ls", "status", "view"],
  label: ["list", "ls"],
  pr: ["checkout", "checks", "diff", "list", "ls", "status", "view"],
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

const nameOf = (word) => word.slice(word.lastIndexOf("/") + 1)

/**
 * The prefix of one command: the prefix words, the assignments, and the flags and numbers after a prefix word. `at` is the first word
 * after it, and `flag` is the place of the first flag in it, or -1. `command -v` and `command -V` are a `lookup`: they run nothing.
 */
const prefixOf = (words) => {
  let prefixed = false
  let flag = -1
  let lookup = false
  let xargs = false
  let at = 0
  for (; at < words.length; at++) {
    const word = words[at]
    if (PREFIX_WORDS.has(nameOf(word))) {
      prefixed = true
      if (nameOf(word) === "xargs") xargs = true
    }
    else if (prefixed && word.startsWith("-")) {
      if (flag === -1 && /^-[vV]$/.test(word) && nameOf(words[at - 1]) === "command") lookup = true
      else if (flag === -1) flag = at
    } else if (prefixed && nameOf(words[at - 1] ?? "") === "timeout" && !ASSIGNMENT.test(word) && !DURATION.test(word)) {
      // `timeout` reads its duration with strtod (`1e3`, `inf`, `0x10`), so a word that is no plain duration can still be one.
      if (flag === -1) flag = at
    } else if (!ASSIGNMENT.test(word) && !(prefixed && DURATION.test(word))) break
  }
  return { at, flag, lookup, xargs }
}

/**
 * The place of the program in the words of one command. `flag` is the prefix flag that hides a `gh`, `git`, `sleep` or `watch`
 * word, or null. That word is then read as the program, so a push and a CI wait keep their own reason. `xargs` says that `xargs`
 * stood in the prefix: it appends the words of its stdin to the call, and the hook cannot read stdin. `lookup` says that the command
 * is `command -v` or `command -V`, which runs nothing.
 */
const programOf = (words) => {
  const { at, flag, lookup, xargs } = prefixOf(words)
  const hidden = flag === -1 ? -1 : words.findIndex((word, index) => index > flag && GUARDED_PROGRAMS.has(nameOf(word)))
  return hidden === -1 ? { at, flag: null, lookup: lookup && flag === -1, xargs } : { at: hidden, flag: words[flag], lookup: false, xargs }
}

/** The places of the `gh` and `git` words behind a program that can run them: a wrapper that no list names. */
const wrappedCalls = (words) => {
  const { at, lookup } = programOf(words)
  const program = nameOf(words[at] ?? "")
  if (lookup || CALL_PROGRAMS.has(program) || NON_RUNNING_PROGRAMS.has(program)) return []
  return words.flatMap((word, index) => (index > at && CALL_PROGRAMS.has(nameOf(word)) ? [index] : []))
}

/**
 * The places where the program of one command can start. A flag of a prefix word can take the next word as its value, and the
 * hook copies no flag table, so after such a flag each later word can be the program. So can each wrapped `gh` or `git` word.
 */
export const programStarts = (words) => {
  const { at, flag, lookup } = prefixOf(words)
  if (lookup && flag === -1) return []
  const starts = flag === -1 ? [at] : words.map((_, index) => index).slice(flag + 1)
  return [...new Set([...starts, ...wrappedCalls(words)])]
}

/** The arguments of the `gh` call of one command and the place of `gh` in it, or null when the command runs another program. */
const ghCallOf = (words) => {
  const { at: index } = programOf(words)
  return /(?:^|\/)gh$/.test(words[index] ?? "") ? { at: index, args: words.slice(index + 1) } : null
}

/** The flag that gh reads with no value before the verb, at the root and at each group: `--help[=true|false]`. */
const BARE_FLAGS = new Set(["--help"])

/**
 * The flags that print help or the version only as the last word of a call. Before the verb, gh has no `-h` shorthand and no group
 * `--version`, so cobra gives them the next word, and `repo create` and `repo edit` read `-h` as `--homepage`.
 */
const LAST_FLAGS = new Set(["-h", "--version"])

/**
 * The first two words of a `gh` call that are no flag and no repository value, and the first flag that stands before the second
 * word and that the hook does not know, as `{ flag, after }` (`after` is the number of words before it), or null.
 * Cobra gives the next word to a flag that its command does not know, so the hook cannot tell which word is the verb after such a flag.
 * The repository flag (`-R`, `--repo`, `--repo=<value>`, `-R<value>`) and `--help` are known, and `-h` and `--version` are known as the last word.
 */
const commandWords = (args) => {
  const words = []
  let stray = null
  for (let index = 0; index < args.length && words.length < 2; index++) {
    const argument = args[index]
    if (argument === "-R" || argument === "--repo") index++
    else if (!argument.startsWith("-")) words.push(argument)
    else if (!BARE_FLAGS.has(argument) && !(LAST_FLAGS.has(argument) && index === args.length - 1) && !argument.startsWith("--repo=") && !/^-R./.test(argument)) stray ??= { flag: argument, after: words.length }
  }
  return { words, stray }
}

/**
 * Why a `gh` call has a flag that the hook cannot place before its verb, or null. The `api` group and the read groups take no verb,
 * so a flag after their name is fine: `apiDenial` reads the flags of `gh api`.
 */
const strayDenial = (commands) => {
  for (const words of commands) {
    const call = ghCallOf(words)
    if (call === null) continue
    const { words: named, stray } = commandWords(call.args)
    if (stray === null || (stray.after > 0 && (named[0] === "api" || GH_READ_GROUPS.has(named[0])))) continue
    return `\`${stray.flag}\` stands before the verb of a \`gh\` call, so the hook cannot tell which word is the verb. Put the verb right after the group, as in \`gh pr view\``
  }
  return null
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

/**
 * A label value is an allow list, not a deny list. `gh` matches a label name with a Unicode simple fold that is wider than ASCII, and the
 * shell expands braces, variables, globs and substitutions before `gh` reads the word. The hook reads command text, so it allows only
 * the characters that an Orbit label holds. A text that the hook cannot read as the final label is denied.
 */
const LABEL_CHARACTER = /^[A-Za-z0-9 :_./-]*$/u

const describeCharacter = (char) => `\`${char}\` (U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")})`

/** Why a worker may not use the label value of `gh pr edit`, or null. */
const labelDenial = (value) => {
  for (const item of csvValues(String(value ?? ""))) {
    if (!LABEL_CHARACTER.test(item)) {
      const bad = [...item].find((char) => !LABEL_CHARACTER.test(char))
      return `a worker label may hold only letters, digits, space and : _ . / -, and ${describeCharacter(bad)} is not allowed`
    }
    const locked = item.trim().toLowerCase()
    if (PROTECTED_LABEL_SET.has(locked)) return `a worker may not add or remove the protected label \`${locked}\``
  }
  return null
}

/** True for the program `name` in the words of one command. */
const runs = (words, name) => new RegExp(`(?:^|/)${name}$`).test(words[programOf(words).at] ?? "")

/** Why the call waits on CI, or null: `gh pr checks --watch`, `gh run watch`, `watch` over `gh`, or a loop of `sleep` with `gh pr checks` or `gh run view`. */
const waitDenial = (commands) => {
  const calls = commands.map((words) => ({ words, call: ghCallOf(words) }))
  const reads = calls.filter(({ call }) => call !== null).map(({ call }) => commandWords(call.args).words)
  const watching = calls.some(({ call }) => {
    if (call === null) return false
    const [group, verb] = commandWords(call.args).words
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
      const label = labelDenial(value)
      if (label !== null) return label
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

/** The verb of a `git` call: the first word that is no flag, after `-C <path>` and `-c <name=value>`. */
const gitVerb = (words) => {
  const { at } = programOf(words)
  if (!/(?:^|\/)git$/.test(words[at] ?? "")) return null
  for (let index = at + 1; index < words.length; index++) {
    if (words[index] === "-C" || words[index] === "-c") index++
    else if (!words[index].startsWith("-")) return words[index]
  }
  return null
}

/**
 * Why a `gh` or `git` call behind `xargs` is not fixed by its text, or null. `xargs` appends the words of its stdin after the last word
 * of the text (POSIX `xargs`), so a call with no verb can become a push or a merge, and `gh api`, `gh pr checks` and `gh run view` can
 * gain a write or a `--watch` flag. The hook copies no flag or verb table: a call that the text leaves open is denied.
 */
const xargsDenial = (words, call) => {
  const fix = "Write the whole command in the text, as in `gh pr view 50`, and never let `xargs` complete a `gh` or `git` call"
  const { at } = programOf(words)
  if (/(?:^|\/)git$/.test(words[at] ?? "")) return gitVerb(words) === null ? `\`xargs\` appends its stdin words to \`git\`, so the text does not fix the verb. ${fix}` : null
  if (call === null) return null
  const [group, verb] = commandWords(call.args).words
  if (group === undefined || (verb === undefined && !GH_READ_GROUPS.has(group) && group !== "api")) return `\`xargs\` appends its stdin words to \`gh\`, so the text does not fix the group and the verb. ${fix}`
  if (group === "api" || (group === "pr" && verb === "checks") || (group === "run" && verb === "view")) return `\`xargs\` appends its stdin words to \`gh ${group === "api" ? group : `${group} ${verb}`}\`, which can add a write or \`--watch\`. ${fix}`
  return null
}

const wrappedReason = (program, word) => `\`${program}\` can run the \`${word}\` word after it, so the hook cannot read the call. Start the call with \`gh\` or \`git\` and write the whole call, as in \`gh pr view 50\``
const PUSH_REASON = "the driver pushes your commits. Commit every file change and end your run"
const PULL_REASON = "the driver opens a pull request only for a branch that has none. For such a branch, write the title and body to `orbit-pull.md` in your git directory (`git rev-parse --absolute-git-dir`). Change an open body with `gh pr edit --body-file`. Commit every file change and end your run"

const run = (executable, args, cwd) => {
  const result = spawnSync(executable, args, { cwd, encoding: "utf8", timeout: 20 * 1000 })
  if (result.status !== 0) throw new Error(`${executable} ${args.join(" ")} failed: ${(result.stderr ?? result.error?.message ?? "").trim()}`)
  return result.stdout.trim()
}

const SYSTEM_READ = Object.freeze({
  checkout: (directory) => ({ root: realpathSync(run("git", ["rev-parse", "--show-toplevel"], directory)), branch: run("git", ["branch", "--show-current"], directory) }),
  ownPull: ({ worktree, branch }) => JSON.parse(run("gh", ["pr", "view", branch, "--json", "number,url"], worktree)),
  file: (directory, file) => { try { return readFileSync(resolve(directory, file), "utf8") } catch { return null } },
})

/**
 * Why the Bash call may not run, or null. `own` is the working tree and the branch of the worker, or null. An edit or a
 * comment comes before every other command of the call, so no earlier command can move the shell or set its environment.
 */
export const ghDenial = ({ command, cwd, own, read = SYSTEM_READ }) => {
  let onlyOwnWrites = true
  const commands = shellCommands(command)
  const stray = strayDenial(commands)
  if (stray !== null) return stray
  const waiting = waitDenial(commands)
  if (waiting !== null) return waiting
  for (const words of commands) {
    if (gitVerb(words) === "push") return PUSH_REASON
    const { flag } = programOf(words)
    if (flag !== null) return `\`${flag}\` follows a prefix word, so the hook cannot tell which word is the program. Write the program first, as in \`gh pr view\`, with no prefix flag before it`
    const [wrapped] = wrappedCalls(words)
    if (wrapped !== undefined) return wrappedReason(words[programOf(words).at], nameOf(words[wrapped]))
    const call = ghCallOf(words)
    if (programOf(words).xargs) {
      const open = xargsDenial(words, call)
      if (open !== null) return open
    }
    const [group, verb] = call === null ? [] : commandWords(call.args).words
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
    } else if (group === "pr" && (verb === "create" || verb === "new")) {
      return PULL_REASON
    } else if (verb !== undefined && !(Object.hasOwn(GH_ALLOWED, group) && GH_ALLOWED[group].includes(verb))) {
      return `\`gh ${group} ${verb}\` is not allowed for a worker`
    }
  }
  return null
}

/**
 * Reads the hook input on stdin. Exit 0 lets the call run. Exit 2 blocks it and gives stderr to the model.
 */
const main = () => {
  try {
    // `--run` and `--state-dir` stay accepted: the settings of a launch from before this change still pass them, and parseArgs refuses an unknown option.
    const { values } = parseArgs({ options: { worktree: { type: "string" }, branch: { type: "string" }, run: { type: "string" }, "state-dir": { type: "string" } } })
    const input = JSON.parse(readFileSync(0, "utf8"))
    const own = values.worktree && values.branch ? { worktree: values.worktree, branch: values.branch } : null
    const command = String(input.tool_input.command)
    const reason = ghDenial({ command, cwd: input.cwd, own })
    if (reason === null) return
    console.error(`Blocked: ${reason}.`)
  } catch (error) {
    console.error(`Blocked: the GitHub hook could not check this call. ${error.message}`)
  }
  process.exitCode = 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main()
