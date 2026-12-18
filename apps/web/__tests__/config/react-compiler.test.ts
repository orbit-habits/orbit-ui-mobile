// @vitest-environment node
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import loadConfig from 'next/dist/server/config'
import { PHASE_PRODUCTION_BUILD } from 'next/constants'

type CompilerEvent = { kind: string; fnName?: string | null }

const require = createRequire(import.meta.url)
const babel = require('@babel/core') as { transformSync: (code: string, options: object) => unknown }
const compiler = require.resolve('babel-plugin-react-compiler')
const web = path.resolve(__dirname, '../..')

const TODAY_PATH = {
  'app/(app)/layout.tsx': ['AppLayoutContent'],
  'app/(app)/today-page-client.tsx': ['TodayPageContent'],
  'app/(app)/today-page-view.tsx': ['TodayHeaderRegion', 'TodayHabitsPanel', 'TodayOverlays'],
  'app/(app)/today-provider.tsx': ['TodayProvider'],
  'components/habits/habit-list.tsx': ['HabitList'],
  'components/habits/habit-row.tsx': ['RepeatHabitRow', 'HabitRowView'],
  'components/shell/destination-shell.tsx': ['DestinationShell', 'DestinationShellContent'],
}

// WHY: the logger reports each function that the compiler compiled: https://react.dev/reference/react-compiler/logger
function compiledFunctions(file: string, options: object) {
  const compiled: string[] = []
  const logger = { logEvent: (_file: string | null, event: CompilerEvent) => {
    if (event.kind === 'CompileSuccess' && event.fnName) compiled.push(event.fnName)
  } }
  babel.transformSync(readFileSync(path.join(web, file), 'utf8'), {
    filename: path.join(web, file), babelrc: false, configFile: false,
    parserOpts: { plugins: ['typescript', 'jsx'] },
    plugins: [[compiler, { ...options, logger }]],
  })
  return compiled
}

describe('React Compiler on web', () => {
  it('compiles each function on the Today path with the config that the production build resolves', async () => {
    const { reactCompiler } = await loadConfig(PHASE_PRODUCTION_BUILD, web)
    expect(reactCompiler).toBeTruthy()
    const options = typeof reactCompiler === 'object' ? reactCompiler : {}

    const missing = Object.entries(TODAY_PATH).flatMap(([file, names]) => {
      const compiled = compiledFunctions(file, options)
      return names.filter((name) => !compiled.includes(name)).map((name) => `${file}: ${name}`)
    })

    expect(missing).toEqual([])
  }, 60_000)
})
