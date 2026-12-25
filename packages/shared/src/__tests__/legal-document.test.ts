import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import { getTermsSections, legalTitle } from '../utils/legal-document'

const read = (key: string) => key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], en)

describe('legal documents', () => {
  it('has a text for each title and paragraph, and names the store in the subscription', () => {
    const values: unknown[] = []
    const sections = getTermsSections((key, given) => { if (given) values.push([key, given]); return String(read(key)) }, 'Google Play')
    expect(sections.map((section) => section.id)).toEqual(['intro', 'provider', 'eligibility', 'license', 'subscription', 'ai', 'no-medical-advice', 'warranty', 'liability', 'termination', 'governing-law', 'changes'])
    expect(sections.flatMap((section) => [section.title, ...section.paragraphs])).not.toContain('undefined')
    expect(values).toEqual([['terms.subscription.intro', { store: 'Google Play' }]])
  })

  it('breaks the title after its first word, unless the text already has a break', () => {
    expect(legalTitle('Terms of Service')).toBe('Terms|of Service')
    expect(legalTitle('Delete your|account')).toBe('Delete your|account')
  })
})
