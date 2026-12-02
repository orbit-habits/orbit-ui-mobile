import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const WORK_QUEUE_FILE = "queue.json"
export const MIN_STARTABLE_TICKET = 2220
export const QUEUE_ACTIONS = Object.freeze(["now", "later", "pause", "resume", "move"])

const positiveInts = (values) => {
  const seen = new Set()
  const out = []
  for (const value of Array.isArray(values) ? values : []) {
    const num = typeof value === "number" ? value : Number(value)
    if (!Number.isInteger(num) || num <= 0 || seen.has(num)) continue
    seen.add(num)
    out.push(num)
  }
  return out
}

export const emptyWorkQueue = () => ({ now: [], paused: [], order: [], updatedAt: null })

export const normalizeWorkQueue = (raw) => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return emptyWorkQueue()
  return {
    now: positiveInts(raw.now).filter((num) => num >= MIN_STARTABLE_TICKET),
    paused: positiveInts(raw.paused),
    order: positiveInts(raw.order),
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : null,
  }
}

export const readWorkQueue = (stateDir) => {
  if (typeof stateDir !== "string" || stateDir === "") return emptyWorkQueue()
  try {
    return normalizeWorkQueue(JSON.parse(readFileSync(join(stateDir, WORK_QUEUE_FILE), "utf8")))
  } catch {
    return emptyWorkQueue()
  }
}

export const writeWorkQueue = (stateDir, queue) => {
  mkdirSync(stateDir, { recursive: true })
  const normalized = normalizeWorkQueue(queue)
  const target = join(stateDir, WORK_QUEUE_FILE)
  const temp = `${target}.tmp.${process.pid}`
  writeFileSync(temp, `${JSON.stringify(normalized, null, 2)}\n`)
  renameSync(temp, target)
  return normalized
}

export const isQueuePaused = (queue, ticketNumber) => Boolean(queue?.paused?.includes(ticketNumber))

export const applyQueueAction = (current, { action, ticketNumber, position = null, now = new Date() }) => {
  if (!QUEUE_ACTIONS.includes(action)) return { error: `unknown queue action: ${action}`, code: 2 }
  if (!Number.isInteger(ticketNumber) || ticketNumber <= 0) return { error: "ticket must be a positive whole number", code: 2 }
  if (action === "now" && ticketNumber < MIN_STARTABLE_TICKET) {
    return { error: `ticket #${ticketNumber} is below #${MIN_STARTABLE_TICKET} and cannot be started`, code: 1 }
  }
  if (action === "move" && (!Number.isInteger(position) || position < 0)) {
    return { error: "move needs a non-negative whole-number position", code: 2 }
  }
  const base = normalizeWorkQueue(current)
  const without = (list) => list.filter((entry) => entry !== ticketNumber)
  const stamp = (now instanceof Date ? now : new Date(now)).toISOString()
  switch (action) {
    case "now":
      return {
        queue: {
          now: [ticketNumber, ...without(base.now)],
          paused: without(base.paused),
          order: [ticketNumber, ...without(base.order)],
          updatedAt: stamp,
        },
      }
    case "later":
      return {
        queue: {
          now: without(base.now),
          paused: without(base.paused),
          order: [...without(base.order), ticketNumber],
          updatedAt: stamp,
        },
      }
    case "pause":
      return {
        queue: {
          now: without(base.now),
          paused: [...without(base.paused), ticketNumber],
          order: base.order,
          updatedAt: stamp,
        },
      }
    case "resume":
      return {
        queue: {
          now: base.now,
          paused: without(base.paused),
          order: base.order,
          updatedAt: stamp,
        },
      }
    case "move": {
      const nextOrder = without(base.order)
      const index = Math.min(nextOrder.length, position)
      nextOrder.splice(index, 0, ticketNumber)
      return {
        queue: {
          now: base.now,
          paused: base.paused,
          order: nextOrder,
          updatedAt: stamp,
        },
      }
    }
    default:
      return { error: `unknown queue action: ${action}`, code: 2 }
  }
}

/**
 * Places `queue.now` tickets (`>= MIN_STARTABLE_TICKET`) first and `queue.order` tickets next, then keeps `baseRank`
 * for every remaining ticket. An empty queue returns `baseRank(tickets)` unchanged.
 */
export const rankWithQueue = (tickets, queue, baseRank) => {
  const ranked = baseRank(tickets)
  if (!queue || (queue.now.length === 0 && queue.order.length === 0)) return ranked
  const byNumber = new Map(ranked.map((ticket) => [ticket.number, ticket]))
  const placed = new Set()
  const out = []
  for (const num of queue.now) {
    if (num < MIN_STARTABLE_TICKET || placed.has(num)) continue
    const ticket = byNumber.get(num)
    if (!ticket) continue
    placed.add(num)
    out.push(ticket)
  }
  for (const num of queue.order) {
    if (placed.has(num)) continue
    const ticket = byNumber.get(num)
    if (!ticket) continue
    placed.add(num)
    out.push(ticket)
  }
  for (const ticket of ranked) {
    if (!placed.has(ticket.number)) out.push(ticket)
  }
  return out
}
