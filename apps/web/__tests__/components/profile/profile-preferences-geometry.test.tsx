import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { ProfilePreferencesContent } from '@/app/(app)/profile/_components/profile-preferences-content'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { RULE_WIDTHS, controlRuleProblems } from '@/__tests__/support/control-rules'
import { stubViewportMedia } from '@/__tests__/support/flow-layout'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

const profile = createMockProfile({ timeZone: 'America/Sao_Paulo', weekStartDay: 1, uses24HourClock: true })
const WIDTHS = [...RULE_WIDTHS, 1280] as const

function renderPreferences(locale: 'en' | 'pt-BR') {
  const messages = locale === 'en' ? en : ptBR
  return render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC"><QueryClientProvider client={new QueryClient()}><ProfilePreferencesContent profile={profile} /></QueryClientProvider></NextIntlClientProvider>)
}

describe('The preferences sentence page', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  }, 30_000)
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(['en', 'pt-BR'].flatMap((locale) => WIDTHS.map((width) => ({ locale: locale as 'en' | 'pt-BR', width }))))('keeps every word of the sentence 44 or more, inside the margin, over nothing and whole in $locale at $width', async ({ locale, width }) => {
    stubViewportMedia(width)
    const view = renderPreferences(locale)
    const markup = view.container.innerHTML
    view.unmount()
    const problems = await controlRuleProblems(browser, stylesheet, width, markup, { height: 640 })
    expect(problems, problems.join('\n')).toEqual([])
  }, 60_000)

  it('names each changeable word with its value, and opens the desk of a picker word', () => {
    stubViewportMedia(412)
    renderPreferences('en')
    const words = screen.getAllByRole('button', { name: /^Change: / })
    expect(words.length).toBeGreaterThanOrEqual(6)
    expect(document.querySelector('.k-desk')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /^Change: .*(Paulo|Brasilia|GMT|UTC)/ }))
    expect(document.querySelector('.k-desk')).not.toBeNull()
  })
})
