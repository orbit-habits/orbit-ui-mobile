/**
 * Runs inside a workspace folder. It reads the Vitest projects of the workspace and prints one JSON value:
 * `project-of <test file>` prints the name of the project that runs the file, or null.
 * `related <project> <file>...` prints `{ <test file>: <files> }`: the test files of the project that `vitest related` selects, each with the given files that it reaches.
 * `related-by-project <file>...` prints `{ <project name>: <test files> }` of the same selection in all projects, from one import graph.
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
const openRelated = (files, options) => open({ ...options, related: files.map((file) => resolve(root, file)) })
const context = mode === "related" ? await openRelated(args.slice(1), { project: [args[0]] })
  : mode === "related-by-project" ? await openRelated(args)
  : await open(mode === "projects" ? { config: resolve(root, args[0]) } : {})
try {
  if (mode === "project-of") {
    const specifications = await context.globTestSpecifications([args[0]])
    output = specifications.find((specification) => specification.moduleId === resolve(root, args[0]))?.project.name ?? null
  } else if (mode === "related") {
    output = {}
    for (const specification of await context.getRelevantTestSpecifications()) {
      // Vitest has no public call for the import graph of one test. Its own selection makes this call.
      const reached = await context.specifications.getTestDependencies(specification)
      output[specification.moduleId] = args.slice(1).filter((file) => reached.has(resolve(root, file)))
    }
  } else if (mode === "related-by-project") {
    output = {}
    for (const { project, moduleId } of await context.getRelevantTestSpecifications()) (output[project.name] ??= []).push(moduleId)
  } else if (mode === "projects") {
    output = context.projects.map(({ name, config }) => ({ name, include: config.include, setupFiles: config.setupFiles, globalSetup: config.globalSetup }))
  } else throw new Error(`unknown mode ${mode}`)
} finally {
  await context.close()
}
// A large result must flush before the process ends, or a pipe cuts it.
process.stdout.write(`\n@@RESULT@@${JSON.stringify(output)}\n`, () => process.exit(0))
