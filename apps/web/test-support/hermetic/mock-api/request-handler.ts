import { API } from '@orbit/shared/api'
import { conversationPageSchema } from '@orbit/shared/types/conversation'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { proactiveItemSchema } from '@orbit/shared/types/proactive'
import { z, type ZodType } from 'zod'
import { accountEventTicketSchema } from '@orbit/shared/types/account-event'
import { profileSchema, subscriptionStatusSchema } from '@orbit/shared/types/profile'
import { userCalendarsSchema } from '@orbit/shared/types/calendar'
import { appConfigSchema } from '@orbit/shared/types/config'
import { billingDetailsSchema, subscriptionPlansSchema } from '@orbit/shared/types/subscription'
import { gamificationProfileSchema, streakInfoSchema } from '@orbit/shared/types/gamification'
import {
  dateInterpretationSchema,
  bulkCreateRequestSchema,
  bulkCreateResponseSchema,
  bulkSkipItemRequestSchema,
  bulkSkipResultSchema,
  bulkUndoSkipRequestSchema,
  bulkUndoSkipResultSchema,
  calendarMonthResponseSchema,
  createHabitRequestSchema,
  createHabitResponseSchema,
  createPaginatedSchema,
  habitDetailSchema,
  habitScheduleItemSchema,
  habitTagSchema,
  logHabitResponseSchema,
} from '@orbit/shared/types/habit'
import { paginatedGoalResponseSchema } from '@orbit/shared/types/goal'
import { checklistTemplateSchema } from '@orbit/shared/types/checklist-template'
import { referralDashboardSchema } from '@orbit/shared/types/referral'
import { notificationsResponseSchema } from '@orbit/shared/types/notification'
import { agentExecuteOperationResponseSchema } from '@orbit/shared/types/ai'
import { clarificationResolveFixture } from './fixtures/chat'
import { profileFixture } from './fixtures/profile'
import { accountEventTicketFixture } from './fixtures/account-events'
import { configFixture } from './fixtures/config'
import { subscriptionPlansFixture } from './fixtures/subscription-plans'
import { billingDetailsFixture, subscriptionStatusFixture } from './fixtures/subscriptions'
import { streakFixture } from './fixtures/streak'
import { gamificationProfileFixture } from './fixtures/gamification'
import {
  emptyChecklistTemplatesFixture,
  emptyGoalsPageFixture,
  emptyHabitsPageFixture,
  emptyTagsFixture,
  habitCountFixture,
} from './fixtures/collections'
import { notificationsFixture, referralDashboardFixture } from './fixtures/secondary'
import { emptyCalendarMonthFixture } from './fixtures/calendar'
import { mintHermeticJwt } from '../hermetic-session'
import { LAYOUT_API_ORIGIN } from '../../../e2e/support/env'
import { createSessionFixtureStore, readFixtureSession } from './session-fixtures'

const habitMutations = new Map<string | undefined, { method: string; path: string; body: unknown }[]>()
const createdHabits = new Map<string | undefined, Map<string, unknown>>()
const CREATED_HABIT_PREFIX = 'layout-created-'

interface MockRoute {
  method: string
  path: string
  matchPath?: RegExp
  schema: ZodType
  body: unknown
}

const routes: MockRoute[] = [
  { method: 'GET', path: API.chat.latestConversation, schema: conversationPageSchema.nullable(), body: null },
  { method: 'POST', path: '/api/habits/interpret-date', schema: dateInterpretationSchema, body: { date: '2026-09-26', referenceDate: '2026-09-04' } },
  { method: 'GET', path: '/api/ai/proactive/current', schema: proactiveItemSchema.nullable(), body: null },
  { method: 'GET', path: '/api/gamification/streak', schema: streakInfoSchema, body: streakFixture },
  {
    method: 'POST',
    path: '/api/ai/clarifications/:operationId/resolve',
    matchPath: /^\/api\/ai\/clarifications\/[^/]+\/resolve$/,
    schema: agentExecuteOperationResponseSchema,
    body: clarificationResolveFixture,
  },
  { method: 'GET', path: '/api/habits/calendar-month', schema: calendarMonthResponseSchema, body: emptyCalendarMonthFixture },
  { method: 'POST', path: '/api/events/ticket', schema: accountEventTicketSchema, body: accountEventTicketFixture },
  { method: 'GET', path: '/api/profile', schema: profileSchema, body: profileFixture },
  { method: 'GET', path: '/api/calendar/calendars', schema: userCalendarsSchema, body: [] },
  { method: 'GET', path: '/api/config', schema: appConfigSchema, body: configFixture },
  {
    method: 'GET',
    path: '/api/subscriptions/plans',
    schema: subscriptionPlansSchema,
    body: subscriptionPlansFixture,
  },
  {
    method: 'GET',
    path: '/api/subscriptions/status',
    schema: subscriptionStatusSchema,
    body: subscriptionStatusFixture,
  },
  {
    method: 'GET',
    path: '/api/subscriptions/billing',
    schema: billingDetailsSchema,
    body: billingDetailsFixture,
  },
  {
    method: 'GET',
    path: '/api/gamification/profile',
    schema: gamificationProfileSchema,
    body: gamificationProfileFixture,
  },
  {
    method: 'GET',
    path: '/api/habits',
    schema: createPaginatedSchema(habitScheduleItemSchema),
    body: emptyHabitsPageFixture,
  },
  {
    method: 'GET',
    path: '/api/habits/count',
    schema: z.object({ count: z.number() }),
    body: habitCountFixture,
  },
  {
    method: 'GET',
    path: '/api/goals',
    schema: paginatedGoalResponseSchema,
    body: emptyGoalsPageFixture,
  },
  { method: 'GET', path: '/api/tags', schema: z.array(habitTagSchema), body: emptyTagsFixture },
  {
    method: 'GET',
    path: '/api/checklist-templates',
    schema: z.array(checklistTemplateSchema),
    body: emptyChecklistTemplatesFixture,
  },
  {
    method: 'GET',
    path: '/api/referrals/dashboard',
    schema: referralDashboardSchema,
    body: referralDashboardFixture,
  },
  {
    method: 'GET',
    path: '/api/notifications',
    schema: notificationsResponseSchema,
    body: notificationsFixture,
  },
]

const sessionFixtures = createSessionFixtureStore(routes)

function log(line: string): void {
  process.stdout.write(`[mock] ${line}\n`)
}

/** Validates every fixture against its Zod schema; drift exits non-zero so the performance gate fails. */
export function validateFixturesOrExit(): void {
  for (const route of routes) {
    const result = route.schema.safeParse(route.body)
    if (!result.success) {
      process.stderr.write(
        `[mock] fixture drift on ${route.method} ${route.path}:\n${JSON.stringify(result.error.issues, null, 2)}\n`,
      )
      process.exit(1)
    }
  }
  log(`validated ${routes.length} fixtures`)
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body)
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(payload)
}

function sendAccountEventStream(res: ServerResponse): void {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
  })
  res.flushHeaders()
}

function sendInvalidSession(res: ServerResponse, pathname: string): void {
  const fixture = pathname.slice(pathname.lastIndexOf('/') + 1)
  sendJson(res, 400, { error: `Invalid hermetic ${fixture} session` })
}

function profileForRequest(req: IncomingMessage): unknown {
  const authorization = req.headers.authorization
  if (!authorization?.startsWith('Bearer ')) return profileFixture
  const encodedPayload = authorization.slice('Bearer '.length).split('.')[1]
  if (!encodedPayload) return profileFixture

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as unknown
    const session = z.object({ hermeticProfile: profileSchema.optional() }).parse(payload)
    return session.hermeticProfile ?? profileFixture
  } catch {
    return null
  }
}

function calendarsForRequest(req: IncomingMessage): unknown {
  const authorization = req.headers.authorization
  if (!authorization?.startsWith('Bearer ')) return []
  const encodedPayload = authorization.slice('Bearer '.length).split('.')[1]
  if (!encodedPayload) return []

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as unknown
    const session = z.object({ hermeticCalendars: userCalendarsSchema.optional() }).parse(payload)
    return session.hermeticCalendars ?? []
  } catch {
    return null
  }
}

function tagsForRequest(req: IncomingMessage): unknown {
  const authorization = req.headers.authorization
  if (!authorization?.startsWith('Bearer ')) return emptyTagsFixture
  const encodedPayload = authorization.slice('Bearer '.length).split('.')[1]
  if (!encodedPayload) return emptyTagsFixture

  try {
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as unknown
    const session = z.object({ hermeticTags: z.array(habitTagSchema).optional() }).parse(payload)
    return session.hermeticTags ?? emptyTagsFixture
  } catch {
    return null
  }
}

function handleCatchAll(method: string, pathname: string, res: ServerResponse): void {
  log(`unmapped ${method} ${pathname}`)
  if (method === 'POST' && /^\/api\/chat\/blocks\/[^/]+\/close$/.test(pathname)) {
    res.writeHead(204)
    res.end()
    return
  }
  if (method === 'POST' && pathname === '/api/auth/refresh') {
    const token = mintHermeticJwt()
    sendJson(res, 200, { token, refreshToken: token })
    return
  }
  if (method === 'GET') {
    sendJson(res, 200, {})
    return
  }
  sendJson(res, 200, {})
}

async function readRequestBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    if (!Buffer.isBuffer(chunk)) throw new Error('Expected a request byte chunk')
    chunks.push(Buffer.from(chunk))
  }
  const text = Buffer.concat(chunks).toString('utf8')
  return text ? JSON.parse(text) as unknown : null
}

async function seedSessionFixtures(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const session = readFixtureSession(req)
    if (!session) throw new Error('Missing fixture session')
    sessionFixtures.seed(session, await readRequestBody(req))
    res.writeHead(204)
    res.end()
  } catch {
    sendJson(res, 400, { error: 'Invalid session fixtures' })
  }
}

function createdHabitDetail(id: string, input: z.infer<typeof createHabitRequestSchema>): unknown {
  return habitDetailSchema.parse({
    id,
    title: input.title,
    description: input.description ?? null,
    emoji: input.emoji ?? null,
    startDate: input.startDate,
    frequencyUnit: input.frequencyUnit ?? null,
    frequencyQuantity: input.frequencyQuantity ?? null,
    intervalWeeks: input.intervalWeeks ?? null,
    monthDays: input.monthDays ?? null,
    isBadHabit: input.isBadHabit ?? false,
    isCompleted: false,
    isGeneral: input.isGeneral ?? false,
    isFlexible: input.isFlexible ?? false,
    days: input.days ?? [],
    dueDate: input.dueDate ?? '',
    dueTime: input.dueTime ?? null,
    dueEndTime: input.dueEndTime ?? null,
    endDate: input.endDate ?? null,
    position: 0,
    checklistItems: input.checklistItems ?? [],
    createdAtUtc: '2026-09-04T08:00:00Z',
    reminderEnabled: input.reminderEnabled ?? false,
    reminderTimes: input.reminderTimes ?? [],
    scheduledReminders: [],
    children: [],
  })
}

async function handleHabitMutation(req: IncomingMessage, res: ServerResponse, method: string, path: string, session: string | undefined): Promise<void> {
  const body = await readRequestBody(req)
  const journal = habitMutations.get(session) ?? []
  journal.push({ method, path, body })
  habitMutations.set(session, journal)
  if (path === API.habits.create) {
    const input = createHabitRequestSchema.parse(body)
    const created = createdHabits.get(session) ?? new Map<string, unknown>()
    const { id } = createHabitResponseSchema.parse({ id: `${CREATED_HABIT_PREFIX}${created.size + 1}` })
    created.set(id, createdHabitDetail(id, input))
    createdHabits.set(session, created)
    sendJson(res, 200, { id })
  } else if (path === '/api/habits/bulk') {
    const input = bulkCreateRequestSchema.parse(body)
    sendJson(res, 200, bulkCreateResponseSchema.parse({
      results: input.habits.map((habit, index) => ({
        index, status: 'Success', habitId: `layout-imported-${index}`, title: habit.title, error: null, field: null,
      })),
    }))
  } else if (path === '/api/habits/bulk/skip') {
    const input = z.object({ items: z.array(bulkSkipItemRequestSchema) }).parse(body)
    sendJson(res, 200, bulkSkipResultSchema.parse({ results: input.items.map((item, index) => ({
      index, status: 'Success', habitId: item.habitId, error: null,
    })) }))
  } else if (path === API.habits.bulkUndoSkip) {
    const input = bulkUndoSkipRequestSchema.parse(body)
    sendJson(res, 200, bulkUndoSkipResultSchema.parse({ results: input.items.map((item, index) => ({
      index, status: 'Success', habitId: item.habitId, error: null,
    })) }))
  } else if (method === 'POST') {
    sendJson(res, 200, logHabitResponseSchema.parse({
      logId: 'layout-log', isFirstCompletionToday: false, currentStreak: 0,
    }))
  } else {
    res.writeHead(204)
    res.end()
  }
}

function handleHabitTestRequest(req: IncomingMessage, res: ServerResponse, method: string, pathname: string, session: string | undefined): boolean {
  if (pathname === '/_test/habit-mutations' && (method === 'GET' || method === 'DELETE')) {
    req.resume()
    if (method === 'DELETE') { habitMutations.delete(session); createdHabits.delete(session) }
    sendJson(res, 200, habitMutations.get(session) ?? [])
    return true
  }
  const createdDetail = method === 'GET' && pathname.startsWith(`${API.habits.create}/${CREATED_HABIT_PREFIX}`)
    ? createdHabits.get(session)?.get(pathname.slice(API.habits.create.length + 1))
    : undefined
  if (createdDetail) {
    req.resume()
    sendJson(res, 200, createdDetail)
    return true
  }
  if ((method === 'POST' && pathname === API.habits.create) ||
      (method === 'POST' && pathname === '/api/habits/bulk') ||
      (method === 'POST' && pathname === '/api/habits/bulk/skip') ||
      (method === 'POST' && pathname === API.habits.bulkUndoSkip) ||
      (method === 'PUT' && pathname === '/api/habits/reorder') ||
      (method === 'POST' && /^\/api\/habits\/[^/]+\/log$/.test(pathname))) {
    void handleHabitMutation(req, res, method, pathname, session).catch(() => {
      sendJson(res, 400, { error: 'Invalid habit mutation fixture' })
    })
    return true
  }
  return false
}

function sendFixtureRoute(req: IncomingMessage, res: ServerResponse, route: MockRoute, session: string | undefined, url: URL): void {
  log(`${route.method} ${url.pathname}`)
  let body = route.body
  if (url.pathname === '/api/profile') body = profileForRequest(req)
  if (url.pathname === '/api/calendar/calendars') body = calendarsForRequest(req)
  if (url.pathname === '/api/tags') body = tagsForRequest(req)
  const seeded = session ? sessionFixtures.read(session, route.method, url) : undefined
  if (seeded) body = seeded.body
  if (body === null && url.pathname === API.chat.latestConversation) {
    sendJson(res, 404, { error: 'Conversation unavailable', errorCode: 'CONVERSATION_NOT_FOUND' })
    return
  }
  if (body === null && url.pathname === '/api/ai/proactive/current') {
    res.writeHead(204)
    res.end()
    return
  }
  if (body === null) {
    sendInvalidSession(res, url.pathname)
    return
  }
  if (seeded?.delayMs) {
    setTimeout(() => sendJson(res, 200, body), seeded.delayMs)
  } else {
    sendJson(res, 200, body)
  }
}

export function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const method = req.method ?? 'GET'
  const url = new URL(req.url ?? '/', LAYOUT_API_ORIGIN)
  const pathname = url.pathname
  if (method === 'OPTIONS' && pathname === '/api/events') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET',
      'Access-Control-Allow-Headers': 'api-version, Last-Event-ID',
      'Access-Control-Max-Age': '600',
    })
    res.end()
    return
  }
  if (method === 'PUT' && pathname === '/_test/session-fixtures') {
    void seedSessionFixtures(req, res)
    return
  }
  let session: string | undefined
  try {
    session = readFixtureSession(req)
  } catch {
    req.resume()
    sendInvalidSession(res, pathname)
    return
  }
  if (session && method !== 'GET') sessionFixtures.mutate(session, method, pathname)

  if (handleHabitTestRequest(req, res, method, pathname, session)) return
  req.resume()

  if (pathname === '/health') {
    sendJson(res, 200, { status: 'ok' })
    return
  }

  if (method === 'GET' && pathname === '/api/events') {
    sendAccountEventStream(res)
    return
  }

  const route = routes.find((entry) => entry.method === method &&
    (entry.matchPath ? entry.matchPath.test(pathname) : entry.path === pathname))
  if (route) {
    sendFixtureRoute(req, res, route, session, url)
    return
  }

  handleCatchAll(method, pathname, res)
}

