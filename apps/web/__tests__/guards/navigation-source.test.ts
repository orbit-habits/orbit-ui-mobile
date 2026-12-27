import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const roots = [
  ['web', resolve(__dirname, '../../components')],
  ['mobile', resolve(__dirname, '../../../mobile/components')],
] as const

describe('navigation source contracts', () => {
  it.each(roots)('%s ships no translations or accent-filled segmented option', (_app, componentsRoot) => {
    for (const file of ['ui/segmented-control.tsx', 'navigation/bottom-tab-bar.tsx']) {
      const source = readFileSync(resolve(componentsRoot, file), 'utf8')
      expect(source).not.toMatch(/useTranslations?\s*\(/)
    }
    const segments = readFileSync(resolve(componentsRoot, 'ui/segmented-control.tsx'), 'utf8')
    expect(segments).not.toMatch(/bg-\[var\(--primary\)\]|backgroundColor:\s*tokens\.primary|#C4530F/i)
  })
})
