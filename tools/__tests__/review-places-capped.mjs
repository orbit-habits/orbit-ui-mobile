import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"

import ts from "typescript"

import { REPO_ROOT, T, same } from "./_harness.mjs"

const ROOTS = ["tools", ".github", "evals", "eslint-rules", "scripts"]
const CONSUMERS = new Set(["join", "map", "forEach", "flatMap"])

/**
 * Hits that stay, each with the one reason. The key is `<file>:<text of the cut>`, so a moved line stays kept and a changed cut shows up again.
 * An entry without a reason fails, and an entry that matches no hit fails.
 */
export const KEPT = {
  "tools/drive.mjs:args.slice(0, 3)": "It prints the first words of a command as a label in an error, not a list of places that a person must act on.",
  "tools/lib/release-train.mjs:args.slice(0, 3)": "It prints the first words of a `gh` command as a label in an error, not a list of places that a person must act on.",
  "tools/lib/worker-agy-hook.mjs:hit.slice(0, 3)": "It prints the first words of a refused command as a label, not a list of places.",
  "evals/astra/visible-blocks.mjs:(card.achievementDiscs ?? card.recentAchievements).slice(0, 6)": "It models the six achievement discs that the screen shows, so the cut is the subject of the model.",
}

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)

const unwrap = (node) => (ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node)

/** A count that names a bound: a number, an ALL_CAPS name, or a name with `limit` or `max` in it. */
const isBound = (node) => {
  const bound = unwrap(node)
  if (ts.isNumericLiteral(bound)) return true
  const name = ts.isIdentifier(bound) ? bound.text : ts.isPropertyAccessExpression(bound) ? bound.name.text : null
  return name !== null && (/^[A-Z][A-Z0-9_]*$/.test(name) || /limit|max/i.test(name))
}

const isCut = (node) => ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "slice" && node.arguments.length === 2 && ts.isNumericLiteral(node.arguments[0]) && node.arguments[0].text === "0" && isBound(node.arguments[1])

/** Whether the cut list goes on to a join, a map, a loop or a spread, and so into text or work that someone must act on. */
const isConsumed = (node) => {
  const parent = node.parent
  if (parent === undefined) return false
  if (ts.isPropertyAccessExpression(parent) && parent.expression === node) return CONSUMERS.has(parent.name.text) && ts.isCallExpression(parent.parent) && parent.parent.expression === parent
  if (ts.isForOfStatement(parent)) return parent.expression === node
  if (ts.isSpreadElement(parent)) return true
  if (ts.isParenthesizedExpression(parent)) return isConsumed(parent)
  return false
}

/** Every cut of a list by item count that feeds a join, a map, a loop or a spread: `{ file, line, text }` for each. */
export const findListCaps = (file, text) => {
  const source = parse(file, text)
  const found = []
  const visit = (node) => {
    if (isCut(node) && isConsumed(node)) found.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, text: node.getText() })
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

const isTestCode = (path) => /(^|\/)(__tests__|__fixtures__|fixtures|node_modules)\//.test(path) || /\.test\.(mjs|js|cjs)$/.test(path)

const sourceFiles = () => {
  const listed = spawnSync("git", ["ls-files", "-z", "--", ...ROOTS], { cwd: REPO_ROOT, encoding: "utf8" })
  if (listed.status !== 0) throw new Error(`git ls-files failed: ${listed.stderr}`)
  return listed.stdout.split("\0").filter((path) => /\.(mjs|js|cjs)$/.test(path) && !isTestCode(path))
}

/** The hits of the repository, with the key of each in `KEPT`. */
export const repositoryCaps = (read = (path) => readFileSync(join(REPO_ROOT, path), "utf8"), files = sourceFiles()) =>
  files.flatMap((file) => findListCaps(file, read(file)).map((hit) => ({ ...hit, key: `${file}:${hit.text}` })))

/** The failures of a `KEPT` list against the hits: an unfixed hit, a kept entry without a reason, a kept entry that matches no hit. */
export const keptFailures = (hits, kept) => [
  ...hits.filter((hit) => !(hit.key in kept)).map((hit) => `${hit.file}:${hit.line} caps a list: ${hit.text}`),
  ...Object.entries(kept).filter(([, reason]) => typeof reason !== "string" || reason.trim() === "").map(([key]) => `KEPT ${key} has no reason`),
  ...Object.keys(kept).filter((key) => !hits.some((hit) => hit.key === key)).map((key) => `KEPT ${key} matches no hit`),
]

const hitsOf = (text) => findListCaps("f.mjs", text).map(({ line, text: cut }) => [line, cut])

export const cases = () => {
  same(
    "review-places-capped: the code of #3084 before its fix round is a hit",
    hitsOf("const renderSummary = (item) => [\n  item.places.slice(0, 3).map((text) => `- ${text}`).join('\\n'),\n]"),
    [[2, "item.places.slice(0, 3)"]],
  )
  same("review-places-capped: the fixed form is no hit", hitsOf("const renderSummary = (item) => item.places.map((text) => `- ${text}`).join('\\n')"), [])
  same("review-places-capped: a cut that joins is a hit", hitsOf('list.slice(0, 5).join(", ")'), [[1, "list.slice(0, 5)"]])
  same("review-places-capped: a cut of a string that goes nowhere is no hit", hitsOf("const short = text.slice(0, 80)"), [])
  same("review-places-capped: a cut that a for...of reads is a hit", hitsOf("for (const x of list.slice(0, LIMIT)) use(x)"), [[1, "list.slice(0, LIMIT)"]])
  same("review-places-capped: a cut in a spread is a hit", hitsOf("const all = [...list.slice(0, maxItems), more]"), [[1, "list.slice(0, maxItems)"]])
  same("review-places-capped: a name with limit in it bounds the cut", hitsOf("rows.slice(0, limitPerFile).forEach(print)"), [[1, "rows.slice(0, limitPerFile)"]])
  same("review-places-capped: a join of the whole list is no hit", hitsOf('list.join(", ")'), [])
  same("review-places-capped: a cut by a computed index is no hit", hitsOf("list.slice(0, index).map(String)"), [])
  same("review-places-capped: a cut by size with a visible cut line is no hit", hitsOf("const notes = all.length <= LIMIT ? all : `${all.slice(0, LIMIT)}\\n\\nNotes cut here: ${all.length}.`"), [])

  const hit = { file: "a.mjs", line: 1, text: "x.slice(0, 3)", key: "a.mjs:x.slice(0, 3)" }
  same("review-places-capped: an unfixed hit fails", keptFailures([hit], {}), ["a.mjs:1 caps a list: x.slice(0, 3)"])
  same("review-places-capped: a hit with a reason in KEPT passes", keptFailures([hit], { [hit.key]: "A label." }), [])
  same("review-places-capped: a KEPT entry with an empty reason fails", keptFailures([hit], { [hit.key]: " " }), [`KEPT ${hit.key} has no reason`])
  same("review-places-capped: a KEPT entry with no hit fails", keptFailures([], { "b.mjs:y.slice(0, 2)": "A label." }), ["KEPT b.mjs:y.slice(0, 2) matches no hit"])

  const files = sourceFiles()
  T("review-places-capped: the scan reads the tool files", files.length > 50 && files.includes("tools/drive.mjs"))
  same("review-places-capped: no renderer cuts a list by item count", keptFailures(repositoryCaps(undefined, files), KEPT), [])
}
