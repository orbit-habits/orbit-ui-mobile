#!/usr/bin/env node

import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

import { MIN_STARTABLE_TICKET, QUEUE_ACTIONS, applyQueueAction, readWorkQueue, writeWorkQueue } from "./lib/work-queue.mjs"

const USAGE = `usage: work-queue.mjs --state-dir <dir> <status|now|later|pause|resume|move> [<ticket>] [<position>]

  Reads or updates queue.json in the Orbit driver state directory so the owner's
  Trabalho screen can prioritize, reorder, pause or resume scheduled work.
  Tickets below #${MIN_STARTABLE_TICKET} can never be started with "now".

  commands:
    status                   print the current queue JSON
    now <ticket>             put <ticket> (>= ${MIN_STARTABLE_TICKET}) first in line
    later <ticket>           move <ticket> to the back of the queue
    pause <ticket>           pause <ticket> in the driver admission loop
    resume <ticket>          resume a paused <ticket>
    move <ticket> <position> place <ticket> at 0-based <position> in queue.order

  --state-dir <dir>          path to the driver state directory
  --help, -h                 print this usage and exit 0

exit codes: 0 ok, 1 refused by owner rule (< #${MIN_STARTABLE_TICKET}), 2 usage error`

export const parseArgs = (argv) => {
  if (argv.includes("--help") || argv.includes("-h")) return { help: true }
  let stateDir = null
  const positional = []
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    if (arg === "--state-dir") {
      const next = argv[index + 1]
      if (!next || next.startsWith("-")) return { error: "--state-dir requires a directory path" }
      stateDir = resolve(next)
      index += 1
    } else if (arg.startsWith("-")) {
      return { error: `unknown option: ${arg}` }
    } else {
      positional.push(arg)
    }
  }
  if (!stateDir) return { error: "--state-dir is required" }
  const [action, rawTicket, rawPos, ...rest] = positional
  if (!action) return { error: "give an action: status, now, later, pause, resume or move" }
  if (action === "status") {
    return rawTicket === undefined ? { stateDir, action } : { error: "status takes no arguments" }
  }
  if (!QUEUE_ACTIONS.includes(action)) return { error: `unknown action: ${action}` }
  if (!/^\d+$/.test(rawTicket ?? "")) return { error: `${action} requires a positive ticket number` }
  const ticketNumber = Number(rawTicket)
  if (ticketNumber <= 0) return { error: "ticket number must be above 0" }
  if (action === "move") {
    if (rest.length > 0 || !/^\d+$/.test(rawPos ?? "")) return { error: "move requires a ticket number and a 0-based position" }
    return { stateDir, action, ticketNumber, position: Number(rawPos) }
  }
  if (rawPos !== undefined || rest.length > 0) return { error: `${action} takes one ticket number only` }
  return { stateDir, action, ticketNumber, position: null }
}

export const runCli = (argv, { out = console.log, err = console.error, now = () => new Date() } = {}) => {
  const parsed = parseArgs(argv)
  if (parsed.help) {
    out(USAGE)
    return 0
  }
  if (parsed.error) {
    err(`work-queue: ${parsed.error}\n\n${USAGE}`)
    return 2
  }
  const current = readWorkQueue(parsed.stateDir)
  if (parsed.action === "status") {
    out(JSON.stringify(current))
    return 0
  }
  const applied = applyQueueAction(current, {
    action: parsed.action,
    ticketNumber: parsed.ticketNumber,
    position: parsed.position,
    now: now(),
  })
  if (applied.error) {
    err(`work-queue: ${applied.error}`)
    return applied.code ?? 1
  }
  const written = writeWorkQueue(parsed.stateDir, applied.queue)
  out(JSON.stringify(written))
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2))
}
