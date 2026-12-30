import assert from 'node:assert/strict'
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { createServer } from 'vite'
import { sourceReach } from '../apps/web/vitest/source-reach.mjs'

const web = fileURLToPath(new URL('../apps/web/', import.meta.url))

test('source reach keeps the live Next cache out of the test graph', async () => {
  const cache = path.join(web, '.next', 'dev')
  const generated = path.join(cache, `source-reach-${process.pid}.js`)
  mkdirSync(cache, { recursive: true })
  writeFileSync(generated, 'export default 1\n', { flag: 'wx' })
  const server = await createServer({
    root: web,
    configFile: false,
    logLevel: 'silent',
    plugins: [sourceReach(web)],
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  try {
    const result = await server.environments.ssr.transformRequest('/__tests__/lib/api-time-limit-guard.test.ts')
    assert.ok(result.dynamicDeps.includes('/lib/wake-upstream.ts'))
    assert.deepEqual(result.dynamicDeps.filter((file) => file.includes('/.next/')), [])
  } finally {
    await server.close()
    unlinkSync(generated)
  }
})
