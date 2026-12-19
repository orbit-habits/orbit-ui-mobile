// @vitest-environment node
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import vitestConfig from '../../vitest.config'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const repoRoot = path.resolve(webRoot, '../..')
const sweepEdgeToEveryTestFile = import.meta.glob(['../**/*.{ts,tsx,mjs}', '../../e2e/**/*.{ts,tsx}'])
const readsDisk = /\b(?:readdirSync|readFileSync|execFileSync|spawnSync|execSync)\(/
const testOrSpecFile = /\.(?:test|spec)\.[^\\/]+$/
const ignoredMapThatTestsWrite = path.join(repoRoot, 'architecture.json')

let server: ViteDevServer

beforeAll(async () => {
  server = await createServer({
    root: webRoot,
    configFile: false,
    logLevel: 'silent',
    plugins: vitestConfig.plugins,
    resolve: vitestConfig.resolve,
    server: { middlewareMode: true, hmr: false, watch: null },
  })
})

afterAll(async () => {
  await server.close()
})

async function transform(url: string) {
  return await server.environments.ssr.transformRequest(url)
}

async function reach(testFile: string): Promise<string[]> {
  const test = await transform(testFile)
  return test?.dynamicDeps ?? []
}

async function reachesThroughFixtureImport(testFile: string, fixture: string, module: string): Promise<boolean> {
  const test = await transform(testFile)
  if (!test?.dynamicDeps?.includes(fixture)) return false
  const imports = await transform(fixture)
  return imports?.deps?.includes(module) ?? false
}

function sourceFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(file)
    return /\.[cm]?[jt]sx?$/.test(entry.name) ? [file] : []
  })
}

function existingFilesNamedBy(literal: string, file: string): string[] {
  const bare = [webRoot, path.dirname(file), repoRoot].map((base) => path.resolve(base, literal))
  const candidates = bare.some((candidate) => fs.existsSync(candidate))
    ? bare
    : bare.flatMap((candidate) => ['.ts', '.tsx', '.mjs', '.js', '.json'].map((extension) => candidate + extension))
  return candidates.filter((candidate) => candidate.startsWith(repoRoot + path.sep) && !candidate.includes(`${path.sep}node_modules`)
    && candidate !== file && candidate !== ignoredMapThatTestsWrite && fs.existsSync(candidate) && fs.statSync(candidate).isFile())
}

function resolvedEdge(edge: string): string {
  const clean = edge.includes('?') ? edge.slice(0, edge.indexOf('?')) : edge
  if (clean.startsWith('/@fs/')) return path.resolve(/^\/@fs\/[A-Za-z]:\//.test(clean) ? clean.slice(5) : clean.slice(4))
  return path.resolve(webRoot, clean.slice(1))
}

async function fileMisses(file: string): Promise<string[]> {
  const source = fs.readFileSync(file, 'utf8')
  if (!readsDisk.test(source)) return []
  const edges = new Set((await reach(`/${path.relative(webRoot, file).split(path.sep).join('/')}`)).map(resolvedEdge))
  const misses: string[] = []
  for (const [, , literal = ''] of source.matchAll(/(['"`])([^'"`\n$\\]{2,200})\1/g)) {
    const named = existingFilesNamedBy(literal, file)
    if (named.length > 0 && !named.some((candidate) => edges.has(candidate))) {
      misses.push(`${path.relative(webRoot, file)}: ${literal}`)
    }
  }
  return misses
}

async function quotedFilesWithoutEdge(): Promise<string[]> {
  const files = [
    ...sourceFiles(path.join(webRoot, '__tests__')),
    ...sourceFiles(path.join(webRoot, 'e2e')).filter((file) => !testOrSpecFile.test(file)),
  ]
  return (await Promise.all(files.map(fileMisses))).flat()
}

describe('source reach for tests that read source files from disk', () => {
  it.each([
    ['gives the guard an edge to a component file', '/__tests__/components/ui/group-role.test.ts', '/components/ui/pill-button.tsx'],
    ['gives a test that lists a directory by a relative path an edge to it', '/__tests__/components/ui/fieldset-min-width.test.tsx', '/components/ui/pill-button.tsx'],
    ['gives the press shape test an edge to the layout inventory it reads', '/__tests__/components/ui/press-shape.test.tsx', '/e2e/layout/compact-target-inventory.tsx'],
    ['gives the hydration guard an edge to every layout spec it reads', '/__tests__/layout/hydration-guard.test.ts', '/e2e/layout/action-rows.spec.ts'],
    ['gives the view transition sweep an edge to the whole web tree', '/__tests__/components/motion/tab-view-transition.test.tsx', '/i18n/request.ts'],
    ['gives a test an edge through the support helper it imports', '/__tests__/support/segmented-control-geometry.ts', '/components/ui/segmented-control.tsx'],
  ])('%s', async (_name, testFile, edge) => {
    expect(await reach(testFile)).toContain(edge)
  })

  it.each([
    ['menu-lifecycle-geometry', '/__tests__/components/ui/menu-lifecycle-geometry.test.tsx', '/__tests__/support/menu-lifecycle.tsx', '/components/shell/composer.tsx'],
    ['habit-reorder-geometry', '/__tests__/components/habits/habit-reorder-geometry.test.tsx', '/__tests__/support/habit-reorder-fixture.tsx', '/components/habits/habit-list.tsx'],
  ])('selects %s when a component that its bundled fixture imports changes', async (_name, testFile, fixture, module) => {
    expect(await reachesThroughFixtureImport(testFile, fixture, module)).toBe(true)
  })

  it('gives each source-reading test an edge to every repository file that it names', async () => {
    expect(Object.keys(sweepEdgeToEveryTestFile).length).toBeGreaterThan(0)
    expect(await quotedFilesWithoutEdge()).toEqual([])
  }, 60_000)

  it('gives the view transition sweep an edge to the shared source it reads', async () => {
    const files = await reach('/__tests__/components/motion/tab-view-transition.test.tsx')
    expect(files.some((file) => file.endsWith('packages/shared/src/theme/motion.ts'))).toBe(true)
  })

  it('never gives an edge into node_modules or the test tree', async () => {
    const files = await reach('/__tests__/components/motion/tab-view-transition.test.tsx')
    expect(files.filter((file) => file.includes('node_modules') || file.includes('__tests__'))).toEqual([])
  })

  it('leaves a test that reads no file from disk without an edge', async () => {
    expect(await reach('/__tests__/config/layout-env.test.ts')).not.toContain('/components/ui/pill-button.tsx')
  })

  it('transforms a Markdown file that a test reads, so the graph walk does not fail on it', async () => {
    const result = await transform(`/@fs${path.resolve(webRoot, '../../DESIGN.md')}`)
    expect(result?.code).toMatch(/default/)
  })

  it('transforms a script that starts with a shebang line, so the graph walk does not fail on it', async () => {
    const result = await transform(`/@fs${path.resolve(webRoot, '../../tools/test-tools.mjs')}`)
    expect(result?.code).toBeDefined()
  })
})
