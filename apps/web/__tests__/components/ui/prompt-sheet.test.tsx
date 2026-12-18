import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { NextIntlClientProvider } from 'next-intl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PromptSheet } from '@/components/ui/prompt-sheet'
import { useSheetHost } from '@/components/ui/sheet'

const LOCALES = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const

let windowHeight = 667
const resizeListeners = new Set<() => void>()

function stubMedia() {
  windowHeight = 667
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() { return windowHeight <= Number(query.match(/max-height: (\d+)px/)?.[1] ?? -1) },
    media: query,
    addEventListener: (_type: string, listener: () => void) => resizeListeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => resizeListeners.delete(listener),
  }))
}

function resizeWindow(height: number) {
  act(() => {
    windowHeight = height
    resizeListeners.forEach((listener) => listener())
  })
}

const handlers = { onPrimary: vi.fn(), onSecondary: vi.fn(), onTertiary: vi.fn(), onClose: vi.fn() }

beforeEach(() => {
  stubMedia()
  Object.values(handlers).forEach((handler) => handler.mockClear())
})
afterEach(() => vi.unstubAllGlobals())

function English({ children }: Readonly<{ children: React.ReactNode }>) {
  return <NextIntlClientProvider locale="en" messages={en}>{children}</NextIntlClientProvider>
}

function renderPrompt(locale: (typeof LOCALES)[number], extra: Partial<React.ComponentProps<typeof PromptSheet>> = {}) {
  const copy = locale.messages.marketingConsent.prompt
  render(
    <NextIntlClientProvider locale={locale.locale} messages={locale.messages}>
      <PromptSheet title={copy.title} sentence={copy.body} primaryLabel={copy.accept} onPrimary={handlers.onPrimary}
        secondaryLabel={copy.decline} onSecondary={handlers.onSecondary} onClose={handlers.onClose} {...extra} />
    </NextIntlClientProvider>,
  )
  return copy
}

describe('PromptSheet', () => {
  it.each(LOCALES)('shows a sentence error in the slot of the sentence, as an alert, in $locale', async (locale) => {
    const copy = renderPrompt(locale, { sentenceError: 'It failed' })
    const dialog = await screen.findByRole('dialog', { name: copy.title })
    const prompt = dialog.querySelector('[data-prompt-sheet]')!
    expect(screen.getByRole('alert')).toHaveTextContent('It failed')
    expect(prompt).toContainElement(screen.getByRole('alert'))
    expect(prompt).not.toHaveTextContent(copy.body)
  })

  it.each(LOCALES)('is a dialog named by its title, with the sentence in the body, in $locale', async (locale) => {
    const copy = renderPrompt(locale)
    const dialog = await screen.findByRole('dialog', { name: copy.title })
    const prompt = dialog.querySelector('[data-prompt-sheet]')!
    expect(prompt).toHaveTextContent(copy.title)
    expect(prompt).toHaveTextContent(copy.body)
    expect(prompt.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2)
  })

  it('shows one decorative Orbit at 96 in Parado by default and in Feliz on request', async () => {
    const { unmount } = render(<English><PromptSheet title="Title" primaryLabel="Go" onPrimary={handlers.onPrimary} onClose={handlers.onClose} /></English>)
    await screen.findByRole('dialog')
    const mascots = document.querySelectorAll('svg[data-asset="orbit-mascot"]')
    expect(mascots).toHaveLength(1)
    expect(mascots[0]).toHaveAttribute('width', '96')
    expect(mascots[0]).toHaveAttribute('data-orbit-state', 'parado')
    expect(mascots[0]).toHaveAttribute('aria-hidden', 'true')
    unmount()
    render(<English><PromptSheet title="Title" orbitState="feliz" primaryLabel="Go" onPrimary={handlers.onPrimary} onClose={handlers.onClose} /></English>)
    await screen.findByRole('dialog')
    expect(document.querySelector('svg[data-asset="orbit-mascot"]')).toHaveAttribute('data-orbit-state', 'feliz')
  })

  it('draws Orbit at 48 in a window less than 600 tall, and at 96 from 600', async () => {
    renderPrompt(LOCALES[0])
    await screen.findByRole('dialog')
    const mascot = () => document.querySelector('svg[data-asset="orbit-mascot"]')
    expect(mascot()).toHaveAttribute('width', '96')
    resizeWindow(568)
    expect(mascot()).toHaveAttribute('width', '48')
    resizeWindow(600)
    expect(mascot()).toHaveAttribute('width', '96')
    resizeWindow(599)
    expect(mascot()).toHaveAttribute('width', '48')
  })

  it('draws Orbit at 48 in the header row of a sheet with extra content in a window 700 or less tall, and at 96 in the body above 700', async () => {
    renderPrompt(LOCALES[0], { children: <p data-testid="extra">Extra</p> })
    const dialog = await screen.findByRole('dialog')
    const mascots = () => dialog.querySelectorAll('svg[data-asset="orbit-mascot"]')
    const header = dialog.querySelector('.orbit-sheet-header')!
    const body = dialog.querySelector('[data-prompt-sheet]')!
    resizeWindow(667)
    expect(mascots()).toHaveLength(1)
    expect(mascots()[0]).toHaveAttribute('width', '48')
    expect(header).toContainElement(mascots()[0] as HTMLElement)
    expect(body.querySelector('svg')).toBeNull()
    expect(mascots()[0]!.parentElement).toHaveAttribute('aria-hidden', 'true')
    expect(mascots()[0]!.parentElement).toHaveClass('pointer-events-none')
    expect(screen.getByRole('button', { name: en.common.close })).toBeInTheDocument()
    resizeWindow(700)
    expect(mascots()[0]).toHaveAttribute('width', '48')
    expect(header).toContainElement(mascots()[0] as HTMLElement)
    resizeWindow(701)
    expect(mascots()).toHaveLength(1)
    expect(mascots()[0]).toHaveAttribute('width', '96')
    expect(body).toContainElement(mascots()[0] as HTMLElement)
    expect(header).not.toContainElement(mascots()[0] as HTMLElement)
  })

  it('keeps Orbit in the body of a sheet with no extra content at 667', async () => {
    renderPrompt(LOCALES[0])
    const dialog = await screen.findByRole('dialog')
    const mascot = dialog.querySelector('svg[data-asset="orbit-mascot"]')!
    expect(mascot).toHaveAttribute('width', '96')
    expect(dialog.querySelector('[data-prompt-sheet]')).toContainElement(mascot as HTMLElement)
  })

  it('keeps the close control in the header row', async () => {
    const copy = renderPrompt(LOCALES[0])
    await screen.findByRole('dialog', { name: copy.title })
    expect(screen.getByRole('button', { name: en.common.close })).toBeInTheDocument()
  })

  it('stacks the filled action over the ghost action and the quiet one, all small and full width', async () => {
    renderPrompt(LOCALES[0], { tertiaryLabel: 'Not now', onTertiary: handlers.onTertiary })
    await screen.findByRole('dialog')
    const footer = document.querySelector<HTMLElement>('[data-slot="sheet-actions"]')!
    const buttons = Array.from(footer.querySelectorAll('button'))
    expect(buttons.map((button) => button.textContent)).toEqual([en.marketingConsent.prompt.accept, en.marketingConsent.prompt.decline, 'Not now'])
    expect(buttons.map((button) => button.getAttribute('data-variant'))).toEqual(['primary', 'ghost', 'ghost'])
    for (const button of buttons) {
      expect(button).toHaveAttribute('data-size', 'sm')
      expect(button.style.width).toBe('100%')
    }
  })

  it('runs each action once', async () => {
    renderPrompt(LOCALES[0], { tertiaryLabel: 'Not now', onTertiary: handlers.onTertiary })
    await userEvent.click(await screen.findByRole('button', { name: en.marketingConsent.prompt.accept }))
    await userEvent.click(screen.getByRole('button', { name: en.marketingConsent.prompt.decline }))
    await userEvent.click(screen.getByRole('button', { name: 'Not now' }))
    expect(handlers.onPrimary).toHaveBeenCalledTimes(1)
    expect(handlers.onSecondary).toHaveBeenCalledTimes(1)
    expect(handlers.onTertiary).toHaveBeenCalledTimes(1)
  })

  it('disables the filled action and keeps its label while busy', async () => {
    renderPrompt(LOCALES[0], { primaryBusy: true })
    const primary = await screen.findByRole('button', { name: en.marketingConsent.prompt.accept })
    expect(primary).toBeDisabled()
    expect(primary).toHaveAttribute('aria-busy', 'true')
  })

  it('renders a notice above the actions and children under the sentence', async () => {
    renderPrompt(LOCALES[0], { notice: <p role="alert">Failed</p>, children: <p data-testid="extra">Extra</p> })
    await screen.findByRole('dialog')
    expect(screen.getByRole('alert').closest('[data-slot="sheet-actions"]')).not.toBeNull()
    expect(screen.getByTestId('extra').closest('[data-prompt-sheet]')).not.toBeNull()
  })

  it('closes through the close control', async () => {
    renderPrompt(LOCALES[0])
    await userEvent.click(await screen.findByRole('button', { name: en.common.close }))
    await waitFor(() => expect(handlers.onClose).toHaveBeenCalledTimes(1))
  })

  it('closes on Escape', async () => {
    renderPrompt(LOCALES[0])
    await screen.findByRole('dialog')
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    await waitFor(() => expect(handlers.onClose).toHaveBeenCalledTimes(1))
  })

  it('keeps the close path of the sheet host: closeSheet runs the exit action after the exit', async () => {
    const exit = vi.fn()
    function Host() {
      const { sheetRef, closeSheet } = useSheetHost()
      return <PromptSheet ref={sheetRef} title="Title" primaryLabel="Go" onPrimary={() => closeSheet(exit)} onClose={handlers.onClose} />
    }
    render(<English><Host /></English>)
    await userEvent.click(await screen.findByRole('button', { name: 'Go' }))
    await waitFor(() => expect(exit).toHaveBeenCalledTimes(1))
    expect(handlers.onClose).not.toHaveBeenCalled()
  })
})
