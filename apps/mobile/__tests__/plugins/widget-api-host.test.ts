import { readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { AndroidConfig, type ConfigPlugin } from '@expo/config-plugins'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { widgetApiBase } = require('../../plugins/widget-api-base') as { widgetApiBase(applicationId?: string): string }
const withAndroidWidget = require('../../plugins/with-android-widget') as ConfigPlugin
const widgetRoot = resolve(import.meta.dirname, '../../modules/orbit-widget')
const KEY = 'org.useorbit.app.widget.API_BASE'

function nativeSources(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return entry.name === 'test' ? [] : nativeSources(path)
    return /\.(kt|swift)$/.test(entry.name) ? [path] : []
  })
}

type Manifest = AndroidConfig.Manifest.AndroidManifest
type ManifestMod = (config: { modResults: Manifest; modRequest: object }) => Promise<{ modResults: Manifest }>

async function androidHost(applicationId: string) {
  const config = withAndroidWidget({ name: 'Orbit', slug: 'orbit', android: { package: applicationId } }) as { mods?: { android?: { manifest?: ManifestMod } } }
  const manifest: Manifest = { manifest: { $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' }, queries: [], application: [{ $: { 'android:name': '.MainApplication' } }] } }
  const result = await config.mods!.android!.manifest!({ ...config, modResults: manifest, modRequest: { platform: 'android', modName: 'manifest' } })
  return AndroidConfig.Manifest.getMainApplicationMetaDataValue(result.modResults, KEY)
}

describe('the API host of the home-screen widgets', () => {
  it('holds no fixed API host in the native widget sources', () => {
    const sources = nativeSources(widgetRoot)
    expect(sources.some((path) => path.endsWith('OrbitWidgetService.kt'))).toBe(true)
    for (const path of sources) expect(readFileSync(path, 'utf8'), path).not.toMatch(/https?:\/\/api[\w.-]*\.useorbit\.org/)
  })

  it.each([
    ['org.useorbit.app', 'https://api.useorbit.org'],
    ['org.useorbit.app.staging', 'https://api-staging.useorbit.org'],
  ])('gives the build %s the host %s on Android and iOS by one rule', async (applicationId, host) => {
    expect(widgetApiBase(applicationId)).toBe(host)
    expect(await androidHost(applicationId)).toBe(host)
  })

  it('refuses a build with no application id', () => {
    expect(() => widgetApiBase(undefined)).toThrow('application id')
  })
})
