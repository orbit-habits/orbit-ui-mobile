import { MAX_BULK_OPERATION_SIZE } from '../api/constants'
import type { SuggestedSubHabit } from '../types/chat'
import type { BulkCreateRequest, BulkCreateResponse } from '../types/habit'
import { buildBreakdownCreateRequest, filterValidBreakdownHabits, isBreakdownNoWriteRejection } from '../utils/breakdown-suggestion'
import { createClientId } from '../utils/client-id'
import { isPayGateError } from '../utils/error-utils'
import { createUseBreakdownCard, type BreakdownCardAdapters } from './breakdown-card-core'
import { createBreakdownDraft, cycleBreakdownCadence, editBreakdownTitle, failBreakdownResults, getFailedBreakdownIds, mergeBreakdownResults, selectBreakdownHabits, type BreakdownDraftHabit, type BreakdownItemResult } from './breakdown-suggestion-core'
import type { StateSetter } from './state-adapter'

export interface BreakdownSuggestionState {
  capacityDenied: boolean
  addHabit: () => void
  atCapacity: boolean
  createError: boolean
  removalId: string | null
  setRemovalId: StateSetter<string | null>
  removeHabit: () => void
  hasSubmitted: boolean
  createAsParent: boolean
  completed: boolean
  groupingDenied: boolean
  groupingLocked: boolean
  isSubmitting: boolean
  confirmOpen: boolean
  editingId: string | null
  failedIds: string[]
  habits: BreakdownDraftHabit[]
  partiallyFailed: boolean
  rejected: boolean
  results: Record<string, BreakdownItemResult>
  cycleCadence: (id: string) => void
  editTitle: (id: string, title: string) => void
  reject: () => void
  setCreateAsParent: (checked: boolean) => void
  setConfirmOpen: StateSetter<boolean>
  setEditingId: StateSetter<string | null>
  submit: (onlyIds?: readonly string[]) => Promise<void>
}

/** The review of the steps that Orbit suggests for one habit: the rows, the create request and its result for each row. */
export function createUseBreakdownSuggestionState({ useCallback, useState, useChatStore }: BreakdownCardAdapters) {
  const useBreakdownCard = createUseBreakdownCard({ useCallback, useState, useChatStore })
  return function useBreakdownSuggestionState({
    cardKey,
    subHabits,
    parentName,
    onBulkCreate,
    onConfirmed,
  }: Readonly<{
    cardKey?: string
    subHabits: readonly SuggestedSubHabit[]
    parentName: string
    onBulkCreate: (request: BulkCreateRequest) => Promise<BulkCreateResponse>
    onConfirmed: () => void
  }>): BreakdownSuggestionState {
    const [{ habits, results, rejected, createAsParent, isSubmitting }, changeCard] = useBreakdownCard(subHabits, cardKey)
    const [removalId, setRemovalId] = useState<string | null>(null)
    const [capacityDenied, setCapacityDenied] = useState(false)
    const [createError, setCreateError] = useState(false)
    const [groupingDenied, setGroupingDenied] = useState(false)
    const [editingId, setEditingId] = useState<string | null>(null)
    const [confirmOpen, setConfirmOpen] = useState(false)
    const failedIds = getFailedBreakdownIds(habits, results)
    const groupingLocked = isSubmitting || Object.keys(results).length > 0
    const validHabits = filterValidBreakdownHabits(habits)
    const completed = validHabits.length > 0 && validHabits.every((habit) => results[habit.id] === 'done')

    const hasSubmitted = Object.keys(results).length > 0

    const addHabit = () => {
      if (habits.length >= MAX_BULK_OPERATION_SIZE || groupingLocked) return
      const habit = createBreakdownDraft(createClientId('breakdown'))
      changeCard((card) => card.habits.length >= MAX_BULK_OPERATION_SIZE ? {} : { habits: [...card.habits, habit] })
      setEditingId(habit.id)
    }

    const removeHabit = () => {
      if (groupingLocked || removalId == null) return
      changeCard((card) => ({ habits: card.habits.filter((habit) => habit.id !== removalId) }))
      if (editingId === removalId) setEditingId(null)
      setRemovalId(null)
    }

    const editTitle = useCallback((id: string, title: string) => {
      changeCard((card) => ({ habits: editBreakdownTitle(card.habits, id, title) }))
    }, [changeCard])

    const cycleCadence = useCallback((id: string) => {
      changeCard((card) => ({ habits: cycleBreakdownCadence(card.habits, id) }))
    }, [changeCard])

    const submit = useCallback(async (onlyIds?: readonly string[]) => {
      if (isSubmitting || rejected) return
      const selected = selectBreakdownHabits(habits, onlyIds)
      const valid = filterValidBreakdownHabits(selected)
      if (valid.length === 0 || valid.length > MAX_BULK_OPERATION_SIZE || valid.every((habit) => results[habit.id] === 'done')) return
      setCreateError(false)
      setCapacityDenied(false)
      setEditingId(null)
      setGroupingDenied(false)
      changeCard((card) => ({ habits: filterValidBreakdownHabits(card.habits), isSubmitting: true }))
      try {
        const response = await onBulkCreate(buildBreakdownCreateRequest(valid, parentName, createAsParent))
        const nextResults = mergeBreakdownResults(results, valid, response, createAsParent)
        if (!createAsParent && !hasSubmitted && !Object.values(nextResults).includes('done')) {
          changeCard(() => ({ results: {} }))
          setCreateError(true)
          return
        }
        changeCard(() => ({ results: nextResults }))
        if (valid.every((habit) => nextResults[habit.id] === 'done')) onConfirmed()
      } catch (error) {
        setCreateError(true)
        if (isBreakdownNoWriteRejection(error) && Object.keys(results).length === 0) {
          const groupingRejection = createAsParent && isPayGateError(error)
          const capacityRejection = !isPayGateError(error)
          setGroupingDenied(groupingRejection)
          setCapacityDenied(capacityRejection)
          setCreateError(!groupingRejection && !capacityRejection)
        } else {
          changeCard((card) => ({ results: failBreakdownResults(card.results, valid) }))
        }
      } finally {
        changeCard(() => ({ isSubmitting: false }))
      }
    }, [changeCard, createAsParent, habits, hasSubmitted, isSubmitting, onBulkCreate, onConfirmed, parentName, rejected, results])

    return {
      removalId,
      setRemovalId,
      capacityDenied,
      addHabit,
      atCapacity: habits.length >= MAX_BULK_OPERATION_SIZE,
      createError,
      removeHabit,
      hasSubmitted,
      createAsParent,
      completed,
      groupingDenied,
      groupingLocked,
      isSubmitting,
      confirmOpen,
      editingId,
      failedIds,
      habits,
      partiallyFailed: failedIds.length > 0,
      rejected,
      results,
      cycleCadence,
      editTitle,
      reject: () => changeCard(() => ({ rejected: true })),
      setCreateAsParent: (checked) => { if (!groupingLocked) changeCard(() => ({ createAsParent: checked })) },
      setConfirmOpen,
      setEditingId,
      submit,
    }
  }
}
