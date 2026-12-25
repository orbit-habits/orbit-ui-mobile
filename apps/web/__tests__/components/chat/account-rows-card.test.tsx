import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { BlockFrameProps } from '@orbit/shared/contracts/blocks'
import { AccountRowsCard } from '@/components/chat/account-rows-card'
import { expectCopyStateIcon } from '@/__tests__/support/copy-state-icon'

const rewardState = vi.hoisted(() => ({ stats: { rewardType: 'pro_days', proDaysPerReferral: 7, discountPercent: 23 }, locale: '' }))
const referralRead = vi.hoisted(() => vi.fn())
vi.mock('@/hooks/use-referral', () => ({ useReferral: () => { referralRead(); return { stats: rewardState.stats } } }))
const mocks = vi.hoisted(() => ({ push: vi.fn(), writeText: vi.fn(), share: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }))
vi.mock('next-intl', async (importActual) => {
  const actual = await importActual<typeof import('next-intl')>()
  return { ...actual, useLocale: () => rewardState.locale || 'pt-BR', useTranslations: () => (key: string, params?: Record<string, string | number>) => rewardState.locale ? (() => { const translate = actual.createTranslator({ locale: rewardState.locale, messages: rewardState.locale === 'en' ? en : ptBR }); return translate(key as Parameters<typeof translate>[0], params) })() : key }
})
vi.mock('@/components/chat/block-frame', () => ({ BlockFrame: ({ title, body, actions }: BlockFrameProps) => <section><h2>{title}</h2>{body}{actions}</section> }))

describe('Astra account rows on web', () => {
  beforeEach(() => {
    vi.clearAllMocks(); rewardState.locale = ''
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: mocks.writeText } })
    Object.defineProperty(navigator, 'share', { configurable: true, value: mocks.share })
    mocks.writeText.mockResolvedValue(undefined)
    mocks.share.mockResolvedValue(undefined)
  })

  it('keeps plan rows read only and drops unknown keys', () => {
    render(<AccountRowsCard accountRows={{ kind: 'plan', surfaceId: 'profile', rows: [
      { key: 'plan', value: 'Pro', valueType: 'enum' },
      { key: 'trialEnd', value: '2026-09-26T12:00:00Z', valueType: 'date' },
      { key: 'lifetime', value: 'true', valueType: 'boolean' },
      { key: 'unknownKey', value: 'hidden', valueType: 'text' },
    ] }} />)
    expect(screen.getByText('chat.account.value.plan.Pro')).toBeInTheDocument()
    expect(screen.getByText('chat.account.yes')).toBeInTheDocument()
    expect(screen.getByText(/set\./)).toBeInTheDocument()
    expect(screen.queryByText('hidden')).not.toBeInTheDocument()
    expect(screen.queryByText(/upgrade\./)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'chat.account.open' })).not.toBeInTheDocument()
  })

  it('discloses complete account values without navigating', () => {
    const email = `${'longaddress'.repeat(12)}@example.com`
    const name = 'Ler palavraMuitoLonga todos os dias'
    const { container } = render(<AccountRowsCard accountRows={{ kind: 'profile', surfaceId: 'profile', rows: [
      { key: 'name', value: name, valueType: 'text' },
      { key: 'email', value: email, valueType: 'text' },
    ] }} />)
    for (const value of [name, email]) {
      const disclosure = screen.getByRole('button', { name: new RegExp(value) })
      expect(disclosure).toHaveAttribute('aria-expanded', 'false')
      const text = container.querySelector(`[data-personal-text][aria-label="${value}"]`)
      expect(text).toBeInTheDocument()
      fireEvent.click(disclosure)
      expect(disclosure).toHaveAttribute('aria-expanded', 'true')
      expect(container.querySelector(`[data-personal-text-expanded][aria-label="${value}"]`)).toBeInTheDocument()
    }
    expect(mocks.push).not.toHaveBeenCalled()
  })

  it('copies the referral code and shares its link without a destination chip', async () => {
    render(<AccountRowsCard accountRows={{ kind: 'referral', surfaceId: 'profile', rows: [], referralCode: 'ORBIT123', referralLink: 'https://example.com/r/ORBIT123' }} />)
    expect(screen.getByText('ORBIT123')).not.toHaveClass('truncate')
    expect(screen.getByText('ORBIT123')).toHaveAttribute('translate', 'no')
    fireEvent.click(screen.getByRole('button', { name: 'chat.account.copy' }))
    await waitFor(() => expect(mocks.writeText).toHaveBeenCalledWith('ORBIT123'))
    expect(await screen.findByRole('status')).toHaveTextContent('chat.account.copied')
    expect(screen.getByRole('button', { name: 'chat.account.copied' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'chat.account.share' }))
    await waitFor(() => expect(mocks.share).toHaveBeenCalledWith({ title: 'referral.share.title', text: 'referral.share.proDays', url: 'https://example.com/r/ORBIT123' }))
    expect(screen.queryByRole('button', { name: 'chat.account.open' })).not.toBeInTheDocument()
  })

  it('swaps the copy icon through CopyStateIcon with scale, opacity and blur on the shared fast duration and swaps instantly under reduced motion', async () => {
    render(<AccountRowsCard accountRows={{ kind: 'referral', surfaceId: 'profile', rows: [], referralCode: 'ORBIT123' }} />)
    expectCopyStateIcon(screen.getByRole('button', { name: 'chat.account.copy' }), { copied: false, strokeWidth: 2 })
    fireEvent.click(screen.getByRole('button', { name: 'chat.account.copy' }))
    await waitFor(() => expectCopyStateIcon(screen.getByRole('button', { name: 'chat.account.copied' }), { copied: true, strokeWidth: 2 }))
  })

  it('transitions the CSS property that the Tailwind scale utilities write', async () => {
    const { compile } = await import('tailwindcss')
    const css = (await compile('@tailwind utilities;')).build(['scale-[0.25]', 'scale-100'])
    const written = [...css.matchAll(/^\s{2}(scale|transform):/gm)].map(match => match[1])
    expect(new Set(written)).toEqual(new Set(['scale']))
    const { container } = render(<AccountRowsCard accountRows={{ kind: 'referral', surfaceId: 'profile', rows: [], referralCode: 'ORBIT123' }} />)
    const transitionClass = [...container.querySelector('[data-icon-swap="copy"]')!.classList].find(name => name.startsWith('transition-['))!
    expect(transitionClass.slice('transition-['.length, -1).split(',')).toContain('scale')
  })

  it('says nothing when the person closes the share sheet, and says a failed share', async () => {
    render(<AccountRowsCard accountRows={{ kind: 'referral', surfaceId: 'profile', rows: [], referralLink: 'https://example.com/r/ORBIT123' }} />)
    const share = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'chat.account.share' })) })
    mocks.share.mockRejectedValueOnce(new DOMException('Share canceled', 'AbortError'))
    await share()
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    mocks.share.mockRejectedValueOnce(new Error('Failed'))
    await share()
    expect(screen.getByRole('status')).toHaveTextContent('chat.account.shareError')
  })

  it.each([
    { name: 'code', button: 'chat.account.copy', said: 'chat.account.copied', share: mocks.share },
    { name: 'link', button: 'referral.drawer.copyLink', said: 'referral.drawer.linkCopied', share: undefined },
  ])('takes the word for a copied $name back after 2 seconds', async ({ button, said, share }) => {
    vi.useFakeTimers()
    Object.defineProperty(navigator, 'share', { configurable: true, value: share })
    render(<AccountRowsCard accountRows={{ kind: 'referral', surfaceId: 'profile', rows: [], referralCode: 'ORBIT123', referralLink: 'https://example.com/r/ORBIT123' }} />)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: button })) })
    expect(screen.getByRole('status')).toHaveTextContent(said)
    act(() => { vi.advanceTimersByTime(2000) })
    expect(screen.getByRole('status')).toBeEmptyDOMElement()
    vi.useRealTimers()
  })

  it('offers link copy when browser sharing is unavailable', async () => {
    Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
    render(<AccountRowsCard accountRows={{ kind: 'referral', surfaceId: 'profile', rows: [], referralLink: 'https://example.com/r/ORBIT123' }} />)
    fireEvent.click(screen.getByRole('button', { name: 'referral.drawer.copyLink' }))
    await waitFor(() => expect(mocks.writeText).toHaveBeenCalledWith('https://example.com/r/ORBIT123'))
  })
  it.each(['en', 'pt-BR'])('recognizes the actual Pro-days record and hides its unrelated percent in %s', (locale) => {
    rewardState.locale = locale
    render(<AccountRowsCard accountRows={{ kind: 'referral', surfaceId: 'profile', referralCode: 'ORBIT123', referralLink: 'https://example.com/r/ORBIT123', rows: [
      { key: 'successfulReferrals', value: '8', valueType: 'count' },
      { key: 'pendingReferrals', value: '2', valueType: 'count' },
      { key: 'maxReferrals', value: '10', valueType: 'count' },
      { key: 'rewardType', value: 'pro_days', valueType: 'enum' },
      { key: 'discountPercent', value: '23', valueType: 'count' },
    ] }} />)
    expect(screen.getByText(locale === 'en' ? 'Days of Pro' : 'Dias de Pro')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('23%')
    fireEvent.click(screen.getByRole('button', { name: locale === 'en' ? en.chat.account.share : ptBR.chat.account.share }))
    expect(mocks.share).toHaveBeenCalledWith(expect.objectContaining({ text: expect.stringContaining(locale === 'en' ? 'I can earn 7 days of Pro.' : 'Eu posso ganhar 7 dias de Pro.'), url: 'https://example.com/r/ORBIT123' }))
  })

  it.each(['profile', 'plan'] as const)('does not read the referral dashboard for a %s record', (kind) => {
    render(<AccountRowsCard accountRows={{ kind, surfaceId: 'profile', rows: [] }} />)
    expect(referralRead).not.toHaveBeenCalled()
  })

})

it('renders the profile when the time zone is unsupported', () => {
  render(<AccountRowsCard accountRows={{ kind: 'profile', surfaceId: 'profile', rows: [{ key: 'timeZone', value: 'Unsupported/Zone', valueType: 'text' }] }} />)
  expect(screen.getByText('Unsupported/Zone')).toBeInTheDocument()
})

  it.each(['plan', 'profile', 'referral'] as const)('filters missing values only for the %s card', (kind) => {
    render(<AccountRowsCard accountRows={{ kind, surfaceId: 'profile', rows: [
      { key: 'plan', value: 'Pro', valueType: 'enum' },
      { key: 'trialEnd', value: '2026-11-01T12:00:00Z', valueType: 'date' },
      { key: 'planExpiry', value: null, valueType: 'date' },
      { key: 'interval', value: '', valueType: 'enum' },
      { key: 'source', value: null, valueType: 'enum' },
      { key: 'lifetime', value: 'false', valueType: 'boolean' },
      { key: 'astraAllowance', value: '78/250', valueType: 'count' },
    ] }} />)
    const output = document.body.textContent!
    expect(output).toContain('chat.account.value.plan.Pro')
    expect(output).toContain('chat.account.row.trialEnd')
    expect(output).toContain('78 / 250')
    for (const key of ['planExpiry', 'interval', 'source', 'lifetime']) {
      expect(output.includes(`chat.account.row.${key}`)).toBe(kind !== 'plan')
    }
    expect(output.includes('chat.account.notSet')).toBe(kind !== 'plan')
    expect(output.includes('chat.account.no')).toBe(kind !== 'plan')
  })
