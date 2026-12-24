import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resetTestFlags } from '@orbit/shared/test-support/flag-state'
import { TodayQuietLine } from '@/components/today/today-quiet-line'

afterEach(resetTestFlags)

describe('the quiet line of Today', () => {
  it('is one button named by its sentence, described by its destination, and presses to its owner', () => {
    const onPress = vi.fn()
    render(<TodayQuietLine text="Sua rotina mudou. Vamos conversar?" destination="Abre a conversa" onPress={onPress} />)
    const line = screen.getByRole('button', { name: 'Sua rotina mudou. Vamos conversar?' })
    expect(line).toHaveAccessibleDescription('Abre a conversa')
    expect(line.querySelector('[data-asset="orbit-mascot"]')).toBeNull()
    line.click()
    expect(onPress).toHaveBeenCalledOnce()
  })

  it('is a link when it has a destination page', () => {
    render(<TodayQuietLine text="Veja o seu progresso" destination="Abre o progresso" href="/progress" />)
    expect(screen.getByRole('link', { name: 'Veja o seu progresso' })).toHaveAttribute('href', '/progress')
  })

  it('waits as a skeleton bar that a screen reader never reads, keeps its sentence as the name, and stays shut', () => {
    const { container } = render(<TodayQuietLine text="summary.loading" destination="summary.loading" disabled busy loading />)
    const line = screen.getByRole('button', { name: 'summary.loading' })
    expect(line).toBeDisabled()
    expect(container.querySelector('[data-today-astra-slot]')).toHaveAttribute('aria-busy', 'true')
    const wait = container.querySelector('[data-summary-skeleton]')!
    expect(wait).toHaveAttribute('aria-hidden', 'true')
    expect(wait.querySelector('[data-variant="fill"]')).not.toBeNull()
    expect(line).not.toHaveTextContent('summary.loading')
  })

  it('holds the room of two lines for a one line sentence and for the wait, so the row below does not move', () => {
    const { container, rerender } = render(<TodayQuietLine text="Sua rotina mudou." destination="d" />)
    expect(screen.getByText('Sua rotina mudou.')).toHaveClass('min-h-[2lh]')
    rerender(<TodayQuietLine text="Sua rotina mudou." destination="d" loading />)
    expect(container.querySelector('[data-summary-skeleton]')).toHaveClass('min-h-[2lh]')
  })

  it('announces a changed sentence only when the caller asks for it', () => {
    const { rerender } = render(<TodayQuietLine text="One" destination="d" announce />)
    expect(screen.getByText('One')).toHaveAttribute('aria-live', 'polite')
    rerender(<TodayQuietLine text="Two" destination="d" />)
    expect(screen.getByText('Two')).not.toHaveAttribute('aria-live')
  })
})
