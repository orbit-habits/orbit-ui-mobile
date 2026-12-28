import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { StrictMode } from 'react'

const mockLogout = vi.fn()
const { replace } = vi.hoisted(() => ({ replace: vi.fn() }))
let mockSessionRefreshFailed = false

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }))
const motion = vi.hoisted(() => ({ reducedMotion: false }))
vi.mock('@/hooks/use-viewport-match', () => ({
  useViewportMatch: (query: string) => query.includes('prefers-reduced-motion') ? motion.reducedMotion : false,
}))
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string, params?: Record<string, unknown>) => {
    if (params) return `${key}(${JSON.stringify(params)})`
    return key
  },
}))

vi.mock('@/stores/auth-store', () => ({
  useAuthStore: () => ({
    get sessionRefreshFailed() {
      return mockSessionRefreshFailed
    },
    logout: mockLogout,
  }),
  getHeldAccountId: () => 'account-1',
}))

import { ExpiryWarning } from '@/components/ui/expiry-warning'

describe('ExpiryWarning', () => {
  beforeEach(() => {
    mockLogout.mockClear()
    replace.mockClear()
    mockSessionRefreshFailed = false
  })

  it('renders nothing while silent session refreshes succeed', () => {
    const { container } = render(<ExpiryWarning />)
    expect(container.innerHTML).toBe('')
    expect(replace).not.toHaveBeenCalled()
  })

  it('keeps a confirmed ended session on the same page until the person presses sign in', () => {
    mockSessionRefreshFailed = true
    const mounted = render(<StrictMode><ExpiryWarning /></StrictMode>)
    mounted.rerender(<StrictMode><ExpiryWarning /></StrictMode>)

    expect(screen.getByText('auth.sessionSignedOut')).toBeInTheDocument()
    expect(replace).not.toHaveBeenCalled()
    expect(mockLogout).not.toHaveBeenCalled()
  })

  it('shows the signed-out message only after refresh fails', () => {
    mockSessionRefreshFailed = true
    render(<ExpiryWarning />)
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(screen.getByText('auth.sessionSignedOut')).toBeInTheDocument()
  })

  it('offers sign in after refresh fails and never offers refresh', () => {
    mockSessionRefreshFailed = true
    render(<ExpiryWarning />)
    expect(screen.getByText('auth.signIn')).toBeInTheDocument()
    expect(screen.queryByText('auth.refresh')).not.toBeInTheDocument()
  })

  it('uses the shared small ghost pill for recovery', () => {
    mockSessionRefreshFailed = true
    render(<ExpiryWarning />)
    const action = screen.getByRole('button', { name: 'auth.signIn' })
    expect(action).toHaveAttribute('data-size', 'sm')
    expect(action).toHaveAttribute('data-variant', 'ghost')
  })

  it('keeps the message and the sign in action, and shows Orbit in Parado', () => {
    mockSessionRefreshFailed = true
    render(<ExpiryWarning />)
    expect(screen.getByText('auth.sessionSignedOut')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'auth.signIn' })).toBeInTheDocument()
    expect(document.querySelectorAll('[data-orbit-face="rig"][data-orbit-state="parado"]')).toHaveLength(1)
    expect(document.querySelector('[data-orbit-state="feliz"]')).toBeNull()
  })

  it.each([[false, 'running'], [true, 'still']] as const)('draws Orbit with reduced motion %s as %s', (reducedMotion, loop) => {
    motion.reducedMotion = reducedMotion
    mockSessionRefreshFailed = true
    try {
      render(<ExpiryWarning />)
      expect(document.querySelector('[data-orbit-face="rig"]')).toHaveAttribute('data-orbit-loop', loop)
    } finally {
      motion.reducedMotion = false
    }
  })

  it('signs the person out and returns to the same page after the sign-in', () => {
    mockSessionRefreshFailed = true
    globalThis.history.replaceState(null, '', '/habits/habit-1?date=2026-12-28')
    render(<ExpiryWarning />)
    fireEvent.click(screen.getByRole('button', { name: 'auth.signIn' }))
    expect(mockLogout).toHaveBeenCalledExactlyOnceWith({ returnUrl: '/habits/habit-1?date=2026-12-28' })
  })

  it('navigates through logout when sign in is clicked', () => {
    mockSessionRefreshFailed = true
    render(<ExpiryWarning />)
    fireEvent.click(screen.getByText('auth.signIn'))
    expect(mockLogout).toHaveBeenCalled()
  })
})
