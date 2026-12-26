import React from 'react'
import { View } from 'react-native'
import { act, create } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { profileKeys } from '@orbit/shared/query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { measureSafeArea, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { testI18n } from '@/__tests__/support/i18n'
import type { GuidedStepUpState } from '@orbit/shared/utils'
import { GuidedStepUp } from '@/components/auth/guided-step-up'

const mocks = vi.hoisted(() => ({ language: 'pt-BR' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))

const HEIGHT = 780
let tree: GeometryTree | null = null
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = null })

const noop = () => {}
function clientWithProfile() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(profileKeys.detail(), { name: 'Ada', email: 'ada.lovelace@example.com' })
  return client
}
const challenge = { kind: 'challenge', checking: false, code: '', codeFocusRequest: undefined, cooldownSeconds: 42, email: 'ada.lovelace@example.com', expired: false, onCancel: noop, onCodeChange: noop, onConfirm: noop, onResend: noop, requestError: null, requesting: false } as const
const states: Record<string, { stepKey: string; state: GuidedStepUpState }> = {
  'code question': { stepKey: 'code', state: challenge },
  'expired code': { stepKey: 'expired', state: { ...challenge, expired: true } },
  'attempts ran out': { stepKey: 'exhausted', state: { kind: 'exhausted', backLabel: 'Voltar', lockSeconds: 754, onBack: noop } },
  'account closes': { stepKey: 'done', state: { kind: 'success', scheduledAt: '2026-09-24T03:00:00Z', deletionDate: '24 de setembro de 2026', showProNotice: true, onSignOut: noop } },
}

describe.each([320, 360, 384, 412])('the guided step-up screen at %i px', (width) => {
  it.each(Object.keys(states).flatMap((name) => (['pt-BR', 'en'] as const).map((language) => ({ name, language }))))('keeps the title above its buttons, whole inside the window, in $name in $language', async ({ name, language }) => {
    mocks.language = language
    const { state } = states[name]!
    __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
    await act(() => { tree = create(<QueryClientProvider client={clientWithProfile()}><View style={{ width, height: HEIGHT }}><GuidedStepUp operation="delete" state={state} /></View></QueryClientProvider>) })
    const boxes = measureSafeArea(tree!.toJSON(), (host) => host.props.accessibilityRole === 'header' ? 'title' : host.props.accessibilityRole === 'button' ? 'button' : undefined, { width, height: HEIGHT })
    const title = boxes.get('title')!
    const button = boxes.get('button')!
    expect(title.top).toBeGreaterThanOrEqual(0)
    expect(title.left).toBeGreaterThanOrEqual(0)
    expect(title.left + title.width).toBeLessThanOrEqual(width)
    expect(button.left).toBeGreaterThanOrEqual(0)
    expect(button.left + button.width).toBeLessThanOrEqual(width)
    expect(button.bottom).toBeLessThanOrEqual(HEIGHT)
    expect(title.bottom).toBeLessThanOrEqual(button.top)
  })
})
