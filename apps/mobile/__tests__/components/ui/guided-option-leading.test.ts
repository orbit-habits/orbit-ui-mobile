import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const mobileRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const files = [
  'components/habits/guided/guided-step-views.tsx',
  'components/habits/guided/guided-detail-views.tsx',
  'components/habits/guided/reminder-kind-step.tsx',
  'components/habits/flow-steps/tag-step.tsx',
  'components/habits/flow-steps/template-step.tsx',
  'components/habits/flow-steps/goal-link-step.tsx',
  'components/habits/flow-steps/checklist-step.tsx',
  'components/goals/guided/goal-flow-steps.tsx',
  'components/goals/guided/goal-habits-step.tsx',
  'components/onboarding/guided-onboarding-flow.tsx',
]

function optionCardTags(source: string): { text: string; line: number }[] {
  const tags: { text: string; line: number }[] = []
  for (const match of source.matchAll(/<OptionCard(?=[\s/>])/g)) {
    let depth = 0
    let end = match.index
    for (; end < source.length; end += 1) {
      const character = source[end]
      if (character === '{') depth += 1
      else if (character === '}') depth -= 1
      else if (character === '>' && depth === 0 && source[end - 1] !== '=') break
    }
    tags.push({ text: source.slice(match.index, end + 1), line: source.slice(0, match.index).split('\n').length })
  }
  return tags
}

describe('every OptionCard of the guided habit and goal flows', () => {
  it('carries a leading icon', () => {
    const missing: string[] = []
    let total = 0
    for (const file of files) {
      for (const { text, line } of optionCardTags(readFileSync(path.join(mobileRoot, file), 'utf8'))) {
        total += 1
        if (!/\bleading=/.test(text)) missing.push(`${file}:${line}`)
      }
    }
    expect(total).toBeGreaterThan(0)
    expect(missing).toEqual([])
  })
})
