import AsyncStorage from '@react-native-async-storage/async-storage'
import {
  clearGoalCreationDraft,
  clearHabitCreationDraft,
  getAccountDay,
  goalCreationDraftStorageKey,
  habitCreationDraftStorageKey,
  isCreationDraftKey,
  isOtherAccountCreationDraftKey,
  readGoalCreationDraft,
  readHabitCreationDraft,
  writeGoalCreationDraft,
  writeHabitCreationDraft,
  type CreationDraftStorage,
  type GoalCreationDraft,
  type HabitCreationDraft,
} from '@orbit/shared/utils'
import { captureError } from '@/lib/sentry'

const memoryCache = new Map<string, string | null>()

const mobileMemoryStorage: CreationDraftStorage = {
  getItem(key) {
    return memoryCache.get(key) ?? null
  },
  setItem(key, value) {
    memoryCache.set(key, value)
    AsyncStorage.setItem(key, value).catch(captureError)
  },
  removeItem(key) {
    memoryCache.set(key, null)
    AsyncStorage.removeItem(key).catch(captureError)
  },
}

async function ensureKeyLoaded(key: string): Promise<void> {
  if (memoryCache.has(key)) return
  try {
    const stored = await AsyncStorage.getItem(key)
    if (!memoryCache.has(key)) memoryCache.set(key, stored)
  } catch (error) {
    captureError(error)
  }
}

/** The storage of the edit drafts: the same memory copy of AsyncStorage, which reads a key from disk before the first read. */
export const mobileEditDraftStorage = { ...mobileMemoryStorage, load: ensureKeyLoaded }

export async function preloadCreationDrafts(accountId: string | null): Promise<void> {
  if (!accountId) return
  await Promise.all([
    ensureKeyLoaded(habitCreationDraftStorageKey(accountId)),
    ensureKeyLoaded(goalCreationDraftStorageKey(accountId)),
  ])
}

export function hasPreloadedHabitCreationDraft(accountId: string | null): boolean {
  return accountId !== null && memoryCache.has(habitCreationDraftStorageKey(accountId))
}

export function readStoredHabitCreationDraftSync(accountId: string | null, today: string): HabitCreationDraft | null {
  if (!accountId || !memoryCache.has(habitCreationDraftStorageKey(accountId))) return null
  return readHabitCreationDraft(mobileMemoryStorage, accountId, { today })
}

export async function loadStoredHabitCreationDraft(accountId: string | null, today: string): Promise<HabitCreationDraft | null> {
  if (!accountId) return null
  await ensureKeyLoaded(habitCreationDraftStorageKey(accountId))
  return readHabitCreationDraft(mobileMemoryStorage, accountId, { today })
}

export function writeStoredHabitCreationDraft(accountId: string | null, draft: HabitCreationDraft, baselineDueDate = ''): void {
  writeHabitCreationDraft(mobileMemoryStorage, accountId, draft, { baselineDueDate })
}

export function forgetStoredHabitCreationDraft(accountId: string | null): void {
  clearHabitCreationDraft(mobileMemoryStorage, accountId)
}

export function readStoredGoalCreationDraftSync(accountId: string | null, timeZone: string | null | undefined): GoalCreationDraft | null {
  if (!accountId || !memoryCache.has(goalCreationDraftStorageKey(accountId))) return null
  return readGoalCreationDraft(mobileMemoryStorage, accountId, { today: getAccountDay(new Date(), timeZone) })
}

export async function loadStoredGoalCreationDraft(accountId: string | null, timeZone: string | null | undefined): Promise<GoalCreationDraft | null> {
  if (!accountId) return null
  await ensureKeyLoaded(goalCreationDraftStorageKey(accountId))
  return readGoalCreationDraft(mobileMemoryStorage, accountId, { today: getAccountDay(new Date(), timeZone) })
}

export function writeStoredGoalCreationDraft(accountId: string | null, draft: GoalCreationDraft): void {
  writeGoalCreationDraft(mobileMemoryStorage, accountId, draft)
}

export function forgetStoredGoalCreationDraft(accountId: string | null): void {
  clearGoalCreationDraft(mobileMemoryStorage, accountId)
}

export async function forgetCreationDraftsOnSignOut(accountId?: string | null): Promise<void> {
  if (accountId) {
    mobileMemoryStorage.removeItem(habitCreationDraftStorageKey(accountId))
    mobileMemoryStorage.removeItem(goalCreationDraftStorageKey(accountId))
  }
  for (const key of [...memoryCache.keys()]) {
    if (isCreationDraftKey(key)) memoryCache.delete(key)
  }
  try {
    const keys = await AsyncStorage.getAllKeys()
    const draftKeys = keys.filter(isCreationDraftKey)
    await Promise.all(draftKeys.map((key) => AsyncStorage.removeItem(key)))
  } catch (error) {
    captureError(error)
  }
}

export async function forgetOtherAccountCreationDrafts(activeAccountId: string): Promise<void> {
  for (const key of [...memoryCache.keys()]) {
    if (isOtherAccountCreationDraftKey(key, activeAccountId)) memoryCache.delete(key)
  }
  try {
    const keys = await AsyncStorage.getAllKeys()
    const foreignKeys = keys.filter((key) => isOtherAccountCreationDraftKey(key, activeAccountId))
    await Promise.all(foreignKeys.map((key) => AsyncStorage.removeItem(key)))
  } catch (error) {
    captureError(error)
  }
}
