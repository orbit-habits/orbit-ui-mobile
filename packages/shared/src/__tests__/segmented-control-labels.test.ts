import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { collectSegmentCallSites, segmentTranslation, SEGMENT_CALL_SITES, SEGMENT_ROW_ALLOWLIST } from '../test-support/segmented-control-inventory'
import { repositoryRoot } from '../test-support/repository-root'

const PRODUCT_NAMES = new Map([['orbitMcp.claudeWeb', 'Claude Web'], ['orbitMcp.claudeCode', 'Claude Code']])

describe.each(['web', 'mobile'] as const)('SegmentedControl labels on %s', (platform) => {
  const sites = collectSegmentCallSites(repositoryRoot, platform)

  it('names every call site, so that a new one gets its labels checked', () => {
    expect(sites.map((site) => site.path).sort((left, right) => left.localeCompare(right))).toEqual([...SEGMENT_CALL_SITES[platform]])
    expect(SEGMENT_ROW_ALLOWLIST.every((entry) => entry.reason.length > 0)).toBe(true)
  })

  it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('resolves every option to one word, or to the name of a product, in $locale', ({ messages }) => {
    expect(sites.length).toBeGreaterThan(0)
    for (const site of sites) for (const key of site.optionKeys) {
      const label = segmentTranslation(messages, key)
      if (PRODUCT_NAMES.has(key)) { expect(label).toBe(PRODUCT_NAMES.get(key)); continue }
      expect(label.trim().split(/\s+/), `${platform}/${site.path}: ${key} = ${label}`).toHaveLength(1)
      expect(label.trim().length).toBeGreaterThan(0)
    }
  })
})
