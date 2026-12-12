import { readdirSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"
import { fileURLToPath } from "node:url"

import { escapeRegex } from "../lib/escape-regex.mjs"
import { T, TOOLS_DIR, same } from "./_harness.mjs"

const SELF = basename(fileURLToPath(import.meta.url))

/**
 * The commands that no test source names. A command has a case when a test source holds a quoted string whose last path
 * segment is `<name>`: an import path, a `toolPath("<name>")` argument or a `const TOOL = "<name>"`. A mention in prose does not count.
 */
export const commandsWithoutCase = (commandFiles, testSources) =>
  commandFiles.filter((name) => {
    const quoted = new RegExp(`["'\`](?:[^"'\`]*/)?${escapeRegex(name)}["'\`]`)
    return !testSources.some((source) => quoted.test(source))
  })

export const cases = () => {
  const store = "store-demo-seed.mjs"
  same("a command that no source names is uncovered", commandsWithoutCase([store], ["import { x } from './other.mjs'"]), [store])
  same("a quoted import path covers the command", commandsWithoutCase([store], [`import { run } from "../${store}"`]), [])
  same("a toolPath argument covers the command", commandsWithoutCase([store], [`toolPath("${store}")`]), [])
  same("a constant covers the command", commandsWithoutCase([store], [`const TOOL = '${store}'`]), [])
  same("a template string covers the command", commandsWithoutCase([store], ["run(`" + store + "`)"]), [])
  same("a comment without quotes does not cover the command", commandsWithoutCase([store], [`// the case for ${store} lives elsewhere`]), [store])
  same("a longer prefix name does not cover the command", commandsWithoutCase([store], [`check("x${store}", "a")`]), [store])
  same("a longer suffix name does not cover the command", commandsWithoutCase([store], [`check("${store}.bak", "a")`]), [store])
  same("only the uncovered command is returned", commandsWithoutCase([store, "other.mjs"], [`check("other.mjs", "a")`]), [store])

  const commands = readdirSync(TOOLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs"))
    .map((entry) => entry.name)
    .sort()
  const testsDirectory = join(TOOLS_DIR, "__tests__")
  const sources = readdirSync(testsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".mjs") && entry.name !== SELF)
    .map((entry) => readFileSync(join(testsDirectory, entry.name), "utf8"))
  T("the tools directory holds commands to check", commands.length > 0, "readdirSync(TOOLS_DIR) gave no .mjs file")
  const uncovered = commandsWithoutCase(commands, sources)
  for (const name of uncovered) {
    T(`tools/${name} has a case module`, false, `tools/${name} is named in no case module of tools/__tests__ (TEST-9): add tools/__tests__/${name} that imports or runs it`)
  }
  T("every command has a case module", uncovered.length === 0, `commands with no case module: ${uncovered.join(", ")}`)
}
