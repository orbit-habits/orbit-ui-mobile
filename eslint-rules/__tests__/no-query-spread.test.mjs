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

tester.run('no-query-spread', require('../no-query-spread.cjs'), {
  valid: [
    'const mutation = useMutation({ mutationFn }); const api = { ...mutation }',
    'const api = { ...mutation, extra: 1 }',
    'enqueue({ ...nextMutation, id: next })',
    'const next = { ...queueItem, attempts: 1 }',
    'const api = { data: query.data, error: query.error, refetch: query.refetch }',
    'const { data, ...rest } = query',
    'const keys = [...query]',
    'const options = { ...queryOptions, enabled: true }',
    'const client = { ...queryClient }',
    'query.setOptions({ ...query.options, initialData: undefined })',
    'const state = useAuthStore((s) => s); const copy = { ...state }',
    'const result = useMemo(() => ({}), []); const copy = { ...result }',
  ],
  invalid: [
    'function useThing() { const query = useQuery({ queryKey: [] }); return { ...query, extra: 1 } }',
    'function useThing() { const habitsQuery = useHabitsQuery(); return { ...habitsQuery } }',
    'function useThing() { const result = useQuery({ queryKey: [] }); return { ...result, extra: 1 } }',
    'function useThing() { const state = useInfiniteQuery({ queryKey: [] }); return { ...state } }',
    'function useThing() { const r = useSuspenseQuery({ queryKey: [] }); return { ...r } }',
    'function useThing() { const info = useHabitScheduleQuery(id); return { ...info, ready: true } }',
    'function hold(query) { return { ...query, isError: true } }',
    'const copy = { a: 1, ...todayQuery }',
    'function Row() { const q = useQuery(options); return <Child {...q} /> }',
  ].map((code) => ({ code, errors: [{ messageId: 'noQuerySpread' }] })),
})
