import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import type { SubscriptionStatus } from '@orbit/shared/types/profile'
import { holdAccount } from '@/__tests__/support/account-change'
import { PurchaseResult } from '@/components/upgrade/purchase-result'

const mocks = vi.hoisted(() => ({ replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: mocks.replace }) }))

const status = { hasProAccess: true, isTrialActive: false, isLifetimePro: false, plan: 'pro', planExpiresAt: '2999-01-01T00:00:00Z' } as unknown as SubscriptionStatus

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  holdAccount('user-1')
})

describe('PurchaseResult', () => {
  it('takes the focus as a window over the plans, and closes on Escape', async () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <button type="button">plans</button>
        <PurchaseResult purchaseConfirmed status={status} billing={null} accountId="user-1" from={null} timeZone="UTC" knownOrigin={() => null} />
      </NextIntlClientProvider>,
    )
    const page = screen.getByRole('dialog', { name: en.pro.on.title.replace('|', ' ') })
    await waitFor(() => expect(page.contains(document.activeElement)).toBe(true))
    expect(screen.queryByRole('button', { name: 'plans' }), 'the page behind the window is out of reach').toBeNull()
    await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Escape' }) })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(mocks.replace).not.toHaveBeenCalled()
  })
})
