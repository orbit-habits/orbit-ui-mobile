import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import ts from "typescript"

import { TOOLS_DIR, T, same } from "./_harness.mjs"

/**
 * Class `claude-call-before-tick-rows` (#2643). A tick function is a function that sets the claude rows of the tick: one of its top-level
 * statements calls `ROWS_SETTER` or assigns `env.claudeRows`. A top-level statement before that first setting that reaches `askClaude`
 * (a judge, a lock judge, a gate review or a notice rewrite) runs on the rows of the earlier tick, or on none. A tick that wants the row
 * `main` alone says so with `env.claudeRows = null` before the call. Precedent for a static check of an order of calls: the ESLint rule
 * `no-use-before-define` flags a read that comes before its definition in source order (https://eslint.org/docs/latest/rules/no-use-before-define).
 */
const CLAUDE_CALL = "askClaude"
const ROWS_SETTER = "armClaudeRows"
const ROWS_FIELD = "claudeRows"

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)

const isFunctionNode = (node) => node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node))

/** The identifiers that a node reads. A name that a declaration or an object key introduces is not a read, and the body of a function in `own` is read through its own name. */
const readsOf = (root, own = new Set()) => {
  const names = []
  const visit = (node) => {
    if (node !== root && own.has(node)) return
    if (ts.isIdentifier(node)) {
      const parent = node.parent
      const introduces = parent !== undefined && (ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent) || ts.isMethodDeclaration(parent)) && parent.name === node
      if (!introduces) names.push(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return names
}

/** Each function that the source names, by name: `const f = () => ...`, `function f() {}`, `key: () => ...` and `key() {}`. */
const definitionsOf = (source) => {
  const definitions = new Map()
  const add = (name, body) => definitions.set(name, [...(definitions.get(name) ?? []), body])
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && isFunctionNode(node.initializer)) add(node.name.text, node.initializer)
    else if (ts.isFunctionDeclaration(node) && node.name) add(node.name.text, node)
    else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && isFunctionNode(node.initializer)) add(node.name.text, node.initializer)
    else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) add(node.name.text, node)
    ts.forEachChild(node, visit)
  }
  visit(source)
  return definitions
}

/** The names that reach `CLAUDE_CALL`, each with the name it was reached through, by a fixed point over the reads of every definition. */
export const claudeReachingNames = (definitions) => {
  const via = new Map([[CLAUDE_CALL, null]])
  const own = new Set([...definitions.values()].flat())
  const reads = new Map([...definitions].map(([name, bodies]) => [name, new Set(bodies.flatMap((body) => readsOf(body, own)))]))
  for (let changed = true; changed;) {
    changed = false
    for (const [name, names] of reads) {
      if (via.has(name)) continue
      const hit = [...names].find((read) => via.has(read))
      if (hit !== undefined) { via.set(name, hit); changed = true }
    }
  }
  return via
}

const isSetting = (node) => {
  if (ts.isCallExpression(node)) return ts.isIdentifier(node.expression) && node.expression.text === ROWS_SETTER
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && node.left.name.text === ROWS_FIELD
}

/** True when the node sets the rows in its own body, not in a function that it defines. */
const setsRowsIn = (node) => isSetting(node) || (!isFunctionNode(node) && ts.forEachChild(node, setsRowsIn) === true)

/** A statement that sets the rows on every path: an expression statement of the setter call or the assignment, with or without `await`. */
const setsRowsAlways = (statement) => ts.isExpressionStatement(statement) && isSetting(ts.isAwaitExpression(statement.expression) ? statement.expression.expression : statement.expression)

const bodyStatements = (node) => (node.body !== undefined && ts.isBlock(node.body) ? node.body.statements : [])

/**
 * Every top-level statement of a tick function that comes before its first unconditional setting of the claude rows and reaches a claude
 * call. A setting inside a condition, a loop or a `try` is no setting: the tick function then has no safe statement.
 */
export const callsBeforeRows = (file, text) => {
  const source = parse(file, text)
  const definitions = definitionsOf(source)
  const via = claudeReachingNames(definitions)
  const own = new Set([...definitions.values()].flat())
  const found = []
  const visit = (node) => {
    const statements = isFunctionNode(node) || ts.isFunctionDeclaration(node) ? bodyStatements(node) : []
    if (statements.some((statement) => ts.forEachChild(statement, setsRowsIn) === true || isSetting(statement) || setsRowsAlways(statement))) {
      const first = statements.findIndex(setsRowsAlways)
      for (const statement of first === -1 ? statements : statements.slice(0, first)) {
        const hit = readsOf(statement, own).find((read) => via.has(read))
        if (hit === undefined) continue
        const chain = [hit]
        for (let next = via.get(hit); next !== null && next !== undefined; next = via.get(next)) chain.push(next)
        found.push({ file, line: source.getLineAndCharacterOfPosition(statement.getStart()).line + 1, chain })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

const toolFiles = () => readdirSync(TOOLS_DIR, { withFileTypes: true }).flatMap((entry) => (entry.isFile() && entry.name.endsWith(".mjs") ? [join(TOOLS_DIR, entry.name)] : []))

const FIXTURE = (before) => `
const askClaude = async (env) => env.claudeRun()
const armClaudeRows = (env) => { env.claudeRows = [] }
const sendPending = async (env) => env.rewriteNotice("x")
const settle = async (env) => { await sendPending(env) }
const env = { rewriteNotice: async (text) => askClaude(env, text), judgeReport: async () => askClaude(env) }
const runTick = async (env, mem) => {
${before}
  await armClaudeRows(env, mem)
  await sendPending(env)
}
`

const lines = (text) => callsBeforeRows("fixture.mjs", text).map(({ line, chain }) => `${line} ${chain.join(" < ")}`)

export const cases = () => {
  same("tick-claude-rows: a notice send before the rows are set fails", lines(FIXTURE("  await sendPending(env)")), ["8 sendPending < rewriteNotice < askClaude"])
  same("tick-claude-rows: a helper that reaches a judge before the rows are set fails", lines(FIXTURE("  await settle(env)")), ["8 settle < sendPending < rewriteNotice < askClaude"])
  same("tick-claude-rows: a judge function that a call passes on fails", lines(FIXTURE("  mem.judge = env.judgeReport")), ["8 judgeReport < askClaude"])
  same("tick-claude-rows: a call after the rows are set passes", lines(FIXTURE("  mem.rows = []")), [])
  same("tick-claude-rows: a tick that picks the row main alone with env.claudeRows = null passes", lines(FIXTURE("  env.claudeRows = null\n  await sendPending(env)")), [])
  same("tick-claude-rows: a setting inside a condition does not set the rows", lines(FIXTURE("  if (mem.ready) await armClaudeRows(env, mem)\n  await sendPending(env)")), ["9 sendPending < rewriteNotice < askClaude"])
  same("tick-claude-rows: a function that never sets rows is not a tick", lines("const phase = async (env) => { await sendPending(env) }"), [])
  same("tick-claude-rows: a read of a name that no claude call reaches passes", lines(FIXTURE("  mem.rows = rowsOf(env)\n  await readAccount(env)")), [])
  const files = toolFiles()
  T("tick-claude-rows: the scan reads the tool files", files.length > 20 && files.some((file) => file.endsWith("drive.mjs")))
  const ticks = readFileSync(join(TOOLS_DIR, "drive.mjs"), "utf8").includes(`${ROWS_SETTER}(env, mem, `)
  T("tick-claude-rows: the driver tick sets its rows through the setter that this check names", ticks)
  // The first-round shape of #3065: no reset at the tick start, and the rows set after the reap. The check must fail on each phase that ran a claude call.
  const driverText = readFileSync(join(TOOLS_DIR, "drive.mjs"), "utf8")
  const resetLine = "  env.claudeRows = null\n"
  const armLine = driverText.split("\n").find((line) => line.startsWith(`  ${ROWS_SETTER}(env, mem, Object.fromEntries(`))
  const reapLine = "    const unseen = await reapExits(env, mem)\n"
  T("tick-claude-rows: the driver source still holds the lines that the mutation case moves", driverText.includes(resetLine) && armLine !== undefined && driverText.includes(reapLine))
  const firstRound = driverText.replace(resetLine, "").replace(`${armLine}\n`, "").replace(reapLine, `${reapLine}${armLine}\n`)
  const phases = callsBeforeRows("drive.mjs", firstRound).map(({ chain }) => chain[0])
  T("tick-claude-rows: the first-round driver fails on the reap, the question settle and the stop notice", ["reapExits", "settleQuestions", "syncStop"].every((phase) => phases.includes(phase)), `got ${JSON.stringify(phases)}`)
  const found = files.flatMap((file) => callsBeforeRows(file, readFileSync(file, "utf8")))
  same("tick-claude-rows: no tick makes a claude call before it sets its claude rows", found.map(({ file, line, chain }) => `${relative(TOOLS_DIR, file)}:${line} ${chain.join(" < ")}`), [])
}
