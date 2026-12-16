import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import ts from "typescript"

import { REPO_ROOT, T, same } from "./_harness.mjs"

const ROOTS = ["tools", ".github", "scripts", "evals"]
const CLOSE_CALLS = ["closeTicket", "closeIssue"]
const PREDICATE = "holdsMeasureBar"

const DRIVER_ISSUE = "It closes only an issue that the driver opened, which has no `## Best approach` and so no Measure."

/** The close paths with no Measure bar, as `<file>:<top level name>`, each with its reason and the number of calls that it allows. */
export const KEPT = {
  "tools/lib/github.mjs:closeTicket": { calls: 1, reason: "It is the primitive. The callers hold the bar." },
  "tools/drive.mjs:closeIssue": { calls: 1, reason: DRIVER_ISSUE },
  "tools/drive.mjs:trackAccount": { calls: 2, reason: `The login issue and the pause issue. ${DRIVER_ISSUE}` },
  "tools/drive.mjs:runProbe": { calls: 1, reason: `The pause issue. ${DRIVER_ISSUE}` },
  "tools/drive.mjs:syncStop": { calls: 1, reason: `The pace stop issue. ${DRIVER_ISSUE}` },
}

const nameOf = (node) => (ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : null)

const topOf = (node) => {
  let top = node
  while (!ts.isSourceFile(top.parent)) top = top.parent
  return top
}

const ownerOf = (top) => {
  if (ts.isVariableStatement(top)) return top.declarationList.declarations[0].name.getText()
  return ts.isFunctionDeclaration(top) ? top.name.text : "top level"
}

const callsPredicate = (node) => (ts.isCallExpression(node) && nameOf(node.expression) === PREDICATE) || ts.forEachChild(node, callsPredicate) === true

/** Whether a node closes an issue: a `closeTicket` or `closeIssue` call, or the argument list of `gh issue close`. */
const closes = (node) => {
  if (ts.isCallExpression(node) && CLOSE_CALLS.includes(nameOf(node.expression))) return true
  if (!ts.isArrayLiteralExpression(node)) return false
  const [first, second] = node.elements.map((element) => (ts.isStringLiteralLike(element) ? element.text : null))
  return first === "issue" && second === "close"
}

/** Every close path of a file: `{ file, line, key, owner, barred }`. `barred` is true when its top level owner calls the predicate. */
export const findClosePaths = (file, text) => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
  const found = []
  const visit = (node) => {
    if (closes(node)) {
      const top = topOf(node)
      const owner = ownerOf(top)
      found.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, key: `${file}:${owner}`, owner, barred: callsPredicate(top) })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

/** The failures of a `KEPT` list against the hits: an open hit that no entry allows, a kept entry without a reason, a kept entry that matches fewer hits than it allows. */
export const keptFailures = (hits, kept) => {
  const used = new Map()
  const unfixed = hits.filter((hit) => {
    if (hit.barred) return false
    const count = used.get(hit.key) ?? 0
    if (!(hit.key in kept) || count >= kept[hit.key].calls) return true
    used.set(hit.key, count + 1)
    return false
  })
  return [
    ...unfixed.map((hit) => `${hit.file}:${hit.line} closes an issue with no ${PREDICATE} call`),
    ...Object.entries(kept).filter(([, entry]) => typeof entry.reason !== "string" || entry.reason.trim() === "").map(([key]) => `KEPT ${key} has no reason`),
    ...Object.entries(kept).filter(([key, entry]) => (used.get(key) ?? 0) < entry.calls).map(([key]) => `KEPT ${key} matches no hit`),
  ]
}

const isTestCode = (path) => /(^|\/)(__tests__|__fixtures__|fixtures|node_modules)\//.test(path) || /\.test\.(mjs|js|cjs)$/.test(path)

const sourceFiles = () => {
  const listed = spawnSync("git", ["ls-files", "-z", "--", ...ROOTS], { cwd: REPO_ROOT, encoding: "utf8" })
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`)
  return listed.stdout.split("\0").filter((path) => /\.(mjs|js|cjs)$/.test(path) && !isTestCode(path))
}

/** A close of a finished ticket that never reads the Measure line. */
const UNFIXED = `const closeFinished = async (env, ticket, merged) => {
  await env.github.closeTicket(ticket.number)
}`
const FIXED = `const closeFinished = async (env, ticket, merged) => {
  if (!holdsMeasureBar(ticket, merged)) return false
  await env.github.closeTicket(ticket.number)
}`

export const cases = async () => {
  const failuresOf = (file, text) => keptFailures(findClosePaths(file, text), {})
  const openAt = (file, line) => `${file}:${line} closes an issue with no ${PREDICATE} call`
  same("close-path-measure-bar: a close with no predicate call fails", failuresOf("f.mjs", UNFIXED), [openAt("f.mjs", 2)])
  same("close-path-measure-bar: a close with the predicate call passes", failuresOf("f.mjs", FIXED), [])
  same("close-path-measure-bar: a predicate name in a comment is no call", failuresOf("f.mjs", UNFIXED.replace("{\n", "{\n  // holdsMeasureBar(ticket)\n")), [openAt("f.mjs", 3)])
  for (const text of ["closeIssue(env, tickets, issue, text)", 'api.run(["issue", "close", "7"])']) same(`close-path-measure-bar: ${text} in another owner fails`, failuresOf("f.mjs", `const sweep = () => ${text}`), [openAt("f.mjs", 1)])

  const hit = { file: "a.mjs", line: 2, key: "a.mjs:remove", barred: false }
  same("close-path-measure-bar: a hit over the calls of its KEPT entry fails", keptFailures([hit, { ...hit, line: 5 }], { [hit.key]: { calls: 1, reason: "A reason." } }), [openAt("a.mjs", 5)])
  same("close-path-measure-bar: a KEPT entry with no reason fails", keptFailures([hit], { [hit.key]: { calls: 1, reason: " " } }), [`KEPT ${hit.key} has no reason`])
  same("close-path-measure-bar: a KEPT entry that matches no hit fails", keptFailures([], { [hit.key]: { calls: 1, reason: "A reason." } }), [`KEPT ${hit.key} matches no hit`])

  const files = sourceFiles()
  const hits = files.flatMap((file) => findClosePaths(file, readFileSync(join(REPO_ROOT, file), "utf8")))
  const driverOwners = hits.filter((entry) => entry.file === "tools/drive.mjs").map((entry) => entry.owner)
  T("close-path-measure-bar: the scan reads the close paths of the driver", files.length > 50 && ["closeIssue", "closeDoneTicket", "applyWaitFind", "closeFinished"].every((owner) => driverOwners.includes(owner)))
  same("close-path-measure-bar: every close path holds the Measure bar", keptFailures(hits, KEPT), [])
}
