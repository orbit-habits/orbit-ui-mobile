import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs"
import { join } from "node:path"

import { childEnvironment, runBounded } from "../lib/bounded-process.mjs"
import { linuxStatIsRunning, processIsRunning, root, T, stage } from "./_harness.mjs"

// A shell would expand, split or redirect these. The child must receive each one unchanged.
const literalArguments = (markers) => [
  `$(touch ${markers[0]})`,
  "`touch " + markers[1] + "`",
  // The redirect stays ahead of the separators, so a shell attaches it to the first command.
  `redirect>${markers[2]}`,
  "semicolon;value",
  "and&&value",
  "pipe|value",
  "two words",
  "first line\nsecond line",
]

const literalProgramAndArguments = async () => {
  const directory = join(root, "bounded-process", "literal")
  const markers = ["substitution-marker", "backtick-marker", "redirect-marker"].map((name) => join(directory, name))
  const printArguments = stage("bounded-process/literal/print-arguments.cjs", "process.stdout.write(JSON.stringify(process.argv.slice(2)))\n")
  const expected = literalArguments(markers)
  const run = await runBounded(process.execPath, [printArguments, ...expected], { timeoutMs: 5000 })
  let received = null
  try { received = JSON.parse(run.stdout) } catch { /* the assertion below reports the raw output */ }
  T(
    "bounded-process.mjs: shell metacharacter arguments reach the child byte for byte",
    run.status === 0 && JSON.stringify(received) === JSON.stringify(expected),
    JSON.stringify({ received, expected, run }),
  )
  const created = markers.filter((marker) => existsSync(marker))
  T("bounded-process.mjs: shell metacharacter arguments never execute a marker command", created.length === 0, JSON.stringify(created))

  if (process.platform === "win32") return
  // A shell would evaluate the substitution in the program path. Name the marker without a slash,
  // and run from a clean directory, so a stray evaluation creates it inside that directory.
  const workingDirectory = join(directory, "link-run")
  const linkMarker = join(workingDirectory, "path-marker")
  const linkDirectory = join(directory, "a space $(touch path-marker)")
  mkdirSync(workingDirectory, { recursive: true })
  mkdirSync(linkDirectory, { recursive: true })
  const link = join(linkDirectory, "node-link")
  symlinkSync(process.execPath, link)
  const linked = await runBounded(link, [printArguments, "linked"], { cwd: workingDirectory, timeoutMs: 5000 })
  T(
    "bounded-process.mjs: a program path with a space and a substitution runs as one literal path",
    linked.status === 0 && linked.stdout === JSON.stringify(["linked"]),
    JSON.stringify(linked),
  )
  T("bounded-process.mjs: a program path never executes a marker command", !existsSync(linkMarker), linkMarker)
}

// Text cases, so the Linux state rule is held on every platform.
const linuxStatStates = () => {
  for (const [state, name, running] of [
    ["Z", "node", false],
    ["X", "node", false],
    ["R", "node", true],
    ["S", "node", true],
    ["D", "node", true],
    ["S", "a) X b", true],
    ["X", "a) S b", false],
  ]) {
    T(
      `bounded-process.mjs: the state ${state} of the command "${name}" reads as ${running ? "running" : "not running"}`,
      linuxStatIsRunning(`4242 (${name}) ${state} 1 1 1`) === running,
    )
  }
}

export const cases = async () => {
  linuxStatStates()

  const success = await runBounded(process.execPath, ["-e", "process.stdout.write('bounded-ok')"], { timeoutMs: 5000 })
  T("bounded-process.mjs: a completing child returns its exact output and exit", success.status === 0 && success.stdout === "bounded-ok" && success.timedOut === false, JSON.stringify(success))
  const piped = await runBounded(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { timeoutMs: 5000, input: "bounded-input" })
  T("bounded-process.mjs: caller-supplied stdin stays bounded and is never inherited", piped.status === 0 && piped.stdout === "bounded-input", JSON.stringify(piped))

  await literalProgramAndArguments()

  const parent = { PATH: "/usr/bin" }
  T("bounded-process.mjs: a claude -p child gets the short cache TTL", childEnvironment("claude", ["-p", "x"], parent)?.CLAUDE_CODE_PROMPT_CACHE_TTL === "5m" && !("CLAUDE_CODE_PROMPT_CACHE_TTL" in parent))
  T("bounded-process.mjs: a claude path with an .exe suffix gets the short cache TTL", childEnvironment("C:/bin/claude.exe", ["-p"], parent)?.CLAUDE_CODE_PROMPT_CACHE_TTL === "5m")
  T("bounded-process.mjs: a cache TTL that the caller sets wins", childEnvironment("claude", ["-p"], { ...parent, CLAUDE_CODE_PROMPT_CACHE_TTL: "1h" }).CLAUDE_CODE_PROMPT_CACHE_TTL === "1h")
  T("bounded-process.mjs: a claude call without -p keeps its environment", childEnvironment("claude", ["auth", "status"], parent) === parent)
  T("bounded-process.mjs: another program keeps its environment", childEnvironment("git", ["-p"], parent) === parent && childEnvironment("node", ["-p"], undefined) === undefined)

  const pidFile = stage("bounded-process/descendant.pid", "")
  const script = stage(
    "bounded-process/hang.cjs",
    `const { spawn } = require("node:child_process")\nconst { writeFileSync } = require("node:fs")\nconst child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" })\nwriteFileSync(${JSON.stringify(pidFile)}, String(child.pid))\nsetInterval(() => {}, 1000)\n`,
  )
  const timeoutMs = 1000
  const timed = await runBounded(process.execPath, [script], { timeoutMs })
  const descendantPid = Number(readFileSync(pidFile, "utf8"))
  const descendantExitDeadline = Date.now() + timeoutMs
  while (processIsRunning(descendantPid) && Date.now() < descendantExitDeadline) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  const alive = processIsRunning(descendantPid)
  T("bounded-process.mjs: the hard bound fires", timed.timedOut === true, JSON.stringify(timed))
  T("bounded-process.mjs: timeout kills the complete process tree", Number.isInteger(descendantPid) && descendantPid > 0 && !alive, `descendant ${descendantPid} still alive`)

  const inheritedPids = stage("bounded-process/inherited-pids.json", "")
  const launcherExit = stage("bounded-process/launcher-exit.json", "")
  const inheritedScript = stage("bounded-process/inherited-stdio.cjs", `
const { spawn } = require("node:child_process")
const { writeFileSync } = require("node:fs")
const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 10000)"], { stdio: "inherit" })
writeFileSync(${JSON.stringify(inheritedPids)}, JSON.stringify({ parent: process.pid, descendant: child.pid }))
child.unref()
`)
  // Isolate the awaited runner so a lost deadline fails at the outer watchdog.
  const inheritedProbe = stage("bounded-process/inherited-probe.mjs", `
import childProcess from "node:child_process"
import { writeFileSync } from "node:fs"
import { syncBuiltinESMExports } from "node:module"
const spawn = childProcess.spawn
childProcess.spawn = (...args) => {
  const launchedAt = performance.now()
  const child = spawn(...args)
  child.once("exit", (status, signal) => writeFileSync(${JSON.stringify(launcherExit)}, JSON.stringify({
    pid: child.pid, status, signal, elapsedMs: performance.now() - launchedAt,
    stdoutEnded: child.stdout.readableEnded, stderrEnded: child.stderr.readableEnded,
  })))
  return child
}
syncBuiltinESMExports()
const { runBounded } = await import(${JSON.stringify(new URL("../lib/bounded-process.mjs", import.meta.url).href)})
const started = performance.now()
const result = await runBounded(process.execPath, [${JSON.stringify(inheritedScript)}], { timeoutMs: ${timeoutMs} })
process.stdout.write(JSON.stringify({ ...result, elapsedMs: performance.now() - started }))
`)
  const observed = spawnSync(process.execPath, [inheritedProbe], { encoding: "utf8", timeout: 5000 })
  let verdict
  let pids
  let exit
  try { verdict = JSON.parse(observed.stdout) } catch { verdict = null }
  try { pids = JSON.parse(readFileSync(inheritedPids, "utf8")) } catch { pids = null }
  try { exit = JSON.parse(readFileSync(launcherExit, "utf8")) } catch { exit = null }
  process.stdout.write(`Bounded inherited stdio probe: ${JSON.stringify({ verdict, pids, exit })}\n`)
  T("bounded-process.mjs: launcher exits before the deadline with stdout and stderr still open", exit?.pid === pids?.parent && exit?.status === 0 && exit.signal === null && exit.elapsedMs < timeoutMs && !exit.stdoutEnded && !exit.stderrEnded, JSON.stringify({ exit, pids }))
  T("bounded-process.mjs: inherited stdio remains bounded after launcher exit", observed.status === 0 && verdict?.timedOut === true && verdict.status === 0 && verdict.signal === null && verdict.elapsedMs < timeoutMs + 700, observed.stderr || observed.stdout || String(observed.error))
  T("bounded-process.mjs: timeout terminates the exited launcher's stdio descendant", Number.isInteger(pids?.descendant) && !processIsRunning(pids.parent) && !processIsRunning(pids.descendant), JSON.stringify(pids))
  for (const pid of [pids?.parent, pids?.descendant]) {
    if (processIsRunning(pid)) {
      try { process.kill(pid, "SIGKILL") } catch { /* the process can exit before cleanup */ }
    }
  }
}
