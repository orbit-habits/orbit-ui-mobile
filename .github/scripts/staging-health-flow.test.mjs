import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const origin = 'https://app-staging.useorbit.org'

async function readInitialHealth() {
  const deadline = performance.now() + 60_000
  let lastError
  while (performance.now() < deadline) {
    try {
      return await fetch(`${origin}/api/health`, {
        signal: AbortSignal.timeout(Math.max(1, Math.min(10_000, Math.floor(deadline - performance.now())))),
      })
    } catch (error) {
      lastError = error
      const remaining = deadline - performance.now()
      if (remaining > 0) await new Promise(resolve => setTimeout(resolve, Math.min(1000, remaining)))
    }
  }
  throw lastError
}

test('staging holds its served commit through the release health check', { timeout: 160_000 }, async () => {
  const response = await readInitialHealth()
  assert.equal(response.status, 200)
  const health = await response.json()
  assert.equal(health.status, 'ok')
  assert.match(health.commit, /^[a-f0-9]{40}$/)
  const checker = fileURLToPath(new URL('./verify-web-health.mjs', import.meta.url))
  const { stdout } = await run(process.execPath, [checker, origin, '80'], {
    env: { ...process.env, SOURCE_SHA: health.commit },
    timeout: 90_000,
  })
  assert.match(stdout, /Web health held:/)
})
