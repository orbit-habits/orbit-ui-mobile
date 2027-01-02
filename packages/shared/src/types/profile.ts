import { z } from 'zod'
import { MAX_PROFILE_NAME_LENGTH } from '../validation/constants'
import { utf16Length } from '../validation/utf16-length'
import { calendarAutoSyncStatusSchema } from './calendar'

export type ColorScheme = 'purple' | 'blue' | 'green' | 'rose' | 'orange' | 'cyan'

export const planTypeSchema = z.enum(['free', 'pro'])

export const subscriptionIntervalSchema = z.enum(['monthly', 'yearly'])

export type SubscriptionInterval = z.infer<typeof subscriptionIntervalSchema>

export const subscriptionSourceSchema = z.enum(['stripe', 'play'])

export const billingProviderSchema = z.enum(['stripe', 'play', 'app_store'])

export type BillingProvider = z.infer<typeof billingProviderSchema>

export const subscriptionLapseReasonSchema = z.enum([
  'canceled',
  'payment_failed',
  'expired',
])

export const subscriptionStatusSchema = z.object({
  plan: planTypeSchema,
  hasProAccess: z.boolean(),
  isTrialActive: z.boolean(),
  trialEndsAt: z.string().nullable(),
  planExpiresAt: z.string().nullable(),
  aiMessagesUsed: z.number(),
  aiMessagesLimit: z.number(),
  aiMessagesPeriod: z.enum(['day', 'week']).nullable().optional(),
  aiMessagesResetsAt: z.iso.datetime().nullable().optional(),
  isLifetimePro: z.boolean(),
  subscriptionInterval: subscriptionIntervalSchema.nullable(),
  source: subscriptionSourceSchema.nullable(),
  billingProvider: billingProviderSchema.nullable().optional(),
  lapseReason: subscriptionLapseReasonSchema.nullable().optional(),
  subscriptionEndedAtUtc: z.string().nullable().optional(),
})

export type SubscriptionStatus = z.infer<typeof subscriptionStatusSchema>

export const supportedLocaleSchema = z.enum(['en', 'pt-BR'])

export type SupportedLocale = z.infer<typeof supportedLocaleSchema>

export const profileSchema = z.object({
  name: z.string(),
  email: z.string(),
  timeZone: z.string().nullable(),
  uses24HourClock: z.boolean().optional(),
  aiSummaryEnabled: z.boolean(),
  hasCompletedOnboarding: z.boolean(),
  hasCompletedTour: z.boolean(),
  language: supportedLocaleSchema.nullable(),
  plan: planTypeSchema,
  hasProAccess: z.boolean(),
  isTrialActive: z.boolean(),
  trialEndsAt: z.string().nullable(),
  planExpiresAt: z.string().nullable(),
  aiMessagesUsed: z.number(),
  aiMessagesLimit: z.number(),
  aiMessagesPeriod: z.enum(['day', 'week']).nullable().optional(),
  aiMessagesResetsAt: z.iso.datetime().nullable().optional(),
  hasImportedCalendar: z.boolean(),
  hasSeenImportPrompt: z.boolean(),
  hasGoogleConnection: z.boolean(),
  subscriptionInterval: subscriptionIntervalSchema.nullable(),
  subscriptionSource: subscriptionSourceSchema.nullable(),
  billingProvider: billingProviderSchema.nullable().optional(),
  isLifetimePro: z.boolean(),
  weekStartDay: z.union([z.literal(0), z.literal(1)]),
  totalXp: z.number(),
  level: z.number(),
  levelTitle: z.string(),
  currentStreak: z.number(),
  longestStreak: z.number(),
  streakFreezesAvailable: z.number(),
  themePreference: z.string().nullable(),
  mascotMotionEnabled: z.boolean().optional(),
  showGeneralOnToday: z.boolean().nullish(),
  colorScheme: z.string().nullable(),
  googleCalendarAutoSyncEnabled: z.boolean(),
  googleCalendarAutoSyncStatus: calendarAutoSyncStatusSchema,
  googleCalendarLastSyncedAt: z.string().nullable(),
  canViewGamification: z.boolean().optional(),
  hasCreatedFirstHabit: z.boolean().optional(),
  hasLoggedFirstHabit: z.boolean().optional(),
  hasTriedAi: z.boolean().optional(),
  hasCompletedOnboardingChecklist: z.boolean().optional(),
  handle: z.string().nullable().optional(),
  socialOptIn: z.boolean().optional(),
  publicProfile: z.object({
    enabled: z.boolean(),
    slug: z.string().nullable(),
    shareUrl: z.string().nullable(),
    showStreak: z.boolean(),
    showLevel: z.boolean(),
    showAchievements: z.boolean(),
    showTopHabits: z.boolean(),
  }).nullable().optional(),
  proactiveAiEnabled: z.boolean().optional(),
  marketingEmailConsent: z.boolean().nullable().optional(),
  lapseReason: subscriptionLapseReasonSchema.nullable().optional(),
  subscriptionEndedAt: z.string().nullable().optional(),
  lastCompletionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  activeApiKeyCount: z.number().int().nonnegative().nullable().optional(),
})

export type Profile = z.infer<typeof profileSchema>

export const updateTimezoneRequestSchema = z.object({
  timeZone: z.string(),
})

export type UpdateTimezoneRequest = z.infer<typeof updateTimezoneRequestSchema>

export const setAiSummaryRequestSchema = z.object({
  enabled: z.boolean(),
})

export type SetAiSummaryRequest = z.infer<typeof setAiSummaryRequestSchema>

export const setMascotMotionRequestSchema = z.object({
  enabled: z.boolean(),
})

export type SetMascotMotionRequest = z.infer<typeof setMascotMotionRequestSchema>

export const setShowGeneralOnTodayRequestSchema = z.object({
  enabled: z.boolean(),
  onlyIfUnset: z.boolean().optional(),
})

export type SetShowGeneralOnTodayRequest = z.infer<typeof setShowGeneralOnTodayRequestSchema>

export const setProactiveAiRequestSchema = z.object({
  enabled: z.boolean(),
})

export type SetProactiveAiRequest = z.infer<typeof setProactiveAiRequestSchema>

export const setMarketingEmailConsentRequestSchema = z.object({
  enabled: z.boolean(),
})

export type SetMarketingEmailConsentRequest = z.infer<typeof setMarketingEmailConsentRequestSchema>

export const setNameRequestSchema = z.object({
  name: z.string().trim().check(utf16Length('min', 1)).check(utf16Length('max', MAX_PROFILE_NAME_LENGTH)),
})

export type SetNameRequest = z.infer<typeof setNameRequestSchema>

export const setLanguageRequestSchema = z.object({
  language: supportedLocaleSchema,
})

export type SetLanguageRequest = z.infer<typeof setLanguageRequestSchema>

export const setWeekStartDayRequestSchema = z.object({
  weekStartDay: z.union([z.literal(0), z.literal(1)]),
})

export type SetWeekStartDayRequest = z.infer<typeof setWeekStartDayRequestSchema>

export const setClockFormatRequestSchema = z.object({
  uses24HourClock: z.boolean(),
})

export type SetClockFormatRequest = z.infer<typeof setClockFormatRequestSchema>

export const setThemePreferenceRequestSchema = z.object({
  themePreference: z.string().nullable(),
})

export type SetThemePreferenceRequest = z.infer<typeof setThemePreferenceRequestSchema>

export const themeModeSchema = z.enum(['dark', 'light'])

export type ThemeMode = z.infer<typeof themeModeSchema>
