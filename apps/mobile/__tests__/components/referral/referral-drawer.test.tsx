import { controlStyle } from '@/__tests__/support/press-feedback'
import { referralCopyCases } from '@orbit/shared/__tests__/referral-copy-fixtures'
import { enableTestFlags } from '@orbit/shared/test-support/flag-state'
import React from 'react'
import { Platform, StyleSheet } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReferralStats } from '@orbit/shared/types/referral'
import { createInstance } from 'i18next'
import ICUCommonJs from 'i18next-icu/cjs'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { renderedText } from '../../support/react-test-renderer'
import { ReferralDrawer } from '@/components/referral/referral-drawer'
import { expectSmallSheetActions, sheetActionsUseActionPair, sheetSlotButtons } from '@/__tests__/support/sheet-slots'
import { sheetTestControls } from '@/__tests__/support/sheet-double'
import { expectCopyStateIcon } from '@/__tests__/support/copy-state-icon'
import { createTokensV2 } from '@/lib/theme'

const TestRenderer = require('react-test-renderer')
const motionState = vi.hoisted(() => ({ reduced: false }))
vi.mock('@/lib/motion', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/motion')>()), usePrefersReducedMotion: () => motionState.reduced }))

const stats: ReferralStats = {
  referralCode: 'ORBIT1',
  referralLink: 'https://useorbit.org/r/ORBIT1',
  successfulReferrals: 1,
  pendingReferrals: 0,
  maxReferrals: 5,
  rewardType: 'discount',
  discountPercent: 20,
}

const mocks = vi.hoisted(() => ({
  locale: '',
  referral: {} as { stats: (Omit<ReferralStats, 'rewardType'> & { rewardType?: string }) | null; isLoading: boolean; isError: boolean; error: Error | null },
  share: vi.fn(),
  setStringAsync: vi.fn().mockResolvedValue(true),
}))

vi.mock('react-native', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Share: { share: mocks.share },
}))

const testI18n = createInstance()
const ICU = typeof ICUCommonJs === 'function' ? ICUCommonJs : ICUCommonJs.default
void testI18n.use(ICU).init({ resources: { en: { translation: en }, 'pt-BR': { translation: ptBR } }, lng: 'en', fallbackLng: 'en', initAsync: false })
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => mocks.locale ? testI18n.getFixedT(mocks.locale)(key, params) : key }) }))
vi.mock('@/lib/use-app-theme', () => ({
  useAppTheme: () => ({ currentScheme: 'purple', currentTheme: 'dark' }),
}))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('expo-clipboard', () => ({ setStringAsync: mocks.setStringAsync }))
vi.mock('@/hooks/use-referral', () => ({
  useReferral: () => ({ ...mocks.referral, referralUrl: 'https://useorbit.org/r/ORBIT1' }),
}))

function renderDrawer() {
  let tree: any
  TestRenderer.act(() => {
    tree = TestRenderer.create(<ReferralDrawer open onClose={vi.fn()} />)
  })
  return tree
}

function slot(tree: any, name: 'SheetBody' | 'SheetActions') {
  return tree.root.findAll((node: any) => node.type === name)[0]
}

async function pressButton(container: any, label: string) {
  const button = container.findAll((node: any) =>
    typeof node.type === 'string' && node.props.accessibilityRole === 'button' && typeof node.props.onPress === 'function'
    && (node.props.accessibilityLabel === label || node.findAll((child: any) => (child.props.label ?? child.props.accessibilityLabel ?? child.props.children) === label).length > 0))[0]
  await TestRenderer.act(async () => {
    button.props.onPress()
    await Promise.resolve()
  })
}

function alerts(container: any): string[] {
  return container
    .findAll((node: any) => typeof node.type === 'string' && node.props.accessibilityRole === 'alert')
    .map((node: any) => node.props.children)
}

describe('ReferralDrawer (mobile)', () => {
  afterEach(() => { Platform.OS = 'android' })
  it('omits coupon claims from the iOS drawer and share message', async () => {
    Platform.OS = 'ios'
    mocks.locale = 'en'
    const tree = renderDrawer()
    expect(renderedText(tree.toJSON())).not.toContain('20%')
    expect(renderedText(tree.toJSON())).toContain(en.referral.reward.neutral)
    await pressButton(slot(tree, 'SheetActions'), en.referral.drawer.share)
    expect(mocks.share).toHaveBeenLastCalledWith({ title: en.referral.share.title, message: `${en.referral.share.neutral} https://useorbit.org/r/ORBIT1` })
  })

  beforeEach(() => {
    mocks.locale = ''
    mocks.referral = { stats, isLoading: false, isError: false, error: null }
    mocks.share.mockReset().mockResolvedValue({ action: 'sharedAction' })
    mocks.setStringAsync.mockReset()
    motionState.reduced = false
  })

  it.each([false, true])('swaps the copy icon through CopyStateIcon on the shared fast duration (reduced motion %s)', async (reducedMotion) => {
    motionState.reduced = reducedMotion
    mocks.setStringAsync.mockResolvedValue(true)
    const tree = renderDrawer()
    const glyph = { reducedMotion, color: createTokensV2('purple', 'dark').fg2, strokeWidth: 2 }
    expectCopyStateIcon(slot(tree, 'SheetBody'), { copied: false, ...glyph })
    await pressButton(slot(tree, 'SheetBody'), 'referral.drawer.copyLink')
    expect(mocks.setStringAsync).toHaveBeenCalledWith('https://useorbit.org/r/ORBIT1')
    expectCopyStateIcon(slot(tree, 'SheetBody'), { copied: true, ...glyph })
    TestRenderer.act(() => { tree.unmount() })
  })

  it('clears the copied reset timer when the drawer unmounts', async () => {
    mocks.setStringAsync.mockResolvedValue(true)
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout')
    const tree = renderDrawer()
    await pressButton(slot(tree, 'SheetBody'), 'referral.drawer.copyLink')
    const resetCallIndex = setTimeoutSpy.mock.calls.findIndex(([, delay]) => delay === 2000)
    expect(resetCallIndex).toBeGreaterThanOrEqual(0)
    const resetTimer = setTimeoutSpy.mock.results[resetCallIndex]?.value
    TestRenderer.act(() => { tree.unmount() })
    expect(clearTimeoutSpy).toHaveBeenCalledWith(resetTimer)
    setTimeoutSpy.mockRestore()
    clearTimeoutSpy.mockRestore()
  })

  it('schedules no copied reset when the copy resolves after the drawer unmounts', async () => {
    let resolveCopy: (copied: boolean) => void = () => {}
    mocks.setStringAsync.mockImplementationOnce(() => new Promise<boolean>((resolve) => { resolveCopy = resolve }))
    const tree = renderDrawer()
    await pressButton(slot(tree, 'SheetBody'), 'referral.drawer.copyLink')
    TestRenderer.act(() => { tree.unmount() })
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout')
    await TestRenderer.act(async () => {
      resolveCopy(true)
      await Promise.resolve()
    })
    expect(setTimeoutSpy.mock.calls.filter(([, delay]) => delay === 2000)).toEqual([])
    setTimeoutSpy.mockRestore()
  })

  it('holds no Orbit line and no live mascot with the guided flows on', () => {
    enableTestFlags('orbit_guided_flows')
    const tree = renderDrawer()
    const root = tree.root as import('react-test-renderer').ReactTestInstance
    expect(root.findAll((node) => node.props['data-orbit-face'] === 'rig')).toHaveLength(0)
    expect(root.findAll((node) => typeof node.props.testID === 'string' && node.props.testID.endsWith('orbit-line'))).toHaveLength(0)
    TestRenderer.act(() => { tree.unmount() })
  })

  it.each([false, true])('presses the copy button through MotionPressable on the shared press timing (reduced motion %s)', (reducedMotion) => {
    motionState.reduced = reducedMotion
    const tree = renderDrawer()
    const host = () => slot(tree, 'SheetBody').findAll((node: any) => typeof node.type === 'string' && node.props.accessibilityLabel === 'referral.drawer.copyLink')[0]
    const paint = (pressed: boolean) => controlStyle(host() as never, pressed)
    expect(paint(false)).toMatchObject({ transform: [{ scale: 1 }] })
    TestRenderer.act(() => { host().props.onPressIn?.() })
    expect(paint(true)).toMatchObject({ backgroundColor: createTokensV2('purple', 'dark').bgHover, transform: [{ scale: reducedMotion ? 1 : 0.96 }] })
    TestRenderer.act(() => { host().props.onPressOut?.() })
    expect(paint(false)).toMatchObject({ transform: [{ scale: 1 }] })
    TestRenderer.act(() => { tree.unmount() })
  })

  it.each(['en', 'pt-BR'])('describes the real Pro-days offer and shares it in %s', async (locale) => {
    mocks.locale = locale
    mocks.referral.stats = { ...stats, successfulReferrals: 8, rewardType: 'pro_days', proDaysPerReferral: 7, discountPercent: 23 }
    const tree = renderDrawer()
    const output = renderedText(tree.toJSON())
    expect(output).toContain(locale === 'en'
      ? 'Invite someone to create an account with your link. If they log habits on three different days in their first week, you can earn 7 days of Pro.'
      : 'Convide alguém a criar uma conta pelo seu link. Se a pessoa registrar hábitos em três dias diferentes na primeira semana, você pode ganhar 7 dias de Pro.')
    expect(output).not.toMatch(/23%|Coupons earned|Cupons ganhos|56/)
    await pressButton(slot(tree, 'SheetActions'), testI18n.getFixedT(locale)('referral.drawer.share'))
    expect(mocks.share).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining(locale === 'en' ? 'I can earn 7 days of Pro.' : 'Eu posso ganhar 7 dias de Pro.') }))
  })

  it('shows a failed share in the pinned footer, beside Share', async () => {
    mocks.share.mockRejectedValueOnce(new Error('share failed'))
    const tree = renderDrawer()

    await pressButton(slot(tree, 'SheetActions'), 'referral.drawer.share')

    expect(alerts(slot(tree, 'SheetActions'))).toEqual(['referral.drawer.actionFailed'])
    expect(alerts(slot(tree, 'SheetBody'))).toEqual([])
  })

  it('shows a failed copy in the body, beside the link', async () => {
    mocks.setStringAsync.mockImplementationOnce(() => {
      throw new Error('denied')
    })
    const tree = renderDrawer()

    await pressButton(slot(tree, 'SheetBody'), 'referral.drawer.copyLink')

    expect(alerts(slot(tree, 'SheetBody'))).toEqual(['referral.drawer.actionFailed'])
    expect(alerts(slot(tree, 'SheetActions'))).toEqual([])
  })

  it('pins Share in the sheet footer and keeps only the copy control in the body', () => {
    const tree = renderDrawer()

    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual(['common.cancel', 'referral.drawer.share'])
    expectSmallSheetActions(tree.root)
    expect(sheetActionsUseActionPair(tree.root)).toBe(true)
    expect(sheetSlotButtons(tree.root, 'SheetBody')).toEqual(['referral.drawer.copyLink'])
  })

  it('cancels through the sheet host without sharing', async () => {
    const onClose = vi.fn()
    let tree: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<ReferralDrawer open onClose={onClose} />) })
    await pressButton(slot(tree, 'SheetActions'), 'common.cancel')
    expect(onClose).toHaveBeenCalledOnce()
    expect(mocks.share).not.toHaveBeenCalled()
  })

  it('closes through its native dismissal when the owner turns open false, without running onClose', () => {
    const onClose = vi.fn()
    let tree!: ReturnType<typeof TestRenderer.create>
    TestRenderer.act(() => { tree = TestRenderer.create(<ReferralDrawer open onClose={onClose} />) })
    sheetTestControls.defer(true)
    try {
      TestRenderer.act(() => { tree.update(<ReferralDrawer open={false} onClose={onClose} />) })
      expect(sheetTestControls.isDismissPending).toBe(true)
      expect(tree.root.findAll((node: { type: unknown }) => node.type === 'Sheet')).toHaveLength(1)
      TestRenderer.act(() => { sheetTestControls.completeDismissal() })
      expect(tree.root.findAll((node: { type: unknown }) => node.type === 'Sheet')).toHaveLength(0)
      expect(onClose).not.toHaveBeenCalled()
    } finally {
      sheetTestControls.defer(false)
    }
  })

  it.each([
    ['loading', { stats: null, isLoading: true, isError: false, error: null }],
    ['failed', { stats: null, isLoading: false, isError: true, error: new Error('unavailable') }],
  ] as const)('offers no Share while the referral is %s', (_state, referral) => {
    mocks.referral = { ...referral }
    const tree = renderDrawer()

    expect(sheetSlotButtons(tree.root, 'SheetActions')).toEqual([])
  })
  it('shows the loaded layout as one busy skeleton, never a spinner, while the referral loads', () => {
    mocks.referral = { stats: null, isLoading: true, isError: false, error: null }
    const tree = renderDrawer()
    const loading = tree.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => node.type === 'View' && node.props.testID === 'referral-skeleton')
    expect(loading).toHaveLength(1)
    expect(loading[0]!.props).toMatchObject({ accessible: true, accessibilityRole: 'progressbar', accessibilityLabel: 'common.loading', accessibilityState: { busy: true } })
    expect(loading[0]!.findAll((node: { type: unknown; props: Record<string, unknown> }) => node.type === 'View' && node.props.testID === 'settings-skeleton-row')).toHaveLength(2)
    expect(loading[0]!.findAll((node: { type: unknown; props: Record<string, unknown> }) => node.type === 'View' && node.props.testID === 'skeleton-unit-fill')).toHaveLength(1)
    expect(tree.root.findAll((node: { type: unknown }) => node.type === 'ActivityIndicator')).toHaveLength(0)
  })
  it.each(referralCopyCases)('shows exact $locale reward prose and shares its matching offer', async ({ locale, stats: rewardStats, invitation, explanation }) => {
    mocks.locale = locale
    mocks.referral.stats = { ...stats, successfulReferrals: 8, ...rewardStats }
    const tree = renderDrawer()
    expect(renderedText(tree.toJSON())).toContain(explanation)
    expect(renderedText(tree.toJSON())).toContain((locale === 'en' ? en : ptBR).referral.reward.eligibility)
    await pressButton(slot(tree, 'SheetActions'), (locale === 'en' ? en : ptBR).referral.drawer.share)
    expect(mocks.share).toHaveBeenLastCalledWith({ title: (locale === 'en' ? en : ptBR).referral.share.title, message: `${invitation} https://useorbit.org/r/ORBIT1` })
  })

  it.each([undefined, 'future_reward', 'pro_days'])('keeps a loaded unknown or incomplete reward nonnumeric, kind %s', async (rewardType) => {
    mocks.locale = 'en'
    mocks.referral.stats = { ...stats, rewardType, discountPercent: 23 }
    const tree = renderDrawer()
    expect(renderedText(tree.toJSON())).toContain('Share your link to invite someone to Orbit.')
    expect(renderedText(tree.toJSON())).not.toMatch(/23%|Coupons earned/)
    await pressButton(slot(tree, 'SheetActions'), en.referral.drawer.share)
    expect(mocks.share).toHaveBeenLastCalledWith({ title: en.referral.share.title, message: 'Join me on Orbit. https://useorbit.org/r/ORBIT1' })
  })

})
