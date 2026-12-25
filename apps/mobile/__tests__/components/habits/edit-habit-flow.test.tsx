import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react-test-renderer'
import { router } from 'expo-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import { habitSuggestionDraftFixture } from '@orbit/shared/test-support/chat-fixtures'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { makeHabitDetail } from '@orbit/shared/test-support/habit-detail-fixtures'
import { EditHabitModal } from '@/components/habits/edit-habit-modal'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { i18n } from '@/lib/i18n'
import '@/stores/auth-store'
import { press, renderNavigation } from '../ui/navigation-render'

vi.mock('expo-device', () => ({ isDevice: true, osName: 'Android', modelName: null, deviceName: null }))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id-1', getRandomBytes: (count: number) => new Uint8Array(count), CryptoDigestAlgorithm: {}, digestStringAsync: () => Promise.resolve('digest') }))

vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params), i18n: { language: i18n.language } }),
}))

const requests: { method: string; path: string; body?: unknown }[] = []
const behaviour = { saveStatus: 200, readStatus: 200, read: Promise.resolve(), pro: true }
const STORED = createMockHabit({ id: 'habit-1', title: 'Run', frequencyUnit: 'Day', frequencyQuantity: 1, dueDate: '2026-11-13', dueTime: '07:00', scheduledDates: ['2026-11-13'] })
const close = vi.fn()
let queryClient: QueryClient

type Tree = ReturnType<typeof renderNavigation>
const labelOf = (node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel ?? ''
const presses = (tree: Tree) => tree.hosts().filter((node) => typeof node.props.onPress === 'function').map((node) => labelOf(node) || String(node.props.testID)).join(' | ')
const textIn = (node: unknown): string => (node as { findAll: (predicate: (child: { type: unknown }) => boolean) => { props: { children?: unknown } }[] }).findAll((child) => child.type === 'Text').map((host) => host.props.children).filter((value): value is string => typeof value === 'string').join('')
const control = (tree: Tree, name: string) => tree.hosts().find((node) => typeof node.props.onPress === 'function' && (labelOf(node) === name || (node.props.testID?.startsWith('button-') && textIn(node) === name)))
async function tap(tree: Tree, name: string) {
  const target = control(tree, name)
  if (!target) throw new Error(`no control named ${name}; found: ${presses(tree)}`)
  await act(async () => { press(target); await settle() })
}
async function type(tree: Tree, label: string, text: string) {
  const input = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && labelOf(node) === label)
  if (!input) throw new Error(`no field named ${label}`)
  await act(async () => { (input.props as unknown as { onChangeText: (value: string) => void }).onChangeText(text); await Promise.resolve() })
}
const primary = async (tree: Tree) => {
  const action = tree.hosts().find((node) => node.props.testID === 'button-primary-sm' && typeof node.props.onPress === 'function')
  if (!action) throw new Error(`no primary action; found: ${presses(tree)}`)
  await act(async () => { press(action); await settle() })
}
const flow = en.habits.flow
const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 30) })

async function answerHabit(path: string) {
  if (behaviour.readStatus !== 200) return Response.json({ error: 'The server is not available.' }, { status: behaviour.readStatus })
  if (path === API.habits.detail(STORED.id)) return Response.json({ ...makeHabitDetail(), id: STORED.id, title: STORED.title })
  await behaviour.read
  return Response.json({ ...makeHabitDetail(), ...STORED, children: [], linkedGoals: [], tags: [], slipAlertEnabled: false })
}

beforeEach(async () => {
  await i18n.changeLanguage('en')
  requests.length = 0
  behaviour.saveStatus = 200
  behaviour.readStatus = 200
  behaviour.read = Promise.resolve()
  behaviour.pro = true
  close.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    await Promise.resolve()
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const method = init?.method ?? 'GET'
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    requests.push({ method, path, body })
    if (method === 'PUT' && path === API.habits.update(STORED.id)) return behaviour.saveStatus === 200 ? Response.json({ id: STORED.id }) : Response.json({ error: 'The server is not available.' }, { status: behaviour.saveStatus })
    if (path === API.habits.get(STORED.id) || path === API.habits.detail(STORED.id)) return answerHabit(path)
    if (path === API.habits.readPhrase) return Response.json({ read: false, emoji: null, frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    const page = { items: [], totalCount: 0, totalPages: 1, page: 1, pageSize: 200 }
    if (path === API.habits.list || path === API.goals.list) return Response.json(page)
    if (path === API.tags.list || path === API.checklistTemplates.list) return Response.json([])
    if (path === API.profile.get) return Response.json({ name: 'Test', timeZone: 'UTC', uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5, hasProAccess: behaviour.pro, language: 'en' })
    return Response.json({})
  })
})
afterEach(async () => { await queryClient.cancelQueries(); queryClient.clear() })

const modal = (props: Partial<React.ComponentProps<typeof EditHabitModal>> = {}) => <QueryClientProvider client={queryClient}><PushNotificationsProvider><EditHabitModal open habit={STORED} onClose={close} {...props} /></PushNotificationsProvider></QueryClientProvider>
async function open(props: Partial<React.ComponentProps<typeof EditHabitModal>> = {}) {
  const tree = renderNavigation(modal(props))
  await act(async () => { await settle() })
  return tree
}
const saves = () => requests.filter((request) => request.method === 'PUT' && request.path === API.habits.update(STORED.id))

const change = en.habits.sentence.change
const word = (tree: Tree, text: string) => control(tree, change.replace('{text}', text))
const alerts = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityRole === 'alert').map((node) => textIn(node) || (typeof node.props.children === 'string' ? node.props.children : '')).filter(Boolean)

describe('the edit flow as the full screen editor', () => {
  it('opens on the sentence of the stored habit, and closes at once when nothing changed', async () => {
    const tree = await open()
    expect(word(tree, '7:00 AM')).toBeDefined()
    await tap(tree, flow.back)
    expect(close).toHaveBeenCalledTimes(1)
    tree.unmount()
  })

  it('opens a suggestion for the stored habit with its title, repeat and times, and saves them on the stored habit', async () => {
    const tree = await open({ initialSuggestion: { ...habitSuggestionDraftFixture, days: ['Monday'], existingHabitId: STORED.id } })
    expect(word(tree, '10:00 PM')).toBeDefined()
    await primary(tree)
    expect(saves()).toHaveLength(1)
    expect(saves()[0]!.body).toMatchObject({ title: 'Read', dueTime: '22:00', dueEndTime: '22:15', days: ['Monday'] })
    tree.unmount()
  })

  it('asks before it drops a change, and keeps editing when the person says so', async () => {
    const tree = await open()
    await tap(tree, change.replace('{text}', '7:00 AM'))
    await tap(tree, '8:00 PM')
    await tap(tree, flow.back)
    expect(close).not.toHaveBeenCalled()
    const discard = tree.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')
    expect(discard).toBeDefined()
    await act(async () => { press(discard!); await settle() })
    expect(close).toHaveBeenCalledTimes(1)
    expect(saves()).toHaveLength(0)
    tree.unmount()
  })

  it('saves the changed time in one request', async () => {
    const tree = await open()
    await tap(tree, change.replace('{text}', '7:00 AM'))
    await tap(tree, '8:00 PM')
    await primary(tree)
    expect(saves()).toHaveLength(1)
    expect(saves()[0]!.body).toMatchObject({ title: 'Run', dueTime: '20:00' })
    tree.unmount()
  })

  it('opens the name question with the reason when the person saves with no name', async () => {
    const tree = await open()
    await tap(tree, change.replace('{text}', 'run'))
    await type(tree, flow.what.label, '')
    await tap(tree, flow.back)
    await primary(tree)
    expect(saves()).toHaveLength(0)
    expect(tree.hosts().some((node) => labelOf(node) === flow.what.label && typeof (node.props as { onChangeText?: unknown }).onChangeText === 'function')).toBe(true)
    expect(alerts(tree).length).toBeGreaterThan(0)
    tree.unmount()
  })

  it('asks before the plans page takes the place of a changed habit', async () => {
    behaviour.pro = false
    const push = vi.spyOn(router, 'push').mockImplementation(() => {})
    const tree = await open()
    await tap(tree, change.replace('{text}', '7:00 AM'))
    await tap(tree, '8:00 PM')
    const row = (name: string) => tree.hosts().find((node) => typeof node.props.onPress === 'function' && (labelOf(node) || textIn(node)).startsWith(name))
    for (const name of [flow.more, en.habits.form.avoidGroup, flow.optional.yes, flow.optional.yes]) {
      const target = row(name)
      if (!target) throw new Error(`no control named ${name}; found: ${presses(tree)}`)
      await act(async () => { press(target); await settle() })
    }
    expect(push).not.toHaveBeenCalled()
    const discard = tree.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')
    expect(discard).toBeDefined()
    await act(async () => { press(discard!); await settle() })
    expect(push).toHaveBeenCalledWith('/upgrade')
    push.mockRestore()
    tree.unmount()
  })

  it('keeps the change and says why when the save fails, then saves again', async () => {
    behaviour.saveStatus = 500
    const tree = await open()
    await tap(tree, change.replace('{text}', '7:00 AM'))
    await tap(tree, '8:00 PM')
    await primary(tree)
    expect(saves()).toHaveLength(1)
    expect(alerts(tree).length).toBeGreaterThan(0)
    expect(word(tree, '8:00 PM')).toBeDefined()
    behaviour.saveStatus = 200
    await primary(tree)
    expect(saves()).toHaveLength(2)
    expect(saves()[1]!.body).toEqual(saves()[0]!.body)
    tree.unmount()
  })

  it('asks before it closes with a tag name that is typed and not added, and keeps the name on keep editing', async () => {
    const tree = await open({ startStep: 'optional:tags' })
    await type(tree, en.habits.form.newTag, 'Health')
    await tap(tree, flow.close)
    expect(close).not.toHaveBeenCalled()
    const discard = tree.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')
    expect(discard).toBeDefined()
    expect(tree.hosts().find((node) => (node.props as { value?: string }).value === 'Health')).toBeDefined()
    await act(async () => { press(discard!); await settle() })
    expect(close).toHaveBeenCalledTimes(1)
    expect(saves()).toHaveLength(0)
    tree.unmount()
  })

  it('keeps a tag name that is typed before the stored details arrive', async () => {
    let arrive = () => {}
    behaviour.read = new Promise<void>((resolve) => { arrive = resolve })
    const tree = await open({ startStep: 'optional:tags' })
    await type(tree, en.habits.form.newTag, 'Health')
    await act(async () => { arrive(); await settle() })
    expect(tree.hosts().find((node) => (node.props as { value?: string }).value === 'Health')).toBeDefined()
    await tap(tree, flow.close)
    expect(close).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('opens on the step that the row pressed names', async () => {
    const tree = await open({ startStep: 'time' })
    expect(tree.hosts().some((node) => labelOf(node) === en.habits.sentence.hourLabel)).toBe(true)
    tree.unmount()
  })

  it('asks before the way to the plans drops a change of a free account', async () => {
    const push = vi.spyOn(router, 'push')
    behaviour.pro = false
    const tree = await open({ startStep: 'optional:avoid' })
    const answerYes = async () => {
      const yes = tree.hosts().find((node) => typeof node.props.onPress === 'function' && textIn(node).startsWith(flow.optional.yes))
      if (!yes) throw new Error(`no yes answer; found: ${presses(tree)}`)
      await act(async () => { press(yes); await settle() })
    }
    await answerYes()
    expect(tree.hosts().some((node) => textIn(node).includes(flow.optional.slipAlert))).toBe(true)
    await answerYes()
    expect(push).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    const discard = tree.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')
    expect(discard).toBeDefined()
    await act(async () => { press(discard!); await settle() })
    expect(push.mock.calls).toEqual([['/upgrade']])
    expect(close).toHaveBeenCalledTimes(1)
    push.mockRestore()
    tree.unmount()
  })
})

describe('the edit flow while the stored details load', () => {
  const primaryAction = (tree: Tree) => tree.hosts().find((node) => node.props.testID === 'button-primary-sm')

  it('states a failed detail read with a retry, keeps the save off and sends nothing, then saves after the retry reads', async () => {
    behaviour.readStatus = 500
    const tree = await open()
    expect(alerts(tree).length).toBeGreaterThan(0)
    expect(primaryAction(tree)?.props.disabled === true || primaryAction(tree)?.props.accessibilityState?.disabled === true).toBe(true)
    await act(async () => { press(primaryAction(tree)!); await settle() })
    expect(saves()).toHaveLength(0)
    behaviour.readStatus = 200
    await tap(tree, en.common.retry)
    await act(async () => { await settle() })
    expect(alerts(tree)).toHaveLength(0)
    await primary(tree)
    expect(saves()).toHaveLength(1)
    tree.unmount()
  })

  it('never holds the fields of a habit created offline', async () => {
    behaviour.readStatus = 500
    const tree = await open({ habit: createMockHabit({ ...STORED, id: 'offline-habit-7' }) })
    expect(alerts(tree)).toHaveLength(0)
    expect(word(tree, '7:00 AM')).toBeDefined()
    expect(primaryAction(tree)?.props.disabled).not.toBe(true)
    tree.unmount()
  })
})
