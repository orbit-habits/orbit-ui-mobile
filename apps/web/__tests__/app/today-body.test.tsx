import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { TodayBody } from '@/app/(app)/today-page-client'

it('keeps the same list in the page when a selection opens and closes', () => {
  const list = <ul aria-label="Habits" />
  const { rerender } = render(<TodayBody pick={false}>{list}</TodayBody>)
  const before = screen.getByRole('list', { name: 'Habits' })
  rerender(<TodayBody pick>{list}</TodayBody>)
  expect(screen.getByRole('list', { name: 'Habits' })).toBe(before)
  rerender(<TodayBody pick={false}>{list}</TodayBody>)
  expect(screen.getByRole('list', { name: 'Habits' })).toBe(before)
})
