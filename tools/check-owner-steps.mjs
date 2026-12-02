#!/usr/bin/env node
/** Check one text for a step that it gives the owner outside the allowed list of the vault file. */

import { readFileSync } from "node:fs"

import { ownerStepProblems, ownerStepRefusal } from "./lib/owner-steps.mjs"

const USAGE = `usage: check-owner-steps.mjs --file <path|->

  --file <path|->  text file to check, or - for stdin (required)
  --help, -h       print this usage and exit 0

Prints nothing and exits 0 when the text gives the owner only allowed steps (or the check cannot run). Exits 1 and names each
step outside the list, so the caller writes it as the step of a robot. The list is the vault file factory/owner-steps.json.

exit codes: 0 clean, 1 a step outside the list, 2 usage error`

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(USAGE)
  process.exit(0)
}
const index = process.argv.indexOf("--file")
const file = index === -1 ? undefined : process.argv[index + 1]
if (file === undefined) {
  console.error(USAGE)
  process.exit(2)
}
let text
try {
  text = readFileSync(file === "-" ? 0 : file, "utf8")
} catch (error) {
  console.error(`check-owner-steps: text could not be read: ${error.message}`)
  process.exit(2)
}
const quotes = await ownerStepProblems(text)
if (quotes.length > 0) {
  console.error(ownerStepRefusal(quotes))
  process.exit(1)
}
