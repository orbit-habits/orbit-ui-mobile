import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getLegacyRedirects } from '../../next.config'

describe('legacy Perfil settings routes', () => {
  it.each([['preferences', '/profile/preferences'], ['advanced', '/profile/ai'], ['ai-settings', '/profile/ai']])('redirects a saved /%s link to its sub-screen', (routeName, destination) => {
    expect(existsSync(resolve(process.cwd(), `app/(app)/${routeName}/page.tsx`))).toBe(false)
    expect(getLegacyRedirects()).toContainEqual({
      source: `/${routeName}`,
      destination,
      permanent: true,
    })
  })

  it('ships the AI settings page at its slug, with no redirect in front of it', () => {
    expect(existsSync(resolve(process.cwd(), 'app/(app)/profile/ai/page.tsx'))).toBe(true)
    expect(getLegacyRedirects().map(({ source }) => source)).not.toContain('/profile/ai')
  })
})
