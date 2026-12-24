import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Skeleton } from '@/components/ui/skeleton'

function staticTokenValue(token: string): string {
  const stylesheet = readFileSync(resolve(process.cwd(), 'app/globals.css'), 'utf8')
  const escapedToken = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return stylesheet.match(new RegExp(`${escapedToken}:\\s*([^;]+);`))?.[1]?.trim() ?? ''
}

function skeletonPulseDeclaration(): string {
  const stylesheet = readFileSync(resolve(process.cwd(), 'app/kit.css'), 'utf8')
  return stylesheet.match(/\.k-load-part i\s*{([^}]+)}/)?.[1] ?? ''
}

function installStaticTokenStyle(token: string) {
  const style = document.createElement('style')
  style.textContent = `
    * { border-radius: 0px; }
    [class~="rounded-[var(${token})]"] { border-radius: ${staticTokenValue(token)}; }
  `
  document.head.append(style)
}

describe('Skeleton', () => {
  afterEach(() => {
    document.head.innerHTML = ''
    vi.useRealTimers()
  })

  it('exposes its label, busy state, and final-layout variant', () => {
    render(<Skeleton variant="habit-row" label="Loading habits" />)

    const unit = screen.getByRole('progressbar', { name: 'Loading habits' })
    expect(unit).toHaveAttribute('aria-busy', 'true')
    expect(unit).not.toHaveAttribute('aria-hidden')
    expect(unit).toHaveAttribute('data-variant', 'habit-row')
  })

  it('renders a habit row as one line with its round end', () => {
    render(<Skeleton variant="habit-row" label="Loading habits" />)
    const unit = screen.getByRole('progressbar', { name: 'Loading habits' })
    expect(unit.querySelectorAll('.k-load-line')).toHaveLength(1)
    expect(unit.querySelector('.k-load-line > i[data-round]')).not.toBeNull()
  })

  it('uses only an opacity pulse and no sweep or spinner', () => {
    const { container } = render(<Skeleton variant="settings" label="Loading settings" />)

    expect(container.querySelectorAll('.k-load-part i').length).toBeGreaterThan(0)
    expect(container.innerHTML).not.toMatch(/gradient|shimmer|spinner/i)
  })

  it('beats on the shared clock of the waiting shapes', () => {
    expect(skeletonPulseDeclaration()).toContain('var(--skeleton-beat)')
  })

  it('settles a stalled skeleton before eight seconds and leaves it visible', () => {
    vi.useFakeTimers()
    const { container } = render(<Skeleton variant="settings" label="Loading settings" />)

    vi.advanceTimersByTime(8_000)

    expect(skeletonPulseDeclaration()).not.toContain('infinite')
    expect(skeletonPulseDeclaration()).toContain('var(--skeleton-pulse-iterations)')
    expect(container.querySelector('.k-load-part')).toBeVisible()
  })

  it('renders the requested number of settings rows as one busy region', () => {
    const { container } = render(
      <Skeleton variant="settings" label="Loading profile" rows={8} />,
    )

    expect(screen.getByRole('progressbar', { name: 'Loading profile' })).toBeInTheDocument()
    expect(container.querySelectorAll('[data-settings-skeleton-row]')).toHaveLength(8)
  })
})
