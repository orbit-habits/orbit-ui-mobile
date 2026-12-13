#!/usr/bin/env node
// usage: SOURCE_SHA=<commit> node verify-web-health.mjs <web origin> <deadline seconds>

const [origin, deadlineSeconds] = process.argv.slice(2)
const expected = process.env.SOURCE_SHA

if (!origin || !(Number(deadlineSeconds) > 0) || !expected) {
  console.error("Web health needs a web origin, a deadline in seconds and SOURCE_SHA")
  process.exit(2)
}

// WHY: the old instance can answer after the deploy is live, until Render stops it 60 s after the switch: https://render.com/docs/deploys
const HOLD_MS = 60_000
const INTERVAL_MS = 5000
const REQUEST_TIMEOUT_MS = 5000

const url = `${origin}/api/health`
const started = performance.now()
const deadline = started + Number(deadlineSeconds) * 1000

async function read(timeout) {
  let answer
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout), redirect: "manual" })
    answer = `HTTP ${response.status}`
    const body = await response.text()
    answer = `${answer} ${body}`
    const health = response.ok ? JSON.parse(body) : null
    return { answer, onTarget: health?.status === "ok" && health.commit === expected }
  } catch (error) {
    return { answer: answer ?? `${error.name}: ${error.cause?.message ?? error.message}`, onTarget: false }
  }
}

// WHY: an answer can hold a line break, and a line that starts with :: is a workflow command.
const printable = (text) => text.slice(0, 500).replace(/\p{Cc}/gu,
  (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`)

let lastAnswer = "<no response>"
let heldSince = null
let held = false
let reads = 0

while (!held && deadline - performance.now() >= 1) {
  reads += 1
  const { answer, onTarget } = await read(Math.floor(Math.min(REQUEST_TIMEOUT_MS, deadline - performance.now())))
  const now = performance.now()
  lastAnswer = answer
  heldSince = onTarget ? (heldSince ?? now) : null
  held = onTarget && now - heldSince >= HOLD_MS && now < deadline
  const remaining = deadline - performance.now()
  if (!held && remaining > 0) await new Promise((resolve) => setTimeout(resolve, Math.min(INTERVAL_MS, remaining)))
}

const seconds = (since) => ((performance.now() - since) / 1000).toFixed(3)

if (held) {
  console.log(`Web health held: url=${url} commit=${expected} reads=${reads} elapsed=${seconds(started)}s held=${seconds(heldSince)}s`)
} else {
  console.error(`Health at ${url} did not hold status ok and commit ${expected} for ${HOLD_MS / 1000} s within ${deadlineSeconds} s. Last answer: ${printable(lastAnswer)}`)
  process.exitCode = 1
}
