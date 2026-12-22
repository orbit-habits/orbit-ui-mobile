import React from 'react'
import { StyleSheet, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHELL_CONTENT_MAX_WIDTH } from '@orbit/shared/theme'
import { getStoreName } from '@orbit/shared/utils/store-name'
import { MilestoneShareCard } from '@/components/milestone-share/milestone-share-card'
import { MilestoneCardPreview } from '@/components/milestone-share/milestone-share-dialog'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { testI18n } from '@/__tests__/support/i18n'
import { measureProfileRow } from '@/__tests__/support/profile-row-geometry'
import { __resetTestHostConfig, __setWindowDimensions } from '@/test-mocks/react-native'

const mocks = vi.hoisted(() => ({ language: 'en' }))
vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', async () => import('@/__tests__/support/native-sheet-double'))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))

type Host = Parameters<typeof measureProfileRow>[0]
type Tree = ReactTestRenderer & { toJSON: () => Host | Host[] }

let tree: Tree
afterEach(async () => {
  await act(() => tree.unmount())
  __resetTestHostConfig()
})

const longest = (lines: string[]) => lines.sort((a, b) => b.length - a.length)[0]!

function sheetCopy(sheet: string) {
  const t = testI18n.getFixedT(mocks.language)
  const value = { count: 365, level: 100 }
  const wizard = (key: string) => t(`onboarding.wizard.${key}`)
  const reviews = (['ios', 'android'] as const).flatMap((platform) => ['streakBody', 'levelBody'].map((key) => t(`reviewMoment.${key}`, { ...value, store: getStoreName(platform) })))
  const offers = {
    calendar: () => ({ title: wizard('calendarQuestion'), sentence: wizard('calendarDescription'), primaryLabel: wizard('calendarButton'), secondaryLabel: t('common.later') }),
    import: () => ({ title: wizard('importTitle'), sentence: wizard('importDescription'), primaryLabel: wizard('importButton'), secondaryLabel: wizard('importNotNow') }),
    consent: () => ({ title: t('marketingConsent.prompt.title'), sentence: t('marketingConsent.prompt.body'), primaryLabel: t('marketingConsent.prompt.accept'), secondaryLabel: t('marketingConsent.prompt.decline') }),
    referral: () => ({ orbitState: 'feliz' as const, title: longest([t('referral.prompt.streakTitle', value), t('referral.prompt.levelTitle', value)]), sentence: longest([t('referral.reward.proDays', { proDays: 30 }), t('referral.reward.discount', { discountPercent: 20 }), t('referral.reward.neutral')]), primaryLabel: t('referral.prompt.cta'), secondaryLabel: t('referral.prompt.later') }),
    review: () => ({ orbitState: 'feliz' as const, title: longest([t('reviewMoment.streakTitle', value), t('reviewMoment.levelTitle', value)]), sentence: longest(reviews), primaryLabel: t('reviewMoment.cta'), secondaryLabel: t('reviewMoment.notNow') }),
    milestone: () => ({ orbitState: 'feliz' as const, title: t('milestoneShare.title'), sentence: t('milestoneShare.body'), primaryLabel: t('milestoneShare.share'), secondaryLabel: t('milestoneShare.later') }),
  }
  return offers[sheet === 'achievement' ? 'milestone' : sheet as keyof typeof offers]()
}

function measurable(host: Host, title: string): Host {
  const props = host.props as Host['props'] & { width?: number; height?: number; size?: number; onLayout?: unknown }
  if (host.type === 'Svg') return { type: 'View', props: { testID: props.testID, style: { width: props.width, height: props.height } }, children: null }
  if (host.type === 'QRCode') return { type: 'View', props: { style: { width: props.size, height: props.size } }, children: null }
  return {
    type: host.type,
    props: props.accessibilityLabel === title && props.onLayout ? { ...props, testID: 'sheet-header' } : props,
    children: host.children?.map((child) => typeof child === 'string' ? child : measurable(child, title)) ?? null,
  }
}

async function layOut(title: string, width: number) {
  const measure = () => measureProfileRow(measurable({ type: 'View', props: {}, children: [tree.toJSON()].flat() }, title), width, 1)
  let measured = measure()
  for (let pass = 0; pass < 5; pass += 1) {
    await act(() => {
      for (const node of tree.root.findAll((host) => typeof host.type === 'string' && typeof host.props.onLayout === 'function')) {
        const testID = node.props.accessibilityLabel === title ? 'sheet-header' : node.props.testID as string
        const box = measured.boxes.find((candidate) => candidate.testID === testID)
        if (box) (node.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: box.width, height: box.height } } })
      }
      for (const node of tree.root.findAll((host) => String(host.type) === 'Text' && typeof host.props.onTextLayout === 'function')) {
        const text = measured.texts.find((candidate) => candidate.label === [node.props.children].flat().join(''))
        if (text) (node.props.onTextLayout as (event: unknown) => void)({ nativeEvent: { lines: Array.from({ length: text.lines }, () => ({ height: text.height / text.lines })) } })
      }
    })
    measured = measure()
  }
  return measured
}

const hostStyle = (matches: (props: Record<string, unknown>) => boolean) =>
  StyleSheet.flatten(tree.root.findAll((node) => typeof node.type === 'string' && matches(node.props))[0]!.props.style as StyleProp<ViewStyle & TextStyle>)

const OFFER_ROWS = ['calendar', 'import', 'consent', 'referral', 'review'].flatMap((sheet) => [[320, 568], [360, 640], [375, 667], [412, 915]].map(([width, height]) => ({ sheet, slot: 'sentence', width: width!, height: height! })))
const MILESTONE_ROWS = ['milestone', 'achievement'].flatMap((sheet) => ['sentence', 'share error'].flatMap((slot) => [[320, 568], [375, 667], [412, 915], [1280, 800]].map(([width, height]) => ({ sheet, slot, width: width!, height: height! }))))
const ROWS = [...OFFER_ROWS, ...MILESTONE_ROWS].flatMap((row) => ['en', 'pt-BR'].map((locale) => ({ ...row, locale })))

describe('measured prompt sheet in Yoga', () => {
  it.each(ROWS)('holds one centre line, one button width and no scroll in the $sheet sheet with the $slot at $width by $height in $locale', async ({ sheet, slot, width, height, locale }) => {
    mocks.language = locale
    __setWindowDimensions({ width, height, scale: 1, fontScale: 1 })
    const copy = sheetCopy(sheet)
    const extra = sheet === 'milestone' || sheet === 'achievement'
    const sentence = slot === 'share error' ? testI18n.getFixedT(locale)('milestoneShare.shareError') : copy.sentence
    const variant = sheet === 'achievement' ? { kind: 'achievement' as const, achievementId: 'first_habit', iconKey: 'first_habit', rarity: 'Rare' } : { kind: 'streak' as const, streak: 365 }
    await act(() => {
      tree = create(
        <PromptSheet {...copy} sentenceError={slot === 'share error' ? sentence : undefined} onPrimary={() => {}} onSecondary={() => {}} onClose={() => {}}>
          {extra ? <MilestoneCardPreview><MilestoneShareCard variant={variant} referralUrl="https://app.useorbit.org/r/ORBIT234" /></MilestoneCardPreview> : null}
        </PromptSheet>,
      ) as Tree
    })
    const layoutWidth = Math.min(width, SHELL_CONTENT_MAX_WIDTH)
    const measured = await layOut(copy.title, layoutWidth)
    const box = (testID: string) => measured.boxes.find((candidate) => candidate.testID === testID)!
    const text = (label: string) => measured.texts.find((candidate) => candidate.label === label)!

    const orbits = measured.boxes.filter((candidate) => candidate.testID === 'orbit-mascot' && candidate.width >= 48)
    const inHeader = extra && height <= 700
    const orbitSize = inHeader || height < 624 ? 48 : 96
    expect(orbits.map((orbit) => orbit.width)).toEqual([orbitSize])
    expect(orbits[0]!.bottom <= box('sheet-header').bottom).toBe(inHeader)

    const buttons = measured.controls.filter((control) => control.labels.length > 0)
    const labels = [copy.primaryLabel, copy.secondaryLabel]
    expect(buttons.map((button) => button.labels.join(''))).toEqual(labels)
    expect(new Set(buttons.map((button) => Math.round(button.width))).size).toBe(1)
    expect(buttons.filter((button) => button.startClearance <= 0)).toEqual([])
    expect(labels.map((label) => [text(label).lines, text(label).clipped])).toEqual([[1, false], [1, false]])
    expect(measured.controls.filter((control) => control.accessibilityLabel === testI18n.getFixedT(locale)('common.close'))).toHaveLength(1)

    const column = [orbits[0]!, text(copy.title), text(sentence), ...buttons, ...labels.map(text), ...(extra ? [box('milestone-card-preview'), box('milestone-share-card')] : [])]
    for (const part of column) expect(Math.abs((part.left + part.right) / 2 - layoutWidth / 2)).toBeLessThanOrEqual(1)
    for (const label of [copy.title, sentence]) expect(hostStyle((props) => props.children === label).textAlign).toBe('center')

    const scrollHeight = box('sheet-body-scroll').height
    const maxScrollHeight = Number(hostStyle((props) => props.testID === 'sheet-body-scroll').maxHeight)
    expect(maxScrollHeight).toBeCloseTo(height * 0.85 - 24 - box('sheet-header').height - box('sheet-footer').height)
    expect(scrollHeight).toBeLessThanOrEqual(maxScrollHeight)

    if (!extra) return
    const cardHeight = box('milestone-card-preview').height
    expect(cardHeight).toBeGreaterThan(0)
    if (width === 320) expect(cardHeight).toBeGreaterThanOrEqual(56)
    if (width === 375) expect(cardHeight).toBeGreaterThanOrEqual(120)
  })
})
