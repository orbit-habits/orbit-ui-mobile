#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, readFileSync, realpathSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/
const SKIPPED = /(^|\/)(node_modules|\.next|\.expo|dist|coverage)\//
const MOCK_CALLS = new Set(["vi.mock", "vi.doMock"])
const CALL_MATCHER = /^(toHaveBeenCalled|toBeCalled|toHaveBeenCalledTimes|toBeCalledTimes|toHaveBeenCalledWith|toBeCalledWith|toHaveBeenLastCalledWith|toHaveLastCalledWith|toHaveBeenNthCalledWith|toHaveNthCalledWith|toHaveBeenCalledOnce|toHaveBeenCalledBefore|toHaveBeenCalledAfter|toHaveBeenCalledExactlyOnceWith|toHaveReturned|toHaveReturnedTimes|toHaveReturnedWith|toHaveLastReturnedWith|toHaveNthReturnedWith|toHaveResolved|toHaveResolvedTimes|toHaveResolvedWith|toHaveLastResolvedWith|toHaveNthResolvedWith)$/

const isOwnModule = (specifier) => specifier.startsWith("@/") || specifier.startsWith(".") || specifier.startsWith("@orbit/")

function walk(node, visit) {
  visit(node)
  ts.forEachChild(node, (child) => walk(child, visit))
}

function chainSegments(expression) {
  const segments = []
  let current = expression
  while (current) {
    if (ts.isPropertyAccessExpression(current)) {
      segments.unshift(current.name.text)
      current = current.expression
    } else if (ts.isElementAccessExpression(current)) {
      segments.unshift("[]")
      current = current.expression
    } else if (ts.isNonNullExpression(current) || ts.isParenthesizedExpression(current)) {
      current = current.expression
    } else if (ts.isCallExpression(current) && current.arguments.length === 1 && current.expression.getText() === "vi.mocked") {
      current = current.arguments[0]
    } else if (ts.isIdentifier(current)) {
      segments.unshift(current.text)
      return segments
    } else return null
  }
  return null
}

const innerCall = (node) => (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isCallExpression(node.expression.expression) ? innerCall(node.expression.expression) : node)
const prefixes = (segments) => segments.map((_, index) => segments.slice(0, index + 1).join("."))

function declaredInside(factory) {
  const declared = new Set()
  walk(factory, (node) => {
    const declaration = ts.isParameter(node) || ts.isVariableDeclaration(node) || ts.isBindingElement(node)
    if (declaration) bindingNames(node.name).forEach((name) => declared.add(name))
    if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassDeclaration(node)) && node.name) declared.add(node.name.text)
  })
  return declared
}

function insideType(node) {
  for (let current = node.parent; current; current = current.parent) if (ts.isTypeNode(current)) return true
  return false
}

function factoryReferences(factory) {
  const references = new Set()
  const local = declaredInside(factory)
  walk(factory, (node) => {
    if (insideType(node)) return
    if (ts.isIdentifier(node)) {
      const parent = node.parent
      const isMemberName = ts.isPropertyAccessExpression(parent) && parent.name === node
      const isKey = ts.isPropertyAssignment(parent) && parent.name === node
      const isChainRoot = ts.isPropertyAccessExpression(parent) && parent.expression === node
      const isDeclaredName = ts.isJsxAttribute(parent) || (ts.isBindingElement(parent) && parent.propertyName === node) || ((ts.isMethodDeclaration(parent) || ts.isPropertyDeclaration(parent) || ts.isAccessor(parent)) && parent.name === node)
      if (!isMemberName && !isKey && !isChainRoot && !isDeclaredName && !local.has(node.text)) references.add(node.text)
    } else if (ts.isPropertyAccessExpression(node) && !ts.isPropertyAccessExpression(node.parent)) {
      const segments = chainSegments(node)
      if (segments && !local.has(segments[0])) prefixes(segments).slice(1).forEach((prefix) => references.add(prefix))
    }
  })
  return references
}

function importedNames(importClause) {
  if (!importClause || importClause.isTypeOnly) return []
  const names = importClause.name ? [importClause.name.text] : []
  const bindings = importClause.namedBindings
  if (bindings && ts.isNamespaceImport(bindings)) names.push(bindings.name.text)
  if (bindings && ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) if (!element.isTypeOnly) names.push(element.name.text)
  }
  return names
}

function dynamicImportSpecifier(initializer, actual = false) {
  let value = initializer
  while (value && (ts.isParenthesizedExpression(value) || ts.isAsExpression(value))) value = value.expression
  const call = value && ts.isAwaitExpression(value) ? value.expression : null
  const callee = call && ts.isCallExpression(call) ? call.expression : null
  const argument = callee && (actual ? callee.getText() === "vi.importActual" : callee.kind === ts.SyntaxKind.ImportKeyword) ? call.arguments[0] : null
  return argument && ts.isStringLiteralLike(argument) ? argument.text : null
}

const INLINE_IMPORT = "\u0000import"

function spyRoot(node) {
  let current = node
  while (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current) || ts.isCallExpression(current) || ts.isNonNullExpression(current) || ts.isParenthesizedExpression(current)) current = current.expression
  if (ts.isIdentifier(current)) return current.text
  const specifier = dynamicImportSpecifier(current) ?? dynamicImportSpecifier(current, true)
  return specifier && isOwnModule(specifier) ? INLINE_IMPORT : null
}

function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : bindingNames(element.name)))
}

function matcherNames(expectCall) {
  const names = []
  let current = expectCall
  while (ts.isPropertyAccessExpression(current.parent) && current.parent.expression === current) {
    names.push(current.parent.name.text)
    current = current.parent
    if (ts.isCallExpression(current.parent) && current.parent.expression === current) current = current.parent
  }
  return names
}

export function mockAssertions(source, fileName = "subject.test.tsx") {
  const kind = fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, kind)
  const mockedModules = new Set()
  const ownImports = new Set()
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) && isOwnModule(statement.moduleSpecifier.text)) {
      importedNames(statement.importClause).forEach((name) => ownImports.add(`${name}\u0000${statement.moduleSpecifier.text}`))
    }
  }
  walk(file, (node) => {
    if (!ts.isCallExpression(node) || !MOCK_CALLS.has(node.expression.getText(file))) return
    const [specifier] = node.arguments
    if (specifier && ts.isStringLiteralLike(specifier) && isOwnModule(specifier.text)) mockedModules.add(specifier.text)
  })

  const mockRoots = new Set()
  const references = new Set()
  const aliases = []
  const ownNames = new Set([...ownImports].map((entry) => entry.split("\u0000")[0]))
  const isMock = (segments) => segments !== null && (mockRoots.has(segments[0]) || prefixes(segments).some((prefix) => references.has(prefix)))
  const ownSpy = (node) => {
    const subject = ts.isCallExpression(node) && node.expression.getText(file) === "vi.spyOn" ? node.arguments[0] : null
    const target = subject ? chainSegments(subject) : null
    const root = target ? target[0] : subject ? spyRoot(subject) : null
    return root === INLINE_IMPORT || ownNames.has(root) ? [...(target ?? [`${root}()`]), ts.isStringLiteralLike(node.arguments[1]) ? node.arguments[1].text : "[]"].join(".") : null
  }
  walk(file, (node) => {
    const specifier = ts.isVariableDeclaration(node) ? (dynamicImportSpecifier(node.initializer) ?? dynamicImportSpecifier(node.initializer, true)) : null
    if (specifier && isOwnModule(specifier)) bindingNames(node.name).forEach((name) => ownNames.add(name))
  })
  for (const entry of ownImports) {
    const [name, specifier] = entry.split("\u0000")
    if (mockedModules.has(specifier)) mockRoots.add(name)
  }
  walk(file, (node) => {
    if (ts.isCallExpression(node) && MOCK_CALLS.has(node.expression.getText(file))) {
      const [specifier, factory] = node.arguments
      if (factory && ts.isStringLiteralLike(specifier) && isOwnModule(specifier.text)) {
        factoryReferences(factory).forEach((reference) => references.add(reference))
      }
    }
    if (ts.isVariableDeclaration(node) && node.initializer) {
      const specifier = dynamicImportSpecifier(node.initializer)
      if (specifier && mockedModules.has(specifier)) bindingNames(node.name).forEach((name) => mockRoots.add(name))
    }
    if (ownSpy(node)) references.add(ownSpy(node))
    const isAssignment = ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    const [name, value] = ts.isVariableDeclaration(node) ? [node.name, node.initializer] : isAssignment ? [node.left, node.right] : []
    const inner = value && ts.isIdentifier(name) ? innerCall(value) : null
    if (inner && ownSpy(inner)) references.add(name.text)
    else if (inner && ts.isCallExpression(inner) && inner.expression.getText(file) === "vi.mocked" && inner.arguments[0]) aliases.push([name.text, inner.arguments[0]])
  })
  for (const [name, target] of aliases) if (isMock(chainSegments(target))) references.add(name)

  const findings = []
  walk(file, (node) => {
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== "expect") return
    const subject = node.arguments[0]
    const segments = subject ? chainSegments(subject) : null
    if (!segments) return
    const callsAreChecked = segments.includes("mock") || matcherNames(node).some((name) => CALL_MATCHER.test(name))
    if (callsAreChecked && isMock(segments)) {
      findings.push({ line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1, subject: segments.join(".") })
    }
  })
  return findings
}

const HOW_TO_FIX =
  "\nA line that a pull request adds to a test never asserts on a mock of this repository's own code (CODING_STANDARDS.md LIE-3).\nStub the system boundary instead (fetch, the clock, storage, a native module) and assert on what crosses it or on the rendered result.\nExample: apps/mobile/__tests__/components/profile/profile-api-keys-revoke.test.tsx stubs fetch and keeps the real apiClient."

const USAGE = `usage: check-test-mocks.mjs [--root <directory>] [--base <ref>] --files <path>... | --all

  --files <path>...  check these test files (exit 1 on a call assertion against a mock of a module of this repository)
  --base <ref>       with --files: report only the assertions on lines that are not in the merge base with <ref>
  --all              check every tracked test file (a report of the instances that remain)
  --root <directory> the repository to read (default: this repository)
  --help, -h         print this usage and exit 0

exit codes: 0 clean, 1 an assertion on a mock of repository code, 2 usage error`

const git = (root, args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })

/** The line numbers of `name` that the merge base does not hold, from the hunk headers of a diff with no context. */
export function addedLines(diff) {
  const lines = new Set()
  for (const [, start, count = "1"] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    for (let line = Number(start); line < Number(start) + Number(count); line++) lines.add(line)
  }
  return lines
}

function report(files, base, root) {
  const mergeBase = base === null ? null : git(root, ["merge-base", base, "HEAD"]).trim()
  const offending = []
  for (const name of files.map((file) => file.replaceAll("\\", "/"))) {
    if (!TEST_FILE.test(name) || SKIPPED.test(name)) continue
    const absolute = resolve(root, name)
    if (!existsSync(absolute)) continue
    const findings = mockAssertions(readFileSync(absolute, "utf8"), name)
    const held = mergeBase !== null && findings.length > 0 && spawnSync("git", ["cat-file", "-e", `${mergeBase}:${name}`], { cwd: root, stdio: "ignore" }).status === 0
    const added = held ? addedLines(git(root, ["diff", "--unified=0", "--no-color", "--no-ext-diff", mergeBase, "--", name])) : null
    for (const finding of findings) if (added === null || added.has(finding.line)) offending.push(`${name}:${finding.line} expect(${finding.subject})`)
  }
  return offending
}

const isMain = process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)

if (isMain) {
  const argv = process.argv.slice(2)
  const option = (name) => (argv[0] === name && argv[1] && !argv[1].startsWith("--") ? argv.splice(0, 2)[1] : null)
  const root = option("--root") ?? REPO_ROOT
  const base = option("--base")
  const [mode, ...paths] = argv
  if (mode === "--help" || mode === "-h") {
    console.log(USAGE)
    process.exit(0)
  }
  let files
  if (mode === "--files" && paths.length > 0) files = paths
  else if (mode === "--all" && paths.length === 0 && base === null) {
    files = git(root, ["ls-files", "-z"]).split("\0").filter(Boolean)
  } else {
    console.error(USAGE)
    process.exit(2)
  }
  const offending = report(files, base, root)
  if (offending.length) {
    console.error(`${offending.length} assertion(s) on a mock of this repository's own code:`)
    offending.forEach((line) => console.error(`  ${line}`))
    console.error(HOW_TO_FIX)
    process.exit(1)
  }
}
