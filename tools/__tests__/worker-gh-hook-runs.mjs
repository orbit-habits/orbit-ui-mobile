import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { delimiter, join } from "node:path"

import { denyListReason } from "../lib/worker-agy-hook.mjs"
import { ghDenial } from "../lib/worker-gh-hook.mjs"
import { T, root, same } from "./_harness.mjs"

const MERGE = "gh pr merge 50 --squash"
const TAILS = [MERGE, "git push", "gh run watch 5"]

/**
 * A wrapper row: `prefix` stands before each tail and `suffix` after it. The oracle runs the command in each shell of `shells` that
 * has `needs`, on the platform `on`. `oracle: false` marks a prefix that drops the PATH of the stubs. `read` marks a prefix that the
 * hook reads past, so a push and a CI wait behind it keep their own reason.
 */
const ROWS = [
  { prefix: "timeout 5", needs: "timeout", read: true },
  { prefix: "timeout 1e3", needs: "timeout", read: true },
  { prefix: "timeout inf", needs: "timeout", on: "linux", read: true }, // BSD `timeout` refuses `inf`
  { prefix: "timeout 0x10", needs: "timeout", read: true },
  { prefix: "timeout +5", needs: "timeout", read: true },
  { prefix: "timeout 5.", needs: "timeout", read: true },
  { prefix: "nice -n 5", needs: "nice", read: true },
  { prefix: "env", needs: "env", read: true },
  { prefix: "env -u FOO", needs: "env", read: true },
  { prefix: "env -i", oracle: false, read: true },
  { prefix: "command", read: true },
  { prefix: "command -p", oracle: false, read: true },
  { prefix: "builtin command", needs: "builtin", read: true },
  { prefix: "exec -a x", needs: "exec", read: true },
  { prefix: "echo 1 | xargs -n 1", needs: "xargs", read: true },
  { prefix: "time -p", shells: ["bash"], read: true }, // zsh reads `-p` as the program
  { prefix: "nohup", needs: "nohup", read: true },
  { prefix: "!", read: true },
  { prefix: "NAME=1", read: true },
  { prefix: "a[1]=2", read: true },
  { prefix: "stdbuf -oL", needs: "stdbuf" },
  { prefix: "timeout 5 stdbuf -oL", needs: "stdbuf" },
  { prefix: "$(echo timeout) 5", needs: "timeout" },
  { prefix: "arch -arm64", needs: "arch", on: "darwin" },
  { prefix: "taskpolicy -b", needs: "taskpolicy" },
  { prefix: "caffeinate -i", needs: "caffeinate" },
  { prefix: "setsid -w", needs: "setsid" },
  { prefix: "ionice -c 3", needs: "ionice" },
  { prefix: "find . -maxdepth 0 -exec", suffix: " ';'", needs: "find" },
  { prefix: "coproc", suffix: "; wait", needs: "coproc" },
  { prefix: "eval", needs: "eval" },
  { prefix: "noglob", needs: "noglob" },
  { prefix: "nocorrect", needs: "nocorrect" },
]

const commandOf = ({ prefix, suffix = "" }, tail) => `${prefix} ${tail}${suffix}`

const denial = (command) => ghDenial({ command, cwd: "/", own: null })

const agyDenial = (command) => denyListReason({ tool_name: "Bash", tool_input: { command } })

const tableCases = () => {
  for (const row of ROWS) {
    for (const tail of TAILS) {
      const command = commandOf(row, tail)
      T(`lib/worker-gh-hook.mjs: blocks ${JSON.stringify(command)}`, typeof denial(command) === "string", String(denial(command)))
      if (row.read && tail !== MERGE) same(`lib/worker-gh-hook.mjs: ${JSON.stringify(command)} keeps the reason of the bare call`, denial(command), denial(tail))
    }
    const merge = commandOf(row, MERGE)
    T(`lib/worker-agy-hook.mjs: the deny list blocks ${JSON.stringify(merge)}`, typeof agyDenial(merge) === "string", String(agyDenial(merge)))
  }
}

const SHELLS = Object.freeze({ bash: ["--norc", "--noprofile", "-c"], zsh: ["-f", "-c"] })

/** Real shells with a stub `gh` and a stub `git` first on PATH. Each command gets its own log, so two runs never mix. */
const stageShells = () => {
  const bin = join(root, "gh-runs", "bin")
  const cwd = join(root, "gh-runs", "cwd")
  mkdirSync(bin, { recursive: true })
  mkdirSync(cwd, { recursive: true })
  for (const name of ["gh", "git"]) {
    writeFileSync(join(bin, name), '#!/bin/sh\necho "$0 $*" >> "$GH_LOG"\n')
    chmodSync(join(bin, name), 0o755)
  }
  let logs = 0
  // The limit only ends a hung shell. It is long because `taskpolicy -b` runs at background priority, which passed 3 seconds on a loaded Mac.
  const call = (shell, command, log) => spawnSync(shell, [...SHELLS[shell], command], { cwd, input: "", timeout: 30_000, env:{ PATH: `${bin}${delimiter}${process.env.PATH}`, HOME: cwd, GH_LOG: log } })
  return {
    has: (shell, program) => call(shell, `command -v ${program}`, join(cwd, "unused")).status === 0,
    ran: (shell, command) => {
      const log = join(root, "gh-runs", `log-${logs++}`)
      call(shell, command, log)
      return existsSync(log)
    },
  }
}

/** A row that the shell does not run is a wrong row, so the table cannot differ from what the shell does. */
const oracleCases = () => {
  if (process.platform === "win32") return
  const { has, ran } = stageShells()
  same("worker-gh-hook-runs.mjs: the oracle sees a stub that runs, and sees that `echo` runs none", [ran("bash", MERGE), ran("bash", `echo ${MERGE}`)], [true, false])
  T("worker-gh-hook-runs.mjs: the oracle waits for a command that a loaded host slows", ran("bash", `sleep 4; ${MERGE}`))
  for (const row of ROWS) {
    if (row.oracle === false || (row.on !== undefined && row.on !== process.platform)) continue
    for (const shell of row.shells ?? Object.keys(SHELLS)) {
      if (!has(shell, row.needs ?? "command")) continue
      for (const tail of TAILS) {
        const command = commandOf(row, tail)
        T(`worker-gh-hook-runs.mjs: ${shell} runs the stub for ${JSON.stringify(command)}`, ran(shell, command))
      }
    }
  }
}

const OPERANDS = ["-x", "5", "NAME=1", "a[1]=2", '"a b"', "$(date)"]

/** A made-up wrapper with each operand shape, alone and in pairs: the hook denies a wrapper before anyone names it. */
const unknownWrapperCases = () => {
  const operandLists = [[], ...OPERANDS.map((operand) => [operand]), ...OPERANDS.flatMap((first) => OPERANDS.map((second) => [first, second]))]
  for (const operands of operandLists) {
    for (const tail of TAILS) {
      const command = ["zzwrap", ...operands, tail].join(" ")
      T(`lib/worker-gh-hook.mjs: blocks the unknown wrapper in ${JSON.stringify(command)}`, typeof denial(command) === "string", String(denial(command)))
    }
  }
}

const ALLOWED = [
  "which gh",
  "which -a gh",
  "strings /opt/homebrew/bin/gh | grep -n error",
  "chmod +x /tmp/x/bin/gh",
  "grep -n gh tools/drive.mjs",
  "echo gh pr merge 1",
  "timeout 60 gh pr view 50",
  "env GH_PAGER=cat gh pr view 50",
  "command -v gh",
  "command -v node gh",
]

const allowedCases = () => {
  for (const command of ALLOWED) same(`lib/worker-gh-hook.mjs: allows ${JSON.stringify(command)}`, denial(command), null)
  T("lib/worker-gh-hook.mjs: blocks `rg --pre`, which runs the program that it names", typeof denial("rg --pre git x push") === "string")
  same("lib/worker-gh-hook.mjs: the reason of an unknown wrapper names the program, the word and the fix", denial("zzwrap /usr/bin/gh pr view 50"), "`zzwrap` can run the `gh` word after it, so the hook cannot read the call. Start the call with `gh` or `git` and write the whole call, as in `gh pr view 50`")
}

export const cases = async () => {
  tableCases()
  oracleCases()
  unknownWrapperCases()
  allowedCases()
}
