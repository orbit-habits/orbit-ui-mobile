import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { typeSource } from '../type-source.cjs'

const PROGRAM = '/repo/node_modules/.bin/eslint'
let app
let page
let script
let moduleTypes

beforeAll(() => {
  app = mkdtempSync(join(tmpdir(), 'type-source-'))
  page = join(app, 'page.tsx')
  script = join(app, 'script.mjs')
  moduleTypes = join(app, 'tests.d.mts')
  mkdirSync(join(app, 'components'))
  for (const file of [page, script, moduleTypes]) writeFileSync(file, '')
  mkdirSync(join(app, '__tests__'))
  for (const file of ['bridge.ts', '__tests__/fixture.ts']) writeFileSync(join(app, file), 'declare global {}\nexport {}\n')
  execFileSync('git', ['init', '-q'], { cwd: app })
  execFileSync('git', ['add', '.'], { cwd: app })
})

afterAll(() => rmSync(app, { recursive: true, force: true }))

const COMPLETE = () => ({ projectService: true, tsconfigRootDir: app })
const optionsOf = (args, { program = PROGRAM, ci, folder = app } = {}) => typeSource(folder, ['**/*.d.ts'], { argv: ['node', program, ...args], ci: ci ?? '' })

describe('the types of a lint run', () => {
  it.each([
    ['one file', () => [page]],
    ['a flag with no value', () => ['--quiet', page]],
    ['a flag that holds its value', () => ['--format=json', '--max-warnings=0', page]],
    ['the end of the flags', () => ['--', page]],
    ['a script beside the file', () => [script, page]],
  ])('come from the named files: %s', (_name, args) => {
    const { project } = optionsOf(args())

    expect(JSON.parse(readFileSync(project, 'utf8'))).toEqual({
      extends: join(app, 'tsconfig.json'),
      files: [page, join(app, 'bridge.ts')],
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
    ['the types of a module script', () => [page, moduleTypes]],
    ['a text from another program', () => ['--stdin', '--stdin-filename', page]],
    ['a fix that writes nothing', () => ['--fix-dry-run', page]],
  ])('come from the complete app: %s', (_name, args) => {
    expect(optionsOf(args())).toEqual(COMPLETE())
  })

  it('come from the complete app in an editor and in a test, where the arguments name no lint file', () => {
    expect(optionsOf([page], { program: '/repo/node_modules/vitest/vitest.mjs' })).toEqual(COMPLETE())
  })

  it('come from the named files when ESLint starts by its own path', () => {
    expect(optionsOf([page], { program: '/repo/node_modules/eslint/bin/eslint.js' }).project).toBeDefined()
  })

  it('come from the complete app in CI', () => {
    expect(optionsOf([page], { ci: '1' })).toEqual(COMPLETE())
  })

  it('come from the complete app when the small project cannot be written', () => {
    expect(optionsOf([page], { folder: page })).toEqual({ projectService: true, tsconfigRootDir: page })
  })

  it('leave no file of a stopped run after an hour', () => {
    const old = join(app, 'node_modules/.cache/lint/tsconfig.1.json')
    optionsOf([page])
    writeFileSync(old, '{}')
    utimesSync(old, new Date(0), new Date(0))
    optionsOf([page])

    expect(existsSync(old)).toBe(false)
  })
})
