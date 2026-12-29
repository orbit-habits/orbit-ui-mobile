import { RuleTester } from 'eslint'
import parser from '@typescript-eslint/parser'
import { createRequire } from 'node:module'
import { afterAll, describe, it } from 'vitest'

const require = createRequire(import.meta.url)
RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll
const tester = new RuleTester({ languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } } })

const parts = ['web', 'mobile'].flatMap((platform) => [`/repo/apps/${platform}/components/progress/medal.tsx`, `/repo/apps/${platform}/app/(app)/progress/page.tsx`])

tester.run('no-raw-hex-colour', require('../no-raw-hex-colour.cjs'), {
  valid: [
    ...parts.flatMap((filename) => [
      { code: "const ink = 'var(--medal-blue-light)'", filename },
      { code: 'const style = { color: tokens.fg1 }', filename },
      { code: "const href = '#main'", filename },
      { code: "const note = 'issue #3160'", filename },
      { code: 'const title = `Ticket #${id}`', filename },
    ]),
    ...['web', 'mobile'].flatMap((platform) => [
      { code: "const paper = '#C4530F'", filename: `/repo/apps/${platform}/components/share/share-card.tsx` },
      { code: "const paper = '#C4530F'", filename: `/repo/apps/${platform}/components/milestone-share/milestone-card.tsx` },
      { code: "const ink = '#33150A'", filename: `/repo/apps/${platform}/lib/theme.ts` },
      { code: "const ink = '#33150A'", filename: `/repo/apps/${platform}/__tests__/medal.test.tsx` },
    ]),
    { code: "export const ICE = { fill: '#CFE6FA' }", filename: '/repo/packages/shared/src/theme/marks.ts' },
  ],
  invalid: parts.flatMap((filename) => [
    { code: "const ink = '#4F7FE0'", filename, errors: [{ messageId: 'noRawHex' }] },
    { code: "const ink = '#fff'", filename, errors: [{ messageId: 'noRawHex' }] },
    { code: 'const ring = `inset 0 0 0 4px #4F86C6`', filename, errors: [{ messageId: 'noRawHex' }] },
    { code: '<Check color="#ffffff" />', filename, errors: [{ messageId: 'noRawHex' }] },
    { code: "const veil = '#00000080'", filename, errors: [{ messageId: 'noRawHex' }] },
  ]),
})
