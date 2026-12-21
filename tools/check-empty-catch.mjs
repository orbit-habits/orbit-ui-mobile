#!/usr/bin/env node

import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"
import ts from "typescript"

const USAGE = `usage: check-empty-catch.mjs [--root <directory>]

  Fails when a git tracked script file drops an error and holds no comment that says why.
  It reads an empty catch block, and an empty handler of .catch() or of the second argument of .then().
  --root <directory>  scan this repository instead of the script's repository
  --help, -h          print this usage and exit 0
exit codes: 0 no dropped error, 1 dropped error found, 2 usage or read error`

const SOURCE_FILE = /\.[cm]?[jt]sx?$/
/** A file without one of these words holds neither spelling, so it needs no parse. */
const CANDIDATE = /catch|\.then/
const HANDLER_POSITION = { catch: 0, then: 1 }

function parseArguments(argv) {
  const { values } = parseArgs({ args: argv, options: { root: { type: "string" }, help: { type: "boolean", short: "h" } } })
  if (values.help) {
    console.log(USAGE)
    process.exit(0)
  }
  return resolve(values.root ?? join(dirname(fileURLToPath(import.meta.url)), ".."))
}

function sourceFiles(repositoryRoot) {
  const listed = execFileSync("git", ["ls-files", "-z"], {
    cwd: repositoryRoot, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
  })
  return listed.split("\0").filter((path) => SOURCE_FILE.test(path))
}

function holdsComment(node, sourceFile) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, node.getText(sourceFile))
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token === ts.SyntaxKind.SingleLineCommentTrivia || token === ts.SyntaxKind.MultiLineCommentTrivia) return true
  }
  return false
}

const unwrap = (node) => (ts.isParenthesizedExpression(node) ? unwrap(node.expression) : node)

/** `undefined` or `void 0`. */
function isUndefined(node) {
  const value = unwrap(node)
  if (ts.isIdentifier(value)) return value.text === "undefined"
  return ts.isVoidExpression(value) && ts.isNumericLiteral(unwrap(value.expression))
}

const statementsOf = (block) => block.statements.filter((statement) => !ts.isEmptyStatement(statement))

function returnsNothing(body) {
  if (!ts.isBlock(body)) return isUndefined(body)
  const [first, ...rest] = statementsOf(body)
  if (!first) return true
  return rest.length === 0 && ts.isReturnStatement(first) && (!first.expression || isUndefined(first.expression))
}

/** The inline handler that a `.catch` or `.then` call gives a rejection to, or null. */
function rejectionHandler(node) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return null
  const method = node.expression.name.text
  if (!Object.hasOwn(HANDLER_POSITION, method)) return null
  const argument = node.arguments[HANDLER_POSITION[method]]
  const handler = argument && unwrap(argument)
  return handler && (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) ? { handler, method } : null
}

/** The node that drops an error with no comment, with the name of its spelling, or null. */
function droppedError(node, sourceFile) {
  if (ts.isCatchClause(node)) {
    const silent = statementsOf(node.block).length === 0 && !holdsComment(node.block, sourceFile)
    return silent ? { at: node, spelling: "an empty catch block" } : null
  }
  const found = rejectionHandler(node)
  if (!found || !returnsNothing(found.handler.body) || holdsComment(found.handler, sourceFile)) return null
  return { at: found.handler, spelling: `an empty .${found.method}() handler` }
}

function inspect(path, content) {
  if (!CANDIDATE.test(content)) return []
  const sourceFile = ts.createSourceFile(path, content, {
    languageVersion: ts.ScriptTarget.Latest,
    jsDocParsingMode: ts.JSDocParsingMode.ParseNone,
  })
  const violations = []
  const visit = (node) => {
    const dropped = droppedError(node, sourceFile)
    if (dropped) {
      const line = sourceFile.getLineAndCharacterOfPosition(dropped.at.getStart(sourceFile)).line + 1
      violations.push(`${path}:${line}: ${dropped.spelling} drops an error and holds no comment that says why`)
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
  files = sourceFiles(repositoryRoot)
  violations = files.flatMap((path) => inspect(path, readFileSync(join(repositoryRoot, path), "utf8")))
} catch (error) {
  console.error(`check-empty-catch: ${error.message}\n\n${USAGE}`)
  process.exit(2)
}

if (violations.length > 0) {
  console.error(`Dropped errors: ${violations.length}. State a true reason in a comment inside the braces, or report the error.`)
  for (const violation of violations) console.error(violation)
  process.exit(1)
}

console.log(`Empty catch guard passed. ${files.length} script files checked in ${process.uptime().toFixed(1)} s.`)
