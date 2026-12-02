import { mkdirSync } from "node:fs"
import { join } from "node:path"

import { rankTickets } from "../drive.mjs"
import { MIN_STARTABLE_TICKET, applyQueueAction, emptyWorkQueue, isQueuePaused, rankWithQueue, readWorkQueue, writeWorkQueue } from "../lib/work-queue.mjs"
import { T, check, root, same } from "./_harness.mjs"

const N = "work-queue.mjs"

export const cases = () => {
  check(N, "--help exits 0 with usage", ["--help"], { status: 0, stdout: /usage: work-queue\.mjs/ })
  check(N, "missing --state-dir exits 2", ["status"], { status: 2, stderr: /--state-dir is required/ })
  check(N, "unknown flag exits 2", ["--nope"], { status: 2, stderr: /unknown option/ })

  const stateDir = join(root, "work-queue-state")
  mkdirSync(stateDir, { recursive: true })
  same(`${N}: missing queue.json reads as empty`, readWorkQueue(stateDir), emptyWorkQueue())

  check(N, "refuses now for tickets below #2220 with exit 1", ["--state-dir", stateDir, "now", "2219"], {
    status: 1,
    stderr: /below #2220/,
  })
  T(`${N}: MIN_STARTABLE_TICKET is 2220`, MIN_STARTABLE_TICKET === 2220)

  const nowRes = check(N, "now accepts ticket at #2220", ["--state-dir", stateDir, "now", "2220"], { status: 0 })
  same(`${N}: now puts #2220 first`, JSON.parse(nowRes.stdout).now, [2220])

  check(N, "now puts #2405 ahead of #2220", ["--state-dir", stateDir, "now", "2405"], { status: 0 })
  same(`${N}: queue.now holds newest first`, readWorkQueue(stateDir).now, [2405, 2220])

  check(N, "pause removes from now and adds to paused", ["--state-dir", stateDir, "pause", "2405"], { status: 0 })
  T(`${N}: isQueuePaused reports paused ticket`, isQueuePaused(readWorkQueue(stateDir), 2405) === true)
  same(`${N}: paused ticket leaves now`, readWorkQueue(stateDir).now, [2220])

  check(N, "resume clears paused state", ["--state-dir", stateDir, "resume", "2405"], { status: 0 })
  T(`${N}: resumed ticket is no longer paused`, isQueuePaused(readWorkQueue(stateDir), 2405) === false)

  check(N, "later moves ticket to end of order", ["--state-dir", stateDir, "later", "2220"], { status: 0 })
  same(`${N}: order after later`, readWorkQueue(stateDir).order, [2405, 2220])

  check(N, "move places ticket at index 0", ["--state-dir", stateDir, "move", "2220", "0"], { status: 0 })
  same(`${N}: order after move`, readWorkQueue(stateDir).order, [2220, 2405])

  const fixedNow = new Date("2026-11-30T15:00:00.000Z")
  const direct = applyQueueAction(emptyWorkQueue(), { action: "now", ticketNumber: 2300, now: fixedNow })
  writeWorkQueue(stateDir, { ...direct.queue, now: [1500, 2300], order: [2250, 2300] })
  const tickets = [
    { number: 1500, labels: ["Bug"], blockedBy: [] },
    { number: 2240, labels: ["Bug"], blockedBy: [] },
    { number: 2250, labels: ["Feature"], blockedBy: [] },
    { number: 2300, labels: ["Improvement"], blockedBy: [] },
  ]
  same(
    `${N}: rankWithQueue puts >= 2220 now first, then order, never promoting < 2220 via now`,
    rankWithQueue(tickets, readWorkQueue(stateDir), rankTickets).map((ticket) => ticket.number),
    [2300, 2250, 1500, 2240],
  )
}
