import { describe, expect, it } from 'vitest'
import { compileClassRules } from '@/__tests__/support/compiled-class-rules'

function element(className: string) {
  const node = document.createElement('button')
  node.className = className
  return node
}

describe('compileClassRules', () => {
  it('gives a compound class rule only to an element that carries every class of the compound', async () => {
    const rules = await compileClassRules(['orbit-selection-ring', 'habit-control-motion'])
    const compoundStates = (node: Element) => rules.rulesFor(node).map(({ state }) => state).filter((state) => state.startsWith('.'))
    expect(compoundStates(element('orbit-selection-ring'))).toEqual([])
    expect(compoundStates(element('orbit-selection-ring habit-control-motion'))).toContain('.habit-control-motion:active')
  }, 60_000)
})
