import type { GoalType } from '../types/goal'
import type { HabitFormData } from '../validation/habit-form'
import { goalCreationDraftStorageKey, habitCreationDraftStorageKey, type CreationDraftStorage } from './creation-draft-keys'
import { isGoalDeadlinePast } from './goal-form'
import type { HabitFlowAnswers } from './habit-flow'
import { normalizeHabitFormData, type HabitPhraseFormOwnership } from './habit-form-helpers'
import { isRecord } from './is-record'

export const CREATION_DRAFT_TTL_MS = 24 * 60 * 60 * 1000

const DRAFT_STORAGE_VERSION = 1
const DEFAULT_REMINDER_SNAPSHOT = '[0,15]'

export interface HabitCreationDraft {
  formValues: HabitFormData
  subHabits: string[]
  selectedTagIds: string[]
  newTagName: string
  selectedGoalIds: string[]
  reminderTimes: number[]
  pendingChecklistItem: string
  answers: HabitFlowAnswers
  reminderWasManuallyToggled?: boolean
  deliberateType?: 'task' | 'habit' | null
  phraseOwnership?: HabitPhraseFormOwnership
}

export interface GoalCreationDraft {
  goalType: GoalType
  description: string
  targetValue: string
  unit: string
  standardUnit?: string
  deadline: string
  habitIds: string[]
}

/** What the create screen holds while a person types, in the shape both apps read it. */
export interface HabitCreationDraftSource {
  values: Partial<HabitFormData>
  subHabits: readonly { value: string }[]
  tags: { selectedTagIds: string[]; newTagName: string }
  selectedGoalIds: string[]
  reminderTimes: number[]
  pendingChecklistItem: string
  flow: { answers: HabitFlowAnswers; deliberateType?: 'task' | 'habit' | null }
  reminderWasManuallyToggled?: boolean
  phraseOwnership?: HabitPhraseFormOwnership
}

export function buildHabitCreationDraft(source: HabitCreationDraftSource): HabitCreationDraft {
  return {
    formValues: normalizeHabitFormData(source.values),
    subHabits: source.subHabits.map((entry) => entry.value),
    selectedTagIds: source.tags.selectedTagIds,
    newTagName: source.tags.newTagName,
    selectedGoalIds: source.selectedGoalIds,
    reminderTimes: source.reminderTimes,
    pendingChecklistItem: source.pendingChecklistItem,
    answers: source.flow.answers,
    reminderWasManuallyToggled: source.reminderWasManuallyToggled,
    deliberateType: source.flow.deliberateType ?? null,
    phraseOwnership: source.phraseOwnership,
  }
}

interface StoredDraftEnvelope<Draft> {
  version: number
  updatedAt: number
  draft: Draft
}

export type ParsedCreationDraft<Draft> =
  | { status: 'valid'; draft: Draft }
  | { status: 'empty' }
  | { status: 'expired' }
  | { status: 'invalid' }

function hasHabitFormContent(values: HabitFormData, answeredWhen: boolean, baselineDueDate: string): boolean {
  const hasDueDate = Boolean(values.dueDate) && (values.dueDate !== baselineDueDate || answeredWhen)
  const hasText = values.title.trim().length > 0 || values.description.trim().length > 0 || values.emoji.trim().length > 0
  const hasSchedule = values.isGeneral || values.isFlexible || Boolean(values.frequencyUnit) || values.days.length > 0 || values.monthDays.length > 0
  const hasTiming = hasDueDate || Boolean(values.dueTime) || Boolean(values.dueEndTime) || Boolean(values.endDate)
  const hasRemindersOrFlags = values.isBadHabit || values.slipAlertEnabled || values.reminderEnabled || Boolean(values.repeatReminder) || values.scheduledReminders.length > 0
  return hasText || hasSchedule || hasTiming || hasRemindersOrFlags || values.checklistItems.length > 0
}

export function hasHabitCreationDraftContent(draft: HabitCreationDraft, baselineDueDate = ''): boolean {
  if (hasHabitFormContent(draft.formValues, draft.answers.when, baselineDueDate)) return true
  return (
    draft.pendingChecklistItem.length > 0 ||
    draft.newTagName.length > 0 ||
    draft.selectedTagIds.length > 0 ||
    draft.selectedGoalIds.length > 0 ||
    draft.subHabits.length > 0 ||
    JSON.stringify(draft.reminderTimes) !== DEFAULT_REMINDER_SNAPSHOT
  )
}

export function hasGoalCreationDraftContent(draft: GoalCreationDraft): boolean {
  return (
    draft.goalType !== 'Standard' ||
    draft.description.trim().length > 0 ||
    draft.targetValue.trim().length > 0 ||
    draft.unit.trim().length > 0 ||
    draft.deadline.length > 0 ||
    draft.habitIds.length > 0
  )
}

export function serializeCreationDraft<Draft>(draft: Draft, now = Date.now()): string {
  const envelope: StoredDraftEnvelope<Draft> = {
    version: DRAFT_STORAGE_VERSION,
    updatedAt: now,
    draft,
  }
  return JSON.stringify(envelope)
}

/** Reads the stored envelope that every device draft shares: its version, its age and its record. */
export function readDraftEnvelope(raw: string | null, now: number): { status: 'ok'; draft: Record<string, unknown> } | { status: 'empty' | 'expired' | 'invalid' } {
  if (raw === null) return { status: 'empty' }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'invalid' }
  }
  if (!isRecord(parsed) || parsed.version !== DRAFT_STORAGE_VERSION || typeof parsed.updatedAt !== 'number' || !Number.isFinite(parsed.updatedAt) || !isRecord(parsed.draft)) {
    return { status: 'invalid' }
  }
  if (now - parsed.updatedAt >= CREATION_DRAFT_TTL_MS) {
    return { status: 'expired' }
  }
  return { status: 'ok', draft: parsed.draft }
}

function readStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

function readNumberArray(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value)) return fallback
  const numbers = value.filter((item): item is number => typeof item === 'number' && Number.isFinite(item))
  return numbers.length === value.length ? numbers : fallback
}

function readHabitDraftAnswers(rawAnswers: unknown, values: HabitFormData): HabitFlowAnswers {
  if (isRecord(rawAnswers)) {
    return { when: rawAnswers.when === true, time: rawAnswers.time === true }
  }
  return {
    when: values.isGeneral || Boolean(values.dueDate) || Boolean(values.frequencyUnit) || values.isFlexible || values.days.length > 0,
    time: Boolean(values.dueTime),
  }
}

function sanitizeHabitDraftDates(
  values: HabitFormData,
  answers: HabitFlowAnswers,
  today: string,
): { formValues: HabitFormData; answers: HabitFlowAnswers } {
  let nextValues = values
  let nextAnswers = answers
  if (nextValues.dueDate && nextValues.dueDate < today) {
    nextValues = { ...nextValues, dueDate: '', datePhrase: '', dateIssue: '' }
    if (!nextValues.isGeneral && !nextValues.isFlexible && !nextValues.frequencyUnit) {
      nextAnswers = { ...nextAnswers, when: false }
    }
  }
  if (nextValues.endDate && nextValues.endDate < today) {
    nextValues = { ...nextValues, endDate: '' }
  }
  return { formValues: nextValues, answers: nextAnswers }
}

function readChosenFields(raw: unknown): HabitPhraseFormOwnership['chose'] {
  if (!isRecord(raw)) return undefined
  const chose: NonNullable<HabitPhraseFormOwnership['chose']> = {}
  if (raw.cadence === true) chose.cadence = true
  if (raw.dueTime === true) chose.dueTime = true
  if (raw.emoji === true) chose.emoji = true
  return Object.keys(chose).length > 0 ? chose : undefined
}

function readPhraseOwnership(raw: unknown): HabitPhraseFormOwnership | undefined {
  if (!isRecord(raw)) return undefined
  const hasSpan = isRecord(raw.date) && typeof raw.date.start === 'number' && typeof raw.date.end === 'number'
  const chose = readChosenFields(raw.chose)
  return {
    cadence: raw.cadence === true,
    dueTime: raw.dueTime === true,
    ...(hasSpan && isRecord(raw.date) ? { date: { start: Number(raw.date.start), end: Number(raw.date.end) } } : {}),
    ...(chose ? { chose } : {}),
  }
}

export function parseHabitCreationDraft(
  raw: string | null,
  options: { today: string; now?: number },
): ParsedCreationDraft<HabitCreationDraft> {
  const envelope = readDraftEnvelope(raw, options.now ?? Date.now())
  if (envelope.status !== 'ok') return { status: envelope.status }

  const record = envelope.draft
  if (!isRecord(record.formValues)) return { status: 'invalid' }

  const initialValues = normalizeHabitFormData(record.formValues)
  const initialAnswers = readHabitDraftAnswers(record.answers, initialValues)
  const { formValues, answers } = sanitizeHabitDraftDates(initialValues, initialAnswers, options.today)
  const deliberateType = record.deliberateType === 'task' || record.deliberateType === 'habit' ? record.deliberateType : null
  const phraseOwnership = readPhraseOwnership(record.phraseOwnership)

  const draft: HabitCreationDraft = {
    formValues,
    subHabits: readStringArray(record.subHabits),
    selectedTagIds: readStringArray(record.selectedTagIds),
    newTagName: typeof record.newTagName === 'string' ? record.newTagName : '',
    selectedGoalIds: readStringArray(record.selectedGoalIds),
    reminderTimes: readNumberArray(record.reminderTimes, [0, 15]),
    pendingChecklistItem: typeof record.pendingChecklistItem === 'string' ? record.pendingChecklistItem : '',
    answers,
    reminderWasManuallyToggled: record.reminderWasManuallyToggled === true,
    deliberateType,
    ...(phraseOwnership ? { phraseOwnership } : {}),
  }

  return hasHabitCreationDraftContent(draft) ? { status: 'valid', draft } : { status: 'expired' }
}

export function parseGoalCreationDraft(
  raw: string | null,
  options: { today: string; now?: number },
): ParsedCreationDraft<GoalCreationDraft> {
  const envelope = readDraftEnvelope(raw, options.now ?? Date.now())
  if (envelope.status !== 'ok') return { status: envelope.status }

  const record = envelope.draft
  const goalType: GoalType = record.goalType === 'Streak' ? 'Streak' : 'Standard'
  const rawDeadline = typeof record.deadline === 'string' ? record.deadline : ''
  const deadline = rawDeadline && isGoalDeadlinePast(rawDeadline, options.today) ? '' : rawDeadline

  const draft: GoalCreationDraft = {
    goalType,
    description: typeof record.description === 'string' ? record.description : '',
    targetValue: typeof record.targetValue === 'string' ? record.targetValue : '',
    unit: typeof record.unit === 'string' ? record.unit : '',
    ...(typeof record.standardUnit === 'string' ? { standardUnit: record.standardUnit } : {}),
    deadline,
    habitIds: readStringArray(record.habitIds),
  }

  return hasGoalCreationDraftContent(draft) ? { status: 'valid', draft } : { status: 'expired' }
}

export function writeHabitCreationDraft(
  storage: CreationDraftStorage,
  accountId: string | null,
  draft: HabitCreationDraft,
  options: { now?: number; baselineDueDate?: string } = {},
): void {
  if (!accountId) return
  const key = habitCreationDraftStorageKey(accountId)
  if (!hasHabitCreationDraftContent(draft, options.baselineDueDate ?? '')) {
    storage.removeItem(key)
    return
  }
  storage.setItem(key, serializeCreationDraft(draft, options.now))
}

export function readHabitCreationDraft(
  storage: CreationDraftStorage,
  accountId: string | null,
  options: { today: string; now?: number },
): HabitCreationDraft | null {
  if (!accountId) return null
  const key = habitCreationDraftStorageKey(accountId)
  const parsed = parseHabitCreationDraft(storage.getItem(key), options)
  if (parsed.status === 'expired' || parsed.status === 'invalid') {
    storage.removeItem(key)
    return null
  }
  return parsed.status === 'valid' ? parsed.draft : null
}

export function clearHabitCreationDraft(storage: CreationDraftStorage, accountId: string | null): void {
  if (!accountId) return
  storage.removeItem(habitCreationDraftStorageKey(accountId))
}

export function writeGoalCreationDraft(
  storage: CreationDraftStorage,
  accountId: string | null,
  draft: GoalCreationDraft,
  options: { now?: number } = {},
): void {
  if (!accountId) return
  const key = goalCreationDraftStorageKey(accountId)
  if (!hasGoalCreationDraftContent(draft)) {
    storage.removeItem(key)
    return
  }
  storage.setItem(key, serializeCreationDraft(draft, options.now))
}

export function readGoalCreationDraft(
  storage: CreationDraftStorage,
  accountId: string | null,
  options: { today: string; now?: number },
): GoalCreationDraft | null {
  if (!accountId) return null
  const key = goalCreationDraftStorageKey(accountId)
  const parsed = parseGoalCreationDraft(storage.getItem(key), options)
  if (parsed.status === 'expired' || parsed.status === 'invalid') {
    storage.removeItem(key)
    return null
  }
  return parsed.status === 'valid' ? parsed.draft : null
}

export function clearGoalCreationDraft(storage: CreationDraftStorage, accountId: string | null): void {
  if (!accountId) return
  storage.removeItem(goalCreationDraftStorageKey(accountId))
}
