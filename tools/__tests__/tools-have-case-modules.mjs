import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

import { escapeRegex } from "../lib/escape-regex.mjs"
import { T, TOOLS_DIR, root, run, same } from "./_harness.mjs"

const SELF = basename(fileURLToPath(import.meta.url))

export const isCaseModule = (file) => file.endsWith(".mjs") && !file.startsWith("_") && !file.endsWith(".test.mjs")

export const COMMAND_CASE_MODULES = Object.freeze({
  "app-store-listing.mjs": "store-listing.mjs",
  "check-owner-steps.mjs": "owner-steps.mjs",
  "google-play-listing.mjs": "store-listing.mjs",
  "test-tools.mjs": "close-bar-mutants.mjs",
})

const caseModuleSources = (testsDirectory) =>
  Object.fromEntries(
    readdirSync(testsDirectory, { withFileTypes: true })
      .filter((entry) => entry.isFile() && isCaseModule(entry.name) && entry.name !== SELF)
      .map((entry) => [entry.name, readFileSync(join(testsDirectory, entry.name), "utf8")]),
  )

/**
 * The commands that have no case module of their own (or mapped case module) naming them. A command is covered when its case
 * module holds a quoted string whose last path segment is `<name>`: an import path, a `toolPath("<name>")` argument or a
 * `const TOOL = "<name>"`. A mention in prose does not count.
 */
export const commandsWithoutCase = (commandFiles, testSources, commandModules = COMMAND_CASE_MODULES) =>
  commandFiles.filter((name) => {
    const moduleName = Object.hasOwn(commandModules, name) ? commandModules[name] : name
    if (!isCaseModule(moduleName) || !Object.hasOwn(testSources, moduleName)) return true
    const quoted = new RegExp(`["'\`](?:[^"'\`]*/)?${escapeRegex(name)}["'\`]`)
    return !quoted.test(testSources[moduleName])
  })

export const cases = () => {
  const store = "store-demo-seed.mjs"
  same("a command that no source names is uncovered", commandsWithoutCase([store], { [store]: "import { x } from './other.mjs'" }), [store])
  same("a quoted import path covers the command", commandsWithoutCase([store], { [store]: `import { run } from "../${store}"` }), [])
  same("a toolPath argument covers the command", commandsWithoutCase([store], { [store]: `toolPath("${store}")` }), [])
  same("a constant covers the command", commandsWithoutCase([store], { [store]: `const TOOL = '${store}'` }), [])
  same("a template string covers the command", commandsWithoutCase([store], { [store]: "run(`" + store + "`)" }), [])
  same("a comment without quotes does not cover the command", commandsWithoutCase([store], { [store]: `// the case for ${store} lives elsewhere` }), [store])
  same("a longer prefix name does not cover the command", commandsWithoutCase([store], { [store]: `check("x${store}", "a")` }), [store])
  same("a longer suffix name does not cover the command", commandsWithoutCase([store], { [store]: `check("${store}.bak", "a")` }), [store])
  same("only the uncovered command is returned", commandsWithoutCase([store, "other.mjs"], { "other.mjs": 'check("other.mjs", "a")' }), [store])

  const capture = "store-capture-api.mjs"
  same(
    "#3191 copy: store-capture-api.mjs with no own module is uncovered when another module quotes its path",
    commandsWithoutCase([capture], { "locks.mjs": 'const LOCKED = ["tools/store-capture-api.mjs"]' }),
    [capture],
  )
  same(
    "an own module that never names the command leaves it uncovered",
    commandsWithoutCase([capture], { [capture]: 'import { T } from "./_harness.mjs"\nexport const cases = () => T("ok", true)' }),
    [capture],
  )
  same(
    "an _-prefixed file that names the command does not cover it",
    commandsWithoutCase([capture], { "_drive-tick.mjs": `const TOOL = "tools/${capture}"`, [`_${capture}`]: `toolPath("${capture}")` }),
    [capture],
  )
  same(
    "a .test.mjs file that names the command does not cover it",
    commandsWithoutCase([capture], { "store-capture-api.test.mjs": `import "../${capture}"` }),
    [capture],
  )
  same(
    "a map entry pointing to an _-prefixed or .test.mjs file does not cover the command",
    [
      commandsWithoutCase([capture], { "_helper.mjs": `toolPath("${capture}")` }, { [capture]: "_helper.mjs" }),
      commandsWithoutCase([capture], { "capture.test.mjs": `toolPath("${capture}")` }, { [capture]: "capture.test.mjs" }),
    ],
    [[capture], [capture]],
  )
  same(
    "an own module that names the command covers it",
    commandsWithoutCase([capture], { [capture]: `import "../${capture}"` }),
    [],
  )
  const mapped = "app-store-listing.mjs"
  same(
    "a mapped command whose mapped module names it is covered",
    commandsWithoutCase([mapped], { "store-listing.mjs": `import "../${mapped}"` }),
    [],
  )
  same(
    "a mapped command whose mapped module does not name it is uncovered even when another module names it",
    commandsWithoutCase([mapped], { "store-listing.mjs": 'import "../google-play-listing.mjs"', "other.mjs": `import "../${mapped}"` }),
    [mapped],
  )

  const stagedTools = join(root, "runner-filter", "tools")
  const stagedTests = join(stagedTools, "__tests__")
  mkdirSync(stagedTests, { recursive: true })
  cpSync(join(TOOLS_DIR, "test-tools.mjs"), join(stagedTools, "test-tools.mjs"))
  const stubHarness = "let count = 0\nexport const configure = () => {}\nexport const T = () => { count++ }\nexport const failureCount = () => 0\nexport const assertionCount = () => count\n"
  const passingCase = 'import { T } from "./_harness.mjs"\nexport const cases = () => T("ok", true)\n'
  for (const [file, body] of [
    ["_harness.mjs", stubHarness],
    ["store-capture-api.mjs", passingCase],
    ["owner-steps.mjs", passingCase],
    ["_drive-tick.mjs", 'throw new Error("_ helper is not a case module")\n'],
    ["ci-minutes.test.mjs", 'throw new Error(".test.mjs is not a case module")\n'],
    ["_helper.test.mjs", 'throw new Error("_ and .test.mjs is not a case module")\n'],
    ["README.md", "not a case module\n"],
  ]) {
    writeFileSync(join(stagedTests, file), body)
  }
  const runnerResult = run("test-tools.mjs", [], { path: join(stagedTools, "test-tools.mjs"), cwd: stagedTools })
  const runnerSelected = [...runnerResult.stdout.matchAll(/^ok\s+(\S+)$/gm)].map((match) => `${match[1]}.mjs`).sort()
  const scanSelected = Object.keys(caseModuleSources(stagedTests)).sort()
  const expectedModules = ["owner-steps.mjs", "store-capture-api.mjs"]
  same(
    "tools/test-tools.mjs and the case-module scan agree on a sample of file names",
    [runnerResult.status, runnerSelected, scanSelected],
    [0, expectedModules, expectedModules],
  )

  const commands = readdirSync(TOOLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs"))
    .map((entry) => entry.name)
    .sort()
  const sources = caseModuleSources(join(TOOLS_DIR, "__tests__"))
  T("the tools directory holds commands to check", commands.length > 0, "readdirSync(TOOLS_DIR) gave no .mjs file")
  same(
    "every COMMAND_CASE_MODULES key is a top-level command without an own module of the same name",
    Object.keys(COMMAND_CASE_MODULES).filter((name) => !commands.includes(name) || Object.hasOwn(sources, name)),
    [],
  )
  const uncovered = commandsWithoutCase(commands, sources)
  for (const name of uncovered) {
    const target = Object.hasOwn(COMMAND_CASE_MODULES, name) ? COMMAND_CASE_MODULES[name] : name
    T(
      `tools/${name} has a case module`,
      false,
      `tools/${name} has no case module of its own in tools/__tests__ that names it (TEST-9): add tools/__tests__/${target} that imports or runs it`,
    )
  }
  T("every command has a case module", uncovered.length === 0, `commands with no case module: ${uncovered.join(", ")}`)
}
