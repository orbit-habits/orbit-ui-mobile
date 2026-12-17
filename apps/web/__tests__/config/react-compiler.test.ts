// @vitest-environment node
import path from 'node:path'
import loadConfig from 'next/dist/server/config'
import { PHASE_PRODUCTION_BUILD } from 'next/constants'

describe('React Compiler on web', () => {
  it('is on in the config that the production build resolves', async () => {
    const config = await loadConfig(PHASE_PRODUCTION_BUILD, path.resolve(__dirname, '../..'))

    expect(config.reactCompiler).toBe(true)
  }, 60_000)
})
