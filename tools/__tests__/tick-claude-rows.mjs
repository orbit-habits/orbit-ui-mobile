import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"

import ts from "typescript"

import { TOOLS_DIR, T, same } from "./_harness.mjs"

/**
 * Class `claude-call-before-tick-rows` (#2643). A tick function is a function that sets the claude rows of the tick: one of its top-level
 * statements calls `ROWS_SETTER` or assigns `env.claudeRows` a value other than `null`. A top-level statement before that first setting that reaches `askClaude`
 * (a judge, a lock judge, a gate review or a notice rewrite) runs on the rows of the earlier tick, or on none. The reset `env.claudeRows = null`
 * is no setting: a call after it runs on the row `main` alone, which is the symptom of the class. Precedent for a static check of an order of calls: the ESLint rule
 * `no-use-before-define` flags a read that comes before its definition in source order (https://eslint.org/docs/latest/rules/no-use-before-define).
 */
const CLAUDE_CALL = "askClaude"
const ROWS_SETTER = "armClaudeRows"
const ROWS_FIELD = "claudeRows"

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)

const isFunctionNode = (node) => node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node))

const isFunctionLike = (node) => isFunctionNode(node) || ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node)

const isScope = (node) => ts.isSourceFile(node) || ts.isBlock(node) || isFunctionLike(node) || ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node) || ts.isCatchClause(node) || ts.isCaseBlock(node)

const declaredNames = (name) => (ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : declaredNames(element.name))))

const scopeOf = (node) => { let scope = node.parent; while (!isScope(scope)) scope = scope.parent; return scope }

/** True for the name of a property read (`a.name`), and for the key of a destructured property (`const { name } = a`). */
const propertyReadName = (node) => {
  const parent = node.parent
  if (parent === undefined) return null
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return node.text
  if (ts.isBindingElement(parent) && ts.isObjectBindingPattern(parent.parent) && (parent.propertyName ?? parent.name) === node) return node.text
  return null
}

/** True when the identifier is a name that a declaration or an object key introduces, not a read. */
const introduces = (node) => {
  const parent = node.parent
  return parent !== undefined && (ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isFunctionDeclaration(parent) || ts.isMethodDeclaration(parent) || ts.isBindingElement(parent) && parent.name === node) && parent.name === node
}

/**
 * The functions that the source names, and the scopes that resolve a name to its declaration. A bare name resolves to the declaration of the nearest scope, so
 * a local variable that shares its name with a function elsewhere is no read of that function. A property name (`env.x`) resolves to each function that an object
 * key or a method of that name defines.
 */
const modelOf = (source) => {
  const definitions = new Map()
  const properties = new Map()
  const scopes = new Map()
  const declare = (scope, name, target) => scopes.set(scope, new Map([...(scopes.get(scope) ?? []), [name, target]]))
  const visit = (node) => {
    if (ts.isVariableDeclaration(node)) {
      if (ts.isIdentifier(node.name) && isFunctionNode(node.initializer)) { definitions.set(node.initializer, node.name.text); declare(scopeOf(node), node.name.text, node.initializer) }
      else for (const name of declaredNames(node.name)) declare(scopeOf(node), name, null)
    } else if (ts.isFunctionDeclaration(node) && node.name) { definitions.set(node, node.name.text); declare(scopeOf(node), node.name.text, node) }
    else if (ts.isParameter(node)) for (const name of declaredNames(node.name)) declare(scopeOf(node), name, null)
    else if (ts.isClassDeclaration(node) && node.name) declare(scopeOf(node), node.name.text, null)
    else if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && isFunctionNode(node.initializer)) { definitions.set(node.initializer, node.name.text); properties.set(node.name.text, [...(properties.get(node.name.text) ?? []), node.initializer]) }
    else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) { definitions.set(node, node.name.text); properties.set(node.name.text, [...(properties.get(node.name.text) ?? []), node]) }
    ts.forEachChild(node, visit)
  }
  visit(source)
  const resolve = (identifier) => {
    for (let scope = identifier.parent; scope !== undefined; scope = scope.parent) if (scopes.get(scope)?.has(identifier.text)) return scopes.get(scope).get(identifier.text)
    return null
  }
  return { definitions, properties, resolve }
}

/** The functions that a node reads, in source order. The body of a function in `definitions` is read through its own name only. */
const readTargets = (root, model) => {
  const targets = []
  const visit = (node) => {
    if (node !== root && model.definitions.has(node)) return
    if (ts.isIdentifier(node) && !introduces(node)) {
      const property = propertyReadName(node)
      if (property !== null) targets.push(...(model.properties.get(property) ?? []))
      else { const target = model.resolve(node); if (target !== null) targets.push(target) }
    }
    ts.forEachChild(node, visit)
  }
  visit(root)
  return targets
}

/** The function nodes that reach `CLAUDE_CALL`, each with the function node that it was reached through, by a fixed point over the reads of every definition. */
const reachingOf = (model) => {
  const root = [...model.definitions].find(([node, name]) => name === CLAUDE_CALL && ts.isSourceFile(scopeOf(ts.isFunctionDeclaration(node) ? node : node.parent)))?.[0]
  const via = new Map(root === undefined ? [] : [[root, null]])
  const reads = new Map([...model.definitions.keys()].map((node) => [node, new Set(readTargets(node, model))]))
  for (let changed = true; changed;) {
    changed = false
    for (const [node, targets] of reads) {
      if (via.has(node)) continue
      const hit = [...targets].find((target) => via.has(target))
      if (hit !== undefined) { via.set(node, hit); changed = true }
    }
  }
  return via
}

/** An assignment of `null` clears the rows, so the calls then run on the row `main` alone. It sets nothing. */
const isSetting = (node) => {
  if (ts.isCallExpression(node)) return ts.isIdentifier(node.expression) && node.expression.text === ROWS_SETTER
  return ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && node.left.name.text === ROWS_FIELD && node.right.kind !== ts.SyntaxKind.NullKeyword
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
  const model = modelOf(source)
  const via = reachingOf(model)
  const found = []
  const visit = (node) => {
    const statements = isFunctionLike(node) ? bodyStatements(node) : []
    if (statements.some((statement) => ts.forEachChild(statement, setsRowsIn) === true || isSetting(statement) || setsRowsAlways(statement))) {
      const first = statements.findIndex(setsRowsAlways)
      for (const statement of first === -1 ? statements : statements.slice(0, first)) {
        const hit = readTargets(statement, model).find((target) => via.has(target))
        if (hit === undefined) continue
        const chain = [hit]
        for (let next = via.get(hit); next !== null && next !== undefined; next = via.get(next)) chain.push(next)
        found.push({ file, line: source.getLineAndCharacterOfPosition(statement.getStart()).line + 1, chain: chain.map((target) => model.definitions.get(target)) })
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
  same("tick-claude-rows: the reset env.claudeRows = null is no setting, so a call after it fails", lines(FIXTURE("  env.claudeRows = null\n  await sendPending(env)")), ["9 sendPending < rewriteNotice < askClaude"])
  same("tick-claude-rows: an assignment of rows that is not null sets them", lines(FIXTURE("  env.claudeRows = rowsOf(env)")), [])
  same("tick-claude-rows: a local variable that shares the name of a function is no read of that function", lines(FIXTURE("  const sendPending = 1\n  mem.sent = sendPending")), [])
  same("tick-claude-rows: a parameter that shares the name of a function is no read of that function", lines(FIXTURE("  const check = async (sendPending) => sendPending(env)\n  await check(mem.send)")), [])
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
  const reset = driverText.replace(armLine + "\n", "")
  const keptReset = callsBeforeRows("drive.mjs", reset).map(({ chain }) => chain[0])
  T("tick-claude-rows: the driver with its reset and no first setter fails on the reap, the question settle and the stop notice", ["reapExits", "settleQuestions", "syncStop"].every((phase) => keptReset.includes(phase)), `got ${JSON.stringify(keptReset)}`)
  const movedBelowReap = callsBeforeRows("drive.mjs", driverText.replace(armLine + "\n", "").replace(reapLine, `${reapLine}${armLine}\n`)).map(({ chain }) => chain[0])
  T("tick-claude-rows: the driver with its reset and the first setter below the reap fails on the reap", movedBelowReap.includes("reapExits"), `got ${JSON.stringify(movedBelowReap)}`)
  const firstRound = driverText.replace(resetLine, "").replace(`${armLine}\n`, "").replace(reapLine, `${reapLine}${armLine}\n`)
  const phases = callsBeforeRows("drive.mjs", firstRound).map(({ chain }) => chain[0])
  T("tick-claude-rows: the first-round driver fails on the reap, the question settle and the stop notice", ["reapExits", "settleQuestions", "syncStop"].every((phase) => phases.includes(phase)), `got ${JSON.stringify(phases)}`)
  const found = files.flatMap((file) => callsBeforeRows(file, readFileSync(file, "utf8")))
  same("tick-claude-rows: no tick makes a claude call before it sets its claude rows", found.map(({ file, line, chain }) => `${relative(TOOLS_DIR, file)}:${line} ${chain.join(" < ")}`), [])
}
