// @vitest-environment node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'
import vitestConfig from '../../vitest.config'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

async function transform(url: string) {
  const server = await createServer({
    root: webRoot,
    configFile: false,
    logLevel: 'silent',
    plugins: vitestConfig.plugins,
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  try {
    return await server.environments.ssr.transformRequest(url)
  } finally {
    await server.close()
  }
}

async function reach(testFile: string): Promise<string[]> {
  const server = await createServer({
    root: webRoot,
    configFile: false,
    logLevel: 'silent',
    plugins: vitestConfig.plugins,
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  try {
    const test = await server.environments.ssr.transformRequest(testFile)
    return test?.dynamicDeps ?? []
  } finally {
    await server.close()
  }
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
