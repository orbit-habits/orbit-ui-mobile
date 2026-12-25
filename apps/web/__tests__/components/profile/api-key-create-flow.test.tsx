import { act, fireEvent, render, screen } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockApiKeyCreateResponse } from '@orbit/shared/__tests__/factories'
import type { ApiKeyCreateResponse } from '@orbit/shared/types'
import { ApiKeyCreateFlow } from '@/components/profile/api-key-create-flow'
import { captureGuidedFlowEvent } from '@/lib/posthog'

vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/components/ui/sheet', async () => await import('@/__tests__/support/sheet-double'))
vi.mock('@/components/ui/date-field', () => ({
  DateField: ({ label, value, minDate, onChange }: { label: string; value: string; minDate?: string; onChange: (value: string) => void }) =>
    <input aria-label={label} data-date-field="" type="date" min={minDate} value={value} onChange={(event) => onChange(event.target.value)} />,
}))

const createdKey = createMockApiKeyCreateResponse({ name: 'Claude Desktop', keyPrefix: 'orb_', isReadOnly: true, createdAtUtc: '2026-11-13T00:00:00Z', key: 'orb_secret_value' })

function stubMedia(reducedMotion: boolean) {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: reducedMotion && query.includes('prefers-reduced-motion'), media: query, addEventListener: () => {}, removeEventListener: () => {} }))
}

function Harness({ scoped = false, draft = '', timeZone = 'America/Sao_Paulo', trackBusy = false, onCreate, onClose }: Readonly<{ scoped?: boolean; draft?: string; timeZone?: string; trackBusy?: boolean; onCreate: (...args: unknown[]) => Promise<ApiKeyCreateResponse | null>; onClose: () => void }>) {
  const [readOnly, setReadOnly] = useState(false)
  const [expiresAt, setExpiresAt] = useState(draft)
  const [created, setCreated] = useState<ApiKeyCreateResponse | null>(null)
  const [handedOff, setHandedOff] = useState(false)
  const [busy, setBusy] = useState(false)
  if (handedOff) return null
  const create = trackBusy
    ? async (...args: unknown[]) => { setBusy(true); try { return await onCreate(...args) } finally { setBusy(false) } }
    : onCreate
  return <ApiKeyCreateFlow scoped={scoped} busy={busy} error={null} isReadOnly={readOnly} onReadOnlyChange={setReadOnly} expiresAt={expiresAt} timeZone={timeZone} onExpiryChange={setExpiresAt}
    createdKey={created} onCreate={create} onCreateGrantRequired={() => setHandedOff(true)} onCreated={setCreated} onClose={onClose} />
}

function mount(locale: string, messages: typeof en, props: Parameters<typeof Harness>[0]) {
  return render(<NextIntlClientProvider locale={locale} messages={messages}><Harness {...props} /></NextIntlClientProvider>)
}

beforeEach(() => stubMedia(false))
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

describe.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }] as const)('API key creation flow in $locale', ({ locale, messages }) => {
  describe.each([false, true])('reduced motion %s', (reducedMotion) => {
    it('asks the place, the access and the expiry, then shows the key once with copy', async () => {
      stubMedia(reducedMotion)
      const writeText = vi.fn(() => Promise.resolve())
      vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
      const onCreate = vi.fn(() => Promise.resolve(createdKey))
      const onClose = vi.fn()
      mount(locale, messages, { onCreate, onClose })
      expect(screen.getByRole('heading', { level: 1, name: messages.orbitMcp.keyName })).toBeInTheDocument()
      expect(document.querySelector('[data-orbit-state]')).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
      expect(screen.getByText(messages.orbitMcp.keyNameRequired)).toBeInTheDocument()
      fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Claude Desktop' } })
      fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))

      expect(screen.getByRole('heading', { level: 1, name: messages.profile.apiKeys.accessQuestion })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('radio', { name: messages.orbitMcp.permReadOnly }))

      expect(screen.getByRole('heading', { level: 1, name: messages.profile.apiKeys.expiryQuestion })).toBeInTheDocument()
      expect(screen.queryByRole('textbox')).toBeNull()
      expect(screen.getByLabelText(messages.profile.apiKeys.expiryDayLabel)).toHaveAttribute('data-date-field')
      expect(messages.profile.apiKeys.expiryDayLabel).not.toMatch(/UTC/)
      await act(async () => { fireEvent.click(screen.getByRole('radio', { name: messages.common.never })) })
      expect(onCreate).toHaveBeenCalledWith({ name: 'Claude Desktop', expiresAtUtc: null }, expect.any(Function))

      expect(screen.getByRole('heading', { level: 1, name: messages.profile.keys.madeTitle.replace('|', ' ') })).toBeInTheDocument()
      expect(screen.getByText('orb_secret_value')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: messages.common.back })).toBeNull()
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.orbitMcp.copy })) })
      expect(writeText).toHaveBeenCalledWith('orb_secret_value')
      expect(screen.getByRole('button', { name: messages.orbitMcp.copied })).toBeInTheDocument()
      fireEvent.click(screen.getByRole('button', { name: messages.orbitMcp.done }))
      expect(onClose).toHaveBeenCalledOnce()
    })
  })

  it('asks what a scoped key can reach before the expiry, and creates it to the end of the day picked in the account zone', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 10, 15, 23, 0))
    const onCreate = vi.fn((..._args: unknown[]) => Promise.resolve(createdKey))
    mount(locale, messages, { scoped: true, timeZone: 'Asia/Tokyo', onCreate, onClose: vi.fn() })
    fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Script' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    fireEvent.click(screen.getByRole('radio', { name: messages.orbitMcp.permReadWrite }))
    expect(screen.getByRole('heading', { level: 1, name: messages.profile.apiKeys.scopeLabel })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: messages.common.continue })).toBeDisabled()
    expect(screen.getByRole('group', { name: messages.profile.apiKeys.scopeLabel })).toBeInstanceOf(HTMLFieldSetElement)
    fireEvent.click(screen.getByRole('checkbox', { name: messages.profile.apiKeys.scopes.writeHabits }))
    fireEvent.click(screen.getByRole('checkbox', { name: messages.profile.apiKeys.scopes.readHabits }))
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    const picker = screen.getByLabelText(messages.profile.apiKeys.expiryDayLabel)
    expect(picker).toHaveAttribute('min', '2026-11-16')
    fireEvent.change(picker, { target: { value: '2026-11-20' } })
    expect(picker).toHaveValue('2026-11-20')
    expect(screen.getByRole('radio', { name: messages.common.never })).toHaveAttribute('aria-checked', 'false')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.apiKeys.scopeAction })) })
    expect(onCreate).toHaveBeenCalledWith({ name: 'Script', scopes: ['read_habits', 'write_habits'], expiresAtUtc: '2026-11-20T14:59:59.000Z' }, expect.any(Function))
  })

  it('moves between the answers with the arrow keys and answers only on a press', async () => {
    const onCreate = vi.fn(() => Promise.resolve(createdKey))
    mount(locale, messages, { onCreate, onClose: vi.fn() })
    fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Script' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    const [first, second] = screen.getAllByRole('radio')
    first!.focus()
    fireEvent.keyDown(first!, { key: 'ArrowRight' })
    expect(second).toHaveFocus()
    expect(screen.getByRole('heading', { level: 1, name: messages.profile.apiKeys.accessQuestion })).toBeInTheDocument()
    fireEvent.click(second!)
    const never = screen.getByRole('radio', { name: messages.common.never })
    await act(async () => { fireEvent.keyDown(never, { key: 'ArrowRight' }) })
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('says that the copy failed and keeps the key on the page', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText: vi.fn(() => Promise.reject(new Error('refused'))) } })
    mount(locale, messages, { onCreate: vi.fn(() => Promise.resolve(createdKey)), onClose: vi.fn() })
    fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Script' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    fireEvent.click(screen.getByRole('radio', { name: messages.orbitMcp.permReadOnly }))
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: messages.common.never })) })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.orbitMcp.copy })) })
    expect(screen.getByText(messages.orbitMcp.keyCopyError)).toBeInTheDocument()
    expect(screen.getByText('orb_secret_value')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: messages.orbitMcp.copied })).toBeNull()
  })

  it('hands the flow to the code question without reporting it as left', async () => {
    vi.mocked(captureGuidedFlowEvent).mockClear()
    const onCreate = vi.fn(async (_request: unknown, onCreateGrantRequired: () => Promise<void>) => { await onCreateGrantRequired(); return null })
    mount(locale, messages, { onCreate: onCreate as (...args: unknown[]) => Promise<ApiKeyCreateResponse | null>, onClose: vi.fn() })
    fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Script' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    fireEvent.click(screen.getByRole('radio', { name: messages.orbitMcp.permReadOnly }))
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: messages.common.never })) })
    expect(onCreate).toHaveBeenCalledOnce()
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull()
    const events = vi.mocked(captureGuidedFlowEvent).mock.calls.map(([event]) => event.name)
    expect(events).toContain('guided_flow_step_viewed')
    expect(events).not.toContain('guided_flow_abandoned')
  })

  it('refuses a kept expiry draft that is in the past, with the reason under the date', async () => {
    const onCreate = vi.fn((..._args: unknown[]) => Promise.resolve(createdKey))
    mount(locale, messages, { draft: '2020-01-01T23:59', onCreate, onClose: vi.fn() })
    fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Script' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    fireEvent.click(screen.getByRole('radio', { name: messages.orbitMcp.permReadWrite }))
    expect(screen.getByLabelText(messages.profile.apiKeys.expiryDayLabel)).toHaveValue('2020-01-01')
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: messages.profile.apiKeys.scopeAction })) })
    expect(onCreate).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(messages.profile.apiKeys.expiryDayPassed)
  })

  it('keeps the flow on the expiry step with no close path while the create request runs', async () => {
    let resolveCreate: (value: ApiKeyCreateResponse) => void = () => {}
    const onCreate = vi.fn(() => new Promise<ApiKeyCreateResponse | null>((resolve) => { resolveCreate = resolve }))
    const onClose = vi.fn()
    mount(locale, messages, { trackBusy: true, onCreate, onClose })
    fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Script' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    fireEvent.click(screen.getByRole('radio', { name: messages.orbitMcp.permReadOnly }))
    await act(async () => { fireEvent.click(screen.getByRole('radio', { name: messages.common.never })) })
    expect(onCreate).toHaveBeenCalledOnce()
    expect(screen.queryByRole('button', { name: messages.common.close })).toBeNull()
    expect(screen.queryByRole('button', { name: messages.common.back })).toBeNull()
    await act(async () => { fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' }) })
    expect(screen.getByRole('heading', { level: 1, name: messages.profile.apiKeys.expiryQuestion })).toBeInTheDocument()
    expect(screen.queryByText(messages.common.discardChangesTitle)).toBeNull()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => { resolveCreate(createdKey) })
    expect(screen.getByRole('heading', { level: 1, name: messages.profile.keys.madeTitle.replace('|', ' ') })).toBeInTheDocument()
  })

  it('keeps every answer on the way back and asks before it drops a draft', () => {
    const onClose = vi.fn()
    mount(locale, messages, { onCreate: vi.fn(), onClose })
    fireEvent.change(screen.getByRole('textbox', { name: messages.orbitMcp.keyName }), { target: { value: 'Kept' } })
    fireEvent.click(screen.getByRole('button', { name: messages.common.continue }))
    fireEvent.click(screen.getByRole('button', { name: messages.common.back }))
    expect(screen.getByRole('textbox', { name: messages.orbitMcp.keyName })).toHaveValue('Kept')
    fireEvent.click(screen.getByRole('button', { name: messages.common.close }))
    expect(onClose).not.toHaveBeenCalled()
    expect(screen.getByText(messages.common.discardChangesTitle)).toBeInTheDocument()
  })
})
