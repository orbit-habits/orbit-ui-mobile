import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import renderer, { act } from 'react-test-renderer'
import { router } from 'expo-router'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { API } from '@orbit/shared/api'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { habitSuggestionDraftFixture } from '@orbit/shared/test-support/chat-fixtures'
import { useUIStore } from '@/stores/ui-store'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { PushNotificationsProvider } from '@/hooks/use-push-notifications'
import { i18n } from '@/lib/i18n'
import { useAuthStore } from '@/stores/auth-store'
import { press, renderNavigation } from '../ui/navigation-render'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { dismissTopOverlay } from '@/lib/overlay-stack'
import { requestHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { __emitKeyboardEvent, __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

vi.mock('expo-device', () => ({ isDevice: true, osName: 'Android', modelName: null, deviceName: null }))
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id-1', getRandomBytes: (count: number) => new Uint8Array(count), CryptoDigestAlgorithm: {}, digestStringAsync: () => Promise.resolve('digest') }))

vi.mock('expo', async (importOriginal) => ({ ...await importOriginal<typeof import('expo')>(), isRunningInExpoGo: () => true }))

vi.mock('react-i18next', () => ({
  initReactI18next: { type: '3rdParty', init: () => {} },
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => i18n.t(key, params), i18n: { language: i18n.language } }),
}))

const requests: { method: string; path: string; body?: unknown }[] = []
const behaviour: { createStatus: number; createError: string; createBody?: unknown; createNetworkDown?: boolean; createGate?: Promise<void> | null; readEmoji?: string | null; profileGate?: Promise<void> | null; language?: string } = { createStatus: 200, createError: 'The server is not available.' }
const close = vi.fn()
let queryClient: QueryClient

type Tree = ReturnType<typeof renderNavigation>
const labelOf = (node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel ?? ''
const presses = (tree: Tree) => tree.hosts().filter((node) => typeof node.props.onPress === 'function').map((node) => labelOf(node) || String(node.props.testID)).join(' | ')
const textIn = (node: unknown): string => (node as { findAll: (predicate: (child: { type: unknown }) => boolean) => { props: { children?: unknown } }[] }).findAll((child) => child.type === 'Text').map((host) => host.props.children).filter((value): value is string => typeof value === 'string').join('')
const control = (tree: Tree, name: string) => tree.hosts().find((node) => typeof node.props.onPress === 'function' && (labelOf(node) === name || labelOf(node).startsWith(`${name}, `) || (node.props.testID?.startsWith('button-') && textIn(node) === name)))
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

beforeEach(async () => {
  await i18n.changeLanguage('en')
  requests.length = 0
  behaviour.createStatus = 200
  behaviour.createBody = undefined
  behaviour.createNetworkDown = false
  behaviour.createGate = null
  behaviour.readEmoji = null
  behaviour.profileGate = null
  behaviour.language = 'en'
  useUIStore.setState({ activeView: 'today' })
  useAuthStore.setState({ isAuthenticated: true })
  onlineManager.setOnline(true)
  close.mockReset()
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    await Promise.resolve()
    const path = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost').pathname
    const method = init?.method ?? 'GET'
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    requests.push({ method, path, body })
    if (method === 'POST' && path === API.habits.create) {
      await behaviour.createGate
      if (behaviour.createNetworkDown) throw new TypeError('Network request failed')
      return behaviour.createStatus === 200 ? Response.json({ id: 'habit-new' }) : Response.json(behaviour.createBody ?? { error: behaviour.createError }, { status: behaviour.createStatus })
    }
    if (method === 'POST' && path.endsWith('/sub-habits')) return Response.json({ id: 'child-new' })
    if (path === API.habits.readPhrase) return Response.json({ read: behaviour.readEmoji != null, emoji: behaviour.readEmoji ?? null, frequencyUnit: null, frequencyQuantity: null, days: [], isFlexible: false, flexibleTarget: null, dueTime: null, subHabits: [], checklistItems: [] })
    const page = { items: [], totalCount: 0, totalPages: 1, page: 1, pageSize: 200 }
    if (path === API.habits.list || path === API.goals.list) return Response.json(page)
    if (path === API.tags.list || path === API.checklistTemplates.list) return Response.json([])
    if (path === API.profile.get) await behaviour.profileGate
    if (path === API.profile.get) return Response.json({ name: 'Test', timeZone: 'UTC', uses24HourClock: true, weekStartDay: 0, aiMessagesUsed: 0, aiMessagesLimit: 5, hasProAccess: true, language: behaviour.language ?? 'en' })
    return Response.json({})
  })
})
afterEach(async () => { await queryClient.cancelQueries(); queryClient.clear() })

const modal = (props: Partial<React.ComponentProps<typeof CreateHabitModal>> = {}) => <QueryClientProvider client={queryClient}><PushNotificationsProvider><CreateHabitModal open presentation="screen" onClose={close} {...props} /></PushNotificationsProvider></QueryClientProvider>
async function open(props: Partial<React.ComponentProps<typeof CreateHabitModal>> = {}) {
  const tree = renderNavigation(modal(props))
  await act(async () => { await settle() })
  return tree
}
const posts = () => requests.filter((request) => request.method === 'POST' && request.path === API.habits.create)

describe('the create flow as the full screen editor', () => {
  it('opens on the question of the name', () => {
    const tree = renderNavigation(modal())
    expect(presses(tree)).toContain(flow.close)
    expect(tree.hosts().some((node) => labelOf(node) === flow.what.label)).toBe(true)
    tree.unmount()
  })

  it('creates a task with no date from the phrase to the saved answer, in one request', async () => {
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    await tap(tree, flow.when.noDate)
    await primary(tree)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'tidy the garage' })
    tree.unmount()
  })

  async function toSummary(tree: Tree, title: string) {
    await type(tree, flow.what.label, title)
    await primary(tree)
    await tap(tree, flow.when.noDate)
  }
  const alerts = (tree: Tree) => tree.hosts().filter((node) => node.props.accessibilityRole === 'alert').map((node) => textIn(node) || (typeof node.props.children === 'string' ? node.props.children : '')).filter(Boolean)

  it('closes at once when nothing changed, and asks before it drops what the person wrote', async () => {
    const empty = await open()
    await tap(empty, flow.close)
    expect(close).toHaveBeenCalledTimes(1)
    empty.unmount()
    close.mockClear()
    const written = await open()
    await type(written, flow.what.label, 'tidy the garage')
    await tap(written, flow.close)
    expect(close).not.toHaveBeenCalled()
    const discard = written.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')
    expect(discard).toBeDefined()
    await act(async () => { press(discard!); await settle() })
    expect(close).toHaveBeenCalledTimes(1)
    expect(posts()).toHaveLength(0)
    written.unmount()
  })

  it('closes with a typed tag name only after it asks first', async () => {
    const tree = await open()
    await toSummary(tree, 'tidy the garage')
    await tap(tree, flow.more)
    await tap(tree, en.habits.form.tags)
    await type(tree, en.habits.form.newTag, 'Garden')
    await tap(tree, flow.close)
    expect(close).not.toHaveBeenCalled()
    const discard = tree.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')
    expect(discard, 'the sheet that asks before the tag name is lost').toBeDefined()
    await act(async () => { press(discard!); await settle() })
    expect(close).toHaveBeenCalledTimes(1)
    expect(posts()).toHaveLength(0)
    tree.unmount()
  })

  it('goes back to the name with the words kept', async () => {
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    await tap(tree, flow.back)
    const field = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && labelOf(node) === flow.what.label)
    expect((field?.props as { value?: string } | undefined)?.value).toBe('tidy the garage')
    tree.unmount()
  })

  it('keeps the answers and says why when the save fails, then saves the same habit on the next press', async () => {
    behaviour.createStatus = 500
    const tree = await open()
    await toSummary(tree, 'tidy the garage')
    await primary(tree)
    expect(posts()).toHaveLength(1)
    expect(alerts(tree).length).toBeGreaterThan(0)
    expect(close).not.toHaveBeenCalled()
    expect(tree.hosts().some((node) => labelOf(node).includes('tidy the garage'))).toBe(true)
    behaviour.createStatus = 200
    await primary(tree)
    expect(posts()).toHaveLength(2)
    expect(posts()[1]!.body).toEqual(posts()[0]!.body)
    tree.unmount()
  })

  it('creates on the day that the screen was opened with', async () => {
    const tree = await open({ initialDate: '2026-12-30' })
    await type(tree, flow.what.label, 'pay the rent')
    await primary(tree)
    await tap(tree, flow.continue)
    await tap(tree, flow.time.none)
    await primary(tree)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'pay the rent', dueDate: '2026-12-30' })
    tree.unmount()
  })
})

describe('the create flow keeps its guards', () => {
  const guardAlerts = (tree: Tree) => tree.hosts().filter((node) => node.props.testID === 'capacity-notice')
  const discardButton = (tree: Tree) => tree.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')

  it('guards Android Back on a draft, keeps editing, then leaves only after discard', async () => {
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    void act(() => { expect(dismissTopOverlay('system-back')).toBe(true) })
    expect(close).not.toHaveBeenCalled()
    await tap(tree, en.common.keepEditing)
    expect(close).not.toHaveBeenCalled()
    void act(() => { dismissTopOverlay('system-back') })
    await act(async () => { press(discardButton(tree)!); await settle() })
    expect(close).toHaveBeenCalledTimes(1)
    expect(posts()).toHaveLength(0)
    tree.unmount()
  })

  it('goes back one question with Android Back', async () => {
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    expect(control(tree, flow.when.noDate)).toBeDefined()
    await act(async () => { dismissTopOverlay('system-back'); await settle() })
    expect(discardButton(tree)).toBeUndefined()
    expect(close).not.toHaveBeenCalled()
    expect(control(tree, flow.when.noDate)).toBeUndefined()
    tree.unmount()
  })

  it('keeps the flow with no question when Android Back comes while the habit saves', async () => {
    let release = () => {}
    behaviour.createGate = new Promise<void>((resolve) => { release = resolve })
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    await tap(tree, flow.when.noDate)
    await primary(tree)
    await act(async () => { dismissTopOverlay('system-back'); await settle() })
    expect(discardButton(tree)).toBeUndefined()
    expect(close).not.toHaveBeenCalled()
    await act(async () => { release(); await settle() })
    expect(tree.hosts().some((node) => node.props.children === en.result.title)).toBe(true)
    tree.unmount()
  })

  it('states the habit limit inline with no close, then saves on the next press', async () => {
    behaviour.createStatus = 400
    behaviour.createBody = { error: 'Boundary', errorCode: 'HABIT_LIMIT_REACHED' }
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    await tap(tree, flow.when.noDate)
    await primary(tree)
    expect(posts()).toHaveLength(1)
    expect(guardAlerts(tree).length).toBeGreaterThan(0)
    expect(close).not.toHaveBeenCalled()
    behaviour.createStatus = 200
    await primary(tree)
    expect(posts()).toHaveLength(2)
    expect(tree.hosts().some((node) => node.props.children === en.result.title)).toBe(true)
    tree.unmount()
  })

  it('states the Pro boundary with an Upgrade way, and opens the plans only after the person drops the draft', async () => {
    const push = vi.spyOn(router, 'push')
    behaviour.createStatus = 403
    behaviour.createBody = { error: 'Boundary', errorCode: 'PAY_GATE' }
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    await tap(tree, flow.when.noDate)
    await primary(tree)
    expect(posts()).toHaveLength(1)
    expect(guardAlerts(tree).map((node) => textIn(node)).join(' ')).toContain(en.habits.form.proRequired)
    expect(close).not.toHaveBeenCalled()
    await tap(tree, en.common.upgrade)
    expect(push).not.toHaveBeenCalled()
    await tap(tree, en.common.keepEditing)
    expect(push).not.toHaveBeenCalled()
    await tap(tree, en.common.upgrade)
    await act(async () => { press(discardButton(tree)!); await settle() })
    expect(push.mock.calls).toEqual([['/upgrade']])
    expect(posts()).toHaveLength(1)
    push.mockRestore()
    tree.unmount()
  })

  it('gives the Orbit suggestion of an emoji on the emoji question, and marks it as proposed', async () => {
    behaviour.readEmoji = '🪴'
    const tree = await open()
    await type(tree, flow.what.label, 'water the plants')
    await primary(tree)
    await tap(tree, flow.when.noDate)
    await tap(tree, flow.more)
    await tap(tree, flow.summary.emoji)
    await tap(tree, en.habits.form.emojiSuggest)
    expect(requests.some((request) => request.path === API.habits.readPhrase)).toBe(true)
    expect(tree.hosts().some((node) => textIn(node).includes('🪴') || labelOf(node).includes('🪴')), 'the proposed emoji shows').toBe(true)
    await primary(tree)
    await primary(tree)
    await primary(tree)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'water the plants', emoji: '🪴' })
    tree.unmount()
  })

  it('says why the screen opened, beside the detail of the drop, only when a queued log was dropped', async () => {
    const dropped = await open({ recoveryMessage: 'Create Walk' })
    await type(dropped, flow.what.label, 'tidy the garage')
    await primary(dropped)
    await tap(dropped, flow.when.noDate)
    const spoken = (tree: Tree) => tree.hosts().map((node) => (Array.isArray(node.props.children) ? node.props.children.join('') : '')).filter((text) => text.includes(en.common.syncOrphanedDetail))
    expect(spoken(dropped)).toEqual([`Create Walk ${en.common.syncOrphanedDetail}`])
    dropped.unmount()
    const clean = await open()
    await type(clean, flow.what.label, 'tidy the garage')
    await primary(clean)
    await tap(clean, flow.when.noDate)
    expect(spoken(clean)).toEqual([])
    clean.unmount()
  })

  it('saves with no network through the queue: one attempt, no error, and the done answer on screen', async () => {
    behaviour.createNetworkDown = true
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    await tap(tree, flow.when.noDate)
    await primary(tree)
    await act(async () => { await settle() })
    expect(close).not.toHaveBeenCalled()
    expect(tree.hosts().some((node) => node.props.children === en.result.title)).toBe(true)
    expect(posts()).toHaveLength(1)
    expect(tree.hosts().filter((node) => node.props.accessibilityRole === 'alert')).toHaveLength(0)
    tree.unmount()
  })

  it('creates a sub-habit of a parent through the sub-habit request, with the parent named', async () => {
    const tree = await open({ parentHabit: createMockHabit({ id: 'parent-1', title: 'Morning routine' }) })
    await type(tree, flow.what.label, 'stretch')
    await primary(tree)
    await tap(tree, flow.when.noDate)
    await primary(tree)
    const sub = requests.filter((request) => request.method === 'POST' && request.path === API.habits.subHabits('parent-1'))
    expect(sub).toHaveLength(1)
    expect(sub[0]!.body).toMatchObject({ title: 'stretch' })
    expect(posts()).toHaveLength(0)
    tree.unmount()
  })

  it.each([
    ['a sub-habit of a parent', { parentHabit: createMockHabit({ id: 'parent-1', title: 'Workout', isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3, dueTime: null }) }, API.habits.subHabits('parent-1')],
    ['a habit with no parent', {}, API.habits.create],
  ])('creates %s from the phrase "stretch every day at 7am": the title loses the schedule words and the request carries the schedule', async (_name, props, path) => {
    const tree = await open(props)
    await type(tree, flow.what.label, 'stretch every day at 7am')
    await primary(tree)
    if (control(tree, flow.reminder.no)) await tap(tree, flow.reminder.no)
    await primary(tree)
    const sent = requests.filter((request) => request.method === 'POST' && request.path === path)
    expect(tree.hosts().some((node) => node.props.children === 'Choose the date on the calendar.')).toBe(false)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatchObject({ title: 'stretch', frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '07:00' })
    tree.unmount()
  })
})

describe('what the create flow starts from', () => {
  async function finish(tree: Tree) {
    for (let guard = 0; guard < 8 && posts().length === 0; guard += 1) {
      if (control(tree, flow.reminder.no)) await tap(tree, flow.reminder.no)
      else await primary(tree)
    }
  }

  it.each(['today', 'all'] as const)('starts a new habit as a dated one from the %s view: the When question offers the days', async (view) => {
    useUIStore.setState({ activeView: view })
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    expect(tree.hosts().some((node) => labelOf(node).startsWith(`${flow.when.today}, `))).toBe(true)
    tree.unmount()
  })

  it('starts a new item as an undated one from the General view: it saves with no date and no repeat', async () => {
    useUIStore.setState({ activeView: 'general' })
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    await finish(tree)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'tidy the garage', isGeneral: true })
    expect(posts()[0]!.body).not.toHaveProperty('dueDate')
    expect(posts()[0]!.body).not.toHaveProperty('frequencyUnit')
    tree.unmount()
  })

  it('opens a suggestion with its title, emoji, repeat, times and checklist, and saves them', async () => {
    const tree = await open({ initialSuggestion: habitSuggestionDraftFixture })
    await primary(tree)
    await tap(tree, flow.when.everyDay)
    await finish(tree)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'Read', emoji: '📖', frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '22:00', dueEndTime: '22:15', checklistItems: [{ text: 'Choose a book', isChecked: false }, { text: 'Read a page', isChecked: false }] })
    tree.unmount()
  })

  async function sayWhen(tree: Tree, words: string) {
    const field = tree.hosts().find((node) => (node.props as { onChangeText?: unknown }).onChangeText && labelOf(node) === flow.when.freeLabel)!
    await act(async () => { (field.props as unknown as { onChangeText: (value: string) => void }).onChangeText(words); await Promise.resolve() })
    const submit = tree.hosts().find((node) => labelOf(node) === flow.when.freeLabel && typeof (node.props as { onSubmitEditing?: unknown }).onSubmitEditing === 'function')!
    await act(async () => { (submit.props as unknown as { onSubmitEditing: () => void }).onSubmitEditing(); await settle() })
  }

  it('gives a repeat that the person says on the When question its start day', async () => {
    const tree = await open()
    await type(tree, flow.what.label, 'call John')
    await primary(tree)
    await sayWhen(tree, 'every day')
    await tap(tree, flow.time.none)
    await finish(tree)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'call John', startDate: new Date().toISOString().slice(0, 10), frequencyUnit: 'Day', frequencyQuantity: 1 })
    tree.unmount()
  })

  it('keeps the time of the phrase when the repeat that the person says carries no time', async () => {
    const tree = await open()
    await type(tree, flow.what.label, 'call John at 8am')
    await primary(tree)
    await sayWhen(tree, 'every day')
    await finish(tree)
    expect(posts()).toHaveLength(1)
    expect(posts()[0]!.body).toMatchObject({ title: 'call John', dueTime: '08:00', frequencyUnit: 'Day', frequencyQuantity: 1 })
    tree.unmount()
  })

  it('opens the discard sheet inside the flow screen, so that it is not under it', async () => {
    const tree = await open()
    const ancestors = () => {
      const title = tree.hosts().find((node) => node.props.children === en.common.discardChangesTitle) as unknown as { parent: { props: { testID?: unknown }; parent: unknown } | null } | undefined
      const ids: string[] = []
      for (let node = title?.parent; node; node = (node as { parent: typeof node | null }).parent) if (typeof node.props.testID === 'string') ids.push(node.props.testID)
      return title ? ids : null
    }
    expect(ancestors()).toBeNull()
    await type(tree, flow.what.label, 'drink water')
    await tap(tree, flow.close)
    expect(ancestors()).toContain('flow-screen')
    tree.unmount()
  })

  it('drops the schedule words from the title of a sub-habit in Portuguese and keeps the schedule', async () => {
    behaviour.language = 'pt-BR'
    await i18n.changeLanguage('pt-BR')
    const tree = await open({ parentHabit: createMockHabit({ id: 'parent-1', title: 'Treino', isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3, dueTime: null }) })
    await type(tree, ptBR.habits.flow.what.label, 'alongar todo dia às 7h')
    await primary(tree)
    if (control(tree, ptBR.habits.flow.reminder.no)) await tap(tree, ptBR.habits.flow.reminder.no)
    await primary(tree)
    const sent = requests.filter((request) => request.method === 'POST' && request.path === API.habits.subHabits('parent-1'))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatchObject({ title: 'alongar', frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '07:00' })
    tree.unmount()
  })

  it('keeps the schedule words in the title of a child of a General parent, and the child stays undated', async () => {
    const tree = await open({ parentHabit: createMockHabit({ id: 'parent-1', title: 'House', isGeneral: true, frequencyUnit: null, frequencyQuantity: null, dueTime: null }) })
    await type(tree, flow.what.label, 'stretch every day at 7am')
    await primary(tree)
    for (let guard = 0; guard < 4 && !requests.some((request) => request.path === API.habits.subHabits('parent-1')); guard += 1) {
      if (control(tree, flow.reminder.no)) await tap(tree, flow.reminder.no)
      else await primary(tree)
    }
    const sent = requests.filter((request) => request.method === 'POST' && request.path === API.habits.subHabits('parent-1'))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatchObject({ title: 'stretch every day at 7am' })
    expect(sent[0]!.body).not.toHaveProperty('frequencyUnit')
    expect(sent[0]!.body).not.toHaveProperty('dueTime')
    tree.unmount()
  })
})

describe('the create flow before the profile arrives', () => {
  it('keeps a typed repeat and gives it its start day when the profile arrives, so Create sends the sub-habit', async () => {
    let release = () => {}
    behaviour.profileGate = new Promise<void>((resolve) => { release = resolve })
    const tree = await open({ parentHabit: createMockHabit({ id: 'parent-1', title: 'Workout', isFlexible: true, frequencyUnit: 'Week', frequencyQuantity: 3, dueTime: null }) })
    await type(tree, flow.what.label, 'stretch every day at 7am')
    await primary(tree)
    if (control(tree, flow.reminder.no)) await tap(tree, flow.reminder.no)
    release()
    await act(async () => { await settle(); await settle() })
    await primary(tree)
    const sent = requests.filter((request) => request.method === 'POST' && request.path === API.habits.subHabits('parent-1'))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.body).toMatchObject({ title: 'stretch', frequencyUnit: 'Day', dueTime: '07:00' })
    tree.unmount()
  })
})

describe('the create flow exits: the bell, and the result dialog', () => {
  const discardOpen = (tree: Tree) => tree.hosts().some((node) => node.props.children === en.common.discardChangesTitle)
  const discard = (tree: Tree) => tree.hosts().find((node) => node.props.testID === 'button-destructive-sm' && typeof node.props.onPress === 'function')

  it.each(['keep', 'discard'] as const)('guards a notification bell press on a draft and handles %s without leaving the draft in history', async (choice) => {
    const tree = await open()
    await type(tree, flow.what.label, 'tidy the garage')
    const action = vi.fn()
    const creationExit = vi.fn()
    void act(() => requestHabitCreateNavigation(action, creationExit))
    expect(discardOpen(tree)).toBe(true)
    expect(action).not.toHaveBeenCalled()
    expect(creationExit).not.toHaveBeenCalled()
    if (choice === 'keep') {
      await tap(tree, en.common.keepEditing)
      expect(discardOpen(tree)).toBe(false)
      expect(creationExit).not.toHaveBeenCalled()
    } else {
      await act(async () => { press(discard(tree)!); await settle() })
      expect(creationExit).toHaveBeenCalledOnce()
      expect(action).not.toHaveBeenCalled()
    }
    expect(close).not.toHaveBeenCalled()
    tree.unmount()
  })

  it('lets a notification bell press through when no create screen guards it', () => {
    const action = vi.fn()
    const creationExit = vi.fn()
    requestHabitCreateNavigation(action, creationExit)
    expect(action).toHaveBeenCalledOnce()
    expect(creationExit).not.toHaveBeenCalled()
  })

  async function save(answer: 'noDate' | 'tomorrow') {
    const replace = vi.spyOn(router, 'replace')
    const push = vi.spyOn(router, 'push')
    const onCreated = vi.fn()
    const tree = await open({ onCreated })
    await type(tree, flow.what.label, 'tidy the garage')
    await primary(tree)
    await tap(tree, tree.hosts().map(labelOf).find((label) => label === flow.when[answer] || label.startsWith(`${flow.when[answer]}, `)) ?? flow.when[answer])
    if (control(tree, flow.time.none)) await tap(tree, flow.time.none)
    if (control(tree, flow.reminder.no)) await tap(tree, flow.reminder.no)
    await primary(tree)
    expect(tree.hosts().some((node) => node.props.testID === 'result-dialog')).toBe(true)
    return { tree, replace, push, onCreated }
  }
  const resultOpen = (tree: Tree) => tree.hosts().some((node) => node.props.testID === 'result-dialog')

  it.each(['today', 'general'] as const)('closes with no question when a person opened it from the %s list and changed nothing', async (view) => {
    useUIStore.setState({ activeView: view })
    const tree = await open()
    await tap(tree, en.common.close)
    expect(discardOpen(tree)).toBe(false)
    expect(close).toHaveBeenCalledOnce()
    tree.unmount()
  })

  it('opens Today from the result dialog as the leave action of the screen, with no discard sheet', async () => {
    const { tree, replace, push, onCreated } = await save('noDate')
    await tap(tree, en.result.seeToday)
    expect(replace.mock.calls).toEqual([['/(tabs)']])
    expect(push).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(onCreated).toHaveBeenCalledOnce()
    expect(discardOpen(tree)).toBe(false)
    replace.mockRestore(); push.mockRestore()
    tree.unmount()
  })

  it('offers the calendar, and not Today, for a habit made for tomorrow, and opens it on that day', async () => {
    const { tree, replace, push, onCreated } = await save('tomorrow')
    expect(control(tree, en.result.seeToday)).toBeUndefined()
    await tap(tree, en.result.seeCalendar)
    const { dueDate } = posts().at(-1)!.body as { dueDate: string }
    expect(dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(replace.mock.calls).toEqual([[{ pathname: '/(tabs)/calendar', params: { date: dueDate } }]])
    expect(push).not.toHaveBeenCalled()
    expect(onCreated).toHaveBeenCalledOnce()
    replace.mockRestore(); push.mockRestore()
    tree.unmount()
  })

  it('restarts the flow on Create another and navigates nowhere', async () => {
    const { tree, replace, push, onCreated } = await save('noDate')
    await tap(tree, en.result.createAnother)
    expect(replace).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(close).not.toHaveBeenCalled()
    expect(resultOpen(tree)).toBe(false)
    expect(onCreated).not.toHaveBeenCalled()
    expect(tree.hosts().some((node) => labelOf(node) === flow.what.label)).toBe(true)
    replace.mockRestore(); push.mockRestore()
    tree.unmount()
  })

  it('leaves the result dialog through system back with no discard sheet', async () => {
    const { tree, replace, push, onCreated } = await save('noDate')
    await act(async () => {
      dismissTopOverlay('system-back')
      await settle()
    })
    expect(close).toHaveBeenCalledOnce()
    expect(onCreated).toHaveBeenCalledOnce()
    expect(replace).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(discardOpen(tree)).toBe(false)
    replace.mockRestore(); push.mockRestore()
    tree.unmount()
  })
})

describe('the create flow with the keyboard open', () => {
  afterEach(() => { __resetTestHostConfig() })
  it.each([{ width: 360, height: 640, keyboard: 280 }, { width: 375, height: 667, keyboard: 235 }])('keeps each control in view, 44 points and apart on the name question at $width by $height', async ({ width, height, keyboard }) => {
    __setWindowDimensions({ width, height, scale: 2, fontScale: 1 })
    void act(() => __emitKeyboardEvent('keyboardDidShow', { endCoordinates: { screenY: height - keyboard } }))
    let tree!: renderer.ReactTestRenderer
    await act(async () => { tree = renderer.create(modal()); await settle() })
    const boxes = controlBoxes((tree as unknown as { toJSON: () => unknown }).toJSON() as never, width, { endScrolls: true })
    expect(boxes.length).toBeGreaterThan(1)
    expect(controlProblems(boxes, { width, top: 0, bottom: height - keyboard })).toEqual([])
    void act(() => tree.unmount())
  })
})
