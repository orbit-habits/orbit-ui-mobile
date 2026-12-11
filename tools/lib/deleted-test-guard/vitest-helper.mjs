/**
 * Runs inside a workspace folder. It reads the Vitest projects of the workspace and prints one JSON value:
 * `project-of <test file>` prints the name of the project that runs the file, or null.
 * `related <project> <file>...` prints the test files of the project that import one of the files, as `vitest related` selects them.
 * `projects <config>` prints `{ name, include, setupFiles, globalSetup }` of each project that the config resolves.
 */

import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const [mode, ...args] = process.argv.slice(2)
const root = process.cwd()
// The driver starts its own copy of this file from a checkout with no node_modules, so Vitest comes from the workspace.
const { createVitest } = await import(pathToFileURL(createRequire(join(root, "package.json")).resolve("vitest/node")).href)
const open = (options) => createVitest("test", { root, watch: false, run: true, coverage: { enabled: false }, reporters: [], ...options }, {}, {})

let output
const context = mode === "related"
  ? await open({ project: [args[0]], related: args.slice(1).map((file) => resolve(root, file)) })
  : await open(mode === "projects" ? { config: resolve(root, args[0]) } : {})
try {
  if (mode === "project-of") {
    const specifications = await context.globTestSpecifications([args[0]])
    output = specifications.find((specification) => specification.moduleId === resolve(root, args[0]))?.project.name ?? null
  } else if (mode === "related") {
    output = (await context.getRelevantTestSpecifications()).map((specification) => specification.moduleId)
  } else if (mode === "projects") {
    output = context.projects.map(({ name, config }) => ({ name, include: config.include, setupFiles: config.setupFiles, globalSetup: config.globalSetup }))
  } else throw new Error(`unknown mode ${mode}`)
} finally {
  await context.close()
}
// A large result must flush before the process ends, or a pipe cuts it.
process.stdout.write(`\n@@RESULT@@${JSON.stringify(output)}\n`, () => process.exit(0))
