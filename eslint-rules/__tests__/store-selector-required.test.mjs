import { RuleTester } from 'eslint'
import parser from '@typescript-eslint/parser'
import { createRequire } from 'node:module'
import { afterAll, describe, it } from 'vitest'

const require = createRequire(import.meta.url)
RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const tester = new RuleTester({
  languageOptions: {
    parser,
    ecmaVersion: 2022,
    sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
})

tester.run('store-selector-required', require('../store-selector-required.cjs'), {
  valid: [
    'const setAuth = useAuthStore((state) => state.setAuth)',
    'const { error, clear } = useThrottleStore(useShallow((state) => ({ error: state.error, clear: state.clear })))',
    'const chat = useChatStore(useShallow(selectComposerChat))',
    'const state = useAuthStore.getState()',
    'const value = useStore(store, (state) => state.value)',
    'const session = useSession()',
    'const stored = useStoredValue()',
    'const store = createStore()',
    'const value = stores.useAuthStore()',
  ],
  invalid: [
    'const { setAuth } = useAuthStore()',
    'const state = useUIStore()',
    'const { notice } = useDesktopUpdateStore<Notice>()',
    'function Banner() { const { minVersion } = useVersionGateStore(); return minVersion }',
    'const value = useStore()',
  ].map((code) => ({ code, errors: [{ messageId: 'storeSelectorRequired' }] })),
})
