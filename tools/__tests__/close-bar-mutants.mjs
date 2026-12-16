import { spawn, spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { availableParallelism } from "node:os"
import { join } from "node:path"

import ts from "typescript"

import { REPO_ROOT, T, same, stage, toolPath } from "./_harness.mjs"

const DRIVER = "tools/drive.mjs"
const HOOK = new URL("./_close-bar-mutant-hook.mjs", import.meta.url).href
const HARNESS = new URL("./_harness.mjs", import.meta.url).href
const CLOSE_CALLS = ["closeTicket", "closeIssue"]
/** A mutant that never ends is a red test run, so the end of this time kills it. A survivor runs the whole module: 142 s alone, and more beside the other mutants on a loaded machine. The value stays under the 10 minutes of a gate command. */
const MUTANT_TIMEOUT_MS = 8 * 60 * 1000

/** The functions of the driver that close an issue, then the functions that decide a close. */
export const CLOSE_OWNERS = [
  "closeIssue",
  "trackAccount",
  "runProbe",
  "syncStop",
  "closeDoneTicket",
  "applyWaitFind",
  "closeFinished",
  "closeFinishedTickets",
  "doneRefusal",
  "ticketIsFinished",
  "remainingEnded",
  "waitClosed",
  "missesMeasured",
]

/**
 * Survivors that stay, as `<file>:<owner>:<condition text>`, each with the reason why the mutant behaves like the original code.
 * An entry without a reason fails, and an entry that matches no survivor fails.
 */
export const KEPT = {
  "tools/drive.mjs:doneRefusal:env.dryRun": "Only `reapExits` leads to `doneRefusal`, through `reapExit` and `closeDoneTicket`, and it returns on `env.dryRun` before it reaps, so the condition is always false here.",
}

const ownerOf = (top) => {
  if (ts.isVariableStatement(top)) return top.declarationList.declarations[0].name.getText()
  return ts.isFunctionDeclaration(top) ? top.name.text : "top level"
}

/** Every node of a file with the name of its top level owner. */
const walk = (file, text, read) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1
  for (const top of source.statements) {
    const owner = ownerOf(top)
    const visit = (node) => {
      read(node, owner, lineOf)
      ts.forEachChild(node, visit)
    }
    visit(top)
  }
}

/** The condition of every `if` statement inside a close owner: `{ file, line, owner, text, start, end }` for each. */
export const findCloseBars = (file, text) => {
  const found = []
  walk(file, text, (node, owner, lineOf) => {
    if (!ts.isIfStatement(node) || !CLOSE_OWNERS.includes(owner)) return
    const condition = node.expression
    found.push({ file, line: lineOf(condition), owner, text: condition.getText(), start: condition.getStart(), end: condition.end })
  })
  return found
}

const calledName = ({ expression }) => (ts.isIdentifier(expression) ? expression.text : ts.isPropertyAccessExpression(expression) ? expression.name.text : null)

/** Every top level function that calls `closeTicket` or `closeIssue`: `{ file, line, owner }` for each call. */
export const findCloseOwners = (file, text) => {
  const found = []
  walk(file, text, (node, owner, lineOf) => {
    if (ts.isCallExpression(node) && CLOSE_CALLS.includes(calledName(node))) found.push({ file, line: lineOf(node), owner })
  })
  return found
}

const unlistedFailures = (calls) => calls.filter((call) => !CLOSE_OWNERS.includes(call.owner)).map((call) => `${call.file}:${call.line} ${call.owner} closes an issue and is not in CLOSE_OWNERS`)

/** Replaces each bar with `false`, one at a time, and returns the bars for which `run(mutatedSource)` still resolves to the exit code 0. */
export const sweep = async (text, run, file = DRIVER) => {
  const queue = findCloseBars(file, text)
  const survivors = []
  const drain = async () => {
    for (let bar = queue.shift(); bar !== undefined; bar = queue.shift()) {
      const status = await run(`${text.slice(0, bar.start)}false${text.slice(bar.end)}`)
      if (status === 0) survivors.push({ ...bar, key: `${bar.file}:${bar.owner}:${bar.text}` })
    }
  }
  await Promise.all(Array.from({ length: availableParallelism() }, drain))
  return survivors.sort((left, right) => left.line - right.line)
}

/** The failures of a `KEPT` list against the survivors: a survivor with no entry, a kept entry without a reason, a kept entry that matches no survivor. */
export const keptFailures = (survivors, kept) => [
  ...survivors.filter((bar) => !(bar.key in kept)).map((bar) => `${bar.file}:${bar.line} ${bar.owner}: no test fails without \`if (${bar.text})\``),
  ...Object.entries(kept).filter(([, reason]) => typeof reason !== "string" || reason.trim() === "").map(([key]) => `KEPT ${key} has no reason`),
  ...Object.keys(kept).filter((key) => !survivors.some((bar) => bar.key === key)).map((key) => `KEPT ${key} matches no survivor`),
]

/** Runs the `drive` case module with `source` in the place of the driver, and resolves to its exit code or signal. */
const driveRunner = () => {
  let runs = 0
  return (source) => new Promise((resolve, reject) => {
    const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --import=${HOOK}`.trim(), ORBIT_MUTANT_SOURCE: stage(`close-bar-mutants/${runs++}.mjs`, source) }
    const child = spawn(process.execPath, [toolPath("test-tools.mjs"), "--module", "drive"], { env, stdio: "ignore", timeout: MUTANT_TIMEOUT_MS, killSignal: "SIGKILL", windowsHide: true })
    child.once("error", reject)
    child.once("close", (status, signal) => resolve(status ?? signal))
  })
}

const UNTESTED = `const closeFinished = (env, ticket) => {
  if (!ticket.done) return
  env.closeTicket(ticket.number)
}`
const DONE = { number: 1, done: true }
const NOT_DONE = { number: 2, done: false }

/** A small test of the fixture: exit code 0 when `closeFinished` closes exactly the done tickets of `tickets`. */
const fixtureRun = (tickets) => async (source) => {
  const closeFinished = new Function(`${source}\nreturn closeFinished`)()
  const closed = []
  for (const ticket of tickets) closeFinished({ closeTicket: (number) => closed.push(number) }, ticket)
  return closed.join() === tickets.filter((ticket) => ticket.done).map((ticket) => ticket.number).join() ? 0 : 1
}

const fixtureCases = async () => {
  const failuresOf = async (tickets) => keptFailures(await sweep(UNTESTED, fixtureRun(tickets), "f.mjs"), {})
  same("close-bar-mutants: a close bar with no test of it survives and fails", await failuresOf([DONE]), ["f.mjs:2 closeFinished: no test fails without `if (!ticket.done)`"])
  same("close-bar-mutants: a close bar with a test of it passes", await failuresOf([DONE, NOT_DONE]), [])
  same("close-bar-mutants: an if outside a close owner is no bar", findCloseBars("f.mjs", "const readTicket = (ticket) => {\n  if (!ticket) return null\n}"), [])

  const bar = { file: "a.mjs", line: 2, owner: "closeFinished", text: "env.dryRun", key: "a.mjs:closeFinished:env.dryRun" }
  same("close-bar-mutants: a survivor with a reason in KEPT passes", keptFailures([bar], { [bar.key]: "Both branches return." }), [])
  same("close-bar-mutants: a KEPT entry with an empty reason fails", keptFailures([bar], { [bar.key]: " " }), [`KEPT ${bar.key} has no reason`])
  same("close-bar-mutants: a KEPT entry with no survivor fails", keptFailures([], { [bar.key]: "Both branches return." }), [`KEPT ${bar.key} matches no survivor`])

  same("close-bar-mutants: a close function that is not in the owner list fails the scan", unlistedFailures(findCloseOwners("f.mjs", "const closeStale = async (env) => {\n  await env.github.closeTicket(7)\n}")), ["f.mjs:2 closeStale closes an issue and is not in CLOSE_OWNERS"])
}

/** Runs a module with a failed and a later passed assertion as a `--module` child, with or without the mutant variable. */
const harnessRun = (mutant) => {
  const fixture = stage("close-bar-mutants/harness-exit.mjs", `import { T } from ${JSON.stringify(HARNESS)}\nT("x", false)\nT("y", true)\n`)
  const env = { ...process.env }
  delete env.ORBIT_MUTANT_SOURCE
  if (mutant) env.ORBIT_MUTANT_SOURCE = "x"
  const { status, stdout } = spawnSync(process.execPath, [fixture, "--module"], { env, encoding: "utf8", windowsHide: true })
  return { status, fail: stdout.includes("FAIL x"), pass: stdout.includes("PASS y") }
}

const harnessCases = () => {
  same("close-bar-mutants: a failed assertion of a mutant run prints its line and exits 1", harnessRun(true), { status: 1, fail: true, pass: false })
  same("close-bar-mutants: a failed assertion of a normal run does not exit", harnessRun(false), { status: 0, fail: true, pass: true })
}

export const cases = async () => {
  await fixtureCases()
  harnessCases()

  const text = readFileSync(join(REPO_ROOT, DRIVER), "utf8")
  const run = driveRunner()
  // A red run on the unchanged driver would count every mutant as killed. It runs beside the sweep, so the module ends inside the limit of a gate command.
  const [unchanged, survivors] = await Promise.all([run(text), sweep(text, run)])
  same("close-bar-mutants: the drive module passes on the unchanged driver through the hook", unchanged, 0)

  const calls = findCloseOwners(DRIVER, text)
  const owners = new Set(calls.map((call) => call.owner))
  T("close-bar-mutants: the scan reads the close paths of the driver", ["closeIssue", "closeDoneTicket", "applyWaitFind", "closeFinished"].every((owner) => owners.has(owner)))
  same("close-bar-mutants: every close path of the driver is in the owner list", unlistedFailures(calls), [])
  const functions = new Set()
  walk(DRIVER, text, (node, owner) => functions.add(owner))
  same("close-bar-mutants: every name of the owner list is a function of the driver", CLOSE_OWNERS.filter((owner) => !functions.has(owner)), [])

  const bars = findCloseBars(DRIVER, text).length
  T(`close-bar-mutants: the sweep runs ${bars} mutants of ${DRIVER}`, bars >= 30, `${bars} mutants, want at least 30`)
  same("close-bar-mutants: each close bar of the driver has a test that fails without it", keptFailures(survivors, KEPT), [])
}
