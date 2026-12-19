import React from 'react'
import * as Sentry from '@sentry/react-native'
import { describe, expect, it, vi } from 'vitest'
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

vi.mock('@/hooks/use-version-check', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-version-check')>(),
  useVersionCheck: () => ({
    updateAvailable: true,
    forceUpdate: false,
    latestVersion: '1.4.0',
    currentVersion: '1.3.27',
    iosStoreUrl: 'https://apps.apple.com/app/id1',
  }),
}))

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))

describe('VersionUpdateDrawer App Store link', () => {
  it('reports a link that does not open to Sentry', async () => {
    const failure = new Error('no handler for the link')
    mocks.openURL.mockRejectedValueOnce(failure)
    let tree!: TestTree
    await TestRenderer.act(() => { tree = TestRenderer.create(<VersionUpdateDrawer suppressed={false} />) })

    const update = tree.root.findAll((node) => typeof node.props.onClick === 'function' &&
      node.findAll((child) => child.type === 'Text' && child.props.children === 'versionUpdate.updateCta').length > 0).at(-1)
    await TestRenderer.act(async () => {
      update?.props.onClick?.()
      await Promise.resolve()
    })

    expect(mocks.openURL).toHaveBeenCalledWith('https://apps.apple.com/app/id1')
    expect(Sentry.captureException).toHaveBeenCalledWith(failure)
    await TestRenderer.act(() => { tree.unmount() })
  })
})
