import type { Plugin } from 'vite'
import { describe, expect, it } from 'vitest'
import config from '../vitest.config'

/* The Mobile unit shard step timed out at its 660 s limit (https://github.com/thomasluizon/orbit-tickets/issues/2469).
   Each test file loaded the 6258 icon modules of @tabler/icons-react-native one at a time, and the optimizer serves one bundle.
   CI shard 1 step before: mean 477 s, worst 672 s. Local shard 1 CPU time: 1424 s before, 748 s after. */
describe('mobile vitest config', () => {
  it('pre-bundles @tabler/icons-react-native with the SSR dependency optimizer', () => {
    expect(config.test?.deps?.optimizer?.ssr).toEqual({ enabled: true, include: ['@tabler/icons-react-native'] })
  })

  it('compiles the JSX of an @rn-primitives module that the optimizer serves with a version query', async () => {
    const plugin = config.plugins?.find((entry): entry is Plugin => (entry as Plugin).name === 'rn-primitives-jsx')
    const transform = plugin?.transform as (source: string, id: string) => Promise<{ code: string } | undefined>
    const result = await transform('export const Root = () => <a />', '/repo/node_modules/@rn-primitives/toast/dist/toast.mjs?v=d5d3d1a9')
    expect(result?.code).not.toContain('<a />')
  })
})
