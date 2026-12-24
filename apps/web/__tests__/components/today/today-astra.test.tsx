import { IntlMessageFormat } from 'intl-messageformat'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { launchChrome, closeChrome } from '@/__tests__/support/chromium'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { RouterContext } from 'next/dist/shared/lib/router-context.shared-runtime'
import type { NextRouter } from 'next/router'
import { createMockProactiveItem } from '@orbit/shared/__tests__/factories'
import { formatAPIDateInTimeZone } from '@orbit/shared/utils'
import ptBr from '@orbit/shared/i18n/pt-BR.json'
import type { ProactiveItem } from '@orbit/shared/types'
import { TodayAstra } from '@/components/today/today-astra'
import { useUIStore } from '@/stores/ui-store'
import { contrastOnSurface } from '@orbit/shared/__tests__/contrast'

interface TodayAstraMocks {
  portuguese: boolean
  item: ProactiveItem | null
  markRead: ReturnType<typeof vi.fn<(id: string) => void>>
  profile: { id: string; timeZone: string; lastCompletionDate?: string | null; aiMessagesUsed?: number; aiMessagesLimit?: number }
}

const mocks = vi.hoisted((): TodayAstraMocks => ({
  portuguese: false,
  item: null,
  markRead: vi.fn(),
  profile: { id: 'profile', timeZone: 'UTC' },
}))

function portugueseTranslation(key: string, values?: { days: number }) {
  const leaf = key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown>)[part], ptBr)
  if (typeof leaf !== 'string') throw new Error('Expected a translation leaf')
  return String(new IntlMessageFormat(leaf, 'pt-BR').format(values))
}

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, values?: { days: number }) =>
    mocks.portuguese
      ? portugueseTranslation(key, values)
      : values ? `${key}:${values.days}` : key,
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { hasProAccess: true, aiSummaryEnabled: false, ...mocks.profile }, isPending: false, isError: false }),
}))
vi.mock('@/hooks/use-proactive-item', () => ({
  useProactiveItem: () => ({ item: mocks.item, openItem: (item: ProactiveItem) => {
    mocks.markRead(item.id)
    useUIStore.getState().setAstraConversationOpen(true)
  } }),
}))

function renderTodayAstra() {
  return render(<TodayAstra today={formatAPIDateInTimeZone(new Date(), mocks.profile.timeZone)} isTodaySelected suppressed={false} />)
}

describe('web Today Astra', () => {
  it.each([
    ['proactive', 'Check in', 'todayAstra.openConversation'],
    ['elapsed', 'todayAstra.returningElapsed:3', 'todayAstra.viewProgress'],
    ['bounded', 'todayAstra.returningBounded', 'todayAstra.viewProgress'],
  ])('makes the %s sentence the whole row target with a destination description', (variant, sentence, destination) => {
    mocks.profile.lastCompletionDate = variant === 'bounded' ? '2026-07-29' : '2026-08-26'
    if (variant === 'proactive') mocks.item = createMockProactiveItem({
      text: sentence,
    })
    const { container } = renderTodayAstra()
    const action = screen.getByRole(variant === 'proactive' ? 'button' : 'link', { name: sentence })
    expect(container.querySelectorAll('button, a')).toHaveLength(1)
    expect(action).toHaveAccessibleDescription(destination)
    expect(action.textContent).toBe(sentence)
    expect(action.querySelector('button, a')).toBeNull()
    if (variant === 'proactive') {
      fireEvent.click(action)
      expect(mocks.markRead).toHaveBeenCalledWith(mocks.item!.id)
      expect(useUIStore.getState().astraConversationOpen).toBe(true)
    } else {
      expect(action).toHaveAttribute('href', '/progress')
      expect(mocks.markRead).not.toHaveBeenCalled()
      expect(useUIStore.getState().astraConversationOpen).toBe(false)
    }
  })

  beforeEach(() => {
    vi.restoreAllMocks()
    mocks.portuguese = false
    mocks.item = null
    mocks.markRead.mockReset()
    mocks.profile = { id: 'profile', timeZone: 'UTC' }
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T12:00:00Z'))
    useUIStore.setState({ astraConversationOpen: false })
    document.getElementById('today-composer-slot')?.remove()
  })

  function appendComposerSlot() {
    const slot = document.createElement('div')
    slot.id = 'today-composer-slot'
    document.body.append(slot)
    return slot
  }

  it('keeps the proactive sentence as the one conversation target, with no glyph beside it', () => {
    mocks.portuguese = true
    mocks.item = createMockProactiveItem({
      text: 'Sua rotina mudou. Vamos conversar?',
    })
    renderTodayAstra()
    const targets = [...document.querySelectorAll('[aria-describedby]')].filter((element) => document.getElementById(element.getAttribute('aria-describedby')!)?.textContent === ptBr.todayAstra.openConversation)
    expect(targets, 'the sentence is the one target that opens the conversation').toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Sua rotina mudou. Vamos conversar?' })).toHaveAccessibleDescription(ptBr.todayAstra.openConversation)
  })

  it('leaves the retired Today composer slot empty', () => {
    const slot = appendComposerSlot()

    renderTodayAstra()

    expect(slot).toBeEmptyDOMElement()
  })

  it('renders no proactive row when there is no unread check-in', () => {
    const { container } = renderTodayAstra()

    expect(container).toBeEmptyDOMElement()
  })

  it.each([
    ['three-day completion', '2026-08-26', 'todayAstra.returningElapsed:3'],
    ['four-day completion', '2026-08-25', 'todayAstra.returningElapsed:4'],
    ['window boundary', '2026-07-30', 'todayAstra.returningElapsed:30'],
    ['gap beyond the window', '2026-07-29', 'todayAstra.returningBounded'],
  ])('shows the profile interval for %s', (_scenario, lastCompletionDate, expected) => {
    mocks.profile = { id: 'profile', timeZone: 'UTC', lastCompletionDate }

    renderTodayAstra()

    expect(screen.getByText(expected, { exact: false })).toBeInTheDocument()
  })

  it.each([null, undefined])('shows no interval for %s completion', (lastCompletionDate) => {
    mocks.profile = { id: 'profile', timeZone: 'UTC', lastCompletionDate }

    const { container } = renderTodayAstra()

    expect(container).toBeEmptyDOMElement()
  })

  it('links to Progress from the returning line without marking a notification read', () => {
    mocks.profile = { id: 'profile', timeZone: 'UTC', lastCompletionDate: '2026-08-26' }

    renderTodayAstra()
    expect(screen.getByRole('link', { name: 'todayAstra.returningElapsed:3' })).toHaveAttribute('href', '/progress')

    expect(mocks.markRead).not.toHaveBeenCalled()
    expect(useUIStore.getState().astraConversationOpen).toBe(false)
  })

  it('routes the returning Progress action in-app without document navigation', () => {
    mocks.profile = { id: 'profile', timeZone: 'UTC', lastCompletionDate: '2026-08-26' }
    const push = vi.fn()
    const router = {
      pathname: '/', asPath: '/', push, prefetch: vi.fn(), beforePopState: vi.fn(),
    } as unknown as NextRouter

    render(
      <RouterContext.Provider value={router}>
        <TodayAstra today={formatAPIDateInTimeZone(new Date(), mocks.profile.timeZone)} isTodaySelected suppressed={false} />
      </RouterContext.Provider>,
    )

    const action = screen.getByRole('link', { name: 'todayAstra.returningElapsed:3' })
    expect(action).toHaveAttribute('href', '/progress')
    const click = fireEvent.click(action)

    expect(click).toBe(false)
    expect(push).toHaveBeenCalledWith('/progress', '/progress', {
      shallow: undefined, locale: undefined, scroll: true,
    })
  })

  it.each(['offline', 'quota exhausted'])('keeps Progress available when %s', (state) => {
    mocks.profile = {
      id: 'profile', timeZone: 'UTC', lastCompletionDate: '2026-08-26',
      aiMessagesUsed: state === 'quota exhausted' ? 10 : 0, aiMessagesLimit: 10,
    }
    if (state === 'offline') vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

    renderTodayAstra()

    expect(screen.getByText('todayAstra.returningElapsed:3', { exact: false })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'todayAstra.returningElapsed:3' })).toHaveAttribute('href', '/progress')
  })

  it('renders a proactive check-in and opens its conversation', () => {
    mocks.item = createMockProactiveItem({ text: 'Check in' })

    renderTodayAstra()

    expect(screen.getByText(/Check in/)).toBeInTheDocument()
    const action = screen.getByRole('button', { name: 'Check in' })
    fireEvent.click(action)
    expect(mocks.markRead).toHaveBeenCalledWith(mocks.item!.id)
    expect(useUIStore.getState().astraConversationOpen).toBe(true)
  })

  it.each(['offline', 'quota exhausted'])('keeps the fetched item available when %s', (state) => {
    mocks.profile = { id: 'profile', timeZone: 'UTC', aiMessagesUsed: state === 'quota exhausted' ? 10 : 0, aiMessagesLimit: 10 }
    mocks.item = createMockProactiveItem()
    if (state === 'offline') vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    renderTodayAstra()
    expect(screen.getByRole('button', { name: mocks.item.text })).toBeEnabled()
  })

  it.each(['proactive', 'elapsed', 'bounded'])('keeps the pt-BR %s variant within two lines at 320 and grows at 200% text in both themes', async (variant) => {
    const cssPath = resolve(process.cwd(), 'app/globals.css')
    const stylesheet = await postcss([tailwind()]).process(readFileSync(cssPath, 'utf8'), { from: cssPath })
    vi.useRealTimers()
    const launch = launchChrome()
    try {
      const browser = await launch
      const page = await browser.newPage()
      await page.setViewportSize({ width: 320, height: 800 })
      mocks.profile.lastCompletionDate = variant === 'proactive' ? null
        : new Date(Date.now() - (variant === 'elapsed' ? 3 : 31) * 86_400_000).toISOString().slice(0, 10)
      mocks.item = variant === 'proactive' ? createMockProactiveItem({
        text: 'Sua rotina mudou. Vamos conversar sobre os hábitos que você quer retomar e organizar os próximos passos?',

      }) : null
      mocks.portuguese = true
      const { container, unmount } = renderTodayAstra()
      for (const mode of ['dark', 'light'] as const) {
        const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([name, value]) => `${name}:${value};`).join('')
        for (const fontSize of [14, 28]) {
          await page.mouse.move(0, 0)
          await page.setContent(`<html class="${mode}" lang="pt-BR"><style>${stylesheet.css}:root{${variables}}.today-quiet-line{font-size:${fontSize}px}</style><body>${container.innerHTML}</body></html>`)
          await loadAppFonts(page)
          const action = page.getByRole(variant === 'proactive' ? 'button' : 'link')
          const appearance = await action.evaluate((element) => {
            const style = getComputedStyle(element)
            const sentence = element.querySelector<HTMLElement>('.today-quiet-sentence')!
            const sentenceStyle = getComputedStyle(sentence)
            const target = element.getBoundingClientRect()
            const prose = sentence.getBoundingClientRect()
            return {
              height: target.height, width: target.width, left: target.left, right: target.right,
              background: style.backgroundColor, boxShadow: style.boxShadow, glyphs: element.querySelectorAll('svg').length,
              textColor: sentenceStyle.color, canvas: getComputedStyle(document.body).backgroundColor,
              proseHeight: prose.height, lineHeight: parseFloat(sentenceStyle.lineHeight), proseLeft: prose.left, proseRight: prose.right,
              clamp: sentenceStyle.webkitLineClamp, whole: sentence.scrollHeight <= sentence.clientHeight + 1,
              fullText: sentence.textContent, name: element.getAttribute('aria-label'),
              overflow: document.documentElement.scrollWidth > window.innerWidth,
            }
          })
          expect(appearance).toMatchObject({ width: 320, left: 0, right: 320, background: 'rgba(0, 0, 0, 0)', boxShadow: 'none', glyphs: 0, clamp: '2', overflow: false })
          expect(appearance.proseLeft, 'the sentence keeps the side margin').toBeGreaterThanOrEqual(22)
          expect(appearance.proseRight).toBeLessThanOrEqual(320 - 22 + 0.5)
          expect(appearance.height).toBeGreaterThanOrEqual(44)
          expect(appearance.proseHeight).toBeLessThanOrEqual(Math.max(appearance.lineHeight * 2, 2 * 16 * 1.4) + 0.01)
          expect(appearance.name).toBe(appearance.fullText)
          if (fontSize === 28) expect(appearance.height).toBeGreaterThan(44)
          expect(contrastOnSurface(appearance.textColor, [appearance.canvas])).toBeGreaterThanOrEqual(4.5)
          await page.keyboard.press('Tab')
          expect(await action.evaluate((element) => document.activeElement === element)).toBe(true)
          expect(await action.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid')
        }
      }
      unmount()
      await page.close()
    } finally {
      await closeChrome(launch)
    }
  })
})
