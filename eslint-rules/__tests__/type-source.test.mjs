import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { typeSource } from '../type-source.cjs'

const PROGRAM = '/repo/node_modules/.bin/eslint'
let app
let page
let script

beforeAll(() => {
  app = mkdtempSync(join(tmpdir(), 'type-source-'))
  page = join(app, 'page.tsx')
  script = join(app, 'script.mjs')
  mkdirSync(join(app, 'components'))
  for (const file of [page, script]) writeFileSync(file, '')
})

afterAll(() => rmSync(app, { recursive: true, force: true }))

const optionsOf = (args, program = PROGRAM) => typeSource(app, ['**/*.d.ts'], ['node', program, ...args])

describe('the types of a lint run', () => {
  it.each([
    ['one file', () => [page]],
    ['a flag with no value', () => ['--quiet', page]],
    ['a flag that holds its value', () => ['--format=json', page]],
    ['the end of the flags', () => ['--', page]],
    ['a script beside the file', () => [script, page]],
  ])('come from the named files: %s', (_name, args) => {
    const { project } = optionsOf(args())

    expect(JSON.parse(readFileSync(project, 'utf8'))).toEqual({
      extends: join(app, 'tsconfig.json'),
      files: [page],
      include: [join(app, '**/*.d.ts')],
    })
  })

  it.each([
    ['no name', () => []],
    ['the complete app', () => ['.']],
    ['a folder beside a file', () => [page, join(app, 'components')]],
    ['a pattern', () => [join(app, '**/*.tsx')]],
    ['a file that does not exist', () => [page, join(app, 'gone.tsx')]],
    ['a fix, which reads each file again after a change', () => ['--fix', page]],
    ['a flag with a separate value', () => ['--format', 'json', page]],
    ['scripts only', () => [script]],
  ])('come from the complete app: %s', (_name, args) => {
    expect(optionsOf(args())).toEqual({ projectService: true, tsconfigRootDir: app })
  })

  it('come from the complete app in an editor and in a test, where the arguments name no lint file', () => {
    expect(optionsOf([page], '/repo/node_modules/vitest/vitest.mjs')).toEqual({ projectService: true, tsconfigRootDir: app })
  })

  it('come from the named files when ESLint starts by its own path', () => {
    expect(optionsOf([page], '/repo/node_modules/eslint/bin/eslint.js').project).toBeDefined()
  })
})
