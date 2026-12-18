#!/usr/bin/env node
/** Create one fully configured GitHub ticket through the repository adapter. */

import { readFileSync } from "node:fs"

import { checkTicket, createTicket, readBoardFor } from "./lib/github.mjs"
import { ownerStepProblems, ownerStepRefusal } from "./lib/owner-steps.mjs"

const USAGE = `usage: create-ticket.mjs --title <text> --body-file <path|-> --label <name> [options]

  --title <text>                 issue title (required)
  --body-file <path|->           issue body file, or - for stdin (required)
  --label <name>                 existing label; repeat for every label (required)
  --milestone <title>            existing milestone title; never creates one
  --status <name>                configured board Status (default: Todo)
  --blocked-by <ORB-N|#N|N>      existing blocker; repeat for every relation
  --help, -h                     print this usage and exit 0

A ticket that adds repeated or high-volume work (a poll, a tick, a loop, a render path, a query for each item) needs a Cost: line and a measured Measure: line in ## Best approach.
Runs checkTicket and the owner-step check first and refuses a ticket that either one refuses, before any write.
The owner-step check refuses a ticket that gives the owner a step outside the allowed list of the vault file; write it as a robot step. Validates every label,
milestone, and blocker before creating the issue. Then adds it to the configured project, sets Status, and writes all blockedBy relations. Prints one JSON object with
number, url, title, milestone, status and failed (the later writes that failed). A write that fails after the create keeps the number in the output and exits 1.

exit codes: 0 created, 1 the ticket check, a validation or a GitHub operation failed (or the issue exists and a later write failed), 2 usage error`

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(USAGE)
  process.exit(0)
}

const fail = (code, message) => {
  console.error(message)
  process.exit(code)
}

const valueFlags = new Set(["--title", "--body-file", "--label", "--milestone", "--status", "--blocked-by"])
const values = new Map()
for (let index = 2; index < process.argv.length; index++) {
  const flag = process.argv[index]
  if (!valueFlags.has(flag)) fail(2, `${USAGE}\n\nunknown option: ${flag}`)
  const value = process.argv[index + 1]
  if (value === undefined || (value.startsWith("--") && value !== "-")) fail(2, `${USAGE}\n\n${flag} requires a value`)
  values.set(flag, [...(values.get(flag) ?? []), value])
  index++
}

for (const flag of ["--title", "--body-file", "--milestone", "--status"]) {
  if ((values.get(flag)?.length ?? 0) > 1) fail(2, `${USAGE}\n\n${flag} may be passed only once`)
}

const title = values.get("--title")?.[0]
const bodyFile = values.get("--body-file")?.[0]
const labels = values.get("--label") ?? []
const milestone = values.get("--milestone")?.[0] ?? null
const status = values.get("--status")?.[0] ?? "Todo"
const blockedBy = values.get("--blocked-by") ?? []
if (!title || !bodyFile || labels.length === 0) fail(2, USAGE)

let body
try {
  body = bodyFile === "-" ? readFileSync(0, "utf8") : readFileSync(bodyFile, "utf8")
} catch (error) {
  fail(2, `create-ticket: body could not be read: ${error.message}`)
}

try {
  const candidate = { title, body, labels, comments: [] }
  const problems = checkTicket(candidate, await readBoardFor(candidate))
  if (problems.length > 0) fail(1, `create-ticket: the ticket check refuses the ticket:\n- ${problems.join("\n- ")}`)
  const outside = await ownerStepProblems(`${title}\n${body}`)
  if (outside.length > 0) fail(1, `create-ticket: ${ownerStepRefusal(outside)}`)
  const created = await createTicket({ title, body, labels, milestone, status, blockedBy })
  console.log(JSON.stringify(created, null, 2))
  // The issue exists, so its number stays on stdout. A failed board write exits 1: repeat it with ensureOnBoard, never create the ticket again.
  if (created.failed.length > 0) fail(1, `create-ticket: issue #${created.number} exists, but a later write failed (${created.failed.map((entry) => entry.write).join(", ")}). Never create it again.`)
} catch (error) {
  fail(1, `create-ticket: ${error.message}`)
}
