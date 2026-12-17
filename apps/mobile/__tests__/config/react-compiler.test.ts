import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { getConfig } = require('@expo/config') as {
  getConfig: (root: string, options: { skipSDKVersionRequirement: boolean }) => { exp: { experiments?: { reactCompiler?: boolean } } }
}

describe('React Compiler on mobile', () => {
  it('is on in the config that Expo resolves for a bundle', () => {
    const { exp } = getConfig(resolve(__dirname, '../..'), { skipSDKVersionRequirement: true })

    expect(exp.experiments?.reactCompiler).toBe(true)
  })
})
