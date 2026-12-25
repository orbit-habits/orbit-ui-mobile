import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { act } from '@testing-library/react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { NextIntlClientProvider } from 'next-intl'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import SupportPage from '@/app/(app)/support/page'
import { writeStoredSupportDraft } from '@/lib/support-draft-storage'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }), usePathname: () => '/support', useSearchParams: () => new URLSearchParams() }))

const page = () => (
  <NextIntlClientProvider locale="pt-BR" messages={ptBR} timeZone="America/Sao_Paulo">
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, enabled: false } } })}><SupportPage /></QueryClientProvider>
  </NextIntlClientProvider>
)

describe('the first paint of the support page', () => {
  beforeEach(() => localStorage.clear())

  it('shows the question and its answers before the script runs, and then the stored draft', async () => {
    writeStoredSupportDraft(JSON.stringify({ subject: 'billing', message: 'Fui cobrado duas vezes' }))
    const host = document.body.appendChild(document.createElement('div'))
    host.innerHTML = renderToString(page())
    expect(host.querySelectorAll('[role="radio"]')).toHaveLength(4)
    expect(host.querySelector('textarea')).toHaveValue('')

    const mismatch = vi.fn()
    await act(async () => {
      const root = hydrateRoot(host, page(), { onRecoverableError: mismatch })
      onTestFinished(() => act(() => root.unmount()))
    })
    expect(mismatch).not.toHaveBeenCalled()
    expect(host.querySelector('textarea')).toHaveValue('Fui cobrado duas vezes')
  })
})
