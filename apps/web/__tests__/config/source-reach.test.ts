// @vitest-environment node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'
import vitestConfig from '../../vitest.config'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const guard = '__tests__/components/ui/group-role.test.ts'
const graph = '/vitest/source-reach-graph.mjs'

async function withConfigServer<T>(run: (server: Awaited<ReturnType<typeof createServer>>) => Promise<T>): Promise<T> {
  const server = await createServer({
    root: webRoot,
    configFile: false,
    logLevel: 'silent',
    plugins: vitestConfig.plugins,
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  try {
    return await run(server)
  } finally {
    await server.close()
  }
}

describe('source reach for tests that read source files from disk', () => {
  it('gives the guard an import edge to a component file, so vitest --changed selects it', async () => {
    await withConfigServer(async (server) => {
      const test = await server.environments.ssr.transformRequest(`/${guard}`)
      expect(test?.deps).toContain(graph)
      const reach = await server.environments.ssr.transformRequest(graph)
      expect(reach?.dynamicDeps).toEqual(expect.arrayContaining(['/components/ui/pill-button.tsx', '/hooks/use-habits.ts', '/lib/theme-dom.ts', '/stores/ui-store.ts', '/app/layout.tsx']))
    })
  })

  it('gives the edge to a test that lists a source directory with a relative path', async () => {
    await withConfigServer(async (server) => {
      const test = await server.environments.ssr.transformRequest('/__tests__/components/ui/fieldset-min-width.test.tsx')
      expect(test?.deps).toContain(graph)
    })
  })

  it('leaves a test that lists a temporary directory without the graph', async () => {
    await withConfigServer(async (server) => {
      const test = await server.environments.ssr.transformRequest('/__tests__/perf/run-lighthouse.test.ts')
      expect(test?.deps).toBeDefined()
      expect(test?.deps).not.toContain(graph)
    })
  })
})
