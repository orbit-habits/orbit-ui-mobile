import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { enableTestFlags, resetTestFlags } from '@orbit/shared/test-support/flag-state'
import { TodayQuietLine } from '@/components/today/today-quiet-line'

const stylesheet = readFileSync(resolve('app/globals.css'), 'utf8')

describe('the sentence change of the quiet line', () => {
  afterEach(() => { cleanup(); resetTestFlags() })

  it('marks a changed sentence of the guided flows, never the first one, and a keyframe of the stylesheet plays it', () => {
    enableTestFlags('orbit_guided_flows')
    const { container, rerender } = render(<TodayQuietLine text="First sentence" destination="Abrir conversa" />)
    expect(container.querySelector('[data-sentence-change]')).toBeNull()
    rerender(<TodayQuietLine text="Second sentence" destination="Abrir conversa" />)
    expect(container.querySelector('[data-sentence-change]')).toHaveTextContent('Second sentence')
    const rule = /\.today-quiet-sentence\[data-sentence-change\] \{\s*animation: ([\w-]+) /.exec(stylesheet)!
    expect(stylesheet).toContain(`@keyframes ${rule[1]} {`)
  })

  it('keeps the sentence still with the guided flows off', () => {
    const { container, rerender } = render(<TodayQuietLine text="First sentence" destination="Abrir conversa" />)
    rerender(<TodayQuietLine text="Second sentence" destination="Abrir conversa" />)
    expect(container.querySelector('[data-sentence-change]')).toBeNull()
    expect(container).toHaveTextContent('Second sentence')
  })

  it('stops the animation under reduced motion', () => {
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.today-quiet-sentence\[data-sentence-change\] \{\s*animation: none;/)
  })
})
