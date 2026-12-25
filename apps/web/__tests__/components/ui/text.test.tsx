import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Text } from '@/components/ui/text'
import { installLayoutStep } from '@/__tests__/support/layout-step'

const layout = installLayoutStep()

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function wrapLines(lines: number) {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ height: 20 * lines, width: 100, top: 0, left: 0, right: 100, bottom: 20 * lines, x: 0, y: 0, toJSON: () => ({}) })
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ paddingTop: '0px', paddingBottom: '0px', lineHeight: '20px' } as CSSStyleDeclaration)
}

describe('Text lines (web)', () => {
  it.each(['label', 'prose'] as const)('gives a %s text of 2 lines or more the readable line height and marks it multiline', (fit) => {
    wrapLines(2)
    const { container } = render(<Text fit={fit} role="row">A title that takes two lines</Text>)
    expect(window.getComputedStyle).not.toHaveBeenCalled()
    layout()
    const text = container.querySelector('[data-fit]') as HTMLElement
    expect(text).toHaveAttribute('data-row-multiline')
    expect(text.style.lineHeight).toMatch(/1\.4em/)
  })

  it('keeps the declared line height of a text on one line', () => {
    wrapLines(1)
    const { container } = render(<Text fit="prose" role="row">One line</Text>)
    layout()
    const text = container.querySelector('[data-fit]') as HTMLElement
    expect(text).not.toHaveAttribute('data-row-multiline')
    expect(text.style.lineHeight).toBe('1.28')
  })

  it('leaves a person-typed text at its declared line height', () => {
    wrapLines(2)
    const { container } = render(<Text fit="user" role="row">Typed by a person</Text>)
    layout()
    const text = container.querySelector('[data-fit]') as HTMLElement
    expect(text).not.toHaveAttribute('data-row-multiline')
    expect(text.style.lineHeight).toBe('1.28')
  })

  it('marks each name Orbit as untranslated and keeps the rest to the page translator', () => {
    const { container } = render(<Text fit="label" role="row">About Orbit</Text>)
    const text = container.querySelector('[data-fit]') as HTMLElement
    expect(text).not.toHaveAttribute('translate')
    expect([...text.querySelectorAll('[translate="no"]')].map((node) => node.textContent)).toEqual(['Orbit'])
    expect(text).toHaveTextContent('About Orbit')
  })

  it('renders a text with translate="no" whole, with no inner mark', () => {
    const { container } = render(<Text fit="label" role="row" translate="no">Orbit Pro</Text>)
    const text = container.querySelector('[data-fit]') as HTMLElement
    expect(text).toHaveAttribute('translate', 'no')
    expect(text.children).toHaveLength(0)
  })
})
