import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { TodayQuietLine } from '@/components/today/today-quiet-line'

const stylesheet = readFileSync(resolve('app/globals.css'), 'utf8')

describe('the sentence change of the quiet line', () => {
  afterEach(cleanup)

  it('marks a changed sentence, never the first one, and a keyframe of the stylesheet plays it', () => {
    const { container, rerender } = render(<TodayQuietLine text="First sentence" destination="Abrir conversa" />)
    expect(container.querySelector('[data-sentence-change]')).toBeNull()
    rerender(<TodayQuietLine text="Second sentence" destination="Abrir conversa" />)
    expect(container.querySelector('[data-sentence-change]')).toHaveTextContent('Second sentence')
    const rule = /\.today-quiet-sentence\[data-sentence-change\] \{\s*animation: ([\w-]+) /.exec(stylesheet)!
    expect(stylesheet).toContain(`@keyframes ${rule[1]} {`)
  })

  it('stops the animation under reduced motion', () => {
    expect(stylesheet).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.today-quiet-sentence\[data-sentence-change\] \{\s*animation: none;/)
  })
})
