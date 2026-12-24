import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ListRow } from '@/components/ui/list-row'

describe.each([['ListRow', ListRow]] as const)('%s typed text', (_name, Row) => {
  it('gives the full typed value of a personal row in its name, opens it on one press, and keeps it out of the translation of the app', () => {
    const title = 'Caminhar pelo bairro depois do trabalho e conversar com todos os amigos'
    render(<Row title={title} textMode="personal" chevron={false} />)
    const text = screen.getByLabelText(title, { selector: '[data-slot="list-row-title"]' })
    expect(text).toHaveAttribute('data-slot', 'list-row-title')
    expect(text).toHaveAttribute('data-personal-text', '')
    const press = screen.getByRole('button', { name: title })
    expect(press).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(press)
    expect(screen.getByRole('button', { name: title })).toHaveAttribute('aria-expanded', 'true')
  })
})
