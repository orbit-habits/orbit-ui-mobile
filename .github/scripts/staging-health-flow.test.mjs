import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const run = promisify(execFile)
const origin = 'https://app-staging.useorbit.org'

test('staging holds its served commit through the release health check', { timeout: 130_000 }, async () => {
  let response
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(10_000) })
      break
    } catch (error) {
      if (attempt === 2) throw error
    }
  }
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
