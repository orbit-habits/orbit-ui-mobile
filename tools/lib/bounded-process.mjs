import { spawn } from "node:child_process"
import { basename } from "node:path"

const killTree = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return
  try {
    process.kill(-pid, "SIGKILL")
  } catch {
    try {
      process.kill(pid, "SIGKILL")
    } catch {
      // The process may have exited between the timeout and the kill.
    }
  }
}

/** The default output bound, exported so a caller can name the real number in its own message. */
export const MAX_OUTPUT_BYTES = 32 * 1024 * 1024

/**
 * The environment of the child. A `claude -p` run gets the short cache TTL, because on a subscription the CLI writes the
 * cache of a print run with the long TTL at the higher write price, and a short run never comes back to it after five minutes.
 * A value that the caller sets wins, so a long agentic run can keep the long TTL.
 */
export const childEnvironment = (file, args, env) => {
  if (basename(String(file)).replace(/\.(exe|cmd)$/i, "") !== "claude" || args?.[0] !== "-p") return env
  const base = env ?? process.env
  return base.CLAUDE_CODE_PROMPT_CACHE_TTL ? base : { ...base, CLAUDE_CODE_PROMPT_CACHE_TTL: "5m" }
}

/**
 * Run one child with a hard wall-clock bound. Each child leads a process group that the kill reaches,
 * so a timeout or cancellation cannot leave grandchildren running.
 * Always resolves, never rejects: a child that cannot start is reported through `error`.
 */
export const runBounded = (file, args, { cwd, env, timeoutMs, maxBuffer = MAX_OUTPUT_BYTES, input, encoding = "utf8", signal } = {}) =>
  new Promise((resolve) => {
    const startedAt = performance.now()
    const empty = () => (encoding === null ? Buffer.alloc(0) : "")
    let child
    try {
      signal?.throwIfAborted()
      child = spawn(file, args, {
        cwd,
        env: childEnvironment(file, args, env),
        detached: true,
        stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        windowsHide: true,
      })
    } catch (error) {
      // Since the Node 20.12 fix for CVE-2024-27980, a .cmd or .bat target throws EINVAL here
      // instead of emitting an error event, which would otherwise reject this promise.
      resolve({ status: null, signal: null, stdout: empty(), stderr: empty(), timedOut: false, overflowed: false, error })
      return
    }
    const stdoutChunks = []
    const stderrChunks = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let timedOut = false
    let overflowed = false
    const append = (chunks, byteLength, chunk) => {
      if (byteLength + chunk.length <= maxBuffer) {
        chunks.push(chunk)
        return byteLength + chunk.length
      }
      overflowed = true
      killTree(child.pid)
      return byteLength
    }
    child.stdout?.on("data", (chunk) => { stdoutBytes = append(stdoutChunks, stdoutBytes, chunk) })
    child.stderr?.on("data", (chunk) => { stderrBytes = append(stderrChunks, stderrBytes, chunk) })
    if (input !== undefined) {
      child.stdin?.on("error", () => { /* a child that exits before reading input still reports its own status */ })
      child.stdin?.end(input)
    }
    const expire = () => {
      timedOut = true
      killTree(child.pid)
    }
    // Synchronous process startup consumes the caller's wall-clock budget too.
    const remainingMs = timeoutMs - (performance.now() - startedAt)
    const timer = remainingMs <= 0 ? null : setTimeout(expire, remainingMs)
    const abort = () => {
      clearTimeout(timer)
      killTree(child.pid)
    }
    signal?.addEventListener("abort", abort, { once: true })
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", abort)
    }
    const output = (chunks) => {
      const buffer = Buffer.concat(chunks)
      return encoding === null ? buffer : buffer.toString(encoding)
    }
    child.once("error", (error) => {
      cleanup()
      resolve({ status: null, signal: null, stdout: output(stdoutChunks), stderr: output(stderrChunks), timedOut, overflowed, error })
    })
    child.once("close", (status, signal) => {
      cleanup()
      resolve({ status, signal, stdout: output(stdoutChunks), stderr: output(stderrChunks), timedOut, overflowed, error: null })
    })
    if (remainingMs <= 0) expire()
  })
