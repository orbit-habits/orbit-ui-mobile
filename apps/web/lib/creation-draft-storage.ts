import {
  clearGoalCreationDraft,
  clearHabitCreationDraft,
  getAccountDay,
  readGoalCreationDraft,
  readHabitCreationDraft,
  writeGoalCreationDraft,
  writeHabitCreationDraft,
  type GoalCreationDraft,
  type HabitCreationDraft,
} from '@orbit/shared/utils'
import { webCreationDraftStorage } from './creation-draft-cleanup'

export function readStoredHabitCreationDraft(accountId: string | null, today: string): HabitCreationDraft | null {
  return readHabitCreationDraft(webCreationDraftStorage, accountId, { today })
}

export function writeStoredHabitCreationDraft(accountId: string | null, draft: HabitCreationDraft, baselineDueDate = ''): void {
  writeHabitCreationDraft(webCreationDraftStorage, accountId, draft, { baselineDueDate })
}

export function forgetStoredHabitCreationDraft(accountId: string | null): void {
  clearHabitCreationDraft(webCreationDraftStorage, accountId)
}

export function readStoredGoalCreationDraft(accountId: string | null, timeZone: string | null | undefined): GoalCreationDraft | null {
  return readGoalCreationDraft(webCreationDraftStorage, accountId, { today: getAccountDay(new Date(), timeZone) })
}

export function writeStoredGoalCreationDraft(accountId: string | null, draft: GoalCreationDraft): void {
  writeGoalCreationDraft(webCreationDraftStorage, accountId, draft)
}

export function forgetStoredGoalCreationDraft(accountId: string | null): void {
  clearGoalCreationDraft(webCreationDraftStorage, accountId)
}
