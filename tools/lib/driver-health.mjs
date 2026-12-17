/**
 * The health record of the delivery driver. Every tick, good or failed, writes `health.json` in the state directory, so a
 * check outside the driver sees a blind or stuck driver. All times are ISO strings or null.
 */

import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const HEALTH_FILE = "health.json"
const DETAIL_LIMIT = 200
/** The end of the command in each message of `defaultRun` (`tools/lib/github.mjs`) and of the read of `tools/lib/github-read.mjs`. The cause follows the match. */
const COMMAND_END = /^(?:gh|GitHub read) [\s\S]*? (?:failed: |(?=timed out after \d+ms$)|(?=exceeded \d+ bytes of output$))/

/**
 * The class of an error, from the first pattern that its message matches. A class never changes its name. The `network` pattern
 * has no `could not resolve`: the GraphQL `NOT_FOUND` text of GitHub is `Could not resolve to a Repository ...`, not a network error.
 */
const ERROR_CLASSES = [
  ["rate-limit", /rate.?limit|abuse detection/i],
  ["auth", /\b401\b|bad credentials|authentication|gh auth login|not logged in/i],
  ["network", /ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|dial tcp|network is unreachable|error connecting to|check your internet connection/i],
  ["server", /\bHTTP 5\d\d\b|\b50[0-4]\b|bad gateway|service unavailable|gateway time-?out|something went wrong while executing your query/i],
  ["timeout", /timed out|timeout|deadline exceeded|read ceiling/i],
]

/**
 * The cause in an error message of a `gh` call. `defaultRun` puts the whole command before the cause, and the command can hold a
 * whole query with each pull request number. A message of another shape is its own cause.
 */
const causeOf = (error) => {
  const text = String(error?.message ?? error)
  const command = COMMAND_END.exec(text)
  return command === null ? text : text.slice(command[0].length)
}

export const errorClassOf = (error) => {
  const cause = causeOf(error)
  return ERROR_CLASSES.find(([, pattern]) => pattern.test(cause))?.[0] ?? "other"
}

/** The cause of an error message, first line, cut. */
export const detailOf = (error) => causeOf(error).split("\n", 1)[0].slice(0, DETAIL_LIMIT)

/** The record of the last tick, or null before the first one. */
export const readHealth = (stateDir) => {
  try { return JSON.parse(readFileSync(join(stateDir, HEALTH_FILE), "utf8")) } catch { return null }
}

const iso = (milliseconds) => new Date(milliseconds).toISOString()

/**
 * The record of one tick.
 * - `read`: `{ openPulls, green }` when the read of the world succeeded, else null. `green` lists each open pull request that meets
 *   the bar at the end of the tick: `{ key, approvedAt }`. A merged one is not in it.
 * - `blind`: `[{ key, detail }]`, one for each read that failed, for example key `ui` or `tickets`.
 * - `failure`: `{ errorClass, detail, rateLimitedUntil }` when the tick met an error, else null.
 * - `slow`: `[{ key, detail, samples }]`, one for each stage key that the last judge found over its budget (`lib/stage-budgets.mjs`), or null
 *   before the first judge: the record then keeps the `slow:` problems of the last one. A `slow:` problem warns and holds nothing.
 * A failed read keeps `openPulls`, `oldestGreenApprovedAt` and each `unmerged:` problem of the last good read.
 */
export const healthRecord = ({ previous, now, read, merged, blind, failure, slow = null }) => {
  const since = (key, fallback) => previous?.problems?.find((problem) => problem.key === key)?.since ?? fallback
  const problems = [
    ...blind.map(({ key, detail }) => ({ key: `blind:${key}`, since: since(`blind:${key}`, iso(now)), detail })),
    ...(read === null ? (previous?.problems ?? []).filter((problem) => problem.key.startsWith("unmerged:")) : read.green.map(({ key, approvedAt }) => ({ key: `unmerged:${key}`, since: approvedAt, detail: "approved, meets the bar, not merged" }))),
    ...(slow === null ? (previous?.problems ?? []).filter((problem) => problem.key.startsWith("slow:")) : slow.map(({ key, detail, samples }) => ({ key: `slow:${key}`, since: since(`slow:${key}`, iso(now)), detail, samples }))),
    ...(failure !== null && blind.length === 0 ? [{ key: "error:tick", since: since("error:tick", iso(now)), detail: failure.detail }] : []),
  ]
  const oldest = read === null ? previous?.oldestGreenApprovedAt ?? null : read.green.map(({ approvedAt }) => approvedAt).sort().at(0) ?? null
  return {
    writtenAt: iso(now),
    lastGoodTickAt: read === null ? previous?.lastGoodTickAt ?? null : iso(now),
    lastMergeAt: merged ? iso(now) : previous?.lastMergeAt ?? null,
    openPulls: read === null ? previous?.openPulls ?? null : read.openPulls,
    oldestGreenApprovedAt: oldest,
    lastErrorClass: failure?.errorClass ?? null,
    rateLimitedUntil: failure?.rateLimitedUntil ?? null,
    problems,
  }
}

export const writeHealth = (stateDir, record) => writeFileSync(join(stateDir, HEALTH_FILE), `${JSON.stringify(record, null, 2)}\n`)

/**
 * The time that the exhausted limits of GitHub refill, in epoch milliseconds, or null when the read fails or no limit is empty.
 * `gh api rate_limit` costs no quota. Its `resources.<name>` hold `limit`, `remaining`, `reset` (epoch seconds) and `used`.
 * The driver reads through `core` and `graphql`, so only these two count. `onError` gets the error of a read that fails.
 */
export const rateLimitResetOf = async (gh, onError = () => {}) => {
  try {
    const { resources } = JSON.parse(await gh(["api", "rate_limit"]))
    const resets = ["core", "graphql"].map((name) => resources[name]).filter((entry) => entry.remaining === 0).map((entry) => entry.reset * 1000)
    return resets.length === 0 ? null : Math.max(...resets)
  } catch (error) {
    onError(error)
    return null
  }
}

/** The points that the driver leaves in the GraphQL limit for the workers and the owner session, which spend the same points. */
export const RATE_RESERVE = 500

/** Two reads of the GraphQL limit with resets closer than this are of the same hourly window. */
const SAME_WINDOW_MS = 60 * 1000

/** The GraphQL `rateLimit` figure, `{ remaining, reset, used }`, or null. A query of only `rateLimit` spends no points. */
const liveGraphqlBudget = async (gh) => {
  try {
    const { remaining, used, resetAt } = JSON.parse(await gh(["api", "graphql", "-f", "query=query{rateLimit{remaining used resetAt}}"])).data.rateLimit
    const reset = Date.parse(resetAt)
    return [remaining, used, reset].every(Number.isFinite) ? { remaining, reset, used } : null
  } catch {
    return null
  }
}

/**
 * The GraphQL limit now: `{ remaining, reset, used }` with `reset` in epoch milliseconds, or null when the read fails or has another shape.
 * `gh api rate_limit` costs no quota, but its figure can lag the GraphQL `rateLimit` figure. So the read takes both and keeps the fresher one:
 * the later window, or in one window the higher `used`, with the REST reset, which stays fixed for the window. `onError` gets the error of a REST read that fails.
 */
export const graphqlBudgetOf = async (gh, onError = () => {}) => {
  let rest
  try {
    const { remaining, reset, used } = JSON.parse(await gh(["api", "rate_limit"])).resources.graphql
    if (![remaining, reset, used].every(Number.isFinite)) throw new Error("rate_limit has no numbers for graphql")
    rest = { remaining, reset: reset * 1000, used }
  } catch (error) {
    onError(error)
    return null
  }
  const live = await liveGraphqlBudget(gh)
  if (live === null) return rest
  if (Math.abs(live.reset - rest.reset) > SAME_WINDOW_MS) return live.reset > rest.reset ? live : rest
  return live.used > rest.used ? { ...live, reset: rest.reset } : rest
}

/**
 * The fresher of a kept GraphQL budget and a new read. In one window `used` only grows, so a read with a lower `used` than the kept one is stale
 * and the kept one stands. A read of another window, or no kept budget, gives the read. A null read gives null.
 */
export const fresherBudget = (kept, read) => (read !== null && kept && kept.reset === read.reset && kept.used > read.used ? kept : read)

/**
 * The wait before the next tick, in milliseconds. The tick spreads the points above `reserve` over the time to the reset:
 * `secondsToReset * lastTickCost / (remaining - reserve)`, never under `tickMs`. With no point above the reserve, the wait is the time to the reset.
 * It never passes the reset by more than one second, because a wait past the reset has no gain: the limit is full again.
 * Precedent: GitHub tells a client to use the points left and the reset time (https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api).
 */
export const tickWaitMs = ({ tickMs, remaining, reset, now, lastTickCost, reserve = RATE_RESERVE }) => {
  const toReset = Math.max(0, reset - now)
  const spare = remaining - reserve
  const spread = spare <= 0 ? Infinity : (toReset * lastTickCost) / spare
  return Math.max(tickMs, Math.ceil(Math.min(spread, toReset > 0 ? toReset + 1000 : 0)))
}
