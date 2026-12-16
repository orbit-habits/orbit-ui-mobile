import { afterEach, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { holdApiRelease, releaseApiHold } from '../eval-hold.mjs'

const directories = []
const holdDirectory = () => {
  const directory = mkdtempSync(join(tmpdir(), 'astra-eval-hold-'))
  directories.push(directory)
  vi.stubEnv('ORBIT_EVAL_HOLD_DIR', directory)
  return join(directory, 'eval-hold.json')
}

afterEach(() => {
  releaseApiHold()
  vi.unstubAllEnvs()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

it('writes the hold record when a run against staging starts and removes it when the run ends', () => {
  const file = holdDirectory()
  vi.stubEnv('ORBIT_EVAL_BASE_URL', 'https://orbit-api-staging-uqu2.onrender.com')
  holdApiRelease({ name: 'core-must-pass', commit: 'a'.repeat(40) })
  const record = JSON.parse(readFileSync(file, 'utf8'))
  expect(record).toMatchObject({ target: 'staging', commit: 'a'.repeat(40) })
  expect(record.run).toMatch(/^core-must-pass-/)
  expect(Date.parse(record.expiresAt)).toBeGreaterThan(Date.parse(record.startedAt))
  releaseApiHold()
  expect(existsSync(file)).toBe(false)
})

it('writes no hold record for a run against production', () => {
  const file = holdDirectory()
  vi.stubEnv('ORBIT_EVAL_BASE_URL', 'https://api.useorbit.org')
  holdApiRelease({ name: 'core-must-pass', commit: 'a'.repeat(40) })
  expect(existsSync(file)).toBe(false)
})
