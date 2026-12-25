const { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } = require("node:fs")
const { join, resolve } = require("node:path")

const FLAG_THAT_KEEPS_THE_FILES = /^--(quiet|no-warn-ignored|max-warnings=\d+|format=[\w-]+)?$/
const NOT_SOURCE = new Set(["node_modules", "__tests__", "e2e", "coverage", "dist", "build", "android", "ios"])
const HOUR = 3_600_000

/** The TypeScript files of a run such as `eslint a.ts b.tsx`, or null when the run holds a folder, a pattern, another flag or a file that the small program cannot hold. */
function namedFiles(args) {
  const names = args.filter((name) => !FLAG_THAT_KEEPS_THE_FILES.test(name))
  if (names.length === 0 || !names.every((name) => /\.([jt]sx?|[cm]js)$/.test(name) && !name.startsWith("-") && existsSync(name))) return null
  const typed = names.filter((name) => /\.tsx?$/.test(name)).map((name) => resolve(name))
  return typed.length > 0 ? typed : null
}

/** The source files of the app that add a global with `declare global`. Tests are out: their fixtures import the complete app. */
function globalFiles(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) return entry.name.startsWith(".") || NOT_SOURCE.has(entry.name) ? [] : globalFiles(path)
    return /\.tsx?$/.test(entry.name) && /^\s*declare global/m.test(readFileSync(path, "utf8")) ? [path] : []
  })
}

function smallProject(folder, files, declarations) {
  const cache = join(folder, "node_modules/.cache/lint")
  mkdirSync(cache, { recursive: true })
  // A stopped run does not delete its file.
  for (const name of readdirSync(cache)) if (Date.now() - statSync(join(cache, name)).mtimeMs > HOUR) rmSync(join(cache, name), { force: true })
  const project = join(cache, `tsconfig.${process.pid}.json`)
  writeFileSync(project, JSON.stringify({ extends: join(folder, "tsconfig.json"), files: [...files, ...globalFiles(folder)], include: declarations.map((pattern) => join(folder, pattern)) }))
  process.on("exit", () => rmSync(project, { force: true }))
  return project
}

/**
 * The parser options that give the rules their types. The project service reads every file of the app, also for one named file.
 * A run on a developer machine that names its files reads those files, what they import and the globals of the app.
 * CI keeps the project service, because only the complete app shows each error.
 * https://typescript-eslint.io/troubleshooting/typed-linting/performance
 */
function typeSource(folder, declarations, { argv: [, program = "", ...args] = process.argv, ci = process.env.CI } = {}) {
  const complete = { projectService: true, tsconfigRootDir: folder }
  const files = !ci && /[\\/]eslint(?:\.js)?$/.test(program) ? namedFiles(args) : null
  if (files === null) return complete
  try {
    return { project: smallProject(folder, files, declarations), tsconfigRootDir: folder }
  } catch {
    return complete
  }
}

module.exports = { typeSource }
