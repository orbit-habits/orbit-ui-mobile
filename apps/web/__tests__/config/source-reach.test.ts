// @vitest-environment node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { describe, expect, it } from 'vitest'
import { readsWebSource, sourceReach } from '../../vitest/source-reach.mjs'

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const guard = '__tests__/components/ui/group-role.test.ts'

describe('source reach for tests that read source files from disk', () => {
  it('matches a test that lists a web source directory and no test that lists a temporary one', () => {
    expect(readsWebSource("readdirSync(path.join(webRoot, 'app'), { recursive: true })")).toBe(true)
    expect(readsWebSource("readdirSync(resolve(__dirname, '../app'))")).toBe(true)
    expect(readsWebSource('readdirSync(mkdtempSync(path.join(tmpdir(), "run-")))')).toBe(false)
    expect(readsWebSource("const names = readdirSync(directory)\nconst roots = ['app', 'components']")).toBe(true)
    expect(readsWebSource("const roots = ['app', 'components']")).toBe(false)
  })

  it('gives the guard an import edge to a component file, so vitest --changed selects it', async () => {
    const server = await createServer({ root: webRoot, configFile: false, logLevel: 'silent', plugins: [sourceReach(path.join(webRoot, 'vitest/source-reach-graph.mjs'))], server: { middlewareMode: true, hmr: false, watch: null } })
    try {
      const test = await server.environments.ssr.transformRequest(`/${guard}`)
      expect(test?.deps).toContain('/vitest/source-reach-graph.mjs')
      const graph = await server.environments.ssr.transformRequest('/vitest/source-reach-graph.mjs')
      expect(graph?.dynamicDeps).toEqual(expect.arrayContaining(['/components/ui/pill-button.tsx', '/hooks/use-habits.ts', '/lib/theme-dom.ts', '/stores/ui-store.ts', '/app/layout.tsx']))
    } finally {
      await server.close()
    }
  })

  it('leaves a test that reads no web source directory without the graph', async () => {
    const server = await createServer({ root: webRoot, configFile: false, logLevel: 'silent', plugins: [sourceReach(path.join(webRoot, 'vitest/source-reach-graph.mjs'))], server: { middlewareMode: true, hmr: false, watch: null } })
    try {
      const test = await server.environments.ssr.transformRequest('/__tests__/perf/run-lighthouse.test.ts')
      expect(test?.deps).not.toContain('/vitest/source-reach-graph.mjs')
    } finally {
      await server.close()
    }
  })
})
