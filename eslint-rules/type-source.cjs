const { existsSync, mkdirSync, rmSync, writeFileSync } = require("node:fs")
const { join, resolve } = require("node:path")

/** The TypeScript files of a run such as `eslint a.ts b.tsx`, or null when the run names a folder, a pattern, a fix or anything that is not a file. */
function namedFiles(args) {
  if (args.includes("--fix")) return null
  const names = args.filter((name) => !name.startsWith("-"))
  if (names.length === 0 || !names.every((name) => /\.[cm]?[jt]sx?$/.test(name) && existsSync(name))) return null
  const typed = names.filter((name) => /\.tsx?$/.test(name)).map((name) => resolve(name))
  return typed.length > 0 ? typed : null
}

/**
 * The parser options that give the rules their types. The project service reads every file of the app, also for one named file.
 * A run of the ESLint program that names its files reads those files, what they import and the global `declarations` of the app.
 * https://typescript-eslint.io/troubleshooting/typed-linting/performance
 */
function typeSource(folder, declarations, [, program = "", ...args] = process.argv) {
  const files = /[\\/]eslint(?:\.js)?$/.test(program) ? namedFiles(args) : null
  if (files === null) return { projectService: true, tsconfigRootDir: folder }
  const cache = join(folder, "node_modules/.cache/lint")
  const project = join(cache, `tsconfig.${process.pid}.json`)
  mkdirSync(cache, { recursive: true })
  writeFileSync(project, JSON.stringify({ extends: join(folder, "tsconfig.json"), files, include: declarations.map((pattern) => join(folder, pattern)) }))
  process.on("exit", () => rmSync(project, { force: true }))
  return { project, tsconfigRootDir: folder }
}

module.exports = { typeSource }
