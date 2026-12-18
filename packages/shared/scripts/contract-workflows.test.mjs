import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import yaml from 'js-yaml'
import { afterEach, expect, it } from 'vitest'
import { generatedDirectory } from './contract-source.mjs'
import sharedConfig from '../vitest.config.ts'
import { repositoryRoot as repository } from '../src/test-support/repository-root.ts'

const directory = `packages/shared/${generatedDirectory}`
const roots = []
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const steps = yaml.load(readFileSync(resolve(repository, '.github/workflows/contract-rebaseline.yml'), 'utf8')).jobs.rebaseline.steps
const keepPin = steps.find((step) => step.name === 'Keep the pin when the output and the selection did not move')
const pin = `${'a'.repeat(40)}\n`

function checkout() {
  const root = mkdtempSync(resolve(tmpdir(), 'orbit-rebaseline-'))
  roots.push(root)
  mkdirSync(resolve(root, directory), { recursive: true })
  writeFileSync(resolve(root, directory, 'api.spec.commit'), pin)
  writeFileSync(resolve(root, directory, 'api.spec.selection.json'), '{"id":"orbit-http-v1"}\n')
  writeFileSync(resolve(root, directory, 'api.generated.ts'), 'snapshot\n')
  git(root, 'init', '--quiet')
  git(root, 'add', '.')
  git(root, '-c', 'user.name=Contract tests', '-c', 'user.email=contract@example.invalid', 'commit', '--quiet', '-m', 'Contract')
  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

it('keeps generated contract artifacts eligible for workspace coverage', () => {
  expect(sharedConfig.test.coverage).not.toHaveProperty('exclude')
  expect(sharedConfig.test.coverage).not.toHaveProperty('include')
})

it.each([
  ['api.spec.commit', false],
  ['api.spec.selection.json', true],
  ['api.generated.ts', true],
])('a move of %s publishes the new pin: %s', (changed, published) => {
  const root = checkout()
  writeFileSync(resolve(root, directory, 'api.spec.commit'), `${'b'.repeat(40)}\n`)
  if (changed !== 'api.spec.commit') writeFileSync(resolve(root, directory, changed), 'moved\n')
  const result = spawnSync('bash', ['-c', keepPin.run], { cwd: root, encoding: 'utf8' })
  expect(result.status, result.stderr).toBe(0)
  expect(readFileSync(resolve(root, directory, 'api.spec.commit'), 'utf8') !== pin).toBe(published)
})

it('mints the write token only after the install and the generator ran', () => {
  const token = steps.findIndex((step) => step.id === 'app-token')
  expect(token).toBeGreaterThan(steps.findIndex((step) => step.run?.startsWith('npm ci')))
  expect(token).toBeGreaterThan(steps.indexOf(keepPin))
  expect(steps[0].with['persist-credentials']).toBe(false)
})
