import React, { createRef } from 'react'
import { afterAll, expect, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within, type RenderResult } from '@testing-library/react'
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query'
import { API, formatAPIDate, habitDetailSchema, type HabitDetail, type HabitScheduleChild, type HabitScheduleItem, type Profile } from '@orbit/shared'
import { createMockConfigResponse, createMockProfile } from '@orbit/shared/__tests__/factories'
import { motionDurations } from '@orbit/shared/theme'
import { makeAccessToken } from '@/__tests__/helpers/auth-token'
import { waitForLazyContent } from '@/__tests__/support/lazy-content'
import { throughBffRoute } from '@/__tests__/support/bff-route-fetch'
import { TodayProvider } from '@/app/(app)/today-provider'
import { HabitList, type HabitListHandle, type HabitListProps } from '@/components/habits/habit-list'
import { SkipQuestionHost } from '@/components/habits/skip-question-host'
import { AppToastHost } from '@/components/ui/app-toast-host'
import { createQueryClient } from '@/lib/query-client'
import { useAppToastStore } from '@/stores/app-toast-store'
import { useAuthStore } from '@/stores/auth-store'
import { useUIStore } from '@/stores/ui-store'

const boundary = vi.hoisted(() => ({ cookieToken: undefined as string | undefined }))
vi.mock('next/headers', () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (name: string) => (name === 'auth_token' && boundary.cookieToken ? { value: boundary.cookieToken } : undefined), set: vi.fn() }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => '/', unstable_isUnrecognizedActionError: () => false }))
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => Object.assign((key: string, params?: Record<string, unknown>) => (params && Object.keys(params).length > 0 ? `${key}(${JSON.stringify(params)})` : key), { rich: (key: string) => key }) }))

export interface RecordedRequest { method: string; path: string; body: unknown; search?: string }
export const requests: RecordedRequest[] = [], unexpectedRequests: string[] = []
export let server: ReturnType<typeof initialServer>
export const apiCalls = (method: string, path: string) => requests.filter((req) => req.method === method && req.path === path)
export const bulkLogItems = () => apiCalls('POST', API.habits.bulkLog).map((req) => (req.body as { items: { habitId: string; date?: string }[] }).items)
export const bulkSkipItems = () => apiCalls('POST', API.habits.bulkSkip).map((req) => (req.body as { items: { habitId: string; date?: string }[] }).items)
export const setServerCookieAccount = (accountId: string | null) => { boundary.cookieToken = accountId ? makeAccessToken(accountId) : undefined }

const initialServer = () => ({
  habits: [] as HabitScheduleItem[], general: [] as HabitScheduleItem[], details: new Map<string, HabitDetail>(),
  profile: createMockProfile({ timeZone: 'UTC', hasProAccess: true, weekStartDay: 1, language: 'en', themePreference: 'dark' }) as Profile,
  handleWrite: undefined as ((req: RecordedRequest) => Response | Promise<Response> | undefined) | undefined,
  handleRead: undefined as ((req: RecordedRequest) => Response | Promise<Response> | undefined) | undefined,
})
function findDetailInTree(nodes: readonly (HabitScheduleItem | HabitScheduleChild)[], targetId: string, parentId: string | null = null): HabitDetail | null {
  for (const node of nodes) {
    if (node.id === targetId) return habitDetailSchema.parse({ ...node, parentId, createdAtUtc: 'createdAtUtc' in node ? node.createdAtUtc : '2026-09-01T00:00:00Z', reminderEnabled: false, reminderTimes: [], scheduledReminders: [] })
    const nested = findDetailInTree(node.children, targetId, node.id)
    if (nested) return nested
  }
  return null
}
export function markLogged<T extends HabitScheduleItem | HabitScheduleChild>(nodes: readonly T[], ids: ReadonlySet<string>, date = formatAPIDate(new Date())): T[] {
  return nodes.map((n) => ({ ...n, ...(ids.has(n.id) ? { isCompleted: true, isLoggedInRange: true, instances: [{ date, status: 'Completed' as const, logId: `log-${n.id}` }] } : {}), children: markLogged(n.children, ids, date) }))
}
function defaultWriteResponse(req: RecordedRequest): Response | null {
  if (req.method !== 'POST') return null
  if (req.path === API.habits.bulkLog) {
    const { items } = req.body as { items: { habitId: string; date?: string }[] }
    server.habits = markLogged(server.habits, new Set(items.map((i) => i.habitId)), items[0]?.date)
    return Response.json({ results: items.map(({ habitId }, index) => ({ index, habitId, status: 'Success', logId: `log-${habitId}`, error: null })) })
  }
  if (req.path === API.habits.bulkSkip) return Response.json({ results: (req.body as { items: { habitId: string }[] }).items.map(({ habitId }, index) => ({ index, habitId, status: 'Success', error: null })) })
  const loggedId = req.path.match(/^\/api\/habits\/([^/]+)\/log$/)?.[1]
  if (loggedId) { server.habits = markLogged(server.habits, new Set([loggedId]), (req.body as { date?: string } | undefined)?.date); return Response.json({ logId: `log-${loggedId}`, isFirstCompletionToday: false, currentStreak: 1 }) }
  return /^\/api\/habits\/[^/]+\/skip(?:\/[^/]+\/undo)?$/.test(req.path) ? new Response(null, { status: 204 }) : null
}
function respond(req: RecordedRequest, url: URL): Response | Promise<Response> | null {
  if (req.method !== 'GET') return server.handleWrite?.(req) ?? defaultWriteResponse(req)
  const read = server.handleRead?.(req)
  if (read) return read
  if (url.pathname === API.habits.list) {
    const items = url.searchParams.get('isGeneral') === 'true' ? server.general : server.habits
    return Response.json({ items, page: 1, pageSize: 200, totalCount: items.length, totalPages: 1 })
  }
  if (url.pathname === API.habits.count) return Response.json({ count: server.habits.length })
  if (url.pathname === API.profile.get) return Response.json(server.profile)
  if (url.pathname === API.config.get) return Response.json(createMockConfigResponse())
  const detailId = url.pathname.match(/^\/api\/habits\/([^/]+)$/)?.[1]
  const detail = detailId ? server.details.get(detailId) ?? findDetailInTree(server.habits, detailId) : null
  return detail ? Response.json(detail) : null
}
const mounted: { view: RenderResult; client: QueryClient }[] = []
export function startHabitListApi(now = '2026-09-12T09:00:00.000Z', accountId = 'account-a'): void {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(now))
  server = initialServer(); requests.length = 0; unexpectedRequests.length = 0
  vi.stubGlobal('fetch', throughBffRoute((input: RequestInfo | URL, init?: RequestInit) => {
    vi.setSystemTime(Date.now() + 1)
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://localhost')
    const req: RecordedRequest = { method: (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase(), path: url.pathname, search: url.search, body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined }
    requests.push(req)
    const response = respond(req, url)
    if (response) return Promise.resolve(response)
    unexpectedRequests.push(`${req.method} ${url.pathname}`)
    return Promise.reject(new Error(`Unexpected request: ${req.method} ${url.pathname}`))
  }, { writesOnly: true }))
  setServerCookieAccount(accountId)
  useAuthStore.getState().setAuth({ userId: accountId, name: 'Ada', email: `${accountId}@example.com` })
  useAppToastStore.getState().dismissAllToasts()
  useUIStore.setState(useUIStore.getInitialState())
}
export async function stopHabitListApi(): Promise<void> {
  Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
  for (const entry of mounted.splice(0)) { entry.view.unmount(); entry.client.clear() }
  setServerCookieAccount(null); useAppToastStore.getState().dismissAllToasts()
  useUIStore.setState(useUIStore.getInitialState()); useAuthStore.setState(useAuthStore.getInitialState())
  vi.unstubAllGlobals(); vi.useRealTimers()
}
// WHY: a skipped row shows again on a timer that outlives its unmount, and React reads `window` there after jsdom is gone. https://github.com/orbit-habits/orbit-tickets/issues/2767
afterAll(() => new Promise<void>((resolve) => { setTimeout(resolve, motionDurations.fast) }))
export async function settle(client: QueryClient): Promise<void> {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
  await waitFor(() => expect(client.isFetching() + client.isMutating()).toBe(0))
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
}
export function holdSheetExit() {
  const exits: (() => void)[] = []
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
    configurable: true,
    value(this: HTMLElement) {
      if (!this.classList.contains('orbit-sheet-panel') || !this.hasAttribute('data-ending-style')) return []
      return [{ finished: new Promise<void>((resolve) => { exits.push(resolve) }), pending: false, playState: 'running' }]
    },
  })
  return {
    get isPending() { return exits.length > 0 },
    async flush() {
      await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)) })
      expect(exits.length).toBeGreaterThan(0)
      await act(async () => { for (const finish of exits.splice(0)) finish(); await new Promise((resolve) => setTimeout(resolve, 0)) })
    },
  }
}
export const clickRowCheck = async (id: string) => act(async () => {
  fireEvent.click(document.querySelector<HTMLElement>(`[data-habit-id="${id}"] [data-habit-row-control="check"]`)!)
  await new Promise((resolve) => { setTimeout(resolve, 100); requestAnimationFrame(() => setTimeout(resolve, 0)) })
})
export async function clickRowMenuAction(id: string, label: string): Promise<void> {
  await act(async () => { fireEvent.click(document.querySelector<HTMLElement>(`[data-habit-id="${id}"] [data-habit-row-control="menu"]`)!) })
  await waitForLazyContent()
  await act(async () => { fireEvent.click(await screen.findByRole('menuitem', { name: label })) })
}
const promptName = (title: string) => (title.endsWith('ParentTitle') ? new RegExp(`^(${title.replace(/\./g, '\\.')}|${title.replace(/Title$/, 'Message').replace(/\./g, '\\.')}\\()`) : title)
export const queryPromptDialog = (title: string) => screen.queryByRole('dialog', { name: promptName(title) })
export const findPromptDialog = async (title: string) => { await waitForLazyContent(); return screen.findByRole('dialog', { name: promptName(title) }) }
export const confirmSheet = async (title: string, confirmLabel: string) => {
  const dialog = await findPromptDialog(title)
  const single = title.endsWith('ParentTitle') && !dialog.querySelector('[role="checkbox"]')
  const label = single && confirmLabel === 'chat.pendingOp.action.applyChanges' ? title.replace(/Title$/, 'Confirm') : confirmLabel
  await act(async () => { fireEvent.click(within(dialog).getByRole('button', { name: label })) })
}
export async function renderHabitList(props: Partial<HabitListProps> = {}, options: { client?: QueryClient; extra?: React.ReactNode } = {}) {
  const client = options.client ?? createQueryClient()
  const ref = createRef<HabitListHandle>()
  const today = formatAPIDate(new Date())
  const filters = props.filters ?? { dateFrom: today, dateTo: today, includeOverdue: true }
  const tree = (nextProps: Partial<HabitListProps>, extra = options.extra) => React.createElement(QueryClientProvider, { client }, React.createElement(TodayProvider, null, React.createElement(HabitList, { ref, filters, view: 'all', ...nextProps }), React.createElement(SkipQuestionHost), React.createElement(AppToastHost), extra))
  const view = render(tree(props))
  mounted.push({ view, client })
  await waitForLazyContent()
  await waitFor(() => expect(view.container.querySelector('[data-habit-list], [data-scene="dial"]')).not.toBeNull())
  await settle(client)
  return { ...view, client, ref, rerenderList: (nextProps: Partial<HabitListProps> = props, extra = options.extra) => view.rerender(tree(nextProps, extra)) }
}
