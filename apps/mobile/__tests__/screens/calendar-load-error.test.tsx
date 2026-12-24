import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { CalendarLoadError } from '@/app/(tabs)/calendar/_components/calendar-load-error'
import { press, renderNavigation } from '../components/ui/navigation-render'

const device = vi.hoisted(() => ({ online: true }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: device.online }) }))

type Tree = ReturnType<typeof renderNavigation>
const texts = (tree: Tree) => tree.hosts().flatMap((node) => (typeof node.props.children === 'string' ? [node.props.children] : []))
const retry = (tree: Tree) => tree.hosts().find((node) => typeof node.props.onPress === 'function' && node.findAll((inner) => inner.props.children === 'calendar.retry').length > 0)!

afterEach(() => { device.online = true })

describe('Calendar load error on the phone', () => {
  it('shows the title, one line and the retry as the one way on', () => {
    const onRetry = vi.fn()
    const tree = renderNavigation(<CalendarLoadError onRetry={onRetry} error="month unavailable" />)
    expect(texts(tree)).toContain('calendar.loadError')
    press(retry(tree))
    expect(onRetry).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('says the read needs a connection when the device is offline', () => {
    device.online = false
    const tree = renderNavigation(<CalendarLoadError onRetry={vi.fn()} error="month unavailable" />)
    expect(texts(tree)).toContain('offline.description')
    expect(texts(tree)).not.toContain('calendar.loadError')
    tree.unmount()
  })

  it('says the read needs a connection when the read failed for want of one', () => {
    const tree = renderNavigation(<CalendarLoadError onRetry={vi.fn()} error={new TypeError('Network request failed')} />)
    expect(texts(tree)).toContain('offline.description')
    tree.unmount()
  })

  it('holds the line and the retry in both locales', () => {
    expect(en.calendar.loadError).toBe('Could not load the calendar. Please try again.')
    expect(ptBR.calendar.loadError.length).toBeGreaterThan(0)
    expect(en.calendar.retry.length).toBeGreaterThan(0)
    expect(ptBR.calendar.retry.length).toBeGreaterThan(0)
  })
})
