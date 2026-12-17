// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import loadConfig from 'next/dist/server/config'
import { PHASE_PRODUCTION_BUILD } from 'next/constants'

type Node = { type: string; name?: string; callee?: Node; property?: Node; object?: Node; arguments?: Node[]; test?: Node; consequent?: Node; left?: Node; right?: Node; key?: Node; value?: Node }

const require = createRequire(import.meta.url)
const babel = require('@babel/core') as { transformSync: (code: string, options: object) => { ast: Node; code: string } }
const compiler = require.resolve('babel-plugin-react-compiler')
const root = path.resolve(__dirname, '../../../..')

const CHANGES_UNDER_THE_SAME_ARGUMENTS = [
  'watch', 'getValues', 'mayOrbitRunLoop', 'isOrbitMotionEnabled', 'getTodayDate', 'dailySummaryQueryOptions',
  'getReturningInterval', 'formatNotificationRelativeTime', 'nowDate', 'repairStateOf',
  'createHabitVisibilityHelpers', 'gamificationStreakPresentation', 'getCachedCalendarDayMap', 'habitListReadControl', 'habitListRowState',
  'getQueryData', 'isCachedHabitDeleted', 'findCachedHabitDetail', 'getAccountGeneration', 'getHeldAccountId', 'getRuntimeTheme', 'getClientTimeZone',
]
const CHANGING_MEMBERS = ['i18n.t', 'Dimensions.get', 'localStorage.getItem']
// WHY: a default parameter reads the clock or the theme only when the caller omits it: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Functions/Default_parameters
const ARGUMENTS_THAT_FIX_THE_ANSWER = new Map([
  ['apiKeyExpiryFirstDay', 2], ['buildCalendarDayMap', 3], ['buildSearchEntries', 4], ['createTokensV2', 2], ['deriveStreakFreezeState', 3], ['getTrialDaysLeft', 2],
  ['getTrialUrgent', 2], ['isGoalDeadlinePast', 2], ['normalizeHabitQueryData', 4], ['validateApiKeyExpiry', 2],
])
const RUNS_ITS_CALLBACK_IN_RENDER = new Set(['every', 'filter', 'find', 'findIndex', 'flatMap', 'from', 'map', 'reduce', 'some', 'sort', 'toSorted'])
// WHY: Next.js runs no React Compiler on server code, and these modules render once for each request: https://github.com/vercel/next.js/blob/canary/packages/next/src/build/get-babel-loader-config.ts
const isServerEntry = (file: string, source: string) => /apps\/web\/app\/(.*\/)?(page|layout)\.tsx$/.test(file) && !source.startsWith("'use client'")
const SKIPPED = new Set(['node_modules', '__tests__', 'android', 'ios', 'coverage', 'e2e', 'test-mocks', 'test-support'])

const children = (node: Node) => Object.values(node).flat().filter((value): value is Node => typeof (value as Node | null)?.type === 'string')

const readsMemoCache = (node: Node): boolean =>
  (node.type === 'MemberExpression' && /^\$\d*$/.test(node.object?.name ?? '')) || children(node).some(readsMemoCache)

const readsClock = (node: Node) =>
  (node.type === 'NewExpression' && node.callee?.name === 'Date' && node.arguments?.length === 0) ||
  (node.type === 'CallExpression' && node.callee?.object?.name === 'Date' && node.callee.property?.name === 'now')

const changesUnderTheSameArguments = (node: Node, name: string) =>
  CHANGES_UNDER_THE_SAME_ARGUMENTS.includes(name) || (node.arguments?.length ?? 0) < (ARGUMENTS_THAT_FIX_THE_ANSWER.get(name) ?? 0)

const changingMember = (node: Node) => {
  const member = `${node.callee?.object?.name}.${node.callee?.property?.name}`
  return node.type === 'CallExpression' && CHANGING_MEMBERS.includes(member) ? member : null
}

// WHY: TanStack Query runs a `select` in render, and a cached one does not run again: https://tanstack.com/query/v5/docs/framework/react/guides/render-optimizations
function runInRender(node: Node): Node[] {
  if (node.type === 'ObjectProperty') return node.key?.name === 'select' && node.value ? [node.value] : []
  return node.type === 'CallExpression' && RUNS_ITS_CALLBACK_IN_RENDER.has(node.callee?.property?.name ?? '') ? node.arguments ?? [] : []
}

function cachedCalls(node: Node, cached = false, runsInRender = false, callbacks = new Map<string, Node>()): string[] {
  if (node.type === 'AssignmentExpression' && node.right?.type.includes('Function')) callbacks.set(node.left?.name ?? '', node.right)
  if (node.type.includes('Function') && !runsInRender) cached = false
  if (node.type === 'IfStatement' && node.test && readsMemoCache(node.test)) cached = true
  const name = node.type === 'CallExpression' ? node.callee?.property?.name ?? node.callee?.name ?? '' : ''
  const read = readsClock(node) ? 'clock' : changingMember(node) ?? (changesUnderTheSameArguments(node, name) ? name : null)
  const callbacksInRender = runInRender(node)
  const hoisted = cached ? callbacksInRender.flatMap((argument) => callbacks.get(argument.name ?? '') ?? []) : []
  return [
    ...(cached && read ? [read] : []),
    ...hoisted.flatMap((callback) => cachedCalls(callback, true, true, callbacks)),
    ...children(node).flatMap((child) => cachedCalls(child, cached, callbacksInRender.includes(child), callbacks)),
  ]
}

const compile = (source: string, filename: string, compilationMode = 'infer') => babel.transformSync(source, {
  filename, ast: true, babelrc: false, configFile: false,
  parserOpts: { plugins: ['typescript', 'jsx'] },
  plugins: [[compiler, { compilationMode, target: '19', panicThreshold: 'none', environment: { enableFunctionOutlining: false } }]],
})

const compiledCachedCalls = (source: string, filename: string, compilationMode?: string) => cachedCalls(compile(source, filename, compilationMode).ast)

const sources = (directory: string): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  if (SKIPPED.has(entry.name) || entry.name.startsWith('.')) return []
  const full = path.join(directory, entry.name)
  if (entry.isDirectory()) return sources(full)
  return /(?<!\.d)\.tsx?$/.test(entry.name) ? [full] : []
})

describe('React Compiler and reads that change under the same arguments', () => {
  const fields = 'export function Fields({ form }) { const title = form.watch("title"); return <input value={title} /> }'

  it('finds a form read that the compiler caches, and accepts the same file with the opt-out', () => {
    expect(compiledCachedCalls(fields, 'fields.tsx')).toEqual(['watch'])
    expect(compiledCachedCalls(`'use no memo'\n${fields}`, 'fields.tsx')).toEqual([])
  })

  it('finds a cached clock read, also in a callback that runs in render', () => {
    const clock = 'export function Rows({ ids }) { const at = Date.now(); return <p title={at}>{ids.map((id) => <b key={id}>{new Date().getDay() + id}</b>)}</p> }'

    expect(compiledCachedCalls(clock, 'rows.tsx')).toEqual(['clock', 'clock'])
  })

  it('finds a helper call that gets no day, also in a query select', () => {
    const rows = 'export function useRows(ids) { const past = isGoalDeadlinePast(ids[0]); const rows = useQuery({ queryKey: ids, select: (data) => buildCalendarDayMap(data, ids) }); return { past, rows } }'

    expect(compiledCachedCalls(rows, 'rows.ts')).toEqual(['isGoalDeadlinePast', 'buildCalendarDayMap'])
    expect(compiledCachedCalls('export function Due({ due, today }) { return <p title={isGoalDeadlinePast(due, today)} /> }', 'due.tsx')).toEqual([])
  })

  it('finds a cached read of the query cache, the theme and a global, and accepts arguments that fix the answer', () => {
    const prompt = 'export function Prompt({ client, label }) { const cached = client.getQueryData([label]); const tokens = createTokensV2(); return <p title={i18n.t("title")} data-bg={tokens.bg}>{cached}</p> }'

    expect(compiledCachedCalls(prompt, 'prompt.tsx')).toEqual(['getQueryData', 'createTokensV2', 'i18n.t'])
    expect(compiledCachedCalls('export function Panel({ scheme, mode }) { return <p title={createTokensV2(scheme, mode).bg} /> }', 'panel.tsx')).toEqual([])
  })

  it.each(['web', 'mobile'])('keeps the bare read that makes the %s useConfig track a field', (app) => {
    const file = path.join(root, 'apps', app, 'hooks/use-config.ts')

    expect(compile(readFileSync(file, 'utf8'), file).code).toContain('void query.data')
  })

  it('finds no cached read in the code of web, mobile and shared', async () => {
    const { reactCompiler } = await loadConfig(PHASE_PRODUCTION_BUILD, path.join(root, 'apps/web'))
    const webMode = typeof reactCompiler === 'object' ? reactCompiler.compilationMode : undefined
    const names = [...CHANGES_UNDER_THE_SAME_ARGUMENTS, ...ARGUMENTS_THAT_FIX_THE_ANSWER.keys()]
    const members = CHANGING_MEMBERS.map((member) => member.replace('.', '\\.'))
    const reads = new RegExp(`new Date\\(\\)|Date\\.now\\(|\\b(${[...names, ...members].join('|')})\\b`)
    const offenders = ['apps/web', 'apps/mobile', 'packages/shared/src'].flatMap((directory) => sources(path.join(root, directory)))
      .flatMap((file) => {
        const source = readFileSync(file, 'utf8')
        return reads.test(source) && !isServerEntry(file, source) ? compiledCachedCalls(source, file, file.startsWith(path.join(root, 'apps/web')) ? webMode : undefined).map((name) => `${path.relative(root, file)}: ${name}`) : []
      })

    expect(offenders).toEqual([])
  }, 240_000)
})
