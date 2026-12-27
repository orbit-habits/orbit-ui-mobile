import { describe, expect, it } from 'vitest'
import { EARLIER_LINKS } from '../chat/server-value-aliases'
import { getProfileSectionDestination, LEGACY_PROFILE_ROUTES, PROFILE_STEP_UP_DESTINATIONS } from '../utils/profile-routes'

describe('profile section routes', () => {
  it('redirects each retired settings route to its current owner', () => {
    expect(LEGACY_PROFILE_ROUTES).toEqual([
      { source: '/preferences', destination: '/profile/preferences' },
      { source: '/advanced', destination: '/profile/ai' },
      { source: '/ai-settings', destination: '/profile/ai' },
    ])
  })

  it('preserves subscription settlement parameters when returning to the AI settings page', () => {
    expect(getProfileSectionDestination('?subscription=success&keep=1', '')).toBe('/profile/ai?subscription=success&keep=1')
  })

  it.each([
    ['#you', '/profile/preferences'],
    ['#ai', '/profile/ai'],
    ['#api-keys', '/profile/ai'],
    ['#notifications', '/profile/notifications'],
    ['#ending', '/profile/account'],
  ])('moves the old %s section to %s', (hash, destination) => {
    expect(getProfileSectionDestination('', hash)).toBe(destination)
    expect(getProfileSectionDestination('?keep=1', hash)).toBe(`${destination}?keep=1`)
  })

  it.each(['', '?subscription=cancel', '?subscription=unknown', '?return=/outside'])('keeps ordinary Perfil visits at the top level (%s)', (search) => {
    expect(getProfileSectionDestination(search, '#unknown')).toBeNull()
  })

  it('returns from the code for the API keys to the keys, and from the code for the deletion to the account', () => {
    expect(PROFILE_STEP_UP_DESTINATIONS).toEqual({ keys: { route: '/profile/ai?view=keys' }, delete: { route: '/profile/account' } })
  })

  it('gives no section to the anchor that earlier builds wrote', () => {
    expect(getProfileSectionDestination('', EARLIER_LINKS.profileAnchor)).toBeNull()
  })
})
