import { RuleTester } from 'eslint'
import tsParser from '@typescript-eslint/parser'
import { afterAll, describe, it } from 'vitest'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

RuleTester.describe = describe
RuleTester.it = it
RuleTester.afterAll = afterAll

const ruleTester = new RuleTester({ languageOptions: { parser: tsParser } })

const cache = (code) => ({ code, errors: [{ messageId: 'cacheSpy' }] })
const translator = (code) => ({ code, errors: [{ messageId: 'translatorSpy' }] })

ruleTester.run('no-cache-or-translator-spy', require('../no-cache-or-translator-spy.cjs'), {
  valid: [
    'expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true)',
    'expect(onClose).toHaveBeenCalledTimes(1)',
    'expect(fetchSpy.mock.calls).toHaveLength(2)',
    'const spy = vi.spyOn(storage, "setItem"); expect(spy).toHaveBeenCalled()',
    'vi.spyOn(queryClient, "cancelQueries").mockImplementationOnce(run)',
    "function mount() { const open = vi.spyOn(window, 'open'); return { open } }\nconst { open } = mount()\nexpect(open).toHaveBeenCalledWith(url)",
  ],
  invalid: [
    cache('expect(mocks.queryClient.invalidateQueries).toHaveBeenCalledWith({ queryKey: apiKeyKeys.lists() })'),
    cache('expect(mocks.queryClient.invalidateQueries).not.toHaveBeenCalledWith({ queryKey: apiKeyKeys.all })'),
    cache('expect(vi.mocked(client.setQueryData)).toHaveBeenCalledOnce()'),
    cache('const spy = vi.spyOn(queryClient, "refetchQueries").mockResolvedValue(); expect(spy).toHaveBeenCalled()'),
    cache('expect(invalidate).toHaveBeenCalled(); const client = { invalidateQueries: invalidate }'),
    cache('expect(queryClient.setQueryData.mock.calls[0]?.[1]).toEqual([])'),
    cache("function mount() { const invalidate = vi.spyOn(client, 'invalidateQueries'); return { invalidate } }\nconst { invalidate } = mount()\nexpect(invalidate).toHaveBeenCalledWith({ queryKey: k })"),
    cache("function mount() { const fetch = vi.spyOn(client, 'fetchQuery'); return { fetch } }\nconst { fetch } = mount()\nexpect(fetch).toHaveBeenCalledTimes(2)"),
    cache("function mount() { const invalidate = vi.spyOn(client, 'invalidateQueries'); return { invalidate } }\nconst harness = mount()\nexpect(harness.invalidate).toHaveBeenCalledWith({ queryKey: k })"),
    translator("expect(t).toHaveBeenCalledWith('errors.api.accountChanged')"),
    translator('expect(inputs.t).toHaveBeenLastCalledWith(key)'),
  ],
})
