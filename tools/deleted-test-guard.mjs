#!/usr/bin/env node

import { dirname, resolve } from "node:path"
import { parseArgs } from "node:util"
import { fileURLToPath } from "node:url"
import { planLostTests } from "./lib/deleted-test-guard/lost-tests.mjs"

const TOOL_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const USAGE = `usage: deleted-test-guard.mjs --base <commit> [--head <commit>] [--repo <dir>] [--plan]

  Finds the test files of apps/web, apps/mobile and packages/shared that lose lines between two commits.

  --base <commit>  the base commit (for a pull request run: HEAD^1)
  --head <commit>  the head commit, default HEAD
  --repo <dir>     the checkout to check, default the repository of this tool
  --plan           print "deleted-test-guard=true|false" for GITHUB_OUTPUT and stop. It reads git only.
  --help, -h       print this usage and exit 0

exit codes: 0 success, 2 invalid input`

let options
try {
  ({ values: options } = parseArgs({
    options: { base: { type: "string" }, head: { type: "string", default: "HEAD" }, repo: { type: "string" }, plan: { type: "boolean" }, help: { type: "boolean", short: "h" } },
  }))
} catch (error) {
  console.error(`deleted-test-guard: ${error.message}\n\n${USAGE}`)
  process.exit(2)
}
if (options.help) { console.log(USAGE); process.exit(0) }
if (!options.base || options.base.startsWith("-") || !options.head || options.head.startsWith("-")) {
  console.error(`deleted-test-guard: --base and --head must name commits\n\n${USAGE}`)
  process.exit(2)
}

let lost
try {
  lost = planLostTests(options.repo === undefined ? TOOL_ROOT : resolve(options.repo), options.base, options.head)
} catch (error) {
  console.error(`deleted-test-guard: ${error.message}`)
  process.exit(2)
}
if (options.plan) {
  for (const test of lost) console.error(`lost: ${test.file} (${test.lostLines.length} line(s))`)
  console.log(`deleted-test-guard=${lost.length > 0}`)
  process.exit(0)
}
console.log(JSON.stringify(lost, null, 2))
