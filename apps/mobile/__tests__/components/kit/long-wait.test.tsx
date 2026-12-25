import React from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ReactTestRenderer } from 'react-test-renderer'
import en from '@orbit/shared/i18n/en.json'
import { testI18n } from '@/__tests__/support/i18n'
import { PageSkeleton } from '@/components/kit/page-skeleton'

const renderer = require('react-test-renderer') as typeof import('react-test-renderer')

vi.mock('react-i18next', async (original) => ({
  ...await original<typeof import('react-i18next')>(),
  useTranslation: () => ({ t: testI18n.t.bind(testI18n), i18n: testI18n }),
}))

let tree: ReactTestRenderer
beforeEach(() => { vi.useFakeTimers() })
afterEach(async () => {
  await renderer.act(() => { tree.unmount() })
  vi.useRealTimers()
})

it('says that a page still waits after ten seconds, and not for an answer of eight', async () => {
  await renderer.act(() => { tree = renderer.create(<PageSkeleton shape="list" label={en.common.loading} top={null} />) })
  await renderer.act(() => { vi.advanceTimersByTime(8_000) })
  expect(JSON.stringify(tree.toJSON())).not.toContain(en.common.longWait)
  await renderer.act(() => { vi.advanceTimersByTime(2_000) })
  expect(JSON.stringify(tree.toJSON())).toContain(en.common.longWait)
})
