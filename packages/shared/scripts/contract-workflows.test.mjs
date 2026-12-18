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
const branch = 'chore/contract-snapshot'
const roots = []
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
const steps = yaml.load(readFileSync(resolve(repository, '.github/workflows/contract-rebaseline.yml'), 'utf8')).jobs.rebaseline.steps
const compare = steps.find((step) => step.id === 'compare')

function stage(routine) {
  const root = mkdtempSync(resolve(tmpdir(), 'orbit-rebaseline-'))
  roots.push(root)
  const remote = resolve(root, 'remote')
  const work = resolve(root, 'work')
  git(root, 'init', '--bare', remote)
  git(root, 'clone', '--quiet', remote, work)
  git(work, 'config', 'user.name', 'Contract tests')
  git(work, 'config', 'user.email', 'contract@example.invalid')
  git(work, 'switch', '--create', 'main')
  const write = (file, text) => {
    mkdirSync(resolve(work, directory), { recursive: true })
    writeFileSync(resolve(work, directory, file), text)
  }
  write('api.spec.commit', `${'a'.repeat(40)}\n`)
  write('api.spec.selection.json', selection)
  write('api.generated.ts', 'main output\n')
  git(work, 'add', '.')
  git(work, 'commit', '--quiet', '-m', 'Contract')
  git(work, 'push', '--quiet', 'origin', 'main')
  if (routine) {
    git(work, 'switch', '--quiet', '--create', branch)
    write('api.spec.commit', `${'b'.repeat(40)}\n`)
    write('api.generated.ts', 'routine output\n')
    git(work, 'commit', '--quiet', '--all', '-m', 'Routine')
    git(work, 'push', '--quiet', 'origin', branch)
    git(work, 'switch', '--quiet', 'main')
    writeFileSync(resolve(work, 'unrelated.txt'), 'main moved\n')
    git(work, 'add', 'unrelated.txt')
    git(work, 'commit', '--quiet', '-m', 'Unrelated')
  }
  write('api.spec.commit', `${'c'.repeat(40)}\n`)
  return { root, write }
}

function moved(staged) {
  const output = resolve(staged.root, 'output')
  const result = spawnSync('bash', ['-c', compare.run], { cwd: resolve(staged.root, 'work'),
    env: { ...process.env, GITHUB_OUTPUT: output }, encoding: 'utf8' })
  expect(result.status, result.stderr).toBe(0)
  return readFileSync(output, 'utf8')
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

it('keeps generated contract artifacts eligible for workspace coverage', () => {
  expect(sharedConfig.test.coverage).not.toHaveProperty('exclude')
  expect(sharedConfig.test.coverage).not.toHaveProperty('include')
})

const selection = '{"id":"orbit-http-v1"}\n'
const moves = '{"id":"orbit-http-v2"}\n'
const output = `${directory}/api.generated.ts\n${directory}/api.spec.commit`
const selected = `${directory}/api.spec.commit\n${directory}/api.spec.selection.json`

it.each([
  ['an open routine branch holds the new output, so a moved pin alone publishes nothing', true, 'routine output\n', selection, 'moved=false\n', output],
  ['an open routine branch differs from the new output', true, 'newer output\n', selection, 'moved=true\n', output],
  ['a stale routine branch and the output equals main, so the pin goes back and nothing opens', true, 'main output\n', selection, 'moved=true\n', ''],
  ['an open routine branch and only the selection moved', true, 'routine output\n', moves, 'moved=true\n', `${directory}/api.generated.ts\n${selected}`],
  ['no routine branch and the output equals main, so a moved pin alone publishes nothing', false, 'main output\n', selection, 'moved=false\n', ''],
  ['no routine branch and the output moved', false, 'newer output\n', selection, 'moved=true\n', output],
  ['no routine branch and only the selection moved', false, 'main output\n', moves, 'moved=true\n', selected],
])('%s', (_name, routine, text, chosen, expected, changed) => {
  const staged = stage(routine)
  staged.write('api.generated.ts', text)
  staged.write('api.spec.selection.json', chosen)
  expect(moved(staged)).toBe(expected)
  expect(git(resolve(staged.root, 'work'), 'diff', '--name-only', 'HEAD', '--', directory)).toBe(changed)
})

it('mints the write token and opens the pull request only when the output moved, after the install and the generator', () => {
  const token = steps.findIndex((step) => step.id === 'app-token')
  const publish = steps.find((step) => step.uses?.startsWith('peter-evans/create-pull-request@'))
  expect(token).toBeGreaterThan(steps.findIndex((step) => step.run?.startsWith('npm ci')))
  expect(token).toBeGreaterThan(steps.indexOf(compare))
  for (const step of [steps[token], publish]) expect(step.if).toBe("steps.compare.outputs.moved == 'true'")
  expect(steps[0].with['persist-credentials']).toBe(false)
})
