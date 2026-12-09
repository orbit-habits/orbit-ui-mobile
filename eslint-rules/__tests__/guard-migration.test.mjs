import { RuleTester } from 'eslint'
import tsParser from '@typescript-eslint/parser'
import { afterAll, describe, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const ruleTester = new RuleTester({
  languageOptions: {
    parser: tsParser,
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
})

const rule = (name) => require(`../${name}.cjs`)

ruleTester.run('no-double-assertion', rule('no-double-assertion'), {
  valid: [
    'const habit = value as Habit',
    'const count = input as unknown',
    'const narrowed = JSON.parse(raw) as { id: string }',
    'const widened = habit as Habit | undefined',
  ],
  invalid: [
    { code: 'const habit = value as unknown as Habit', errors: [{ messageId: 'doubleAssertion' }] },
    { code: 'const habit = value as any as Habit', errors: [{ messageId: 'doubleAssertion' }] },
    {
      code: 'fn(payload as unknown as Record<string, string>)',
      errors: [{ messageId: 'doubleAssertion' }],
    },
  ],
})

ruleTester.run('no-unjustified-disable', rule('no-unjustified-disable'), {
  valid: [
    'const a = 1 // eslint-disable-line no-console -- test asserts raw console output',
    '/* eslint-disable no-console -- fixture prints to stdout by design */\nconst b = 2',
    '// eslint-disable-next-line no-undef -- tooling directive fixture\nconst c = 3',
    '// a normal comment mentioning nothing special\nconst d = 4',
  ],
  invalid: [
    {
      code: '// eslint-disable-next-line no-console\nconsole.error("x")',
      errors: [{ messageId: 'missingReason' }],
    },
    {
      code: '/* eslint-disable no-console */\nconst b = 2',
      errors: [{ messageId: 'missingReason' }],
    },
    {
      code: 'const a = 1 // eslint-disable-line no-console',
      errors: [{ messageId: 'missingReason' }],
    },
  ],
})

ruleTester.run('no-feature-key-assertion', rule('no-feature-key-assertion'), {
  valid: [
    'const key = "offline_mode" satisfies FeatureKey',
    'const habit = value as Habit',
    'const items = ["a"] as const',
  ],
  invalid: [
    { code: 'const key = "new_flag" as FeatureKey', errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'const key = <FeatureKey>"new_flag"', languageOptions: { parserOptions: { ecmaFeatures: { jsx: false } } }, errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'const key = "new_flag" as config.FeatureKey', errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'const key = "new_flag" as FeatureKey | undefined', errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'const keys = ["new_flag"] as FeatureKey[]', errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'const set = new Set(["new_flag"]) as Set<FeatureKey>', errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'import type { FeatureKey as Flag } from "./config"\nconst key = "new_flag" as Flag', errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'const key = "new_flag" as import("./config").FeatureKey', errors: [{ messageId: 'featureKeyAssertion' }] },
    { code: 'type Flag = FeatureKey\nconst key = "new_flag" as Flag', errors: [{ messageId: 'featureKeyAssertion' }] },
  ],
})
