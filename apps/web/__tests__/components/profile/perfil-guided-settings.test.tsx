import { act, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockApiKey } from '@orbit/shared/__tests__/factories'
import { holdAccount } from '@/__tests__/support/account-change'

const mocks = vi.hoisted(() => ({ consent: null as boolean | null, updateConsent: vi.fn(), patchProfile: vi.fn(), replace: vi.fn() }))
vi.mock('@/hooks/use-profile', () => ({
  useProfile: () => ({ profile: { name: 'Ada', email: 'ada@example.com', marketingEmailConsent: mocks.consent }, patchProfile: mocks.patchProfile, invalidate: vi.fn() }),
}))
vi.mock('@/lib/actions/profile', () => ({ updateMarketingConsent: (...args: unknown[]) => mocks.updateConsent(...args), updateName: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace, push: vi.fn() }), useSearchParams: () => new URLSearchParams('code=c&state=s') }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))

import { MarketingConsentSection } from '@/app/(app)/preferences/_components/marketing-consent-section'
import { EditNameScreen } from '@/app/(app)/profile/_components/edit-name-screen'
import { PushDevicesRow } from '@/components/profile/push-devices-row'
import { ApiKeyList } from '@/components/profile/api-key-list'

const locales = [{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const

function mount(locale: string, messages: typeof en, node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(<QueryClientProvider client={client}><NextIntlClientProvider locale={locale} messages={messages}>{node}</NextIntlClientProvider></QueryClientProvider>)
}

const SPINNER_SELECTOR = '.animate-spin, [data-spinner], [data-lucide="loader-2"], [data-lucide="loader-circle"]'

beforeEach(() => {
  vi.clearAllMocks()
  mocks.consent = null
  mocks.updateConsent.mockResolvedValue(undefined)
  holdAccount('user-1')
})

describe.each(locales)('Perfil settings with orbit_guided_flows in $locale', ({ locale, messages }) => {
  it('answers the product email question with two quick options', async () => {
    mount(locale, messages, <MarketingConsentSection />)
    expect(screen.getByText(messages.profile.marketingEmails.question)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: messages.profile.marketingEmails.decline })).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.marketingEmails.accept })) })
    expect(mocks.updateConsent).toHaveBeenCalledWith({ enabled: true }, 'user-1')
    expect(mocks.patchProfile).toHaveBeenCalledWith({ marketingEmailConsent: true })
  })

  it('asks the name as a sentence, and the field is named by the same question', () => {
    mount(locale, messages, <EditNameScreen open onOpenChange={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: messages.profile.editName.title })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: messages.profile.editName.label })).toHaveValue('Ada')
    expect(screen.getByRole('button', { name: messages.common.save })).toBeInTheDocument()
  })

  it('draws a skeleton and no spinner while the push devices load', () => {
    mount(locale, messages, <PushDevicesRow count={undefined} max={undefined} currentDeviceRegistered={false} supported loading error={false} permission="default" status="not-registered" onToggle={vi.fn()} onRetry={vi.fn()} />)
    const skeleton = screen.getByRole('progressbar', { name: messages.profile.loading })
    expect(skeleton.closest('[data-push-devices-skeleton]')).not.toBeNull()
    expect(document.querySelector(SPINNER_SELECTOR)).toBeNull()
    expect(screen.queryByText(messages.profile.loading)).toBeNull()
  })
})

describe.each(locales)('API key list loading in $locale', ({ locale, messages }) => {
  it('draws a skeleton and no spinner while the keys load', () => {
    mount(locale, messages, <ApiKeyList apiKeys={[]} isLoading loadError={null} onRevoke={vi.fn()} onRetry={vi.fn()} />)
    expect(screen.getByRole('progressbar', { name: messages.common.loading })).toHaveAttribute('data-variant', 'settings')
    expect(document.querySelector(SPINNER_SELECTOR)).toBeNull()
  })

  it('shows the trash of each key, and says when a key has no scopes and no expiry date', () => {
    const revoke = vi.fn()
    mount(locale, messages, <ApiKeyList apiKeys={[createMockApiKey({ id: 'key-a', name: 'Laptop', scopes: [], expiresAtUtc: null })]} isLoading={false} loadError={null} onRevoke={revoke} onRetry={vi.fn()} />)
    const words = document.body.textContent
    expect(words).toContain(messages.orbitMcp.noScopes)
    expect(words).toContain(messages.orbitMcp.noExpiry)
    expect(document.querySelector('[data-slot="list-row-description"]'), 'the note shows each of its lines').toHaveAttribute('data-personal-text-unclamped')
    fireEvent.click(screen.getByRole('button', { name: messages.profile.apiKeys.revokeNamed.replace('{name}', 'Laptop') }))
    expect(revoke).toHaveBeenCalledWith('key-a')
  })
})
