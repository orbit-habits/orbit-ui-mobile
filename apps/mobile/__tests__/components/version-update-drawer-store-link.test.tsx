import React from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import * as Sentry from '@sentry/react-native'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VersionUpdateDrawer } from '@/components/version-update-drawer'

interface TestNode {
  type: unknown
  props: { children?: unknown; onClick?: () => void }
  findAll: (predicate: (node: TestNode) => boolean) => TestNode[]
}

interface TestTree { root: TestNode; unmount: () => void }

const TestRenderer: {
  create: (element: React.ReactNode) => TestTree
  act: (callback: () => void | Promise<void>) => Promise<void>
} = require('react-test-renderer')

const mocks = vi.hoisted(() => ({ openURL: vi.fn() }))

vi.mock('react-native', async () => ({
  ...await import('../../test-mocks/react-native'),
  Platform: { OS: 'ios' },
  Linking: { openURL: mocks.openURL },
}))

vi.mock('sp-react-native-in-app-updates', () => ({
  default: class {},
  IAUUpdateKind: { FLEXIBLE: 0, IMMEDIATE: 1 },
  IAUInstallStatus: { INSTALLED: 4, FAILED: 5, CANCELED: 6, DOWNLOADED: 11 },
}))

vi.mock('expo-application', () => ({ nativeApplicationVersion: '1.3.27', nativeBuildVersion: '140' }))

vi.mock('expo-constants', () => ({ default: { expoConfig: { ios: { bundleIdentifier: 'org.useorbit.app' } } } }))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('VersionUpdateDrawer App Store link', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reports a link that does not open to Sentry', async () => {
    const failure = new Error('no handler for the link')
    mocks.openURL.mockRejectedValueOnce(failure)
    vi.stubGlobal('fetch', (url: string) => url.startsWith('https://itunes.apple.com/lookup?bundleId=org.useorbit.app&')
      ? Promise.resolve(Response.json({ results: [{ version: '1.4.0', trackViewUrl: 'https://apps.apple.com/app/id1' }] }))
      : Promise.reject(new Error(`Unexpected request: ${url}`)))
    const queryClient = new QueryClient()
    let tree!: TestTree
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<QueryClientProvider client={queryClient}><VersionUpdateDrawer suppressed={false} /></QueryClientProvider>)
    })

    const update = await vi.waitFor(async () => {
      await TestRenderer.act(async () => { await Promise.resolve() })
      const action = tree.root.findAll((node) => typeof node.props.onClick === 'function' &&
        node.findAll((child) => child.type === 'Text' && child.props.children === 'versionUpdate.updateCta').length > 0).at(-1)
      if (!action) throw new Error('The App Store action does not show')
      return action
    })
    await TestRenderer.act(async () => {
      update.props.onClick?.()
      await Promise.resolve()
    })

    expect(mocks.openURL).toHaveBeenCalledWith('https://apps.apple.com/app/id1')
    expect(Sentry.captureException).toHaveBeenCalledWith(failure)
    await TestRenderer.act(() => { tree.unmount() })
    queryClient.clear()
  })
})
