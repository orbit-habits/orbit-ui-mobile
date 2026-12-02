import { readFileSync } from "node:fs"

import { T, orcaEnv, stage } from "./_harness.mjs"
import { readGithub } from "../lib/github-read.mjs"

const response = (status, headers = "", body = "Service Unavailable") => ({
  stdout: `HTTP/2.0 ${status}\r\n${headers}\r\n${body}`, stderr: `gh: HTTP ${status}\n`, exit: 1,
})
const read = async (name, responses, options = {}) => {
  const sequenceFile = stage(`github-read/${name}`, "")
  const environment = { ...process.env, ...orcaEnv([{ match: "api test/read", sequenceFile, responseSequence: responses }]) }
  const errors = []
  let value, error
  const startedAt = Date.now()
  try {
    value = await readGithub("test/read", environment, {
      deadline: Date.now() + 30000, pollMs: 10, onTransientError: (text) => errors.push(text), ...options,
    })
  } catch (caught) { error = caught }
  return { value, error, errors, elapsed: Date.now() - startedAt, calls: Number(readFileSync(sequenceFile, "utf8")) }
}
/** A short ceiling that still leaves a Node child the time to start on a busy machine. */
const CEILING_MS = 5000
const success = { stdout: "HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n[]", stderr: "", exit: 0 }

export const cases = async () => {
  for (const status of [500, 502, 503, 504, 599, 429]) {
    const recovered = await read(`recover-${status}`, [response(status), success])
    T(`GitHub read: HTTP ${status} recovers`, !recovered.error && recovered.calls === 2 && recovered.errors.length === 1, recovered.error?.message)
  }
  for (const [name, failure] of [
    ["secondary", response(403, "Retry-After: 0\r\n")],
    ["secondary-text", { stderr: "gh: You have exceeded a secondary rate limit (HTTP 403)", exit: 1 }],
    ["secondary-graphql", { stderr: "GraphQL: You have exceeded a secondary rate limit", exit: 1 }],
    ["primary", response(403, "X-RateLimit-Remaining: 0\r\n")],
    ["timeout", { stderr: "net/http: request canceled (Client.Timeout exceeded while awaiting headers)", exit: 1 }],
    ["deadline", { stderr: "context deadline exceeded", exit: 1 }],
  ]) {
    const recovered = await read(name, [failure, success])
    T(`GitHub read: ${name} recovers`, !recovered.error && recovered.calls === 2 && recovered.errors.length === 1, recovered.error?.message)
  }
  for (const status of [400, 401, 403, 404, 422]) {
    const fatal = await read(`fatal-${status}`, [response(status), success])
    T(`GitHub read: HTTP ${status} remains fatal`, fatal.error && fatal.calls === 1 && fatal.errors.length === 0, fatal.error?.message)
  }
  const invalid = await read("invalid-json", [{ stdout: "not json", exit: 0 }, success])
  T("GitHub read: invalid JSON remains fatal", invalid.error?.message.includes("invalid JSON") && invalid.calls === 1 && invalid.errors.length === 0)

  const delayed = await read("retry-after", [response(503, "Retry-After: 1\r\n"), success])
  T("GitHub read: Retry-After exceeds the poll bound", !delayed.error && delayed.elapsed >= 1000 && delayed.calls === 2)
  const exhausted = await read("ceiling", [response(503, "Retry-After: 60\r\n")], { deadline: Date.now() + CEILING_MS })
  T("GitHub read: Retry-After never extends the ceiling", exhausted.error?.code === "GITHUB_READ_CEILING" && exhausted.calls === 1 && exhausted.elapsed < 30000)
  const backoff = await read("backoff", [response(503), response(503), success], { pollMs: 50 })
  T("GitHub read: missing Retry-After backs off", !backoff.error && backoff.elapsed >= 100 && backoff.calls === 3)
  const timeout = await read("hung", [{ hangTreePidFile: stage("github-read/hung-child", "") }], { deadline: Date.now() + CEILING_MS })
  T("GitHub read: a hung gh is terminated at the ceiling", timeout.error?.code === "GITHUB_READ_CEILING" && timeout.errors.length === 1 && timeout.elapsed < 30000)
}
