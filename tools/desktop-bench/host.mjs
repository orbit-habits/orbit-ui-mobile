import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { createWriteStream } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

export { delay }
const active = new Set()

export async function assertFree(port) {
  const server = createServer()
  await new Promise((resolve, reject) => {
    server.once('error', (error) => {
      const reason = error.code === 'EADDRINUSE' ? 'is occupied' : 'could not be bound'
      reject(new Error(`Loopback port ${port} ${reason}: ${error.message}; no existing process was stopped`, { cause: error }))
    })
    server.listen(port, '127.0.0.1', resolve)
  })
  await new Promise((resolve) => server.close(resolve))
}

export function start(command, argumentsList, { log, ...options } = {}) {
  const output = log ? createWriteStream(log, { flags: 'a' }) : null
  const child = spawn(command, argumentsList, { detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], ...options })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', (chunk) => { if (output) output.write(chunk); else stdout += chunk.toString() })
  child.stderr.on('data', (chunk) => { if (output) output.write(chunk); else stderr += chunk.toString() })
  const done = new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (status, signal) => {
      output?.end()
      if (status === 0) resolve(stdout)
      else reject(new Error(`${command} exited ${status ?? signal}: ${stderr.slice(-3000)}${log ? `; see ${log}` : ''}`))
    })
  })
  done.catch(() => { /* handle.done keeps this failure for the code that awaits it. This only stops an unhandled rejection before that await. */ })
  const handle = { child, done, log }
  active.add(handle)
  child.once('close', () => active.delete(handle))
  return handle
}

// A handle whose process is not this process's child joins the same cleanup as a spawned one.
export function track(handle) {
  active.add(handle)
  handle.done.then(() => active.delete(handle), () => active.delete(handle))
}

export async function stopAll() {
  const results = await Promise.allSettled([...active].map((handle) => stop(handle)))
  const failures = results.filter((result) => result.status === 'rejected')
  if (failures.length) throw new AggregateError(failures.map((result) => result.reason), 'Process cleanup failed')
}

export async function execute(command, argumentsList, options) {
  return start(command, argumentsList, options).done
}

export async function stop(handle) {
  if (!handle) return
  if (handle.nativeRequest && handle.child.exitCode === null) {
    try {
      await handle.nativeRequest('stop')
      await handle.done
      return
    } catch (error) {
      delete handle.nativeRequest
      await stop(handle)
      throw error
    }
  }
  if (process.platform === 'win32') {
    if (handle.child.exitCode === null) await execute('taskkill.exe', ['/PID', String(handle.child.pid), '/T', '/F'])
  } else {
    try { process.kill(-handle.child.pid, 'SIGKILL') } catch (error) { if (error.code !== 'ESRCH') throw error }
  }
  await handle.done.catch(() => { /* The kill above ends the process with a failure, so done rejects. This line only waits for the process to close. */ })
}

export async function waitFor(read, label, timeout = 120000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const value = await read()
    if (value) return value
    await delay(50)
  }
  throw new Error(`Timed out waiting for ${label}`)
}

export async function waitForHttp(url, handle) {
  return waitFor(async () => {
    if (handle && handle.child.exitCode !== null) throw new Error(`Server exited before readiness; see ${handle.log}`)
    try { return (await fetch(url, { signal: AbortSignal.timeout(1000) })).ok } catch { return false }
  }, url)
}
