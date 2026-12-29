import React from 'react'
import { StyleSheet, Text, View, type TextStyle, type ViewStyle } from 'react-native'
import { act, create, type ReactTestInstance, type ReactTestRenderer } from 'react-test-renderer'
import { I18nextProvider } from 'react-i18next'
import { QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API } from '@orbit/shared/api'
import { createMockProfile } from '@orbit/shared/__tests__/factories'
import { habitKeys, profileKeys } from '@orbit/shared/query'
import { DEFAULT_CONFIG } from '@orbit/shared/types/config'
import type { HabitScheduleItem } from '@orbit/shared/types/habit'
import { installHabitHookHarness, makeHabit, makeHabitPage, makeLogResponse, setOnline, PINNED_TEST_TIME } from '@/__tests__/support/habit-hook-harness'
import { testI18n } from '@/__tests__/support/i18n'
import { HabitList } from '@/components/habit-list'
import { HabitCheck } from '@/components/kit/habit-check'
import { flushQueuedMutations } from '@/lib/offline-mutations'
import { getAll as getQueuedMutations } from '@/lib/offline-queue'
import { publishMoods } from '@/components/scene/scene-controls'
import { startTodayLaunch } from '@/lib/today-launch'
import { __setWindowDimensions } from '../../../test-mocks/react-native'

vi.unmock('react-i18next')
vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: class extends React.Component<{ children?: React.ReactNode }> {
    present = () => Promise.resolve()
    dismiss = () => Promise.resolve()
    render() { return <>{this.props.children}</> }
  },
}))
vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))
vi.mock('expo-device', () => ({ isDevice: true }))
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }), useIsFocused: () => true }))
const span = vi.hoisted(() => ({ setAttribute: vi.fn(), end: vi.fn() }))
vi.mock('@sentry/react-native', () => ({ startInactiveSpan: vi.fn(() => span), captureException: vi.fn(), captureMessage: vi.fn(), addBreadcrumb: vi.fn(), setTag: vi.fn(), setContext: vi.fn(), withScope: vi.fn() }))

const harness = installHabitHookHarness()
const today = PINNED_TEST_TIME.toISOString().slice(0, 10)
let tree: ReactTestRenderer | undefined

beforeEach(() => { span.setAttribute.mockClear(); span.end.mockClear() })
afterEach(async () => {
  await act(() => tree?.unmount())
  tree = undefined
})

const nextTask = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
// WHY: vi.waitFor retries until the screen settles, and its timeout leaves room for a slow render https://vitest.dev/api/vi.html#vi-waitfor
const settle = (assertion: () => void) => vi.waitFor(async () => {
  await nextTask()
  assertion()
}, { timeout: 10_000 })

const layoutDial = () => {
  const dial = tree!.root.findAll((node: ReactTestInstance) => node.props.testID === 'day-dial')[0]
  if (dial) void act(() => { (dial.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 390, height: 700, x: 0, y: 0 } } }) })
}
const moon = (id: string) => tree!.root.findAll((node) => node.props.testID === `dial-habit-${id}`)[0]
const dialIds = () => [...new Set(tree!.root.findAll((node) => String(node.props.testID).startsWith('dial-habit-')).map((node) => String(node.props.testID).slice('dial-habit-'.length)))]
const checkOf = (id: string) => {
  let place = moon(id)!.parent!
  while (place.findAllByType(HabitCheck).length === 0) place = place.parent!
  return place.findAllByType(HabitCheck)[0]!
}
const isDone = (id: string) => Boolean(checkOf(id).props.checked)
const isFront = (id: string) => (moon(id)!.props.accessibilityState as { selected?: boolean } | undefined)?.selected === true
const pressCheck = (id: string) => { void act(() => { (checkOf(id).props.onPress as () => void)() }) }
const texts = () => tree!.root.findAllByType(Text).map((node) => [node.props.children].flat().join(''))
const writes = () => harness.requests.filter((request) => request.method !== 'GET')

interface Source { items: () => HabitScheduleItem[] }

async function mountToday(source: Source, props: Partial<React.ComponentProps<typeof HabitList>> = {}) {
  const profile = createMockProfile({ timeZone: 'UTC' })
  harness.queryClient.setQueryData(profileKeys.detail(), profile)
  harness.setRoute(`GET ${API.profile.get}`, () => Response.json(profile))
  harness.setRoute(`GET ${API.config.get}`, () => Response.json(DEFAULT_CONFIG))
  harness.setRoute(`GET ${API.habits.count}`, () => Response.json({ count: source.items().length }))
  harness.setRoute(`GET ${API.habits.list}`, () => Response.json(makeHabitPage(source.items())))
  await act(() => {
    tree = create(<I18nextProvider i18n={testI18n}><QueryClientProvider client={harness.queryClient}>
      <HabitList view="today" filters={{ dateFrom: today, dateTo: today, includeOverdue: true }} showCompleted onCreatePress={() => {}} {...props} />
    </QueryClientProvider></I18nextProvider>)
  })
}

const due = (id: string, extra: Partial<HabitScheduleItem> = {}) => makeHabit({ id, title: `Habit ${id}`, position: id.charCodeAt(0), dueDate: today, ...extra })

describe('a press on a habit of the Today dial', () => {
  it('logs the habit for the day on screen, fills its check and moves the front to the next open habit', async () => {
    const logged = new Set<string>()
    harness.setRoute(`POST ${API.habits.log('a')}`, () => { logged.add('a'); return Response.json(makeLogResponse('log-a')) })
    await mountToday({ items: () => ['a', 'b', 'c'].map((id) => due(id, { isLoggedInRange: logged.has(id), isCompleted: logged.has(id) })) })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b', 'c']) })
    expect(isFront('a')).toBe(true)

    pressCheck('a')

    expect(isDone('a')).toBe(true)
    expect(isFront('b')).toBe(true)
    await settle(() => expect(writes().map((request) => request.path)).toEqual([API.habits.log('a')]))
    expect(writes()[0]!.body).toMatchObject({ date: today })
  })

  it('unlogs a done habit with the same press, for the day on screen', async () => {
    const logged = new Set(['a'])
    harness.setRoute(`POST ${API.habits.log('a')}`, () => { logged.delete('a'); return Response.json(makeLogResponse('log-a')) })
    const open = (id: string) => due(id, { isLoggedInRange: logged.has(id), isCompleted: logged.has(id), instances: logged.has(id) ? [{ date: today, status: 'Completed', logId: `log-${id}` }] : [] })
    await mountToday({ items: () => ['a', 'b'].map(open) })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b']) })
    expect(isDone('a')).toBe(true)

    pressCheck('a')

    await settle(() => expect(isDone('a')).toBe(false))
    await settle(() => expect(writes().map((request) => `${request.method} ${request.path}`)).toEqual([`POST ${API.habits.log('a')}`]))
    expect(writes()[0]!.body).toMatchObject({ date: today })
  })
})

describe('what a check and a skip do on the Today dial', () => {
  it('cheers for a check, and sighs for the slip of a habit to avoid', async () => {
    const cheer = vi.fn(), sigh = vi.fn()
    publishMoods({ cheer, sigh })
    for (const id of ['a', 'b']) harness.setRoute(`POST ${API.habits.log(id)}`, () => Response.json(makeLogResponse(`log-${id}`)))
    await mountToday({ items: () => [due('a', { isBadHabit: true }), due('b'), due('c')] })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b', 'c']) })
    pressCheck('a')
    expect(cheer).not.toHaveBeenCalled()
    expect(sigh).toHaveBeenCalledOnce()
    pressCheck('b')
    expect(cheer).toHaveBeenCalledOnce()
    expect(sigh).toHaveBeenCalledOnce()
    publishMoods(null)
  })

  it('puts the next open habit in front after a skip, not a done one', async () => {
    let skipped = false
    harness.setRoute(`POST ${API.habits.skip('b')}`, () => { skipped = true; return new Response(null, { status: 204 }) })
    await mountToday({ items: () => [due('a', { isLoggedInRange: true, isCompleted: true }), ...(skipped ? [] : [due('b')]), due('c')] })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b', 'c']) })
    expect(isFront('b')).toBe(true)
    const skip = tree!.root.findAll((node) => node.props.accessibilityLabel === testI18n.t('habits.actions.skip') && typeof node.props.onPress === 'function')[0]!
    await act(async () => { (skip.props.onPress as () => void)(); await Promise.resolve() })
    await settle(() => expect(dialIds()).toEqual(['a', 'c']))
    expect(isFront('c')).toBe(true)
  })
})

describe('the quiet line of a habit on the Today dial', () => {
  const factsOf = (id: string) => moon(id)!.findAll((node) => node.props.testID === 'dial-facts')[0]?.findAllByType(Text).map((node) => [node.props.children].flat().join('')).filter((text) => text !== '·')

  it('shows the count of the checklist and the description, in front and away, and speaks them', async () => {
    const extra = { description: '**Round** the park', checklistItems: [{ text: 'Shoes', isChecked: true }, { text: 'Keys', isChecked: false }] }
    await mountToday({ items: () => [due('a', extra), due('b', extra)] })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b']) })
    for (const id of ['a', 'b']) expect(factsOf(id)).toEqual(['1/2', 'Round the park'])
    expect(moon('a')!.props.accessibilityLabel).toBe(`Habit a, ${testI18n.t('habits.form.checklist')}, 1 of 2, Round the park`)
  })

  it.each([[360, 13], [390, 15]])('keeps the description on the line with a time and a checklist at %i, and it is the part that gives way', async (width, size) => {
    __setWindowDimensions({ width, height: 844, scale: 1, fontScale: 1 })
    await mountToday({ items: () => [due('a', { dueTime: '07:30', description: 'Calm, near the window', checklistItems: [{ text: 'Shoes', isChecked: true }] })] })
    await settle(() => { layoutDial(); expect(factsOf('a')).toHaveLength(3) })
    const line = moon('a')!.findAll((node) => node.props.testID === 'dial-facts')[0]!
    const words = line.findAllByType(Text).find((node) => node.props.children === 'Calm, near the window')!
    expect(words.props.numberOfLines).toBe(1)
    expect(StyleSheet.flatten(words.props.style as TextStyle).fontSize).toBe(size)
    const room = line.findAllByType(View).map((node) => StyleSheet.flatten(node.props.style as ViewStyle)).find((style) => style.flexBasis !== undefined)
    expect(room!.flexBasis).toBeLessThanOrEqual(28)
    __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  })

  it('shows the clean days of a habit to avoid, and the slip in their place at the press', async () => {
    harness.setRoute(`POST ${API.habits.log('a')}`, () => Response.json(makeLogResponse('log-a')))
    await mountToday({ items: () => [due('a', { isBadHabit: true, cleanDays: 12 }), due('b')] })
    await settle(() => { layoutDial(); expect(factsOf('a')).toEqual(['12 days without a slip']) })
    pressCheck('a')
    expect(factsOf('a')![0]).toBe(testI18n.t('habits.statusDot.bad'))
    await settle(() => expect(writes()).toHaveLength(1))
  })
})

describe('the date of the Today dial', () => {
  it('draws the habits of the day and the completions of the day, and no task that finished before it', async () => {
    const items = [
      due('due-today', { position: 0 }),
      makeHabit({ id: 'completed-today', title: 'Completed today', position: 1, frequencyUnit: null, isCompleted: true, isLoggedInRange: true, dueDate: today, scheduledDates: [] }),
      makeHabit({ id: 'completed-earlier', title: 'Completed earlier', position: 2, frequencyUnit: null, isCompleted: true, isLoggedInRange: false, dueDate: '2026-08-01', scheduledDates: [] }),
    ]
    await mountToday({ items: () => items })

    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['due-today', 'completed-today']) })
    expect(isDone('completed-today')).toBe(true)
    expect(isDone('due-today')).toBe(false)
  })

  it('leaves the habits that are done out of the dial when the person hides them', async () => {
    await mountToday({ items: () => [due('open'), due('shut', { isLoggedInRange: true, isCompleted: true })] }, { showCompleted: false })

    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['open']) })
  })
})

describe('the day with nothing left on the Today dial', () => {
  const finished = (...ids: string[]) => () => ids.map((id) => due(id, { isLoggedInRange: true, isCompleted: true }))

  it('shows the quiet empty line and no dial when every habit is done and the person hides them', async () => {
    await mountToday({ items: finished('a', 'b') }, { showCompleted: false })

    await settle(() => expect(texts()).toContain(testI18n.t('habits.nothingOpen')))
    expect(dialIds()).toEqual([])
  })

  it('counts a due habit that is completed with no log in the range as done', async () => {
    await mountToday({ items: () => [due('a', { isLoggedInRange: false, isCompleted: true })] }, { showCompleted: false })

    await settle(() => expect(texts()).toContain(testI18n.t('habits.nothingOpen')))
    expect(dialIds()).toEqual([])
  })

  it('keeps every done habit on the dial when the person shows them', async () => {
    await mountToday({ items: finished('a', 'b') })

    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b']) })
    expect(isDone('a') && isDone('b')).toBe(true)
  })

  it('does not call the day empty when only a monthly habit is done', async () => {
    const items = [due('daily', { frequencyUnit: 'Day' }), due('monthly', { frequencyUnit: 'Month', isLoggedInRange: true })]
    await mountToday({ items: () => items })

    await settle(() => { layoutDial(); expect(dialIds()).toContain('daily') })
    expect(texts()).not.toContain(testI18n.t('habits.nothingOpen'))
  })

  it('brings the dial back, and drops the empty line, when the last completion is undone', async () => {
    let logged = true
    await mountToday({ items: () => ['a'].map((id) => due(id, { isLoggedInRange: logged, isCompleted: logged })) }, { showCompleted: false })
    await settle(() => expect(texts()).toContain(testI18n.t('habits.nothingOpen')))

    logged = false
    await act(async () => { await harness.queryClient.invalidateQueries({ queryKey: habitKeys.lists() }) })

    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a']) })
    expect(texts()).not.toContain(testI18n.t('habits.nothingOpen'))
  })
})

describe('the first paint of the Today dial', () => {
  it('ends the launch timing once, after the dial lays out, and says the rows came from the network', async () => {
    startTodayLaunch()
    await mountToday({ items: () => [due('a'), due('b')] })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b']) })
    const content = tree!.root.findAll((node) => typeof node.type === 'string' && node.props.collapsable === false && typeof node.props.onLayout === 'function' && (node.props.style as { flex?: number } | undefined)?.flex === 1)[0]!
    expect(span.end).not.toHaveBeenCalled()

    await act(() => { (content.props.onLayout as () => void)() })
    await act(() => { (content.props.onLayout as () => void)() })

    expect(span.setAttribute).toHaveBeenCalledWith('today.empty', false)
    expect(span.setAttribute).toHaveBeenCalledWith('today.from_cache', false)
    expect(span.end).toHaveBeenCalledOnce()
  })
})

describe('a refresh of the Today dial', () => {
  it('keeps the dial and its front habit on screen and shows the new words when the list is read again', async () => {
    let title = 'First words'
    await mountToday({ items: () => [due('a', { title }), due('b')] })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b']) })
    expect(texts()).toContain('First words')

    title = 'Fresh words'
    await act(async () => { await harness.queryClient.refetchQueries({ queryKey: habitKeys.lists() }) })

    await settle(() => expect(texts()).toContain('Fresh words'))
    expect(dialIds()).toEqual(['a', 'b'])
    expect(isFront('a')).toBe(true)
    expect(tree!.root.findAll((node) => typeof node.type === 'string' && String(node.props.testID).startsWith('skeleton'))).toHaveLength(0)
  })
})

describe('a press on the Today dial with no network', () => {
  it('fills the check at once, queues one log and sends it when the network is back', async () => {
    const logged = new Set<string>()
    harness.setRoute(`POST ${API.habits.log('a')}`, () => { logged.add('a'); return Response.json(makeLogResponse('log-a')) })
    await mountToday({ items: () => ['a', 'b'].map((id) => due(id, { isLoggedInRange: logged.has(id), isCompleted: logged.has(id) })) })
    await settle(() => { layoutDial(); expect(dialIds()).toEqual(['a', 'b']) })

    void act(() => { setOnline(false) })
    pressCheck('a')
    expect(isDone('a')).toBe(true)
    await settle(() => expect(getQueuedMutations().map((item) => item.type)).toEqual(['logHabit']))
    expect(logged.size).toBe(0)
    expect(isDone('a')).toBe(true)

    await act(async () => { setOnline(true); await flushQueuedMutations() })

    await settle(() => expect([...logged]).toEqual(['a']))
    await settle(() => expect(getQueuedMutations()).toEqual([]))
    expect(isDone('a')).toBe(true)
  })
})
