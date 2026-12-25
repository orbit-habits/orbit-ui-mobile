import { act } from 'react-test-renderer'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LogTimeSheet } from '@/components/habits/log-time-sheet'
import { renderedText } from '../../support/react-test-renderer'
import { press, renderNavigation } from '../ui/navigation-render'

beforeEach(() => {
  vi.stubEnv('TZ', 'America/Sao_Paulo')
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-28T15:20:00Z') })
  vi.stubGlobal('fetch', () => Promise.resolve(Response.json({}, { status: 404 })))
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it.each([[null, '15:20'], ['Asia/Tokyo', '00:20']] as const)('gives the hour of the account for Now with the time zone %s, on a device in another one', async (timeZone, time) => {
  const onSave = vi.fn(() => Promise.resolve())
  const tree = renderNavigation(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><LogTimeSheet open reminderTime="08:00" timeZone={timeZone} onSave={onSave} onClose={vi.fn()} /></QueryClientProvider>)
  const tap = (name: string) => act(async () => {
    press(tree.hosts().find((node) => typeof node.props.onPress === 'function' && (node.props.accessibilityLabel === name || renderedText(node.props.children) === name))!)
    await Promise.resolve()
  })
  await tap('calendar.timeGrid.now')
  await tap('common.save')
  expect(onSave).toHaveBeenCalledExactlyOnceWith(time)
  tree.unmount()
})
