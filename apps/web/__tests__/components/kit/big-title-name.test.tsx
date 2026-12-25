import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BigTitle } from '@/components/kit/big-title'

describe('BigTitle', () => {
  it('names the heading with one sentence, a space between its two lines', () => {
    render(<BigTitle>{'Do you want to|start from scratch?'}</BigTitle>)
    expect(screen.getByRole('heading', { level: 1, name: 'Do you want to start from scratch?' })).toBeInTheDocument()
  })

  it('lets a title that is too long for one line of a phone take more lines', () => {
    render(<><BigTitle>{'Guardar dinheiro para a viagem de férias com a família|0 de 12.500 reais'}</BigTitle><BigTitle level={2}>{'Correr 100 km|0 de 100 km'}</BigTitle></>)
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('data-long', 'true')
    expect(screen.getByRole('heading', { level: 2 })).not.toHaveAttribute('data-long')
  })
})
