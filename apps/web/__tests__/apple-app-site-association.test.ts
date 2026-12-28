import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import nextConfig from '../next.config'

const APPLE_TEAM_ID_PREFIX = 'BD7JH468F7'

interface AppleAssociation { applinks: { details: { appID: string; paths: string[] }[] } }
interface AndroidLink { scheme: string; host: string; path?: string; pathPrefix?: string }

function readAssociation(): AppleAssociation {
  return JSON.parse(readFileSync(resolve(__dirname, '../public/.well-known/apple-app-site-association'), 'utf8')) as AppleAssociation
}

function asApplePath({ path, pathPrefix }: AndroidLink): string {
  if (path) return path
  return pathPrefix?.endsWith('/') ? `${pathPrefix}*` : pathPrefix ?? ''
}

describe('Apple app associations', () => {
  it('associates only the sign-in link of the email, authentication callbacks and referrals with both variants of the enrolled team', () => {
    const appIds = [`${APPLE_TEAM_ID_PREFIX}.org.useorbit.app`, `${APPLE_TEAM_ID_PREFIX}.org.useorbit.app.staging`]
    expect(readAssociation()).toEqual({
      applinks: { apps: [], details: appIds.map((appID) => ({ appID, paths: ['/login', '/auth-callback', '/r/*'] })) },
      webcredentials: { apps: appIds },
    })
  })

  it('opens on the iPhone each address that opens the app on Android', () => {
    const app = JSON.parse(readFileSync(resolve(__dirname, '../../mobile/app.json'), 'utf8')) as {
      expo: { android: { intentFilters: { data: AndroidLink[] }[] } }
    }
    const androidPaths = app.expo.android.intentFilters
      .flatMap(({ data }) => data)
      .filter(({ scheme, host }) => scheme === 'https' && host === 'app.useorbit.org')
      .map(asApplePath)
    for (const { paths } of readAssociation().applinks.details) expect([...paths].sort((a, b) => a.localeCompare(b))).toEqual([...androidPaths].sort((a, b) => a.localeCompare(b)))
  })

  it('serves the extensionless association as JSON', async () => {
    const headers = await nextConfig.headers?.()
    expect(headers).toContainEqual({
      source: '/.well-known/apple-app-site-association',
      headers: [{ key: 'Content-Type', value: 'application/json' }],
    })
  })
})
