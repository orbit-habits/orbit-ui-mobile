// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

type Node = { type: string; name?: string; callee?: Node; property?: Node; object?: Node; arguments?: Node[]; test?: Node; consequent?: Node }

const require = createRequire(import.meta.url)
const babel = require('@babel/core') as { transformSync: (code: string, options: object) => { ast: Node } }
const compiler = require.resolve('babel-plugin-react-compiler')
const root = path.resolve(__dirname, '../../../..')

const CHANGES_UNDER_THE_SAME_ARGUMENTS = ['watch', 'getValues', 'mayOrbitRunLoop', 'isOrbitMotionEnabled', 'getTodayDate', 'dailySummaryQueryOptions']
const SKIPPED = new Set(['node_modules', '__tests__', 'android', 'ios', 'coverage', 'e2e', 'test-mocks', 'test-support'])

const children = (node: Node) => Object.values(node).flat().filter((value): value is Node => typeof (value as Node | null)?.type === 'string')

const readsMemoCache = (node: Node): boolean =>
  (node.type === 'MemberExpression' && /^\$\d*$/.test(node.object?.name ?? '')) || children(node).some(readsMemoCache)

const readsToday = (node: Node) => node.type === 'NewExpression' && node.callee?.name === 'Date' && node.arguments?.length === 0

function cachedCalls(node: Node, cached = false): string[] {
  if (node.type.includes('Function')) cached = false
  if (node.type === 'IfStatement' && node.test && readsMemoCache(node.test)) cached = true
  const name = node.type === 'CallExpression' ? node.callee?.property?.name ?? node.callee?.name ?? '' : ''
  const volatile = CHANGES_UNDER_THE_SAME_ARGUMENTS.includes(name) || (name === 'formatAPIDateInTimeZone' && node.arguments?.some(readsToday))
  return [...(cached && volatile ? [name] : []), ...children(node).flatMap((child) => cachedCalls(child, cached))]
}

const compiledCachedCalls = (source: string, filename: string) => cachedCalls(babel.transformSync(source, {
  filename, ast: true, code: false, babelrc: false, configFile: false,
  parserOpts: { plugins: ['typescript', 'jsx'] },
  plugins: [[compiler, { target: '19', panicThreshold: 'none' }]],
}).ast)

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

  it('finds no cached read in the code of web, mobile and shared', () => {
    const names = new RegExp(`\\b(${[...CHANGES_UNDER_THE_SAME_ARGUMENTS, 'formatAPIDateInTimeZone'].join('|')})\\(`)
    const offenders = ['apps/web', 'apps/mobile', 'packages/shared/src'].flatMap((directory) => sources(path.join(root, directory)))
      .flatMap((file) => {
        const source = readFileSync(file, 'utf8')
        return names.test(source) ? compiledCachedCalls(source, file).map((name) => `${path.relative(root, file)}: ${name}`) : []
      })

    expect(offenders).toEqual([])
  }, 60_000)
})
