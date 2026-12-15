#!/usr/bin/env node

import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import ts from "typescript"

const USAGE = `usage: check-self-comparison.mjs [--root <directory>]

  Fails when a git tracked test file compares an expression with itself (CODING_STANDARDS.md LIE-1).
  A same() check that compares an expression with its own JSON round trip counts too, because same() compares JSON text.
  --root <directory>  scan this repository instead of the script's repository
  --help, -h          print this usage and exit 0
exit codes: 0 no self comparison, 1 self comparison found, 2 usage or read error`

const SOURCE_FILE = /\.[cm]?[jt]sx?$/
const TEST_DIRECTORIES = new Set(["__tests__", "e2e", "test-support", "test-mocks"])
const EXPECT_MATCHERS = new Set(["toBe", "toEqual", "toStrictEqual", "toMatchObject"])
const ASSERT_METHODS = new Set(["equal", "strictEqual", "deepEqual", "deepStrictEqual"])

function parseArguments(argv) {
  const { values } = parseArgs({ args: argv, options: { root: { type: "string" }, help: { type: "boolean", short: "h" } } })
  if (values.help) {
    console.log(USAGE)
    process.exit(0)
  }
  return resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
}

function isTestFile(path) {
  const parts = path.split("/")
  const name = parts.pop()
  if (!SOURCE_FILE.test(name) || parts.includes("node_modules")) return false
  return parts.some((part) => TEST_DIRECTORIES.has(part)) || name.includes(".test.") || name.includes(".spec.")
}

function testFiles(repositoryRoot) {
  const listed = execFileSync("git", ["ls-files", "-z"], {
    cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
  })
  return listed.split("\0").filter(isTestFile)
}

/** Token by token, so layout does not count and the spaces inside a string do. */
function tokens(node, sourceFile) {
  const children = node.getChildren(sourceFile)
  if (children.length === 0) return [node.getText(sourceFile)]
  return children.flatMap((child) => tokens(child, sourceFile))
}

/** A side with an effect or a fresh identity can differ from its twin, so that comparison can fail. */
function canDiffer(node) {
  if (
    ts.isCallExpression(node) || ts.isNewExpression(node) || ts.isAwaitExpression(node) ||
    ts.isYieldExpression(node) || ts.isTaggedTemplateExpression(node) || ts.isFunctionLike(node) ||
    ts.isClassExpression(node)
  ) return true
  if (ts.isBinaryExpression(node)) {
    const operator = node.operatorToken.kind
    if (operator >= ts.SyntaxKind.FirstAssignment && operator <= ts.SyntaxKind.LastAssignment) return true
  }
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    if (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken) return true
  }
  return ts.forEachChild(node, (child) => canDiffer(child) || undefined) === true
}

function isSelfComparison(left, right, sourceFile) {
  if (left.kind !== right.kind) return false
  return tokens(left, sourceFile).join("\0") === tokens(right, sourceFile).join("\0") && !canDiffer(left)
}

const isJson = (node, method) =>
  ts.isPropertyAccessExpression(node) && isNamed(node.expression, "JSON") && node.name.text === method

/** The call of `JSON.<method>`, or null. */
function jsonCall(node, method) {
  while (ts.isParenthesizedExpression(node)) node = node.expression
  return ts.isCallExpression(node) && isJson(node.expression, method) ? node : null
}

/** A replacer array or function drops or rewrites values, so only an absent, `null` or `undefined` replacer keeps the value. */
const keepsValue = (replacer) =>
  replacer === undefined || replacer.kind === ts.SyntaxKind.NullKeyword || isNamed(replacer, "undefined")

/**
 * E of `JSON.parse(JSON.stringify(E))`, with or without a space argument, or null.
 * `JSON.stringify(JSON.parse(E))` is no round trip of E: it compacts the text of E, so same() can fail.
 */
function unwrapRoundTrip(node) {
  const parse = jsonCall(node, "parse")
  const stringified = parse?.arguments.length === 1 ? jsonCall(parse.arguments[0], "stringify") : null
  return stringified?.arguments.length > 0 && keepsValue(stringified.arguments[1]) ? stringified.arguments[0] : null
}

/** The side without its JSON round trips, and whether it had any. */
function stripRoundTrips(node) {
  let stripped = false
  for (let inner = unwrapRoundTrip(node); inner; inner = unwrapRoundTrip(node)) {
    node = inner
    stripped = true
  }
  return { node, stripped }
}

/** Only the elements before the first spread have a known position. */
function elementPairs(left, right) {
  const pairs = []
  const length = Math.min(left.elements.length, right.elements.length)
  for (let index = 0; index < length; index += 1) {
    const pair = [left.elements[index], right.elements[index]]
    if (pair.some(ts.isSpreadElement)) break
    if (!pair.some(ts.isOmittedExpression)) pairs.push(pair)
  }
  return pairs
}

/** A spread can replace each property before it, so only the properties after the last spread are certain. */
function properties(literal, sourceFile) {
  const values = new Map()
  for (const property of literal.properties) {
    if (ts.isSpreadAssignment(property)) values.clear()
    else if (ts.isPropertyAssignment(property)) values.set(property.name.getText(sourceFile), property.initializer)
    else if (ts.isShorthandPropertyAssignment(property)) values.set(property.name.text, property.name)
  }
  return values
}

/**
 * The identical expressions of two compared sides: the sides themselves, or the pairs inside two literals.
 * `jsonText` is true for a check that compares JSON text, where a round trip of one side cannot change the result.
 */
function selfComparisons(left, right, sourceFile, jsonText) {
  if (isSelfComparison(left, right, sourceFile)) return [{ node: left, roundTrip: false }]
  if (jsonText) {
    const first = stripRoundTrips(left)
    const second = stripRoundTrips(right)
    if ((first.stripped || second.stripped) && isSelfComparison(first.node, second.node, sourceFile)) {
      return [{ node: first.node, roundTrip: true }]
    }
  }
  let pairs = []
  if (ts.isArrayLiteralExpression(left) && ts.isArrayLiteralExpression(right)) {
    pairs = elementPairs(left, right)
  } else if (ts.isObjectLiteralExpression(left) && ts.isObjectLiteralExpression(right)) {
    const others = properties(right, sourceFile)
    pairs = [...properties(left, sourceFile)].filter(([key]) => others.has(key)).map(([key, value]) => [value, others.get(key)])
  }
  return pairs.flatMap(([first, second]) => selfComparisons(first, second, sourceFile, jsonText))
}

const isNamed = (node, name) => ts.isIdentifier(node) && node.text === name

const isExpectCall = (node) =>
  ts.isCallExpression(node) &&
  (isNamed(node.expression, "expect") ||
    (ts.isPropertyAccessExpression(node.expression) && isNamed(node.expression.expression, "expect") && node.expression.name.text === "soft"))

/** The two sides that a node compares, with the name of the form, or null. `jsonText` marks a form that compares JSON text. */
function comparison(node) {
  if (ts.isBinaryExpression(node)) {
    const { kind } = node.operatorToken
    if (kind < ts.SyntaxKind.EqualsEqualsToken || kind > ts.SyntaxKind.ExclamationEqualsEqualsToken) return null
    return { form: ts.tokenToString(kind), left: node.left, right: node.right }
  }
  if (!ts.isCallExpression(node)) return null
  const callee = node.expression
  if (isNamed(callee, "same")) return { form: "same()", left: node.arguments[1], right: node.arguments[2], jsonText: true }
  if (!ts.isPropertyAccessExpression(callee)) return null
  const method = callee.name.text
  if (isNamed(callee.expression, "assert") && ASSERT_METHODS.has(method)) {
    return { form: `assert.${method}`, left: node.arguments[0], right: node.arguments[1] }
  }
  if (EXPECT_MATCHERS.has(method) && isExpectCall(callee.expression)) {
    return { form: `expect().${method}`, left: callee.expression.arguments[0], right: node.arguments[0] }
  }
  return null
}

function inspect(path, content) {
  const sourceFile = ts.createSourceFile(path, content, {
    languageVersion: ts.ScriptTarget.Latest,
    jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
  })
  const violations = []
  const visit = (node) => {
    const compared = comparison(node)
    if (compared?.left && compared.right) {
      for (const { node: hit, roundTrip } of selfComparisons(compared.left, compared.right, sourceFile, compared.jsonText)) {
        const line = sourceFile.getLineAndCharacterOfPosition(hit.getStart(sourceFile)).line + 1
        const partner = roundTrip ? "its own JSON round trip" : "itself"
        violations.push(`${path}:${line}: ${compared.form} compares \`${hit.getText(sourceFile)}\` with ${partner}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return violations
}

let files
let violations
try {
  const repositoryRoot = parseArguments(process.argv.slice(2))
  files = testFiles(repositoryRoot)
  violations = files.flatMap((path) => inspect(path, readFileSync(join(repositoryRoot, path), "utf8")))
} catch (error) {
  console.error(`check-self-comparison: ${error.message}\n\n${USAGE}`)
  process.exit(2)
}

if (violations.length > 0) {
  console.error("(CODING_STANDARDS.md LIE-1): an assertion that compares an expression with itself cannot fail.")
  for (const violation of violations) console.error(violation)
  process.exit(1)
}

console.log(`Self comparison guard passed. ${files.length} test files checked in ${process.uptime().toFixed(1)} s.`)
