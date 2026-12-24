import { describe, it, expect, vi, beforeEach, beforeAll, afterAll } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { createTranslator } from 'next-intl'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

const visibleLocale = vi.hoisted(() => ({ language: '' }))

vi.mock('next-intl', async (importOriginal) => ({
  ...await importOriginal<typeof import('next-intl')>(),
  useTranslations: () => visibleLocale.language
    ? createTranslator({ locale: visibleLocale.language, messages: visibleLocale.language === 'pt-BR' ? ptBR : en })
    : (key: string) => key,
}))

import { SelectionTray } from '@/components/habits/selection-tray'
import { SelectTop } from '@/components/today/today-top'
import { HabitListEmptyState } from '@/components/habits/habit-list/empty-state'

function renderBar(overrides: Partial<Parameters<typeof SelectionTray>[0]> = {}) {
  const props = {
    selectedCount: 2,
    onBulkLog: vi.fn(),
    onBulkSkip: vi.fn(),
    onBulkMove: vi.fn(),
    onBulkDelete: vi.fn(),
    ...overrides,
  }
  render(<SelectionTray {...props} />)
  return props
}

describe('SelectionTray', () => {
  it('omits Skip for an all-General selection', () => {
    renderBar({ selectedCount: 2, skippableCount: 0 })
    expect(screen.queryByRole('button', { name: 'habits.bulkBar.skip' })).toBeNull()
    expect(screen.getByRole('button', { name: 'habits.bulkBar.log' })).toBeEnabled()
  })

  it.each(['en', 'pt-BR'])('shows the eligible Skip count for a mixed selection in %s', (locale) => {
    visibleLocale.language = locale
    renderBar({ selectedCount: 3, skippableCount: 1 })
    expect(screen.getByText(locale === 'en' ? '1 selected habit can be skipped.' : '1 hábito selecionado pode ser pulado.')).toBeInTheDocument()
  })

  beforeEach(() => {
    document.body.innerHTML = ''
    visibleLocale.language = ''
  })

  it.each([
    ['en', 'Move selected', 'Select up to 100 habits to move at once.'],
    ['pt-BR', 'Mover selecionados', 'Selecione até 100 hábitos para mover de uma vez.'],
  ])('explains an oversized move in %s', (locale, label, message) => {
    visibleLocale.language = locale
    const props = renderBar({ selectedCount: 101 })
    const move = screen.getByRole('button', { name: label })
    expect(move).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText(message)).toBeInTheDocument()
    expect(move).toHaveAccessibleDescription(message)
    fireEvent.click(move)
    expect(props.onBulkMove).not.toHaveBeenCalled()
  })

  it('labels the action buttons with the selection-scoped accessible names', () => {
    renderBar()

    expect(screen.getByRole('button', { name: 'habits.bulkBar.log' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'habits.bulkBar.skip' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'habits.bulkBar.move' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'habits.bulkBar.delete' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'common.cancel' })).toBeNull()
  })

  it('fires the bulk handlers when actions are clicked with a selection', () => {
    const props = renderBar({ selectedCount: 3 })

    fireEvent.click(screen.getByRole('button', { name: 'habits.bulkBar.log' }))
    fireEvent.click(screen.getByRole('button', { name: 'habits.bulkBar.skip' }))
    fireEvent.click(screen.getByRole('button', { name: 'habits.bulkBar.move' }))
    fireEvent.click(screen.getByRole('button', { name: 'habits.bulkBar.delete' }))

    expect(props.onBulkLog).toHaveBeenCalled()
    expect(props.onBulkSkip).toHaveBeenCalled()
    expect(props.onBulkMove).toHaveBeenCalled()
    expect(props.onBulkDelete).toHaveBeenCalled()
  })

  it('disables log, skip, move and delete when nothing is selected', () => {
    const props = renderBar({ selectedCount: 0 })

    const buttons = ['log', 'skip', 'move', 'delete'].map((name) => screen.getByRole('button', { name: `habits.bulkBar.${name}` }))
    for (const button of buttons) {
      expect(button).toBeDisabled()
      fireEvent.click(button)
    }

    expect(props.onBulkLog).not.toHaveBeenCalled()
    expect(props.onBulkSkip).not.toHaveBeenCalled()
    expect(props.onBulkMove).not.toHaveBeenCalled()
    expect(props.onBulkDelete).not.toHaveBeenCalled()
  })

  it('keeps the way out of a selection active when nothing is selected', () => {
    const onClose = vi.fn()
    render(<SelectTop count={0} allSelected={false} onClose={onClose} onSelectAll={vi.fn()} onDeselectAll={vi.fn()} />)
    const close = screen.getByRole('button', { name: 'common.cancel' })
    expect(close).toBeEnabled()
    fireEvent.click(close)
    expect(onClose).toHaveBeenCalledOnce()
  })

  it('explains the old-day limit while keeping bulk move and delete active', () => {
    const props = renderBar({ completionReadOnly: true })
    for (const label of ['habits.bulkBar.log', 'habits.bulkBar.skip']) {
      const button = screen.getByRole('button', { name: label })
      expect(button).toHaveAttribute('aria-disabled', 'true')
      expect(button).toHaveAccessibleDescription('habits.todayBoundary.readOnly')
      fireEvent.click(button)
    }
    fireEvent.click(screen.getByRole('button', { name: 'habits.bulkBar.delete' }))
    const move = screen.getByRole('button', { name: 'habits.bulkBar.move' })
    expect(move).toBeEnabled()
    fireEvent.click(move)
    expect(props.onBulkLog).not.toHaveBeenCalled()
    expect(props.onBulkSkip).not.toHaveBeenCalled()
    expect(props.onBulkDelete).toHaveBeenCalledOnce()
    expect(props.onBulkMove).toHaveBeenCalledOnce()
  })

  it.each([false, true])('the top line of a selection toggles select-all and deselect-all, allSelected=%s', (allSelected) => {
    const onSelectAll = vi.fn()
    const onDeselectAll = vi.fn()
    render(<SelectTop count={2} allSelected={allSelected} onClose={vi.fn()} onSelectAll={onSelectAll} onDeselectAll={onDeselectAll} />)
    fireEvent.click(screen.getByRole('button', { name: allSelected ? 'common.deselectAll' : 'common.selectAll' }))
    expect(allSelected ? onDeselectAll : onSelectAll).toHaveBeenCalledOnce()
    expect(allSelected ? onSelectAll : onDeselectAll).not.toHaveBeenCalled()
  })

  it.each([['en', '7 selected'], ['pt-BR', '7 selecionados']])('says the count of a selection in the top line in %s', (locale, words) => {
    visibleLocale.language = locale
    render(<SelectTop count={7} allSelected={false} onClose={vi.fn()} onSelectAll={vi.fn()} onDeselectAll={vi.fn()} />)
    expect(screen.getByRole('status')).toHaveTextContent(words)
  })
})

describe('SelectionTray painted targets in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  const themeCss = (mode: 'dark' | 'light') => Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value};`).join('')

  it('paints the secondary Today retry as a complete 48px target that keeps its fill under the pointer', async () => {
    const { container } = render(<HabitListEmptyState variant="secondary" title="Unable to load" description="" actionLabel="Retry" onAction={vi.fn()} />)
    const page = await browser.newPage({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' })
    try {
      await page.setContent(`<style>${stylesheet}:root{${themeCss('dark')}} *{transition:none !important}</style>${container.innerHTML}`)
      const retry = page.getByRole('button', { name: 'Retry', exact: true })
      const bounds = await retry.boundingBox()
      expect(bounds!.width).toBeGreaterThanOrEqual(48)
      expect(bounds!.height).toBeGreaterThanOrEqual(48)
      const fillOf = () => retry.evaluate((element) => {
        const probe = document.createElement('span')
        probe.style.backgroundColor = 'var(--bg)'
        element.append(probe)
        const page = getComputedStyle(probe).backgroundColor
        probe.remove()
        return { fill: getComputedStyle(element).backgroundColor, page }
      })
      for (const step of ['rest', 'hover', 'press']) {
        if (step === 'hover') await retry.hover()
        if (step === 'press') await page.mouse.down()
        const { fill, page: ground } = await fillOf()
        expect(fill, step).toMatch(/^rgb\(/)
        expect(fill, step).not.toBe(ground)
      }
      await page.mouse.up()
    } finally { await page.close() }
  })

  it.each([412, 1280])('turns the select-all word from the quiet token to the strong token under the pointer at %spx', async (width) => {
    render(<SelectTop count={2} allSelected={false} onClose={vi.fn()} onSelectAll={vi.fn()} onDeselectAll={vi.fn()} />)
    const markup = document.body.innerHTML
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}:root{${themeCss('dark')}}</style>${markup}`)
      const control = page.getByRole('button', { name: 'common.selectAll', exact: true })
      const colorOf = (token: string) => control.evaluate((element, name) => {
        const probe = document.createElement('span')
        probe.style.color = `var(${name})`
        element.append(probe)
        const expected = getComputedStyle(probe).color
        probe.remove()
        return { actual: getComputedStyle(element).color, expected }
      }, token)
      const quiet = await colorOf('--fg-2')
      expect(quiet.actual).toBe(quiet.expected)
      await control.hover({ timeout: 4000 })
      await expect.poll(async () => { const strong = await colorOf('--fg-1'); return strong.actual === strong.expected }).toBe(true)
      await page.mouse.move(0, 0)
      await expect.poll(async () => { const again = await colorOf('--fg-2'); return again.actual === again.expected }).toBe(true)
    } finally { await page.close() }
  })

  it.each(([320, 412, 1280] as const).flatMap((width) =>
    (['dark', 'light'] as const).map((mode) => ({ width, mode })),
  ))('paints every 44px target of the top line and the tray at $width in $mode and answers a press', async ({ width, mode }) => {
    render(<><SelectTop count={2} allSelected={false} onClose={vi.fn()} onSelectAll={vi.fn()} onDeselectAll={vi.fn()} /><SelectionTray selectedCount={2} onBulkLog={vi.fn()} onBulkSkip={vi.fn()} onBulkMove={vi.fn()} onBulkDelete={vi.fn()} /></>)
    const markup = document.body.innerHTML
    const page = await browser.newPage({ viewport: { width, height: 568 }, reducedMotion: 'reduce' })
    try {
      await page.setContent(`<style>${stylesheet}:root{${themeCss(mode)}} *{transition:none !important}</style>${markup}`)
      await page.getByTestId('bulk-action-bar').evaluate((element) => { element.style.transform = 'none'; element.style.opacity = '1' })
      const buttons = page.getByRole('button')
      expect(await buttons.count()).toBe(6)
      for (const button of await buttons.all()) {
        const bounds = await button.boundingBox()
        expect(bounds!.width).toBeGreaterThanOrEqual(44)
        expect(bounds!.height).toBeGreaterThanOrEqual(44)
        await button.hover()
        await page.mouse.down()
        const pressed = await button.evaluate((element) => { const style = getComputedStyle(element); return { opacity: style.opacity, transform: style.transform } })
        expect(pressed.opacity !== '1' || pressed.transform !== 'none').toBe(true)
        await page.mouse.up()
      }
    } finally { await page.close() }
  })
})
