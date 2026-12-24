import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pressable } from 'react-native'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import { ListRow } from '@/components/ui/list-row'
import { createTokensV2 } from '@/lib/theme'

const TestRenderer = require('react-test-renderer')

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => {
      const messages: Record<string, string> = {
        'settings.notifications.deniedNative': ptBr.settings.notifications.deniedNative,
        'settings.notifications.syncFailed': ptBr.settings.notifications.syncFailed,
        'settings.notifications.tokenMissing': ptBr.settings.notifications.tokenMissing,
        'settings.notifications.openSettings': ptBr.settings.notifications.openSettings,
      }
      return messages[key] ?? key
    },
  }),
}))

let tree: ReturnType<typeof TestRenderer.create>

afterEach(() => {
  TestRenderer.act(() => tree.unmount())
})

function render(permissionStatus: 'denied' | 'granted', registrationStatus: 'idle' | 'permission-denied' | 'sync-failed' | 'token-missing', onOpenSettings = vi.fn()) {
  const tokens = createTokensV2('orange', 'dark')
  TestRenderer.act(() => {
    tree = TestRenderer.create(<PushDevicesRow
      tokens={tokens} count={0} max={5} currentDeviceRegistered={false}
      supported loading={false} error={false} permissionStatus={permissionStatus} registrationStatus={registrationStatus}
      onToggle={vi.fn()} onOpenSettings={onOpenSettings} onRetry={vi.fn()}
    />)
  })
  return tree.root.findByType(ListRow).props.description as string | undefined
}

describe('push device feedback', () => {
  it.each(['idle', 'permission-denied', 'sync-failed', 'token-missing'] as const)('explains denied permission under the row with %s and opens settings', (registrationStatus) => {
    const onOpenSettings = vi.fn()
    expect(render('denied', registrationStatus, onOpenSettings)).toBeTruthy()
    const action = tree.root.findAllByType(Pressable).find(
      (node: { props: { accessibilityRole?: string; accessibilityLabel?: string } }) =>
        node.props.accessibilityRole === 'button' && node.props.accessibilityLabel === ptBr.settings.notifications.openSettings,
    )!
    expect(action).toBeDefined()
    TestRenderer.act(() => action.props.onPress())
    expect(onOpenSettings).toHaveBeenCalledOnce()
  })

  it.each([
    ['sync-failed', ptBr.settings.notifications.syncFailed],
    ['token-missing', ptBr.settings.notifications.tokenMissing],
  ] as const)('says %s under the row and offers no settings link', (registrationStatus, message) => {
    expect(render('granted', registrationStatus)).toBe(message)
    expect(tree.root.findAllByType(Pressable).some(
      (node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === ptBr.settings.notifications.openSettings,
    )).toBe(false)
  })

  it('says that notifications are blocked in the system settings', () => {
    expect(render('denied', 'permission-denied')).toBe(ptBr.settings.notifications.deniedNative)
  })
})
