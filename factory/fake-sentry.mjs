#!/usr/bin/env node
/**
 * The Sentry of a local app. The web app and the phones send their real envelopes here, so a flow can read what leaves
 * the device, and no local run reaches the Sentry project of production.
 *
 *   POST /api/<project>/envelope/   keeps one envelope (https://develop.sentry.dev/sdk/data-model/envelopes/)
 *   GET  /transactions?since=<ms>   the transactions that arrived after that time, as JSON
 *   GET  /events?since=<ms>         the error and message events that arrived after that time, as JSON
 */
import { createServer } from "node:http"
import { fileURLToPath } from "node:url"
import { gunzipSync } from "node:zlib"

const KEPT = 2000

/** The items of one type in one envelope: a header line, then a header line and a payload for each item. */
export function itemsOf(envelope, wanted) {
  const found = []
  let at = envelope.indexOf(0x0a) + 1
  while (at > 0 && at < envelope.length) {
    const headerEnd = envelope.indexOf(0x0a, at)
    if (headerEnd === -1) break
    const line = envelope.toString("utf8", at, headerEnd)
    if (line.trim() === "") {
      at = headerEnd + 1
      continue
    }
    const { type, length } = JSON.parse(line)
    const newline = envelope.indexOf(0x0a, headerEnd + 1)
    const end = length === undefined ? (newline === -1 ? envelope.length : newline) : headerEnd + 1 + length
    if (type === wanted) found.push(JSON.parse(envelope.toString("utf8", headerEnd + 1, end)))
    at = end + 1
  }
  return found
}

export const transactionsOf = (envelope) => itemsOf(envelope, "transaction")
export const eventsOf = (envelope) => itemsOf(envelope, "event")

export function serve(port) {
  const kept = []
  const events = []
  const firstSession = []
  return createServer((request, response) => {
    const { pathname, searchParams } = new URL(request.url, "http://localhost")
    const json = (status, value) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value))
    if (request.method === "GET" && pathname === "/transactions") {
      const since = Number(searchParams.get("since") ?? 0)
      return json(200, kept.filter(({ at }) => at >= since).map(({ transaction }) => transaction))
    }
    if (request.method === "GET" && pathname === "/events") {
      const since = Number(searchParams.get("since") ?? 0)
      return json(200, events.filter(({ at }) => at >= since).map(({ event }) => event))
    }
    if (request.method === "GET" && pathname === "/first-session") {
      const since = Number(searchParams.get("since") ?? 0)
      return json(200, firstSession.filter(({ at }) => at >= since).map(({ properties }) => properties))
    }
    if (request.method === "POST" && pathname === "/i/v0/e/") {
      const chunks = []
      request.on("data", chunk => chunks.push(chunk))
      request.on("end", () => {
        try {
          const { event, properties } = JSON.parse(Buffer.concat(chunks).toString())
          if (event !== "first_session_v2" || properties.token !== "local") return json(400, {})
          firstSession.push({ at: Date.now(), properties })
          firstSession.splice(0, Math.max(0, firstSession.length - KEPT))
          json(200, {})
        } catch { json(400, {}) }
      })
      return
    }
    if (request.method !== "POST" || !/^\/api\/\d+\/envelope\/$/.test(pathname)) return json(404, {})
    const chunks = []
    request.on("data", (chunk) => chunks.push(chunk))
    request.on("end", () => {
      try {
        const body = Buffer.concat(chunks)
        const envelope = request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body
        for (const transaction of transactionsOf(envelope)) kept.push({ at: Date.now(), transaction })
        kept.splice(0, Math.max(0, kept.length - KEPT))
        for (const event of eventsOf(envelope)) events.push({ at: Date.now(), event })
        events.splice(0, Math.max(0, events.length - KEPT))
        json(200, {})
      } catch (error) {
        json(400, { detail: error.message })
      }
    })
  }).listen(port)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) serve(Number(process.argv[2]))
