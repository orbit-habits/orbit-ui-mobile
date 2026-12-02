import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { builtinModules } from "node:module"
import { dirname, join, relative, resolve } from "node:path"

import ts from "typescript"

import { TOOLS_DIR, T, same } from "./_harness.mjs"

const SKIPPED_DIRECTORIES = new Set(["node_modules", "fixtures", "__fixtures__"])

const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)

const modifiersOf = (node) => (ts.canHaveModifiers(node) ? ts.getModifiers(node) ?? [] : [])

const isExported = (node) => modifiersOf(node).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)

const bindingNames = (name) => (ts.isIdentifier(name) ? [name.text] : name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : bindingNames(element.name))))

/** The names that a module exports, read from its source. `export *` follows the re-exported file. */
export const exportsOf = (file, read = (path) => readFileSync(path, "utf8"), seen = new Set()) => {
  if (seen.has(file)) return new Set()
  seen.add(file)
  const names = new Set()
  for (const statement of parse(file, read(file)).statements) {
    if (ts.isExportAssignment(statement)) names.add("default")
    else if (ts.isExportDeclaration(statement)) {
      if (statement.exportClause === undefined) {
        if (statement.moduleSpecifier) for (const name of exportsOf(resolve(dirname(file), statement.moduleSpecifier.text), read, seen)) if (name !== "default") names.add(name)
      } else if (ts.isNamespaceExport(statement.exportClause)) names.add(statement.exportClause.name.text)
      else for (const element of statement.exportClause.elements) names.add(element.name.text)
    } else if (isExported(statement)) {
      if (ts.isVariableStatement(statement)) for (const declaration of statement.declarationList.declarations) for (const name of bindingNames(declaration.name)) names.add(name)
      else if (statement.name) names.add(modifiersOf(statement).some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword) ? "default" : statement.name.text)
    }
  }
  return names
}

const builtinSpecifier = (specifier) => specifier.startsWith("node:") || builtinModules.includes(specifier)

/**
 * Every member that a file reads from an imported module namespace (`import * as api from "./x.mjs"`) and the module does not export.
 * A namespace that the file stores under a property (`{ worker: api }`) also counts for each `env.worker.member` read of the same file, because `env` is the name of the seam object of the driver.
 * A relative module is read from source and a Node built-in is loaded. Another specifier is out of scope.
 */
export const missingMembers = (file, text, { exportsFor = (path) => exportsOf(path), builtinExports = (specifier) => new Set(Object.keys(globalThis.process.getBuiltinModule(specifier) ?? {})) } = {}) => {
  const source = parse(file, text)
  const namespaces = new Map()
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || statement.importClause?.namedBindings === undefined || !ts.isNamespaceImport(statement.importClause.namedBindings)) continue
    const specifier = statement.moduleSpecifier.text
    if (specifier.startsWith(".")) namespaces.set(statement.importClause.namedBindings.name.text, { specifier, names: exportsFor(resolve(dirname(file), specifier)) })
    else if (builtinSpecifier(specifier)) namespaces.set(statement.importClause.namedBindings.name.text, { specifier, names: builtinExports(specifier) })
  }
  const stored = new Map()
  const found = []
  const record = (node, namespace, member) => {
    if (!namespace.names.has(member)) found.push({ file, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1, specifier: namespace.specifier, member })
  }
  const memberOf = (node) => (ts.isPropertyAccessExpression(node) ? node.name.text : ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : null)
  const visit = (node) => {
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.initializer) && namespaces.has(node.initializer.text) && ts.isIdentifier(node.name)) stored.set(node.name.text, namespaces.get(node.initializer.text))
    ts.forEachChild(node, visit)
  }
  visit(source)
  const scan = (node) => {
    const member = memberOf(node)
    if (member !== null) {
      const target = node.expression
      if (ts.isIdentifier(target) && namespaces.has(target.text)) record(node, namespaces.get(target.text), member)
      else if (ts.isPropertyAccessExpression(target) && ts.isIdentifier(target.expression) && target.expression.text === "env" && stored.has(target.name.text)) record(node, stored.get(target.name.text), member)
    }
    ts.forEachChild(node, scan)
  }
  scan(source)
  return found
}

const mjsFilesUnder = (directory) => readdirSync(directory).flatMap((name) => {
  const path = join(directory, name)
  if (statSync(path).isDirectory()) return SKIPPED_DIRECTORIES.has(name) ? [] : mjsFilesUnder(path)
  return name.endsWith(".mjs") ? [path] : []
})

const EXPORTS = { "/m/lib.mjs": new Set(["present", "other"]) }
const check = (text) => missingMembers("/m/main.mjs", text, { exportsFor: (path) => EXPORTS[path] ?? new Set(), builtinExports: () => new Set(["join"]) })

export const cases = () => {
  same("namespace-members: a member that the module exports passes", check('import * as api from "./lib.mjs"\napi.present(1)\napi["other"]'), [])
  same("namespace-members: a call of a member that the module does not export fails", check('import * as api from "./lib.mjs"\n\napi.absent(1)').map(({ line, member }) => [line, member]), [[3, "absent"]])
  same("namespace-members: an element access of a missing member fails", check('import * as api from "./lib.mjs"\napi["absent"]').map(({ member }) => member), ["absent"])
  same("namespace-members: a namespace that an object stores under a key checks each read through that key", check('import * as api from "./lib.mjs"\nconst env = { worker: api }\nenv.worker.absent()\nenv.worker.present()\nmem.worker.account').map(({ member }) => member), ["absent"])
  same("namespace-members: a named import is not a namespace read", check('import { present } from "./lib.mjs"\nconst api = { absent: 1 }\napi.absent'), [])
  same("namespace-members: a Node built-in namespace is checked", check('import * as path from "node:path"\npath.join()\npath.nothing()').map(({ member }) => member), ["nothing"])
  same("namespace-members: an `export *` module exports the members of the file that it re-exports", [...exportsOf("/m/index.mjs", (path) => (path === "/m/index.mjs" ? 'export * from "./lib.mjs"\nexport { a as b }\nexport const c = 1\nexport function d() {}\nexport const { e, f: [g] } = x' : "export const present = 1\nexport default 2"))].sort(), ["b", "c", "d", "e", "g", "present"])
  const files = mjsFilesUnder(TOOLS_DIR)
  T("namespace-members: the scan reads the tool files", files.length > 20 && files.some((file) => file.endsWith("drive.mjs")))
  const missing = files.filter((file) => existsSync(file)).flatMap((file) => missingMembers(file, readFileSync(file, "utf8")))
  same("namespace-members: no tool file reads a member that its imported module namespace does not export", missing.map(({ file, line, specifier, member }) => `${relative(TOOLS_DIR, file)}:${line} reads ${member} of ${specifier}`), [])
}
