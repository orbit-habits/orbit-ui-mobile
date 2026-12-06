import type { Plugin } from 'vite'
import { describe, expect, it } from 'vitest'
import config from '../vitest.config'

/*
 * WHY: https://github.com/thomasluizon/orbit-tickets/issues/2469
 * The step "Run mobile shard with coverage" has an 11 minute limit, and shard 1 timed out 4 times in 60 runs
 * (worst pass 646 s). About 190 test files import components/ui/icons.ts, which pulls in all of
 * @tabler/icons-react-native. Inlined, Vitest loads each icon module again for each test file. The ssr dependency
 * optimizer bundles the package into one module (https://vitest.dev/config/deps#deps-optimizer).
 * Local shard 1/2 on 4 workers went from 208 s to 116 s. The pull request holds the CI numbers.
 */
describe('mobile vitest config', () => {
  it('pre-bundles the Tabler icon package with the ssr dependency optimizer', () => {
    expect(config.test?.deps?.optimizer?.ssr).toEqual({ enabled: true, include: ['@tabler/icons-react-native'] })
  })

  it('transforms the JSX of an rn-primitives file that carries the optimizer version query', async () => {
    const plugins = (config.plugins ?? []) as Plugin[]
    const plugin = plugins.find((candidate) => candidate.name === 'rn-primitives-jsx')
    const transform = plugin?.transform as (source: string, id: string) => Promise<{ code: string } | undefined>
    const id = '/repo/node_modules/@rn-primitives/switch/dist/switch.mjs?v=1c2ed2d4'

    const result = await transform('export const Root = () => <Component />', id)

    expect(result?.code).toEqual(expect.any(String))
    expect(result?.code).not.toContain('<Component')
  })
})
