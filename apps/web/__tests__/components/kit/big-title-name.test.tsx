import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BigTitle } from '@/components/kit/big-title'

describe('BigTitle', () => {
  it('names the heading with one sentence, a space between its two lines', () => {
    render(<BigTitle>{'Do you want to|start from scratch?'}</BigTitle>)
    expect(screen.getByRole('heading', { level: 1, name: 'Do you want to start from scratch?' })).toBeInTheDocument()
  })
})
