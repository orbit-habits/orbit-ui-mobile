import path from 'node:path'
import type { Plugin } from 'vite'
import { describe, expect, it } from 'vitest'
import { createVitest } from 'vitest/node'
import config from '../vitest.config'

/* WHY: https://github.com/thomasluizon/orbit-tickets/issues/2469
   The Mobile unit shard step has a 660 s limit and a 440 s target. It missed both when test files loaded the 6258 icon modules of @tabler/icons-react-native separately.
   The SSR dependency optimizer bundles the package into one module (https://vitest.dev/config/deps#deps-optimizer).
   Step `Run mobile shard with coverage` on test.yml, before:
   2 shards, 60 runs: shard 1 worst 672 s (4 timeouts). 3 shards, 90 runs to 2026-12-16: worst passes 494 s, 401 s and 435 s.
   After:
   3 shards, run 49699340098: shard 1 142 s, shard 3 145 s.
   2 shards, runs 47685363361, 47728177243, 47738392684 and 48374294697: worst 360 s. */
describe('mobile vitest config', () => {
  it('serves @tabler/icons-react-native as one pre-bundled SSR module', async () => {
    const root = path.resolve(__dirname, '..')
    const vitest = await createVitest('test', { root, config: path.join(root, 'vitest.config.ts'), watch: false })
    try {
      const ssr = vitest.projects.find(project => project.name === 'mobile')!.vite.environments.ssr
      const resolved = await ssr.pluginContainer.resolveId('@tabler/icons-react-native', path.join(root, 'components/ui/icons.ts'))
      expect(resolved?.id).toMatch(/\/deps_ssr\/@tabler_icons-react-native\.js(\?|$)/)
    } finally {
      await vitest.close()
    }
  }, 60000)

  it('compiles JSX for listed @rn-primitives modules with or without a version query and skips unlisted ids', async () => {
    const plugin = config.plugins?.find((entry): entry is Plugin => (entry as Plugin).name === 'rn-primitives-jsx')
    const transform = plugin?.transform as (source: string, id: string) => Promise<{ code: string }> | undefined

    const withQuery = await transform('export const Root = () => <a />', '/repo/node_modules/@rn-primitives/toast/dist/toast.mjs?v=d5d3d1a9')
    expect(withQuery?.code).toEqual(expect.any(String))
    expect(withQuery?.code).not.toContain('<a />')

    const plain = await transform('export const Root = () => <a />', '/repo/node_modules/@rn-primitives/toast/dist/toast.mjs')
    expect(plain?.code).toEqual(expect.any(String))
    expect(plain?.code).not.toContain('<a />')

    expect(await transform('export const Root = () => <a />', '/repo/node_modules/@rn-primitives/hooks/dist/index.mjs?v=d5d3d1a9')).toBeUndefined()
    expect(await transform('export const Root = () => <a />', '/repo/node_modules/@rn-primitives/toast/dist/toast.mjs?raw')).toBeUndefined()
  })
})
