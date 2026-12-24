import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { HabitRowLeading } from '@/components/habits/habit-row-leading'

describe('HabitRowLeading', () => {
  it.each([16, 20])('draws the emoji at %s', (emojiSize) => {
    render(<HabitRowLeading emoji="🌱" emojiSize={emojiSize} wellSize={32} />)

    expect(screen.getByText('🌱')).toHaveStyle({ fontSize: `${emojiSize}px` })
  })

  it('draws nothing for a habit with no emoji, so the title starts at the margin', () => {
    const { container } = render(<HabitRowLeading emoji={null} emojiSize={20} wellSize={32} />)

    expect(container).toBeEmptyDOMElement()
  })
})
