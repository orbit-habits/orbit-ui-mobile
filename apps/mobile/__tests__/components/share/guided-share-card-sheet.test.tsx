import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactTestInstance, ReactTestRenderer } from 'react-test-renderer'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockRecap, createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import type { RecapSharePeriod } from '@orbit/shared/utils'
import { testI18n } from '@/__tests__/support/i18n'
import { renderedText } from '@/__tests__/support/react-test-renderer'
import { ShareCardEntryButton } from '@/components/share/share-card-entry-button'
import { ShareCardSheet } from '@/components/share/share-card-sheet'
import { __setWindowDimensions } from '@/test-mocks/react-native'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

const mocks = vi.hoisted(() => ({
  reducedMotion: false,
  share: vi.fn(), download: vi.fn(), resetFeedback: vi.fn(), refetch: vi.fn(),
  isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false,
  canShareFiles: true, savedFileName: null as string | null,
}))

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('@/lib/motion', async (original) => ({ ...await original<typeof import('@/lib/motion')>(), usePrefersReducedMotion: () => mocks.reducedMotion }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => ({ stats: null, isError: false }) }))
vi.mock('@/hooks/use-wrapped', () => ({ useWrapped: (period: RecapSharePeriod) => ({
  recap: createMockRecap({ period, metrics: createMockRetrospectiveMetrics({ activeDays: mocks.isEmpty ? 0 : 5, totalCompletions: mocks.isEmpty ? 0 : 40, completionRate: mocks.isEmpty ? 0 : 73.5 }) }),
  isLoading: mocks.isLoading, isError: mocks.isError, refetch: mocks.refetch,
}) }))
vi.mock('@/hooks/use-share-card', () => ({
  useShareCard: () => ({
    shareRef: { current: null }, isSharing: mocks.isSharing, hasError: mocks.hasError, savedFileName: mocks.savedFileName,
    canShareFiles: mocks.canShareFiles, share: mocks.share, download: mocks.download, resetFeedback: mocks.resetFeedback,
  }),
}))

const LOCALES = [{ locale: 'pt-BR', copy: ptBR.shareCard }, { locale: 'en', copy: en.shareCard }] as const
const PERIODS = ['week', 'month', 'year'] as const

let tree: ReactTestRenderer | null = null

async function renderSheet(locale: 'pt-BR' | 'en' = 'pt-BR') {
  await testI18n.changeLanguage(locale)
  await renderer.act(() => { tree = renderer.create(<ShareCardSheet onClose={vi.fn()} />) })
  return tree!
}

const hosts = (root: ReactTestRenderer): ReactTestInstance[] => root.root.findAll((node) => typeof node.type === 'string')
const byTestId = (root: ReactTestRenderer, testID: string) => hosts(root).filter((node) => node.props.testID === testID)
const texts = (root: ReactTestRenderer) => hosts(root).filter((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children))
const nameOf = (node: ReactTestInstance) => typeof node.props.accessibilityLabel === 'string'
  ? node.props.accessibilityLabel
  : node.findAll((child) => String(child.type) === 'Text').map((child) => renderedText(child.props.children)).join(' ')
const control = (root: ReactTestRenderer, name: string) => {
  const found = hosts(root).find((node) => String(node.type) === 'Pressable' && node.props.accessibilityRole === 'button' && nameOf(node) === name)
  if (!found) throw new Error(`No control named ${name}`)
  return found
}
const press = (node: ReactTestInstance) => renderer.act(() => { (node.props.onPress as () => void)() })
const options = (root: ReactTestRenderer) => hosts(root).filter((node) => node.props.accessibilityRole === 'radio')
const cardTexts = (root: ReactTestRenderer) => byTestId(root, 'share-card')[0]!.findAll((node) => String(node.type) === 'Text').map((node) => renderedText(node.props.children))
const sheetTitle = (root: ReactTestRenderer) => byTestId(root, 'moment-overlay')[0]!.props.accessibilityLabel as string

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(mocks, { reducedMotion: false, isLoading: false, isError: false, isEmpty: false, isSharing: false, hasError: false, canShareFiles: true, savedFileName: null })
  __setWindowDimensions({ width: 360, height: 800, scale: 1, fontScale: 1 })
})

afterEach(async () => {
  await renderer.act(() => { tree?.unmount() })
  tree = null
})

describe('the share card sheet on the phone', () => {
  it.each(LOCALES)('uses the period question as the heading and offers exactly three periods that change the preview in $locale', async ({ locale, copy }) => {
    const root = await renderSheet(locale)

    expect(sheetTitle(root)).toBe(copy.periodQuestion)
    expect(hosts(root).find((node) => node.props.accessibilityRole === 'radiogroup')!.props.accessibilityLabel).toBe(copy.periodQuestion)
    expect(options(root).map(nameOf)).toEqual(PERIODS.map((period) => copy.periods[period]))
    expect(options(root)[0]!.props.accessibilityState).toMatchObject({ checked: true })

    for (const [index] of PERIODS.entries()) {
      await press(options(root)[index]!)
      expect(options(root)[index]!.props.accessibilityState).toMatchObject({ checked: true })
      expect(byTestId(root, 'share-card')).toHaveLength(1)
    }
    expect(mocks.resetFeedback).toHaveBeenCalledTimes(PERIODS.length - 1)
  })

  it('keeps preview, share and download, and the saved feedback', async () => {
    mocks.savedFileName = 'orbit-recap.png'
    const root = await renderSheet()

    expect(cardTexts(root)).toContain('74%')
    await press(control(root, ptBR.shareCard.share))
    expect(mocks.share).toHaveBeenCalledWith(expect.objectContaining({ shareTitle: ptBR.shareCard.shareTitle, url: createMockRecap().shareDeepLink }))
    await press(control(root, ptBR.shareCard.download))
    expect(mocks.download).toHaveBeenCalledOnce()
    expect(texts(root)).toContain(ptBR.shareCard.saved.replace('{file}', 'orbit-recap.png'))
  })

  it('shows no error text after a share that the person cancels', async () => {
    const root = await renderSheet()

    await press(control(root, ptBR.shareCard.share))
    expect(texts(root)).not.toContain(ptBR.shareCard.shareError)
  })

  it('shows the current failure message after a share that fails', async () => {
    mocks.hasError = true
    const root = await renderSheet()

    expect(texts(root)).toContain(ptBR.shareCard.shareError)
  })

  it.each(LOCALES)('keeps the title and shows the empty sentence in $locale', async ({ locale, copy }) => {
    mocks.isEmpty = true
    const root = await renderSheet(locale)

    expect(sheetTitle(root)).toBe(copy.periodQuestion)
    expect(texts(root)).toContain(copy.empty)
    expect(byTestId(root, 'share-card')).toHaveLength(0)
  })

  it('shows the load error, and retry reads the recap again', async () => {
    mocks.isError = true
    const root = await renderSheet()

    const error = byTestId(root, 'share-error')[0]!
    expect(error.findAll((node) => node.props.accessibilityRole === 'alert' && renderedText(node.props.children) === ptBR.shareCard.error).length).toBeGreaterThan(0)
    await press(control(root, ptBR.common.retry))
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })

  it('keeps the loading skeleton and stops the period options during a capture', async () => {
    mocks.isLoading = true
    const loading = await renderSheet()
    expect(hosts(loading).some((node) => node.props.accessibilityRole === 'progressbar' && node.props.accessibilityLabel === ptBR.shareCard.loading)).toBe(true)
    await renderer.act(() => { loading.unmount() })
    tree = null

    Object.assign(mocks, { isLoading: false, isSharing: true })
    const root = await renderSheet()
    for (const option of options(root)) expect(option.props.accessibilityState).toMatchObject({ disabled: true })
  })

  it.each(['row', 'button'] as const)('opens the sheet from the share entry %s', async (variant) => {
    await testI18n.changeLanguage('pt-BR')
    await renderer.act(() => { tree = renderer.create(<ShareCardEntryButton variant={variant} />) })
    const root = tree!

    expect(options(root)).toHaveLength(0)
    await press(control(root, ptBR.shareCard.entry))
    expect(sheetTitle(root)).toBe(ptBR.shareCard.periodQuestion)
    expect(options(root)).toHaveLength(3)
    expect(byTestId(root, 'share-card')).toHaveLength(1)
  })
})
