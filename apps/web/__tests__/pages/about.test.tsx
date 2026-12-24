import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

import { RULE_LOCALES, RULE_WIDTHS, controlRuleProblems } from '@/__tests__/support/control-rules'
import { createTranslator } from 'use-intl/core'
import { ListRow } from '@/components/ui/list-row'
import AboutPage from '@/app/(app)/about/page'
import { useAuthStore } from '@/stores/auth-store'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import en from '@orbit/shared/i18n/en.json'

const mocks = vi.hoisted(() => ({
  email: 'profile-account-with-a-long-address@example.com',
  locale: 'pt-BR' as 'en' | 'pt-BR',
  push: vi.fn(),
}))

vi.mock('next-intl', () => ({
  useTranslations: () => createTranslator({ locale: mocks.locale, messages: mocks.locale === 'en' ? en : ptBR, onError: () => {} } as never),
  useLocale: () => mocks.locale,
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mocks.push }),
}))

vi.mock('@/hooks/use-go-back-or-fallback', () => ({
  useGoBackOrFallback: () => vi.fn(),
}))

vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { email: mocks.email } }),
}))

vi.mock('@/components/ui/sheet', () => ({
  Sheet: ({ open, title, children }: { open: boolean; title: string; children: React.ReactNode }) =>
    open ? <section role="dialog" aria-label={title}>{children}</section> : null,
}))

describe('AboutPage', () => {
  beforeEach(() => {
    mocks.push.mockClear()
    mocks.email = 'profile-account-with-a-long-address@example.com'
    mocks.locale = 'pt-BR'
    vi.stubEnv('NEXT_PUBLIC_WEB_COMMIT_SHA', '3f9c2ab5d1e0')
    useAuthStore.setState({ isAuthenticated: true })
  })

  afterEach(() => { vi.unstubAllEnvs() })

  it('shows the short commit of the served build as the version', () => {
    render(<AboutPage />)
    const row = screen.getByText('3f9c2ab').closest('.k-cell-line')!
    expect(row).toHaveTextContent(ptBR.about.versionLabel)
    expect(screen.queryByText(/0\.0\.1/)).not.toBeInTheDocument()
  })

  it('renders no version row when the build carries no commit', () => {
    vi.stubEnv('NEXT_PUBLIC_WEB_COMMIT_SHA', undefined)
    render(<AboutPage />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Orbit')
    expect(screen.queryByText(ptBR.about.versionLabel)).not.toBeInTheDocument()
  })

  it('renders the About title, the tagline, the real facts, and four destinations in order', () => {
    render(<AboutPage />)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Orbit')
    expect(screen.getByText(ptBR.about.tagline)).toBeInTheDocument()
    expect(screen.getByText('3f9c2ab')).toBeInTheDocument()
    const account = screen.getByText(mocks.email).closest('.k-cell-line')!
    expect(account).toHaveTextContent(ptBR.about.accountLabel)
    expect(screen.queryByTestId('about-credit')).not.toBeInTheDocument()

    const destinations = within(screen.getByTestId('about-destinations'))
    const destinationLabels = destinations
      .getAllByRole('button')
      .map((row) => row.getAttribute('aria-label'))
    expect(destinationLabels).toEqual([
      'Guia do Orbit',
      'Falar com o suporte',
      'Termos de uso',
      'Política de privacidade',
    ])

    fireEvent.click(destinations.getByRole('button', { name: 'Falar com o suporte' }))
    fireEvent.click(destinations.getByRole('button', { name: 'Termos de uso' }))
    fireEvent.click(destinations.getByRole('button', { name: 'Política de privacidade' }))
    expect(mocks.push.mock.calls).toEqual([['/support'], ['/terms'], ['/privacy']])

    fireEvent.click(destinations.getByRole('button', { name: 'Guia do Orbit' }))
    expect(screen.getByRole('heading', { level: 1, name: ptBR.onboarding.featureGuide.question })).not.toHaveAttribute('translate')
    expect(screen.queryByRole('dialog', { name: 'Guia do Orbit' })).not.toBeInTheDocument()
    const guideTitle = destinations.getByRole('button', { name: 'Guia do Orbit' }).querySelector('[data-slot="list-row-title"]')!
    expect(guideTitle).toHaveTextContent('Guia do Orbit')
    expect(guideTitle).not.toHaveAttribute('translate')
    expect([...guideTitle.querySelectorAll('[translate="no"]')].map((node) => node.textContent)).toEqual(['Orbit'])
  })

  it('shows the account e-mail only to a signed in person, and keeps its column shrinkable', () => {
    useAuthStore.setState({ isAuthenticated: false })
    const view = render(<AboutPage />)
    expect(screen.queryByText(mocks.email)).not.toBeInTheDocument()
    view.unmount()
    useAuthStore.setState({ isAuthenticated: true })
    render(<AboutPage />)
    expect(screen.getByText(mocks.email)).toBeInTheDocument()
    expect(screen.getByTestId('about-content')).toHaveClass('min-w-0')
  })
})


describe('About destination geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(RULE_WIDTHS.flatMap((width) => RULE_LOCALES.flatMap((locale) => (['short', 'long'] as const).map((kind) => ({ width, locale, kind })))))('shows each control of About, 44 or more, inside the margin, over nothing, with no cut word, at $width px in $locale with a $kind e-mail', async ({ width, locale, kind }) => {
    mocks.locale = locale
    mocks.email = kind === 'short' ? 'a@example.com' : `${'account'.repeat(30)}@example.com`
    useAuthStore.setState({ isAuthenticated: true })
    const { container, unmount } = render(<AboutPage />)
    const markup = container.innerHTML
    unmount()
    const problems = await controlRuleProblems(browser, stylesheet, width, markup)
    expect(problems, problems.join('\n')).toEqual([])
  }, 60_000)

  it.each([
    ['regular', <ListRow key="regular" title="Habit" compact={false} onClick={() => {}} />, 50],
    ['plain', <ListRow key="plain" title="Habit" onClick={() => {}} />, 50],
    ['compact read only', <ListRow key="compact read only" title="Calendar habit" compact readOnly />, 50],
    ['read only', <ListRow key="read only" title="Habit" readOnly />, 50],
    ['described', <ListRow key="described" title="Account" description="account@example.com" onClick={() => {}} />, 50],
    ['compact with action', <ListRow key="compact with action" title="Key" compact onClick={() => {}} action={{ icon: 'trash', label: 'Revoke', onPress: () => {} }} />, 50],
    ['plain with action', <ListRow key="plain with action" title="Key" onClick={() => {}} action={{ icon: 'trash', label: 'Revoke', onPress: () => {} }} />, 50],
    ['described with action', <ListRow key="described with action" title="Invoice" description="Paid" action={{ icon: 'download', label: 'Download', onPress: () => {} }} />, 50],
    ['bare', <ListRow key="bare" title="Schedule" placement="column" onClick={() => {}} />, 50],
    ['compact in form', <ListRow key="compact in form" title="Template" compact onClick={() => {}} />, 50],
  ] as const)('keeps the %s row at 50 or more and its action at 44 or more, beside the row', async (_name, element, height) => {
    const { container } = render(element)
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const measured = await page.locator('.k-cell-line').evaluate((row) => {
        const action = row.querySelector('button:not([data-slot="list-row-body"])')
        const body = row.querySelector('[data-slot="list-row-body"]')!
        const bounds = body.getBoundingClientRect()
        return {
          height: row.getBoundingClientRect().height,
          bodyHeight: bounds.height,
          actionHeight: action?.getBoundingClientRect().height,
          actionWidth: action?.getBoundingClientRect().width,
          overlap: action ? bounds.right > action.getBoundingClientRect().left + 0.5 : false,
        }
      })
      expect(measured.height).toBeGreaterThanOrEqual(height)
      expect(measured.bodyHeight).toBeGreaterThanOrEqual(height)
      expect(measured.overlap).toBe(false)
      expect(measured.actionHeight !== undefined).toBe('action' in element.props)
      if (measured.actionHeight !== undefined) {
        expect(measured.actionHeight).toBeGreaterThanOrEqual(44)
        expect(measured.actionWidth).toBeGreaterThanOrEqual(44)
      }
    } finally { await page.close() }
  })

})
