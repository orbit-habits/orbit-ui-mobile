import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactElement } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createTranslator } from 'next-intl'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { listRowValueCases } from '@orbit/shared/test-support/list-row-values'
import { ListRow } from '@/components/ui/list-row'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { profileFixture } from '@/test-support/hermetic/mock-api/fixtures/profile'
import { RULE_LOCALES, RULE_WIDTHS, controlRuleProblems } from '@/__tests__/support/control-rules'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { SettingsGroup } from '@/components/ui/settings-group'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import { ProfileNotificationsContent } from '@/app/(app)/profile/_components/profile-notifications-content'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'

const settings = vi.hoisted(() => ({ locale: 'en' as 'en' | 'pt-BR', consent: false }))

vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { ...profileFixture, marketingEmailConsent: settings.consent }, patchProfile: vi.fn() }) }))
vi.mock('@/hooks/use-account-scoped-mutation', () => ({ useAccountScopedMutation: () => ({ isPending: false, mutate: vi.fn() }) }))
vi.mock('@/hooks/use-push-notification-preferences', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/hooks/use-push-notification-preferences')>(),
  usePushNotificationPreferences: () => ({ supported: true, permission: 'default', status: 'not-registered', loading: false, togglePush: vi.fn() }),
}))
vi.mock('@/hooks/use-push-subscriptions', () => ({ usePushSubscriptions: () => ({ count: 1, max: 5, isCurrentDeviceRegistered: false, isLoading: false, isError: false, refresh: vi.fn() }) }))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  const messages = (await import('@orbit/shared/i18n/en.json')).default
  const ptBR = (await import('@orbit/shared/i18n/pt-BR.json')).default
  return {
    ...actual,
    useLocale: () => settings.locale,
    useTranslations: () => actual.createTranslator({ locale: settings.locale, messages: settings.locale === 'en' ? messages : ptBR }),
  }
})
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/lib/actions/api-keys', () => ({ requestApiKeyCreationChallenge: vi.fn() }))
vi.mock('@/hooks/use-api-key-management', () => ({
  useApiKeyManagement: () => ({
    apiKeysQuery: { isLoading: false, error: null, refetch: vi.fn() },
    apiKeys: [],
    canCreateKey: true,
    createGrantAvailable: true,
    createKeyError: null,
    clearCreateKeyError: vi.fn(),
    revokingKeyId: null,
    setRevokingKeyId: vi.fn(),
    revokeKeyMutation: { mutate: vi.fn(), isPending: false },
    handleCreateKey: vi.fn(),
  }),
}))


describe('Profile API key row geometry', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(['en', 'pt-BR'])('keeps every value caller inside its row at 412px in %s', async (locale) => {
    const t = createTranslator({ locale, messages: locale === 'en' ? en : ptBR })
    const cases = listRowValueCases(locale, (key, values) => t(key as Parameters<typeof t>[0], values))
    const { container } = render(<div style={{ padding: 16 }}>{cases.map(({ surface, props, statusRing }) => <div key={surface} data-surface={surface}><ListRow {...props} onClick={() => {}} trailing={statusRing ? <span style={{ width: 24, height: 24 }} /> : undefined} /></div>)}</div>)
    const page = await browser.newPage({ viewport: { width: 412, height: 2400 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const measured = await page.evaluate(() => [...document.querySelectorAll('[data-surface]')].map((surface) => {
        const title = surface.querySelector('[data-slot="list-row-title"]')!
        const value = surface.querySelector<HTMLElement>('[data-slot="list-row-value"]')!
        const titleBox = title.getBoundingClientRect()
        const valueBox = value.getBoundingClientRect()
        const rowBox = surface.getBoundingClientRect()
        const style = getComputedStyle(value)
        return { surface: surface.getAttribute('data-surface'), size: parseFloat(style.fontSize), gap: Math.max(valueBox.top - titleBox.bottom, valueBox.left - titleBox.right), contained: valueBox.right <= rowBox.right && valueBox.left >= rowBox.left, overflowing: value.scrollWidth > value.clientWidth, textOverflow: style.textOverflow, overflow: style.overflow, whiteSpace: style.whiteSpace }
      }))
      expect(measured).toHaveLength(cases.length)
      for (const row of measured) {
        expect(row.size, row.surface!).toBe(15)
        expect(row.gap, row.surface!).toBeGreaterThanOrEqual(12)
        expect(row.contained, JSON.stringify(row)).toBe(true)
        expect(row.overflowing, JSON.stringify(row)).toBe(false)
      }
    } finally { await page.close() }
  })
  const pages: Record<string, () => ReactElement> = {
    'key page, locked': () => <ProfileApiKeys profile={{ ...profileFixture, hasProAccess: true, activeApiKeyCount: 0 }} unlocked={false} top={null} onBack={() => {}} onMcp={() => {}} />,
    'key page, unlocked': () => <ProfileApiKeys profile={{ ...profileFixture, hasProAccess: true, activeApiKeyCount: 0 }} unlocked top={null} onBack={() => {}} onMcp={() => {}} />,
    'notifications page': () => <ProfileNotificationsContent />,
    'notification devices row': () => <div className="flex flex-col" style={{ paddingInline: 'var(--screen-margin)' }}><SettingsGroup><PushDevicesRow count={5} max={5} currentDeviceRegistered={false} supported loading={false} error={false} permission="default" status="not-registered" onToggle={() => {}} onRetry={() => {}} /></SettingsGroup></div>,
  }

  it.each(RULE_WIDTHS.flatMap((width) => RULE_LOCALES.flatMap((locale) => Object.keys(pages).map((page) => ({ width, locale, page })))))('shows each control of the $page, 44 or more, inside the margin, over nothing, with no cut word, at $width px in $locale', async ({ width, locale, page }) => {
    settings.locale = locale
    const { container, unmount } = render(<QueryClientProvider client={new QueryClient()}><div className="flex min-h-0 flex-1 flex-col">{pages[page]!()}</div></QueryClientProvider>)
    const markup = container.innerHTML
    unmount()
    const problems = await controlRuleProblems(browser, stylesheet, width, markup)
    expect(problems, problems.join('\n')).toEqual([])
  }, 60_000)

  it.each([true, false])('shows answered email consent %s as the state of its switch', (consent) => {
    settings.consent = consent
    settings.locale = 'en'
    render(<QueryClientProvider client={new QueryClient()}><ProfileNotificationsContent /></QueryClientProvider>)
    expect(screen.getByRole('switch', { name: new RegExp(en.profile.marketingEmails.title) })).toHaveAttribute('aria-checked', String(consent))
    cleanup()
  })
})

it.each(['en', 'pt-BR'])('shows distinct key creation choices in %s', async (locale) => {
  settings.locale = locale as 'en' | 'pt-BR'
  const t = createTranslator({ locale, messages: locale === 'en' ? en : ptBR })
  const view = render(<QueryClientProvider client={new QueryClient()}><ProfileApiKeys profile={{ ...profileFixture, hasProAccess: true }} unlocked top={null} onBack={() => {}} onMcp={() => {}} /></QueryClientProvider>)
  try {
    const labels = (['profile.apiKeys.createScoped', 'profile.apiKeys.create'] as const).map((key) => t(key))
    expect(new Set(labels).size).toBe(2)
    for (const label of labels) expect(await screen.findByRole('button', { name: label })).toHaveTextContent(label)
    fireEvent.click(screen.getByRole('button', { name: labels[0]! }))
    await waitForLazyContent()
    expect(await screen.findByRole('textbox')).toBeInTheDocument()
  } finally { view.unmount() }
})
