import type { Plugin } from 'vite'
import { describe, expect, it } from 'vitest'
import config from '../vitest.config'

/* WHY: https://github.com/thomasluizon/orbit-tickets/issues/2469
   The Mobile unit shard step timed out at its 660 s limit when each test file loaded 6258 @tabler/icons-react-native modules separately.
   The SSR dependency optimizer bundles @tabler/icons-react-native into one module (https://vitest.dev/config/deps#deps-optimizer).
   CI shard step on test.yml before: shard 1 mean 477 s, worst 672 s (4 timeouts in 60 runs); shard 2 mean 455 s, worst 577 s.
   CI shard step on test.yml after: shard 1 298 s and 281 s, shard 2 212 s and 255 s (runs 47685363361 and 47728177243, under the 440 s target). */
describe('mobile vitest config', () => {
  it('pre-bundles @tabler/icons-react-native with the SSR dependency optimizer', () => {
    expect(config.test?.deps?.optimizer?.ssr).toEqual({ enabled: true, include: ['@tabler/icons-react-native'] })
  })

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
