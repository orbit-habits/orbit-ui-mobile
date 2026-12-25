import type { HabitScheduleItem } from '../types/habit'

export type HabitListKey = readonly ['habits', 'list', ...unknown[]]
export type HabitListSnapshots = readonly (readonly [HabitListKey, HabitScheduleItem[] | undefined])[]

export const habitKeys = {
  all: ['habits'] as const,
  lists: () => [...habitKeys.all, 'list'] as const,
  searches: () => [...habitKeys.all, 'search'] as const,
  search: (filters: Record<string, unknown>) => [...habitKeys.searches(), filters] as const,
  list: (filters: Record<string, unknown>) => [...habitKeys.lists(), filters] as const,
  listTotalCount: (filters: Record<string, unknown>) => [...habitKeys.all, 'listTotalCount', filters] as const,
  count: () => [...habitKeys.all, 'count'] as const,
  deletedPrefix: () => [...habitKeys.all, 'deleted'] as const,
  deleted: (id: string) => [...habitKeys.deletedPrefix(), id] as const,
  details: () => [...habitKeys.all, 'detail'] as const,
  detail: (id: string) => [...habitKeys.details(), id] as const,
  fullDetails: () => [...habitKeys.all, 'fullDetail'] as const,
  fullDetail: (id: string) => [...habitKeys.fullDetails(), id] as const,
  metricsPrefix: () => [...habitKeys.all, 'metrics'] as const,
  metrics: (id: string) => [...habitKeys.metricsPrefix(), id] as const,
  logsPrefix: () => [...habitKeys.all, 'logs'] as const,
  logs: (id: string) => [...habitKeys.logsPrefix(), id] as const,
  calendarPrefix: () => [...habitKeys.all, 'calendar'] as const,
  calendar: (from: string, to: string) => [...habitKeys.all, 'calendar', from, to] as const,
  summaryPrefix: () => [...habitKeys.all, 'summary'] as const,
  summary: (from: string, to: string, locale: string = 'en', timeBucket?: string) =>
    timeBucket
      ? [...habitKeys.all, 'summary', from, to, locale, timeBucket] as const
      : [...habitKeys.all, 'summary', from, to, locale] as const,
  retrospectivePrefix: () => [...habitKeys.all, 'retrospective'] as const,
  retrospective: (period: string) => [...habitKeys.retrospectivePrefix(), period] as const,
  rescheduleSuggestion: (id: string) => [...habitKeys.all, 'reschedule-suggestion', id] as const,
  trends: (range: string) => [...habitKeys.all, 'trends', range] as const,
}

export const goalKeys = {
  all: ['goals'] as const,
  lists: () => [...goalKeys.all, 'list'] as const,
  list: (filters: Record<string, unknown>) => [...goalKeys.lists(), filters] as const,
  details: () => [...goalKeys.all, 'detail'] as const,
  detail: (id: string) => [...goalKeys.details(), id] as const,
  metrics: (id: string) => [...goalKeys.all, 'metrics', id] as const,
  review: (id: string) => [...goalKeys.all, 'review', id] as const,
  progressHistory: (id: string) => [...goalKeys.all, 'progress-history', id] as const,
}

export const profileKeys = {
  all: ['profile'] as const,
  detail: () => [...profileKeys.all, 'detail'] as const,
}

export const tagKeys = {
  all: ['tags'] as const,
  lists: () => [...tagKeys.all, 'list'] as const,
  list: (filters: Record<string, unknown>) => [...tagKeys.lists(), filters] as const,
}

export const notificationKeys = {
  all: ['notifications'] as const,
  lists: () => [...notificationKeys.all, 'list'] as const,
  older: () => [...notificationKeys.lists(), 'older'] as const,
  list: (filters: Record<string, unknown>) => [...notificationKeys.lists(), filters] as const,
}

export const gamificationKeys = {
  all: ['gamification'] as const,
  profile: () => [...gamificationKeys.all, 'profile'] as const,
  achievements: () => [...gamificationKeys.all, 'achievements'] as const,
  streak: (timeZone: string | null) => [...gamificationKeys.all, 'streak', timeZone] as const,
  recapPrefix: () => [...gamificationKeys.all, 'recap'] as const,
  recap: (period: string, year?: number, month?: number): readonly (string | number)[] => year === undefined || month === undefined
    ? [...gamificationKeys.recapPrefix(), period] as const
    : [...gamificationKeys.recapPrefix(), period, year, month] as const,
  streakHistory: () => [...gamificationKeys.all, 'streak-history'] as const,
  xpHistory: (range: string) => [...gamificationKeys.all, 'xp-history', range] as const,
}

export const subscriptionKeys = {
  all: ['subscriptions'] as const,
  status: () => [...subscriptionKeys.all, 'status'] as const,
  plans: () => [...subscriptionKeys.all, 'plans'] as const,
  billing: () => [...subscriptionKeys.all, 'billing'] as const,
}

export const referralKeys = {
  all: ['referral'] as const,
}

export const apiKeyKeys = {
  all: ['apiKeys'] as const,
  lists: () => [...apiKeyKeys.all, 'list'] as const,
}

export const configKeys = {
  all: ['config'] as const,
  detail: (accountId: string | null = null, generation = 0) => [...configKeys.all, 'detail', accountId, generation] as const,
}

export const checklistTemplateKeys = {
  all: ['checklistTemplates'] as const,
  lists: () => [...checklistTemplateKeys.all, 'list'] as const,
}

export const calendarKeys = {
  all: ['calendar'] as const,
  events: (from: string, to: string) => [...calendarKeys.all, 'events', from, to] as const,
  autoSyncState: () => [...calendarKeys.all, 'auto-sync-state'] as const,
  syncSuggestions: () => [...calendarKeys.all, 'sync-suggestions'] as const,
  calendars: () => [...calendarKeys.all, 'calendars'] as const,
}

export const aiKeys = {
  all: ['ai'] as const,
  capabilities: () => [...aiKeys.all, 'capabilities'] as const,
}

export const versionCheckKeys = {
  all: ['version-check'] as const,
  latest: (pkg: string) => [...versionCheckKeys.all, pkg] as const,
}

export const uploadMutationKeys = {
  all: ['uploads'] as const,
  sign: () => [...uploadMutationKeys.all, 'sign'] as const,
}

export const proactiveKeys = {
  all: ['proactive'] as const,
  current: () => [...proactiveKeys.all, 'current'] as const,
  status: (id: string) => [...proactiveKeys.all, 'status', id] as const,
}

export const connectionKeys = {
  all: ['connections'] as const,
  notion: () => [...connectionKeys.all, 'notion'] as const,
}

export const conversationKeys = {
  all: ['conversations'] as const,
  page: (generation: number, conversationId?: string, beforeOrder?: number | string) => [...conversationKeys.all, generation, conversationId, beforeOrder] as const,
}
