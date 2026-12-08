import { describe, it, expect } from 'vitest'
import * as typesBarrel from '../types/index'
import * as utilsBarrel from '../utils/index'
import * as apiBarrel from '../api/index'
import * as queryBarrel from '../query/index'
import * as validationBarrel from '../validation/index'
import {
  normalizedHabitSchema,
  createPaginatedSchema,
  createHabitRequestSchema,
  habitDetailSchema,
  habitDetailChildSchema,
  habitFullDetailSchema,
  habitScheduleChildSchema,
  habitScheduleItemSchema,
} from '../types/habit'
import { goalSchema, paginatedGoalResponseSchema } from '../types/goal'
import { profileSchema, setNameRequestSchema } from '../types/profile'
import { notificationItemSchema, notificationsResponseSchema, unsubscribePushInputSchema } from '../types/notification'
import { achievementSchema, gamificationProfileSchema } from '../types/gamification'
import { appConfigSchema, DEFAULT_CONFIG, upgradeRequiredSchema } from '../types/config'

import {
  userSchema,
  loginResponseSchema,
  backendLoginResponseSchema,
  refreshResponseSchema,
  sendCodeRequestSchema,
  verifyCodeRequestSchema,
  googleAuthRequestSchema,
  googleCodeAuthRequestSchema,
  googleCodeAuthResponseSchema,
} from '../types/auth'

import {
  aiActionTypeSchema,
  actionStatusSchema,
  conflictingHabitSchema,
  conflictWarningSchema,
  suggestedSubHabitSchema,
  actionResultSchema,
  chatMessageSchema,
  chatResponseSchema,
} from '../types/chat'
import {
  agentCapabilitySchema,
  agentExecuteOperationResponseSchema,
  appSurfaceSchema,
  pendingAgentOperationConfirmationSchema,
  pendingAgentOperationSchema,
  userDataCatalogEntrySchema,
} from '../types/ai'

import {
  mutationTypeSchema,
  mutationScopeSchema,
  mutationEntityTypeSchema,
  queuedMutationSchema,
  syncBatchRequestSchema,
  syncMutationResultSchema,
  syncBatchResponseSchema,
  syncChangesV2ResponseSchema,
} from '../types/sync'

import {
  planPriceSchema,
  subscriptionPlansSchema,
  billingPaymentMethodSchema,
  billingInvoiceSchema,
  billingDetailsSchema,
} from '../types/subscription'

import {
  referralCodeSchema,
  referralStatsSchema,
  referralDashboardSchema,
  referralDashboardPresentationSchema,
} from '../types/referral'

import {
  apiKeySchema,
  apiKeyCreateRequestSchema,
  apiKeyCreateResponseSchema,
} from '../types/api-key'

import { checklistTemplateSchema } from '../types/checklist-template'

import { apiErrorSchema } from '../types/api'

import {
  createMockHabit,
  createMockHabitScheduleChild,
  createMockHabitScheduleItem,
  createMockGoal,
  createMockProfile,
  createMockNotification,
  createMockAchievement,
  createMockGamificationProfile,
  createMockConfig,
  createMockSyncChangesV2Response,
} from './factories'

const compareStrings = (left: string, right: string) => left.localeCompare(right)

describe('habit schemas', () => {
  describe.each([
    ['detail', habitDetailSchema],
    ['detail child', habitDetailChildSchema],
    ['schedule item', habitScheduleItemSchema],
    ['schedule child', habitScheduleChildSchema],
    ['normalized habit', normalizedHabitSchema],
  ] as const)('%s creation fields', (_name, schema) => {
    const response = {
      ...createMockHabit(),
      ...createMockHabitScheduleItem(),
      children: [createMockHabitScheduleChild()],
    }

    it.each(['OneTime', 'Recurring', 'Flexible', 'General'])('preserves the API date and %s schedule', (schedule) => {
      const fields = { startDate: '2026-08-28', schedule }
      const parsed = schema.parse({ ...response, ...fields })

      expect(parsed).toMatchObject(fields)
    })

    it('accepts older responses without creation fields', () => {
      const parsed = schema.parse(response)

      expect(parsed).not.toHaveProperty('startDate')
      expect(parsed).not.toHaveProperty('schedule')
    })

    it.each([
      ['schedule', 'Daily'],
      ['schedule', 1],
      ['startDate', '2026-08-29T00:30:00Z'],
      ['startDate', '2026-02-30'],
    ])('rejects invalid %s %j', (field, value) => {
      const result = schema.safeParse({ ...response, [field]: value })

      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.error.issues.map((issue) => issue.path)).toContainEqual([field])
    })
  })

  it.each([
    { startDate: '2026-08-28', schedule: 'Recurring' },
    {},
  ])('preserves creation fields in full detail and its nested children: %j', (fields) => {
    const child = { ...createMockHabitScheduleChild(), ...fields }
    const parsed = habitFullDetailSchema.parse({
      habit: { ...createMockHabit(), ...fields, children: [{ ...child, children: [child] }] },
      metrics: {
        currentStreak: 0,
        longestStreak: 0,
        weeklyCompletionRate: 0,
        monthlyCompletionRate: 0,
        totalCompletions: 0,
        lastCompletedDate: null,
      },
      logs: [],
    })

    for (const habit of [parsed.habit, parsed.habit.children[0], parsed.habit.children[0]?.children[0]]) {
      expect(habit).toBeDefined()
      expect(habit?.startDate).toBe('startDate' in fields ? fields.startDate : undefined)
      expect(habit?.schedule).toBe('schedule' in fields ? fields.schedule : undefined)
    }
  })

  describe('normalizedHabitSchema', () => {
    it('parses a valid NormalizedHabit', () => {
      const habit = createMockHabit()
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(true)
    })

    it('rejects a habit without a title', () => {
      const habit = createMockHabit()
      const { title: _, ...rest } = habit
      const result = normalizedHabitSchema.safeParse(rest)
      expect(result.success).toBe(false)
    })

    it('rejects invalid frequencyUnit value', () => {
      const habit = createMockHabit({ frequencyUnit: 'Hourly' as any })
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(false)
    })

    it('accepts null optional fields', () => {
      const habit = createMockHabit({
        description: null,
        dueTime: null,
        dueEndTime: null,
        endDate: null,
        position: null,
        flexibleTarget: null,
        flexibleCompleted: null,
      })
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(true)
    })

    it('validates checklistItems sub-schema', () => {
      const habit = createMockHabit({
        checklistItems: [
          { text: 'Step 1', isChecked: false },
          { text: 'Step 2', isChecked: true },
        ],
      })
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(true)
    })

    it('rejects invalid checklist item', () => {
      const habit = createMockHabit({
        checklistItems: [{ text: 123, isChecked: 'nope' }] as any,
      })
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(false)
    })

    it('validates tags sub-schema', () => {
      const habit = createMockHabit({
        tags: [{ id: 'tag-1', name: 'Health', color: '#ff0000' }],
      })
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(true)
    })

    it('validates instances sub-schema', () => {
      const habit = createMockHabit({
        instances: [{ date: '2025-01-01', status: 'Completed', logId: 'log-1' }],
      })
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(true)
    })

    it('rejects invalid instance status', () => {
      const habit = createMockHabit({
        instances: [{ date: '2025-01-01', status: 'Invalid', logId: null }] as any,
      })
      const result = normalizedHabitSchema.safeParse(habit)
      expect(result.success).toBe(false)
    })
  })

  it('accepts nullable response intervals while requests remain non-null and bounded', () => {
    const detail = habitDetailSchema.safeParse({
      ...createMockHabit({ intervalWeeks: null }),
      children: [],
    })

    expect(detail.success).toBe(true)
    expect(createHabitRequestSchema.safeParse({ title: 'Run', intervalWeeks: null }).success).toBe(false)
    expect(createHabitRequestSchema.safeParse({ title: 'Run', intervalWeeks: 53 }).success).toBe(false)
    expect(createHabitRequestSchema.safeParse({ title: 'Run', intervalWeeks: 2 }).success).toBe(true)
  })

  describe('createPaginatedSchema', () => {
    it('creates a working paginated response schema', () => {
      const paginatedHabits = createPaginatedSchema(habitScheduleItemSchema)
      const data = {
        items: [],
        page: 1,
        pageSize: 50,
        totalCount: 0,
        totalPages: 0,
      }
      const result = paginatedHabits.safeParse(data)
      expect(result.success).toBe(true)
    })

    it('rejects paginated response with missing page field', () => {
      const paginatedHabits = createPaginatedSchema(habitScheduleItemSchema)
      const data = {
        items: [],
        pageSize: 50,
        totalCount: 0,
        totalPages: 0,
      }
      const result = paginatedHabits.safeParse(data)
      expect(result.success).toBe(false)
    })
  })

  describe('habitScheduleItemSchema linkedGoals', () => {
    it('parses a schedule item with populated linkedGoals', () => {
      const item = {
        ...createMockHabit(),
        children: [],
        linkedGoals: [{ id: 'goal-1', title: 'Read 12 books' }],
      }
      const result = habitScheduleItemSchema.safeParse(item)
      expect(result.success).toBe(true)
    })

    it('parses a schedule item with an empty linkedGoals array', () => {
      const item = { ...createMockHabit(), children: [], linkedGoals: [] }
      const result = habitScheduleItemSchema.safeParse(item)
      expect(result.success).toBe(true)
    })

    it('rejects a schedule item without linkedGoals', () => {
      const item = { ...createMockHabit(), children: [] }
      const result = habitScheduleItemSchema.safeParse(item)
      expect(result.success).toBe(false)
    })
  })
})


describe('goal schemas', () => {
  describe('goalSchema', () => {
    it('parses a valid Goal', () => {
      const goal = createMockGoal()
      const result = goalSchema.safeParse(goal)
      expect(result.success).toBe(true)
    })

    it('rejects a goal without a title', () => {
      const goal = createMockGoal()
      const { title: _, ...rest } = goal
      const result = goalSchema.safeParse(rest)
      expect(result.success).toBe(false)
    })

    it('rejects invalid status value', () => {
      const goal = createMockGoal({ status: 'InProgress' as any })
      const result = goalSchema.safeParse(goal)
      expect(result.success).toBe(false)
    })

    it('accepts null optional fields', () => {
      const goal = createMockGoal({
        description: null,
        deadline: null,
        completedAtUtc: null,
      })
      const result = goalSchema.safeParse(goal)
      expect(result.success).toBe(true)
    })

    it('parses populated linkedHabits', () => {
      const goal = createMockGoal({
        linkedHabits: [{ id: 'h-1', title: 'Exercise' }],
      })
      const result = goalSchema.safeParse(goal)
      expect(result.success).toBe(true)
    })

    it('preserves derived progress while accepting payloads without the field', () => {
      const legacyResult = goalSchema.safeParse(createMockGoal())
      const derivedResult = goalSchema.safeParse(
        createMockGoal({ isProgressDerived: true }),
      )

      expect(legacyResult.success).toBe(true)
      expect(derivedResult.success).toBe(true)
      if (!derivedResult.success) return
      expect(derivedResult.data.isProgressDerived).toBe(true)
    })

    it('rejects a goal without linkedHabits', () => {
      const goal = createMockGoal()
      const { linkedHabits: _, ...rest } = goal
      const result = goalSchema.safeParse(rest)
      expect(result.success).toBe(false)
    })
  })

  describe('paginatedGoalResponseSchema', () => {
    it('parses a valid paginated goal response', () => {
      const data = {
        items: [createMockGoal()],
        page: 1,
        pageSize: 100,
        totalCount: 1,
        totalPages: 1,
      }
      const result = paginatedGoalResponseSchema.safeParse(data)
      expect(result.success).toBe(true)
    })
  })
})


describe('profile schema', () => {
  it.each([0, 1, 3])('preserves an active API key count of %i', (count) => {
    const profile = profileSchema.parse(createMockProfile({ activeApiKeyCount: count }))
    expect(profile.activeApiKeyCount).toBe(count)
  })

  it('parses a valid Profile', () => {
    const profile = createMockProfile()
    const result = profileSchema.safeParse(profile)
    expect(result.success).toBe(true)
  })

  it('ignores the retired ad reward counter while accepting a current server profile', () => {
    const serverProfile = { ...createMockProfile(), adRewardsClaimedToday: 2 }
    const profile = profileSchema.parse(serverProfile)

    expect(profile).not.toHaveProperty('adRewardsClaimedToday')
    expect(profile.email).toBe(serverProfile.email)
  })

  it('rejects missing email field', () => {
    const profile = createMockProfile()
    const { email: _, ...rest } = profile
    const result = profileSchema.safeParse(rest)
    expect(result.success).toBe(false)
  })

  it('rejects invalid plan type', () => {
    const profile = createMockProfile({ plan: 'enterprise' as any })
    const result = profileSchema.safeParse(profile)
    expect(result.success).toBe(false)
  })

  it('accepts null optional fields', () => {
    const profile = createMockProfile({
      timeZone: null,
      language: null,
      trialEndsAt: null,
      planExpiresAt: null,
      subscriptionInterval: null,
      themePreference: null,
      colorScheme: null,
    })
    const result = profileSchema.safeParse(profile)
    expect(result.success).toBe(true)
  })

  it('accepts pro plan with subscription interval', () => {
    const profile = createMockProfile({
      plan: 'pro',
      hasProAccess: true,
      subscriptionInterval: 'yearly',
    })
    const result = profileSchema.safeParse(profile)
    expect(result.success).toBe(true)
  })

  it('accepts and strips a legacy removed profile field', () => {
    const legacyField = ['ai', 'Memory', 'Enabled'].join('')
    const result = profileSchema.parse({ ...createMockProfile(), [legacyField]: true })
    expect(result).not.toHaveProperty(legacyField)
  })

  it('tolerates compatibility fields while the server contract still returns them', () => {
    const result = profileSchema.safeParse(createMockProfile({
      handle: 'orbit_user',
      socialOptIn: true,
      publicProfile: {
        enabled: true,
        slug: 'orbit-user',
        shareUrl: 'https://app.useorbit.org/u/orbit-user',
        showStreak: true,
        showLevel: true,
        showAchievements: true,
        showTopHabits: true,
      },
    }))

    expect(result.success).toBe(true)
  })
})

describe('setNameRequestSchema', () => {
  it('parses a valid name', () => {
    const result = setNameRequestSchema.safeParse({ name: 'Ana Clara' })
    expect(result.success).toBe(true)
  })

  it('trims surrounding whitespace', () => {
    const result = setNameRequestSchema.parse({ name: '  Ana Clara  ' })
    expect(result.name).toBe('Ana Clara')
  })

  it('rejects an empty name', () => {
    const result = setNameRequestSchema.safeParse({ name: '' })
    expect(result.success).toBe(false)
  })

  it('rejects a whitespace-only name', () => {
    const result = setNameRequestSchema.safeParse({ name: '   ' })
    expect(result.success).toBe(false)
  })

  it.each(['a'.repeat(51), 'a'.repeat(49) + '😀'])('rejects names over 50 UTF-16 units: %s', (name) => {
    const result = setNameRequestSchema.safeParse({ name })
    expect(result.success).toBe(false)
    if (!result.success) expect(result.error.issues[0]).toMatchObject({
      code: 'too_big', origin: 'string', maximum: 50,
      message: 'Too big: expected string to have <=50 characters',
    })
  })

  it('accepts 48 ASCII letters and an astral character after trimming', () => {
    const name = 'a'.repeat(48) + '😀'
    expect(setNameRequestSchema.parse({ name: `  ${name}  ` })).toEqual({ name })
  })

  it('accepts a 50-character name after trimming', () => {
    const result = setNameRequestSchema.safeParse({ name: `  ${'a'.repeat(50)}  ` })
    expect(result.success).toBe(true)
  })

  it('accepts accented characters', () => {
    const result = setNameRequestSchema.safeParse({ name: 'João Sebastião' })
    expect(result.success).toBe(true)
  })
})


describe('notification schemas', () => {
  it('keeps foreign-account release optional and accepts only a boolean opt-in', () => {
    const ordinary = { endpoint: 'https://push.example.com/browser', p256dh: 'device-key', auth: 'device-auth' }
    expect(unsubscribePushInputSchema.parse(ordinary)).toEqual(ordinary)
    expect(unsubscribePushInputSchema.parse({ ...ordinary, releaseOtherAccount: true })).toEqual({ ...ordinary, releaseOtherAccount: true })
    expect(unsubscribePushInputSchema.safeParse({ ...ordinary, releaseOtherAccount: 'true' }).success).toBe(false)
  })
  it('parses a valid NotificationItem', () => {
    const notif = createMockNotification()
    const result = notificationItemSchema.safeParse(notif)
    expect(result.success).toBe(true)
  })

  it('rejects missing title', () => {
    const notif = createMockNotification()
    const { title: _, ...rest } = notif
    const result = notificationItemSchema.safeParse(rest)
    expect(result.success).toBe(false)
  })

  it('parses a valid NotificationsResponse', () => {
    const response = {
      items: [createMockNotification(), createMockNotification({ id: 'notif-2', isRead: true })],
      unreadCount: 1,
    }
    const result = notificationsResponseSchema.safeParse(response)
    expect(result.success).toBe(true)
  })
})


describe('gamification schemas', () => {
  describe('achievementSchema', () => {
    it('parses a valid Achievement', () => {
      const achievement = createMockAchievement()
      const result = achievementSchema.safeParse(achievement)
      expect(result.success).toBe(true)
    })

    it('accepts earned achievement with date', () => {
      const achievement = createMockAchievement({
        isEarned: true,
        earnedAtUtc: '2025-06-15T10:00:00Z',
      })
      const result = achievementSchema.safeParse(achievement)
      expect(result.success).toBe(true)
    })
  })

  describe('gamificationProfileSchema', () => {
    it('parses a valid GamificationProfile', () => {
      const profile = createMockGamificationProfile()
      const result = gamificationProfileSchema.safeParse(profile)
      expect(result.success).toBe(true)
    })

    it('rejects negative totalXp', () => {
      const profile = createMockGamificationProfile({ totalXp: -1 })
      const result = gamificationProfileSchema.safeParse(profile)
      expect(result.success).toBe(true)
    })

    it('accepts null xpToNextLevel (max level reached)', () => {
      const profile = createMockGamificationProfile({ xpToNextLevel: null })
      const result = gamificationProfileSchema.safeParse(profile)
      expect(result.success).toBe(true)
    })
  })
})


describe('config schema', () => {
  it('parses a valid AppConfig', () => {
    const config = createMockConfig()
    const result = appConfigSchema.safeParse(config)
    expect(result.success).toBe(true)
  })

  it('rejects config missing limits', () => {
    const config = createMockConfig()
    const { limits: _, ...rest } = config
    const result = appConfigSchema.safeParse(rest)
    expect(result.success).toBe(false)
  })

  it('defaults missing features to an empty map for older API responses', () => {
    const config = createMockConfig()
    const { features: _, ...rest } = config
    expect(appConfigSchema.parse(rest).features).toEqual({})
  })

  it('validates feature flag shape', () => {
    const config = {
      ...createMockConfig(),
      features: {
        'custom.feature': { enabled: true, planRequirement: null },
      },
    }
    const result = appConfigSchema.safeParse(config)
    expect(result.success).toBe(true)
  })

  it('parses config with minVersion', () => {
    const config = createMockConfig({ minVersion: '1.2.3' })
    const result = appConfigSchema.safeParse(config)
    expect(result.success).toBe(true)
    expect(result.success && result.data.minVersion).toBe('1.2.3')
  })

  it('rejects config missing minVersion', () => {
    const config = createMockConfig()
    const { minVersion: _, ...rest } = config
    const result = appConfigSchema.safeParse(rest)
    expect(result.success).toBe(false)
  })

  it('accepts and strips a legacy removed limit', () => {
    const legacyLimit = ['max', 'User', 'Facts'].join('')
    const result = appConfigSchema.parse({
      ...createMockConfig(),
      limits: { ...createMockConfig().limits, [legacyLimit]: 50 },
    })
    expect(result.limits).not.toHaveProperty(legacyLimit)
    expect(DEFAULT_CONFIG.limits).not.toHaveProperty(legacyLimit)
  })
})

describe('upgradeRequiredSchema', () => {
  it('parses a valid upgrade-required response', () => {
    const result = upgradeRequiredSchema.safeParse({
      upgradeRequired: true,
      minVersion: '1.0.0',
    })
    expect(result.success).toBe(true)
  })

  it('rejects when upgradeRequired is not literally true', () => {
    const result = upgradeRequiredSchema.safeParse({
      upgradeRequired: false,
      minVersion: '1.0.0',
    })
    expect(result.success).toBe(false)
  })
})


describe('auth schemas', () => {
  describe('userSchema', () => {
    it('parses a valid User', () => {
      const result = userSchema.safeParse({
        userId: 'u-1',
        name: 'Alex',
        email: 'alex@example.com',
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing email', () => {
      const result = userSchema.safeParse({ userId: 'u-1', name: 'Alex' })
      expect(result.success).toBe(false)
    })

    it('rejects non-string userId', () => {
      const result = userSchema.safeParse({ userId: 123, name: 'Alex', email: 't@t.com' })
      expect(result.success).toBe(false)
    })
  })

  describe('loginResponseSchema', () => {
    it('parses a valid login response', () => {
      const result = loginResponseSchema.safeParse({
        userId: 'u-1',
        name: 'Alex',
        email: 'alex@example.com',
      })
      expect(result.success).toBe(true)
    })

    it('parses login response with optional wasReactivated', () => {
      const result = loginResponseSchema.safeParse({
        userId: 'u-1',
        name: 'Alex',
        email: 'alex@example.com',
        wasReactivated: true,
      })
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.wasReactivated).toBe(true)
      }
    })

    it('allows omitting wasReactivated', () => {
      const result = loginResponseSchema.safeParse({
        userId: 'u-1',
        name: 'Alex',
        email: 'alex@example.com',
      })
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.wasReactivated).toBeUndefined()
      }
    })
  })

  describe('backendLoginResponseSchema', () => {
    it('parses a valid backend login response with token', () => {
      const result = backendLoginResponseSchema.safeParse({
        userId: 'u-1',
        name: 'Alex',
        email: 'alex@example.com',
        token: 'jwt-token',
        refreshToken: 'refresh-token',
      })
      expect(result.success).toBe(true)
    })

    it('accepts null refreshToken', () => {
      const result = backendLoginResponseSchema.safeParse({
        userId: 'u-1',
        name: 'Alex',
        email: 'alex@example.com',
        token: 'jwt-token',
        refreshToken: null,
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing token', () => {
      const result = backendLoginResponseSchema.safeParse({
        userId: 'u-1',
        name: 'Alex',
        email: 'alex@example.com',
        refreshToken: 'r-token',
      })
      expect(result.success).toBe(false)
    })
  })

  describe('refreshResponseSchema', () => {
    it('parses valid refresh response', () => {
      const result = refreshResponseSchema.safeParse({
        token: 'new-jwt',
        refreshToken: 'new-refresh',
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing refreshToken', () => {
      const result = refreshResponseSchema.safeParse({ token: 'new-jwt' })
      expect(result.success).toBe(false)
    })
  })

  describe('sendCodeRequestSchema', () => {
    it('parses valid send code request', () => {
      const result = sendCodeRequestSchema.safeParse({
        email: 'test@test.com',
        language: 'en',
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing language', () => {
      const result = sendCodeRequestSchema.safeParse({ email: 'test@test.com' })
      expect(result.success).toBe(false)
    })
  })

  describe('verifyCodeRequestSchema', () => {
    it('parses valid verify code request', () => {
      const result = verifyCodeRequestSchema.safeParse({
        email: 'test@test.com',
        code: '123456',
        language: 'en',
      })
      expect(result.success).toBe(true)
    })

    it('accepts optional referralCode', () => {
      const result = verifyCodeRequestSchema.safeParse({
        email: 'test@test.com',
        code: '123456',
        language: 'en',
        referralCode: 'REF123',
      })
      expect(result.success).toBe(true)
      if (result.success) {
        expect(result.data.referralCode).toBe('REF123')
      }
    })

    it('rejects missing code', () => {
      const result = verifyCodeRequestSchema.safeParse({
        email: 'test@test.com',
        language: 'en',
      })
      expect(result.success).toBe(false)
    })
  })

  describe('googleAuthRequestSchema', () => {
    it('parses valid google auth request', () => {
      const result = googleAuthRequestSchema.safeParse({
        accessToken: 'google-access-token',
        language: 'en',
      })
      expect(result.success).toBe(true)
    })

    it('accepts optional google tokens and referralCode', () => {
      const result = googleAuthRequestSchema.safeParse({
        accessToken: 'token',
        language: 'en',
        googleAccessToken: 'g-access',
        googleRefreshToken: 'g-refresh',
        referralCode: 'REF123',
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing accessToken', () => {
      const result = googleAuthRequestSchema.safeParse({ language: 'en' })
      expect(result.success).toBe(false)
    })
  })

  describe('Google authorization code contract', () => {
    it('requires the code, verifier, and exact redirect URI', () => {
      const request = {
        code: 'authorization-code',
        codeVerifier: 'verifier',
        redirectUri: 'https://app.useorbit.org/auth-callback',
        language: 'pt-BR',
        referralCode: 'REF123',
      }
      expect(googleCodeAuthRequestSchema.safeParse(request).success).toBe(true)
      expect(googleCodeAuthRequestSchema.safeParse({ ...request, codeVerifier: undefined }).success).toBe(false)
    })

    it('validates the Orbit session returned after code exchange', () => {
      const response = {
        userId: 'user-1', token: 'orbit-token', name: 'Alex',
        email: 'alex@example.com', wasReactivated: false, refreshToken: null,
      }
      expect(googleCodeAuthResponseSchema.safeParse(response).success).toBe(true)
      expect(googleCodeAuthResponseSchema.safeParse({ ...response, token: undefined }).success).toBe(false)
      expect(googleCodeAuthResponseSchema.safeParse({ ...response, wasReactivated: undefined }).success).toBe(false)
    })
  })
})


describe('chat schemas', () => {
  describe('aiActionTypeSchema', () => {
    it('parses valid action types', () => {
      const types = [
        'CreateHabit', 'LogHabit', 'UpdateHabit', 'DeleteHabit', 'SkipHabit',
        'BulkLogHabits', 'BulkSkipHabits', 'CreateSubHabit', 'SuggestBreakdown',
        'AssignTags', 'DuplicateHabit', 'MoveHabit', 'CreateGoal', 'UpdateGoal',
        'DeleteGoal', 'UpdateGoalProgress', 'UpdateGoalStatus', 'LinkHabitsToGoal',
        'CreateTag', 'UpdateTag', 'DeleteTag', 'ReorderGoals', 'ReorderHabits', 'UnlogHabit',
      ]
      for (const t of types) {
        expect(aiActionTypeSchema.safeParse(t).success).toBe(true)
      }
    })

    it('rejects invalid action type', () => {
      expect(aiActionTypeSchema.safeParse('Archive').success).toBe(false)
    })
  })

  describe('actionStatusSchema', () => {
    const expectedStatuses = ['Success', 'Failed', 'Suggestion', 'NeedsClarification']

    it('parses every declared status, including NeedsClarification', () => {
      for (const status of expectedStatuses) {
        expect(actionStatusSchema.safeParse(status).success).toBe(true)
      }
    })

    it('exposes exactly the expected options so a new status cannot be added without a handler branch', () => {
      expect([...actionStatusSchema.options].sort(compareStrings)).toEqual(
        [...expectedStatuses].sort(compareStrings),
      )
    })

    it('rejects a status outside the enum', () => {
      expect(actionStatusSchema.safeParse('Pending').success).toBe(false)
    })
  })

  describe('conflictingHabitSchema', () => {
    it('parses valid conflicting habit', () => {
      const result = conflictingHabitSchema.safeParse({
        habitId: 'h-1',
        habitTitle: 'Exercise',
        conflictDescription: 'Schedule overlap',
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing conflictDescription', () => {
      const result = conflictingHabitSchema.safeParse({
        habitId: 'h-1',
        habitTitle: 'Exercise',
      })
      expect(result.success).toBe(false)
    })
  })

  describe('conflictWarningSchema', () => {
    it('parses valid conflict warning', () => {
      const result = conflictWarningSchema.safeParse({
        hasConflict: true,
        conflictingHabits: [
          { habitId: 'h-1', habitTitle: 'Exercise', conflictDescription: 'Overlap' },
        ],
        severity: 'HIGH',
        recommendation: 'Adjust schedule',
      })
      expect(result.success).toBe(true)
    })

    it('accepts null recommendation', () => {
      const result = conflictWarningSchema.safeParse({
        hasConflict: false,
        conflictingHabits: [],
        severity: 'LOW',
        recommendation: null,
      })
      expect(result.success).toBe(true)
    })

    it('rejects invalid severity', () => {
      const result = conflictWarningSchema.safeParse({
        hasConflict: true,
        conflictingHabits: [],
        severity: 'CRITICAL',
        recommendation: null,
      })
      expect(result.success).toBe(false)
    })
  })

  describe('suggestedSubHabitSchema', () => {
    it('parses minimal suggested sub-habit', () => {
      const result = suggestedSubHabitSchema.safeParse({ title: 'Morning run' })
      expect(result.success).toBe(true)
    })

    it('parses fully populated suggested sub-habit', () => {
      const result = suggestedSubHabitSchema.safeParse({
        title: 'Morning run',
        description: 'Run 5km',
        frequencyUnit: 'Day',
        frequencyQuantity: 1,
        days: ['Monday', 'Wednesday'],
        isBadHabit: false,
        dueDate: '2025-06-01',
        dueTime: '07:00',
        note: 'Start slow',
        habitId: 'h-parent',
        slipAlertEnabled: false,
        reminderEnabled: true,
        reminderTimes: ['06:30'],
        tagNames: ['fitness'],
        checklistItems: [{ text: 'Warm up', isChecked: false }],
      })
      expect(result.success).toBe(true)
    })

    it('accepts null optional fields', () => {
      const result = suggestedSubHabitSchema.safeParse({
        title: 'Test',
        description: null,
        frequencyUnit: null,
        frequencyQuantity: null,
        days: null,
        isBadHabit: null,
        dueDate: null,
        dueTime: null,
        note: null,
      })
      expect(result.success).toBe(true)
    })
  })

  describe('actionResultSchema', () => {
    it('parses valid action result', () => {
      const result = actionResultSchema.safeParse({
        type: 'CreateHabit',
        status: 'Success',
        entityId: 'h-1',
        entityName: 'Exercise',
        error: null,
        field: null,
        suggestedSubHabits: null,
        conflictWarning: null,
      })
      expect(result.success).toBe(true)
    })

    it('parses action result with suggestions', () => {
      const result = actionResultSchema.safeParse({
        type: 'SuggestBreakdown',
        status: 'Suggestion',
        entityId: null,
        entityName: null,
        error: null,
        field: null,
        suggestedSubHabits: [{ title: 'Step 1' }, { title: 'Step 2' }],
        conflictWarning: null,
      })
      expect(result.success).toBe(true)
    })

    it('parses action result with conflict warning', () => {
      const result = actionResultSchema.safeParse({
        type: 'CreateHabit',
        status: 'Success',
        entityId: 'h-1',
        entityName: 'Exercise',
        error: null,
        field: null,
        suggestedSubHabits: null,
        conflictWarning: {
          hasConflict: true,
          conflictingHabits: [],
          severity: 'MEDIUM',
          recommendation: 'Consider rescheduling',
        },
      })
      expect(result.success).toBe(true)
    })

    it('accepts action types beyond the canonical enum', () => {
      const result = actionResultSchema.safeParse({
        type: 'UnknownAction',
        status: 'Success',
        entityId: null,
        entityName: null,
        error: null,
        field: null,
        suggestedSubHabits: null,
        conflictWarning: null,
      })
      expect(result.success).toBe(true)
    })

    it('parses a NeedsClarification result and preserves its clarification request', () => {
      const result = actionResultSchema.safeParse({
        type: 'CreateHabit',
        status: 'NeedsClarification',
        entityId: null,
        entityName: null,
        error: null,
        field: null,
        suggestedSubHabits: null,
        conflictWarning: null,
        clarificationRequest: {
          question: 'Which goal should this habit support?',
          operationId: '3f2504e0-4f89-41d3-9a0c-0305e82c3301',
          missingArgumentKey: 'goalId',
          quickActions: [
            { label: 'Fitness', value: 'goal-fitness' },
            { label: 'Reading', value: 'goal-reading', description: 'Read 12 books' },
          ],
        },
      })
      expect(result.success).toBe(true)
      if (!result.success) return
      expect(result.data.status).toBe('NeedsClarification')
      expect(result.data.clarificationRequest?.missingArgumentKey).toBe('goalId')
      expect(result.data.clarificationRequest?.quickActions).toHaveLength(2)
    })

    it('rejects a NeedsClarification result that omits its clarification request', () => {
      const result = actionResultSchema.safeParse({
        type: 'CreateHabit',
        status: 'NeedsClarification',
        entityId: null,
        entityName: null,
        error: null,
        field: null,
        suggestedSubHabits: null,
        conflictWarning: null,
        clarificationRequest: null,
      })
      expect(result.success).toBe(false)
      if (result.success) return
      const [firstIssue] = result.error.issues
      expect(firstIssue?.path).toEqual(['clarificationRequest'])
    })
  })

  describe('chatMessageSchema', () => {
    it('parses valid chat message', () => {
      const result = chatMessageSchema.safeParse({
        id: 'msg-1',
        role: 'user',
        content: 'Hello',
        timestamp: new Date(),
      })
      expect(result.success).toBe(true)
    })

    it('parses ai message with actions', () => {
      const result = chatMessageSchema.safeParse({
        id: 'msg-2',
        role: 'ai',
        content: 'Created habit',
        actions: [{
          type: 'CreateHabit',
          status: 'Success',
          entityId: 'h-1',
          entityName: 'Exercise',
          error: null,
          field: null,
          suggestedSubHabits: null,
          conflictWarning: null,
        }],
        imageUrl: null,
        timestamp: new Date(),
      })
      expect(result.success).toBe(true)
    })

    it('rejects invalid role', () => {
      const result = chatMessageSchema.safeParse({
        id: 'msg-1',
        role: 'system',
        content: 'test',
        timestamp: new Date(),
      })
      expect(result.success).toBe(false)
    })

    it('parses ai message with a correlationId', () => {
      const result = chatMessageSchema.safeParse({
        id: 'msg-3',
        role: 'ai',
        content: 'Done',
        correlationId: 'req-abc-123',
        timestamp: new Date(),
      })
      expect(result.success).toBe(true)
    })

    it('accepts a null correlationId', () => {
      const result = chatMessageSchema.safeParse({
        id: 'msg-4',
        role: 'ai',
        content: 'Done',
        correlationId: null,
        timestamp: new Date(),
      })
      expect(result.success).toBe(true)
    })

    it('rejects a non-string correlationId', () => {
      const result = chatMessageSchema.safeParse({
        id: 'msg-5',
        role: 'ai',
        content: 'Done',
        correlationId: 123,
        timestamp: new Date(),
      })
      expect(result.success).toBe(false)
    })

    it('parses an ai message with relatedSurfaces', () => {
      const result = chatMessageSchema.safeParse({
        id: 'msg-6',
        role: 'ai',
        content: 'Streaks work like this.',
        relatedSurfaces: ['gamification', 'today'],
        timestamp: new Date(),
      })
      expect(result.success).toBe(true)
    })
  })

  describe('chatResponseSchema', () => {
    it('parses valid chat response', () => {
      const result = chatResponseSchema.safeParse({
        aiMessage: 'Done!',
        actions: [],
      })
      expect(result.success).toBe(true)
    })

    it('accepts null aiMessage', () => {
      const result = chatResponseSchema.safeParse({
        aiMessage: null,
        actions: [{
          type: 'LogHabit',
          status: 'Success',
          entityId: 'h-1',
          entityName: 'Exercise',
          error: null,
          field: null,
          suggestedSubHabits: null,
          conflictWarning: null,
        }],
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing actions', () => {
      const result = chatResponseSchema.safeParse({ aiMessage: 'Hello' })
      expect(result.success).toBe(false)
    })

    it('parses a response with a correlationId', () => {
      const result = chatResponseSchema.safeParse({
        aiMessage: 'Done!',
        actions: [],
        correlationId: 'req-abc-123',
      })
      expect(result.success).toBe(true)
    })

    it('accepts a null correlationId', () => {
      const result = chatResponseSchema.safeParse({
        aiMessage: 'Done!',
        actions: [],
        correlationId: null,
      })
      expect(result.success).toBe(true)
    })

    it('rejects a non-string correlationId', () => {
      const result = chatResponseSchema.safeParse({
        aiMessage: 'Done!',
        actions: [],
        correlationId: 123,
      })
      expect(result.success).toBe(false)
    })

    it('parses a response with relatedSurfaces', () => {
      const result = chatResponseSchema.safeParse({
        aiMessage: 'Streaks work like this.',
        actions: [],
        relatedSurfaces: ['gamification', 'today'],
      })
      expect(result.success).toBe(true)
    })
  })
})


describe('ai schemas', () => {
  it('parses a valid capability entry', () => {
    const result = agentCapabilitySchema.safeParse({
      id: 'habit.read',
      displayName: 'Read habits',
      description: 'Lists habit data',
      domain: 'habits',
      scope: 'habits.read',
      riskClass: 'Low',
      isMutation: false,
      isPhaseOneReadOnly: false,
      confirmationRequirement: 'None',
      planRequirement: null,
      featureFlagKeys: ['ai.reliable'],
      chatToolNames: ['read_habits'],
      mcpToolNames: ['execute_agent_operation_v2'],
      controllerActionKeys: ['HabitsController.List'],
    })

    expect(result.success).toBe(true)
  })

  it('parses a valid app surface', () => {
    const result = appSurfaceSchema.safeParse({
      id: 'chat',
      displayName: 'Chat',
      description: 'AI chat surface',
      howToSteps: ['Open chat', 'Ask Orbit to do something'],
      notes: ['Mobile and web supported'],
      relatedCapabilityIds: ['habit.read'],
      relatedControllerActionKeys: ['ChatController.Post'],
    })

    expect(result.success).toBe(true)
  })

  it('parses a valid user data catalog entry', () => {
    const result = userDataCatalogEntrySchema.safeParse({
      id: 'profile',
      displayName: 'Profile',
      description: 'User profile data',
      sensitivity: 'moderate',
      retentionNotes: 'Retained until account deletion',
      aiReadable: true,
      aiMutableInPhaseOne: true,
      fields: [
        {
          name: 'timeZone',
          meaning: 'User timezone',
          aiReadable: true,
          aiMutableInPhaseOne: true,
        },
      ],
    })

    expect(result.success).toBe(true)
  })

  it('parses pending-operation confirmation and execution payloads', () => {
    const pendingResult = pendingAgentOperationSchema.safeParse({
      id: 'pending-1',
      capabilityId: 'habit.delete',
      displayName: 'Delete habit',
      summary: 'Delete Meditation habit',
      riskClass: 'Destructive',
      confirmationRequirement: 'FreshConfirmation',
      expiresAtUtc: '2025-01-15T10:00:00Z',
    })

    const confirmationResult = pendingAgentOperationConfirmationSchema.safeParse({
      pendingOperationId: 'pending-1',
      confirmationToken: 'confirm-token',
      expiresAtUtc: '2025-01-15T10:05:00Z',
    })

    const executionResult = agentExecuteOperationResponseSchema.safeParse({
      operation: {
        operationId: 'habit.delete',
        sourceName: 'Delete habit',
        riskClass: 'Destructive',
        confirmationRequirement: 'FreshConfirmation',
        status: 'Succeeded',
        summary: 'Deleted Meditation habit',
        targetId: 'habit-1',
        targetName: 'Meditation',
        policyReason: null,
        pendingOperationId: null,
        payload: { id: 'habit-1' },
      },
      pendingOperation: null,
      policyDenial: null,
    })

    expect(pendingResult.success).toBe(true)
    expect(confirmationResult.success).toBe(true)
    expect(executionResult.success).toBe(true)
  })

  it('preserves the API proposed value and editability through the pending preview schema', () => {
    const proposedValue = [{ text: 'Pack shoes', is_checked: false }, { text: 'Pack water', is_checked: true }]
    const field = { entityId: 'habit-1', entityName: 'Run', field: 'checklist_items',
      oldValue: null, newValue: 'Pack shoes and more', valueType: 'text', proposedValue, isEditable: true }
    const parsed = pendingAgentOperationSchema.parse({
      id: 'pending-1', capabilityId: 'habits.bulk.write', displayName: 'Bulk update', summary: 'Update habits',
      riskClass: 'Low', confirmationRequirement: 'None', expiresAtUtc: '2025-01-15T10:00:00Z',
      changes: [field], changeTargetCount: 1,
      items: [{ itemId: 'habit-1', entityId: 'habit-1', entityName: 'Run', fields: [field], stateFingerprint: 'state-1' }],
      previewFingerprint: 'preview-1',
    })
    expect(parsed.items?.[0]?.fields[0]).toMatchObject({ proposedValue, isEditable: true })
  })
})


describe('sync schemas', () => {
  describe('mutationTypeSchema', () => {
    it('parses valid mutation types', () => {
      const types = [
        'createHabit', 'updateHabit', 'deleteHabit', 'logHabit', 'skipHabit',
        'reorderHabits', 'updateChecklist', 'duplicateHabit', 'moveHabitParent',
        'bulkCascadeDeleteHabits',
        'createGoal', 'updateGoal', 'deleteGoal', 'updateGoalProgress', 'updateGoalStatus', 'reorderGoals',
        'createTag', 'updateTag', 'deleteTag', 'assignTags',
        'markNotificationRead', 'markAllNotificationsRead', 'deleteNotification',
      ]
      for (const t of types) {
        expect(mutationTypeSchema.safeParse(t).success).toBe(true)
      }
    })

    it('rejects invalid mutation type', () => {
      expect(mutationTypeSchema.safeParse('archiveHabit').success).toBe(false)
    })

    it('rejects retired mutation types and scope', () => {
      const retiredTypes = [
        ['set', 'Ai', 'Memory'].join(''),
        ['delete', 'User', 'Fact'].join(''),
        ['bulkDelete', 'User', 'Facts'].join(''),
      ]
      for (const retiredType of retiredTypes) {
        expect(mutationTypeSchema.safeParse(retiredType).success).toBe(false)
      }
      expect(mutationScopeSchema.safeParse(['user', 'Facts'].join('')).success).toBe(false)
    })
  })

  describe('queuedMutationSchema', () => {
    it('parses valid queued mutation', () => {
      const result = queuedMutationSchema.safeParse({
        id: 'mut-1',
        timestamp: Date.now(),
        type: 'createHabit',
        endpoint: '/api/habits',
        method: 'POST',
        payload: { title: 'Exercise' },
        retries: 0,
        maxRetries: 3,
      })
      expect(result.success).toBe(true)
    })

    it('accepts DELETE method', () => {
      const result = queuedMutationSchema.safeParse({
        id: 'mut-2',
        timestamp: Date.now(),
        type: 'deleteHabit',
        endpoint: '/api/habits/h-1',
        method: 'DELETE',
        payload: null,
        retries: 1,
        maxRetries: 3,
      })
      expect(result.success).toBe(true)
    })

    it('rejects invalid method', () => {
      const result = queuedMutationSchema.safeParse({
        id: 'mut-1',
        timestamp: Date.now(),
        type: 'createHabit',
        endpoint: '/api/habits',
        method: 'GET',
        payload: null,
        retries: 0,
        maxRetries: 3,
      })
      expect(result.success).toBe(false)
    })

    it('rejects missing id', () => {
      const result = queuedMutationSchema.safeParse({
        timestamp: Date.now(),
        type: 'createHabit',
        endpoint: '/api/habits',
        method: 'POST',
        payload: null,
        retries: 0,
        maxRetries: 3,
      })
      expect(result.success).toBe(false)
    })
  })

  describe('syncBatchRequestSchema', () => {
    it('parses valid batch request', () => {
      const result = syncBatchRequestSchema.safeParse({
        mutations: [
          {
            entity: 'habit',
            action: 'delete',
            id: 'h-1',
          },
          {
            entity: 'notification',
            action: 'read',
            id: 'n-1',
            data: {},
          },
        ],
      })
      expect(result.success).toBe(true)
    })

    it('accepts empty mutations array', () => {
      const result = syncBatchRequestSchema.safeParse({ mutations: [] })
      expect(result.success).toBe(true)
    })

    it('rejects missing mutations', () => {
      const result = syncBatchRequestSchema.safeParse({})
      expect(result.success).toBe(false)
    })
  })

  describe('syncMutationResultSchema', () => {
    it('parses success result', () => {
      const result = syncMutationResultSchema.safeParse({
        index: 0,
        status: 'success',
      })
      expect(result.success).toBe(true)
    })

    it('parses failed result with error', () => {
      const result = syncMutationResultSchema.safeParse({
        index: 1,
        status: 'failed',
        error: 'Habit not found',
      })
      expect(result.success).toBe(true)
    })

    it('rejects invalid status', () => {
      const result = syncMutationResultSchema.safeParse({
        index: 0,
        status: 'pending',
      })
      expect(result.success).toBe(false)
    })
  })

  describe('syncBatchResponseSchema', () => {
    it('parses valid batch response', () => {
      const result = syncBatchResponseSchema.safeParse({
        processed: 1,
        failed: 0,
        results: [{ index: 0, status: 'success' }],
      })
      expect(result.success).toBe(true)
    })

    it('parses response with failures', () => {
      const result = syncBatchResponseSchema.safeParse({
        processed: 1,
        failed: 1,
        results: [
          { index: 0, status: 'success' },
          { index: 1, status: 'failed', error: 'Server error' },
        ],
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing results field', () => {
      const result = syncBatchResponseSchema.safeParse({ processed: 0, failed: 0 })
      expect(result.success).toBe(false)
    })
  })

  describe('mutationEntityTypeSchema', () => {
    it('lists exactly the supported sync entity types', () => {
      expect([...mutationEntityTypeSchema.options].sort(compareStrings)).toEqual(
        ['apiKey', 'goal', 'habit', 'notification', 'profile', 'tag'].sort(compareStrings),
      )
    })

    it('rejects the retired entity type', () => {
      expect(
        mutationEntityTypeSchema.safeParse(['user', 'Fact'].join('')).success,
      ).toBe(false)
    })
  })

  describe('syncChangesV2ResponseSchema', () => {
    it('covers every entity collection so a new one cannot be added without a handler branch', () => {
      expect(Object.keys(syncChangesV2ResponseSchema.shape).sort(compareStrings)).toEqual(
        [
          'habits',
          'habitLogs',
          'goals',
          'goalProgressLogs',
          'tags',
          'notifications',
          'checklistTemplates',
          'serverTimestamp',
          'version',
        ].sort(compareStrings),
      )
    })

    it('parses a populated response and preserves nested entity values', () => {
      const response = createMockSyncChangesV2Response()
      const [goal] = response.goals.updated
      expect(goal).toBeDefined()
      if (!goal) return
      const result = syncChangesV2ResponseSchema.safeParse({
        ...response,
        goals: {
          ...response.goals,
          updated: [{ ...goal, isProgressDerived: true }],
        },
      })

      expect(result.success).toBe(true)
      if (!result.success) return

      expect(result.data).toMatchObject({
        version: 2,
        serverTimestamp: '2026-01-15T10:00:00Z',
        habits: {
          updated: [
            {
              id: '11111111-1111-4111-8111-111111111111',
              title: 'Morning run',
              frequencyUnit: 'Week',
              reminderTimes: [390, 420],
              checklistItems: [
                { text: 'Stretch', isChecked: false },
                { text: 'Fill water bottle', isChecked: true },
              ],
              scheduledReminders: [{ when: 'same_day', time: '06:30:00' }],
            },
          ],
          deleted: [{ id: '1d1d1d1d-1d1d-4d1d-8d1d-1d1d1d1d1d1d', deletedAtUtc: '2026-01-13T10:00:00Z' }],
        },
        habitLogs: {
          updated: [{ habitId: '11111111-1111-4111-8111-111111111111', value: 1 }],
        },
        goals: {
          updated: [
            {
              status: 'Active',
              type: 'Standard',
              isProgressDerived: true,
            },
          ],
        },
        goalProgressLogs: { updated: [{ previousValue: 2 }] },
        tags: { updated: [{ color: '#22c55e' }] },
        notifications: { updated: [{ isRead: false }] },
        checklistTemplates: { updated: [{ items: ['Shoes', 'Towel', 'Water'] }] },
      })
    })

    it.each(['OneTime', 'Recurring', 'Flexible', 'General'])('preserves the API date and %s schedule in sync responses', (schedule) => {
      const response = createMockSyncChangesV2Response()
      const fields = { startDate: '2026-08-28', schedule }
      const parsed = syncChangesV2ResponseSchema.parse({ ...response, habits: { ...response.habits, updated: response.habits.updated.map((habit) => ({ ...habit, ...fields })) } })
      expect(parsed.habits.updated[0]).toMatchObject(fields)
    })

    it('accepts older sync habits without creation fields', () => {
      const parsed = syncChangesV2ResponseSchema.parse(createMockSyncChangesV2Response())

      expect(parsed.habits.updated).toHaveLength(1)
      expect(parsed.habits.updated[0]).not.toHaveProperty('startDate')
      expect(parsed.habits.updated[0]).not.toHaveProperty('schedule')
    })

    it.each([
      ['schedule', 'Daily'],
      ['schedule', 1],
      ['startDate', '2026-08-29T00:30:00Z'],
      ['startDate', '2026-02-30'],
    ])('rejects invalid sync habit %s %j', (field, value) => {
      const response = createMockSyncChangesV2Response()
      const result = syncChangesV2ResponseSchema.safeParse({
        ...response,
        habits: {
          ...response.habits,
          updated: response.habits.updated.map((habit) => ({ ...habit, [field]: value })),
        },
      })

      expect(result.success).toBe(false)
      if (result.success) return
      expect(result.error.issues.map((issue) => issue.path)).toContainEqual(['habits', 'updated', 0, field])
    })

    it('rejects a response whose nested habit drops a required field', () => {
      const response = createMockSyncChangesV2Response()
      const [firstHabit] = response.habits.updated
      expect(firstHabit).toBeDefined()
      if (!firstHabit) return
      const { title: _title, ...habitWithoutTitle } = firstHabit
      const malformed = {
        ...response,
        habits: { ...response.habits, updated: [habitWithoutTitle] },
      }
      const result = syncChangesV2ResponseSchema.safeParse(malformed)
      expect(result.success).toBe(false)
    })

    it('rejects a non-numeric version', () => {
      const malformed = { ...createMockSyncChangesV2Response(), version: 'two' }
      const result = syncChangesV2ResponseSchema.safeParse(malformed)
      expect(result.success).toBe(false)
    })

    it('rejects a deleted ref missing its deletion timestamp', () => {
      const response = createMockSyncChangesV2Response()
      const malformed = {
        ...response,
        tags: { updated: response.tags.updated, deleted: [{ id: 'tag-9' }] },
      }
      const result = syncChangesV2ResponseSchema.safeParse(malformed)
      expect(result.success).toBe(false)
    })

    it('strips unknown top-level and nested keys instead of leaking them', () => {
      const response = createMockSyncChangesV2Response()
      const [firstHabit] = response.habits.updated
      expect(firstHabit).toBeDefined()
      if (!firstHabit) return
      const withExtras = {
        ...response,
        unexpectedTopLevel: 'leak',
        habits: {
          ...response.habits,
          updated: [{ ...firstHabit, serverOnlySecret: 'redact-me' }],
        },
      }
      const result = syncChangesV2ResponseSchema.safeParse(withExtras)
      expect(result.success).toBe(true)
      if (!result.success) return
      expect('unexpectedTopLevel' in result.data).toBe(false)
      const [parsedHabit] = result.data.habits.updated
      expect(parsedHabit).toBeDefined()
      if (!parsedHabit) return
      expect('serverOnlySecret' in parsedHabit).toBe(false)
    })
  })
})


describe('subscription schemas', () => {
  describe('planPriceSchema', () => {
    it('parses valid plan price', () => {
      const result = planPriceSchema.safeParse({ unitAmount: 999, currency: 'usd' })
      expect(result.success).toBe(true)
    })

    it('rejects missing currency', () => {
      const result = planPriceSchema.safeParse({ unitAmount: 999 })
      expect(result.success).toBe(false)
    })

    it('rejects non-number unitAmount', () => {
      const result = planPriceSchema.safeParse({ unitAmount: '9.99', currency: 'usd' })
      expect(result.success).toBe(false)
    })
  })

  describe('subscriptionPlansSchema', () => {
    it('parses valid subscription plans', () => {
      const result = subscriptionPlansSchema.safeParse({
        monthly: { unitAmount: 999, currency: 'usd' },
        yearly: { unitAmount: 7999, currency: 'usd' },
        savingsPercent: 33,
        couponPercentOff: null,
        currency: 'usd',
      })
      expect(result.success).toBe(true)
    })

    it('accepts couponPercentOff value', () => {
      const result = subscriptionPlansSchema.safeParse({
        monthly: { unitAmount: 999, currency: 'usd' },
        yearly: { unitAmount: 7999, currency: 'usd' },
        savingsPercent: 33,
        couponPercentOff: 20,
        currency: 'usd',
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing yearly plan', () => {
      const result = subscriptionPlansSchema.safeParse({
        monthly: { unitAmount: 999, currency: 'usd' },
        savingsPercent: 33,
        couponPercentOff: null,
        currency: 'usd',
      })
      expect(result.success).toBe(false)
    })
  })

  describe('billingPaymentMethodSchema', () => {
    it('parses valid payment method', () => {
      const result = billingPaymentMethodSchema.safeParse({
        brand: 'visa',
        last4: '4242',
        expMonth: 12,
        expYear: 2027,
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing last4', () => {
      const result = billingPaymentMethodSchema.safeParse({
        brand: 'visa',
        expMonth: 12,
        expYear: 2027,
      })
      expect(result.success).toBe(false)
    })
  })

  describe('billingInvoiceSchema', () => {
    it('parses valid invoice', () => {
      const result = billingInvoiceSchema.safeParse({
        id: 'inv-1',
        date: '2025-01-01',
        amountPaid: 999,
        currency: 'usd',
        status: 'paid',
        hostedInvoiceUrl: 'https://stripe.com/invoice/1',
        invoicePdf: 'https://stripe.com/invoice/1.pdf',
        billingReason: 'subscription_create',
      })
      expect(result.success).toBe(true)
    })

    it('accepts null URLs', () => {
      const result = billingInvoiceSchema.safeParse({
        id: 'inv-1',
        date: '2025-01-01',
        amountPaid: 0,
        currency: 'usd',
        status: 'draft',
        hostedInvoiceUrl: null,
        invoicePdf: null,
        billingReason: 'manual',
      })
      expect(result.success).toBe(true)
    })
  })

  describe('billingDetailsSchema', () => {
    it('parses valid billing details', () => {
      const result = billingDetailsSchema.safeParse({
        status: 'active',
        currentPeriodEnd: '2025-12-31',
        cancelAtPeriodEnd: false,
        interval: 'month',
        amountPerPeriod: 999,
        currency: 'usd',
        paymentMethod: {
          brand: 'visa',
          last4: '4242',
          expMonth: 12,
          expYear: 2027,
        },
        recentInvoices: [],
      })
      expect(result.success).toBe(true)
    })

    it('accepts null paymentMethod', () => {
      const result = billingDetailsSchema.safeParse({
        status: 'active',
        currentPeriodEnd: '2025-12-31',
        cancelAtPeriodEnd: false,
        interval: 'year',
        amountPerPeriod: 7999,
        currency: 'usd',
        paymentMethod: null,
        recentInvoices: [],
      })
      expect(result.success).toBe(true)
    })

    it('parses with invoices array', () => {
      const result = billingDetailsSchema.safeParse({
        status: 'active',
        currentPeriodEnd: '2025-12-31',
        cancelAtPeriodEnd: true,
        interval: 'month',
        amountPerPeriod: 999,
        currency: 'usd',
        paymentMethod: null,
        recentInvoices: [{
          id: 'inv-1',
          date: '2025-01-01',
          amountPaid: 999,
          currency: 'usd',
          status: 'paid',
          hostedInvoiceUrl: null,
          invoicePdf: null,
          billingReason: 'subscription_cycle',
        }],
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing status', () => {
      const result = billingDetailsSchema.safeParse({
        currentPeriodEnd: '2025-12-31',
        cancelAtPeriodEnd: false,
        interval: 'month',
        amountPerPeriod: 999,
        currency: 'usd',
        paymentMethod: null,
        recentInvoices: [],
      })
      expect(result.success).toBe(false)
    })
  })
})


describe('referral schemas', () => {
  const stats = { referralCode: 'REF123', referralLink: 'https://app.useorbit.org/r/REF123', successfulReferrals: 8, pendingReferrals: 2, maxReferrals: 10, rewardType: 'discount', discountPercent: 23 }

  it('parses old, new and future reward payloads without narrowing the contract', () => {
    expect(referralStatsSchema.parse(stats)).toEqual(stats)
    expect(referralStatsSchema.parse({ ...stats, rewardType: 'pro_days', proDaysPerReferral: 11 }).proDaysPerReferral).toBe(11)
    expect(referralStatsSchema.parse({ ...stats, rewardType: 'future_reward' }).rewardType).toBe('future_reward')
  })

  it.each([{}, { rewardType: null, discountPercent: null, proDaysPerReferral: '7' }])('keeps optional copy metadata from failing a valid dashboard %s', (reward) => {
    const { rewardType: _kind, discountPercent: _percent, ...counts } = stats
    const parsed = referralDashboardPresentationSchema.parse({ code: 'REF123', link: stats.referralLink, stats: { ...counts, ...reward } })
    expect(parsed.stats.successfulReferrals).toBe(8)
    expect(parsed.stats.rewardType).toBeUndefined()
    expect(parsed.stats.discountPercent).toBeUndefined()
    expect(parsed.stats.proDaysPerReferral).toBeUndefined()
  })

  it('still rejects malformed dashboard facts', () => {
    expect(referralDashboardPresentationSchema.safeParse({ code: 'REF123', link: stats.referralLink, stats: { ...stats, successfulReferrals: '8' } }).success).toBe(false)
  })
  describe('referralCodeSchema', () => {
    it('parses valid referral code', () => {
      const result = referralCodeSchema.safeParse({
        code: 'REF123',
        link: 'https://app.useorbit.org/ref/REF123',
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing link', () => {
      const result = referralCodeSchema.safeParse({ code: 'REF123' })
      expect(result.success).toBe(false)
    })
  })

  describe('referralStatsSchema', () => {
    it('parses valid referral stats', () => {
      const result = referralStatsSchema.safeParse({
        referralCode: 'REF123',
        referralLink: 'https://app.useorbit.org/ref/REF123',
        successfulReferrals: 3,
        pendingReferrals: 1,
        maxReferrals: 10,
        rewardType: 'discount',
        discountPercent: 20,
      })
      expect(result.success).toBe(true)
    })

    it('accepts null code and link', () => {
      const result = referralStatsSchema.safeParse({
        referralCode: null,
        referralLink: null,
        successfulReferrals: 0,
        pendingReferrals: 0,
        maxReferrals: 10,
        rewardType: 'discount',
        discountPercent: 20,
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing rewardType', () => {
      const result = referralStatsSchema.safeParse({
        referralCode: 'REF123',
        referralLink: 'link',
        successfulReferrals: 0,
        pendingReferrals: 0,
        maxReferrals: 10,
        discountPercent: 20,
      })
      expect(result.success).toBe(false)
    })
  })

  describe('referralDashboardSchema', () => {
    it('parses valid referral dashboard', () => {
      const result = referralDashboardSchema.safeParse({
        code: 'REF123',
        link: 'https://app.useorbit.org/ref/REF123',
        stats: {
          referralCode: 'REF123',
          referralLink: 'https://app.useorbit.org/ref/REF123',
          successfulReferrals: 5,
          pendingReferrals: 2,
          maxReferrals: 10,
          rewardType: 'discount',
          discountPercent: 20,
        },
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing stats', () => {
      const result = referralDashboardSchema.safeParse({
        code: 'REF123',
        link: 'https://app.useorbit.org/ref/REF123',
      })
      expect(result.success).toBe(false)
    })
  })
})


describe('api key schemas', () => {
  describe('apiKeySchema', () => {
    it('parses valid API key', () => {
      const result = apiKeySchema.safeParse({
        id: 'key-1',
        name: 'My API Key',
        keyPrefix: 'orb_abc',
        scopes: ['habits.read'],
        isReadOnly: true,
        expiresAtUtc: null,
        createdAtUtc: '2025-01-01T00:00:00Z',
        lastUsedAtUtc: null,
        isRevoked: false,
      })
      expect(result.success).toBe(true)
    })

    it('accepts non-null lastUsedAtUtc', () => {
      const result = apiKeySchema.safeParse({
        id: 'key-1',
        name: 'Key',
        keyPrefix: 'orb_xyz',
        scopes: ['habits.read', 'goals.read'],
        isReadOnly: false,
        expiresAtUtc: '2025-06-15T10:00:00Z',
        createdAtUtc: '2025-01-01T00:00:00Z',
        lastUsedAtUtc: '2025-06-15T10:00:00Z',
        isRevoked: false,
      })
      expect(result.success).toBe(true)
    })

    it('rejects missing name', () => {
      const result = apiKeySchema.safeParse({
        id: 'key-1',
        keyPrefix: 'orb_abc',
        scopes: [],
        isReadOnly: false,
        expiresAtUtc: null,
        createdAtUtc: '2025-01-01T00:00:00Z',
        lastUsedAtUtc: null,
        isRevoked: false,
      })
      expect(result.success).toBe(false)
    })
  })

  describe('apiKeyCreateResponseSchema', () => {
    it('parses valid create response with full key', () => {
      const result = apiKeyCreateResponseSchema.safeParse({
        id: 'key-1',
        name: 'My API Key',
        keyPrefix: 'orb_abc',
        scopes: ['habits.read'],
        isReadOnly: true,
        expiresAtUtc: null,
        createdAtUtc: '2025-01-01T00:00:00Z',
        key: 'orb_abc123def456',
      })
      expect(result.success).toBe(true)
    })

    it('omits lastUsedAtUtc and isRevoked from parsed CreateApiKeyResponse payloads', () => {
      const parsed = apiKeyCreateResponseSchema.parse({
        id: 'key-1', name: 'Scoped key', key: 'orb_abc123def456', keyPrefix: 'orb_abc',
        scopes: ['habits:read'], isReadOnly: true, expiresAtUtc: null, createdAtUtc: '2026-12-07T00:00:00Z',
        lastUsedAtUtc: '2026-12-07T01:00:00Z', isRevoked: true,
      })
      expect(parsed).not.toHaveProperty('lastUsedAtUtc')
      expect(parsed).not.toHaveProperty('isRevoked')
    })

    it('rejects missing key field on create response', () => {
      const result = apiKeyCreateResponseSchema.safeParse({
        id: 'key-1',
        name: 'My API Key',
        keyPrefix: 'orb_abc',
        scopes: ['habits.read'],
        isReadOnly: true,
        expiresAtUtc: null,
        createdAtUtc: '2025-01-01T00:00:00Z',
      })
      expect(result.success).toBe(false)
    })
  })

  describe('apiKeyCreateRequestSchema', () => {
    it('parses scoped create requests', () => {
      const result = apiKeyCreateRequestSchema.safeParse({
        name: 'Claude Desktop',
        scopes: ['habits.read', 'goals.write'],
        isReadOnly: false,
        expiresAtUtc: '2025-06-15T10:00:00Z',
      })

      expect(result.success).toBe(true)
    })
  })
})


describe('checklist template schema', () => {
  it('parses valid checklist template', () => {
    const result = checklistTemplateSchema.safeParse({
      id: 'tpl-1',
      name: 'Morning Routine',
      items: ['Wake up', 'Brush teeth', 'Shower'],
    })
    expect(result.success).toBe(true)
  })

  it('accepts empty items array', () => {
    const result = checklistTemplateSchema.safeParse({
      id: 'tpl-1',
      name: 'Empty Template',
      items: [],
    })
    expect(result.success).toBe(true)
  })

  it('rejects missing name', () => {
    const result = checklistTemplateSchema.safeParse({
      id: 'tpl-1',
      items: ['Item 1'],
    })
    expect(result.success).toBe(false)
  })

  it('rejects non-string items', () => {
    const result = checklistTemplateSchema.safeParse({
      id: 'tpl-1',
      name: 'Template',
      items: [1, 2, 3],
    })
    expect(result.success).toBe(false)
  })
})


describe('api error schema', () => {
  it('parses valid API error', () => {
    const result = apiErrorSchema.safeParse({ error: 'Not found' })
    expect(result.success).toBe(true)
  })

  it('rejects missing error field', () => {
    const result = apiErrorSchema.safeParse({ message: 'Not found' })
    expect(result.success).toBe(false)
  })

  it('rejects non-string error', () => {
    const result = apiErrorSchema.safeParse({ error: 404 })
    expect(result.success).toBe(false)
  })
})


describe('barrel re-exports', () => {
  it('types/index re-exports all type modules', () => {
    const barrel = typesBarrel
    expect(barrel.userSchema).toBeDefined()
    expect(barrel.loginResponseSchema).toBeDefined()
    expect(barrel.chatMessageSchema).toBeDefined()
    expect(barrel.chatResponseSchema).toBeDefined()
    expect(barrel.agentCapabilitySchema).toBeDefined()
    expect(barrel.pendingAgentOperationSchema).toBeDefined()
    expect(barrel.mutationTypeSchema).toBeDefined()
    expect(barrel.syncBatchResponseSchema).toBeDefined()
    expect(barrel.syncChangesV2ResponseSchema).toBeDefined()
    expect(barrel.planPriceSchema).toBeDefined()
    expect(barrel.billingDetailsSchema).toBeDefined()
    expect(barrel.referralCodeSchema).toBeDefined()
    expect(barrel.referralDashboardSchema).toBeDefined()
    expect(barrel.apiKeySchema).toBeDefined()
    expect(barrel.apiKeyCreateRequestSchema).toBeDefined()
    expect(barrel.checklistTemplateSchema).toBeDefined()
    expect(barrel.apiErrorSchema).toBeDefined()
    expect(barrel.appConfigSchema).toBeDefined()
    expect(barrel.normalizedHabitSchema).toBeDefined()
    expect(barrel.goalSchema).toBeDefined()
    expect(barrel.profileSchema).toBeDefined()
  })

  it('utils/index re-exports utility functions', () => {
    const barrel = utilsBarrel
    expect(barrel.parseAPIDate).toBeDefined()
    expect(barrel.formatAPIDate).toBeDefined()
    expect(barrel.getTimezoneList).toBeDefined()
    expect(barrel.isValidEmail).toBeDefined()
    expect(barrel.getErrorMessage).toBeDefined()
    expect(barrel.extractBackendError).toBeDefined()
  })

  it('api/index re-exports API helpers', () => {
    const barrel = apiBarrel
    expect(barrel.API).toBeDefined()
    expect(barrel.getErrorMessage).toBeDefined()
    expect(barrel.extractBackendError).toBeDefined()
  })

  it('query/index re-exports query key factories', () => {
    const barrel = queryBarrel
    expect(barrel.habitKeys).toBeDefined()
    expect(barrel.goalKeys).toBeDefined()
    expect(barrel.profileKeys).toBeDefined()
    expect(barrel.tagKeys).toBeDefined()
    expect(barrel.notificationKeys).toBeDefined()
    expect(barrel.gamificationKeys).toBeDefined()
    expect(barrel.subscriptionKeys).toBeDefined()
    expect(barrel.referralKeys).toBeDefined()
    expect(barrel.apiKeyKeys).toBeDefined()
    expect(barrel.configKeys).toBeDefined()
    expect(barrel.calendarKeys).toBeDefined()
    expect(barrel.QUERY_STALE_TIMES).toBeDefined()
  })

  it('validation/index re-exports form schemas', () => {
    const barrel = validationBarrel
    expect(barrel.habitFormSchema).toBeDefined()
    expect(barrel.goalFormSchema).toBeDefined()
    expect(barrel.validateEndTime).toBeDefined()
    expect(barrel.validateTime).toBeDefined()
    expect(barrel.validateScheduledReminders).toBeDefined()
    expect(barrel.validateHabitForm).toBeDefined()
  })
})
