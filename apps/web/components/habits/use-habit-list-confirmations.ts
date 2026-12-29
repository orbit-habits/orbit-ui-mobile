'use client'

import { useCallback } from 'react'
import { captureException } from '@sentry/nextjs'
import { getHabitDeleteConfirmation } from '@orbit/shared/hooks'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import { useTranslations } from 'next-intl'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { useAppToast } from '@/hooks/use-app-toast'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import type { useHabitListQueries,useHabitListModalState,useHabitListCollapse } from './use-habit-list-state'



type ConfirmationQueries = Pick<ReturnType<typeof useHabitListQueries>, 'habitsById' | 'childrenByParent' | 'deleteHabitMut' | 'duplicateHabitMut'>

export function useHabitListConfirmations(queries: { queries: ConfirmationQueries }['queries']) {
  const { habitsById, childrenByParent, deleteHabitMut, duplicateHabitMut } = queries
  const t = useTranslations()
  const { showError } = useAppToast()
  const [showDeleteConfirm, setShowDeleteConfirm] = useAccountScopedState(false)
  const [deletePending, setDeletePending] = useAccountScopedState(false)
  const [habitToDelete, setHabitToDelete] = useAccountScopedState<{ id: string; name: string; descendantCount: number } | null>(null)
  const [habitToDuplicate, setHabitToDuplicate] = useAccountScopedState<NormalizedHabit | null>(null)
  const promptDelete = useCallback((habitId: string) => {
    setHabitToDelete({ id: habitId, ...getHabitDeleteConfirmation(habitId, habitsById, childrenByParent) })
    setShowDeleteConfirm(true)
  }, [habitsById, childrenByParent, setHabitToDelete, setShowDeleteConfirm])
  const confirmDelete = useCallback(async () => {
    if (!habitToDelete) return
    setDeletePending(true)
    setShowDeleteConfirm(false)
    try {
      await deleteHabitMut.mutateAsync(habitToDelete.id)
    } catch {
      // WHY: The delete mutation puts the habit back in the list on failure, which shows it to the user: https://github.com/orbit-habits/orbit-tickets/issues/2704
    } finally {
      setDeletePending(false)
    }
  }, [deleteHabitMut, habitToDelete, setDeletePending, setShowDeleteConfirm])
  const confirmDuplicate = useCallback(async () => {
    if (!habitToDuplicate) return
    setHabitToDuplicate(null)
    try {
      await duplicateHabitMut.mutateAsync(habitToDuplicate.id)
    } catch (error) {
      captureException(error)
      showError(getFriendlyErrorMessage(error, t, 'habits.errors.duplicateFailed'))
    }
  }, [duplicateHabitMut, habitToDuplicate, setHabitToDuplicate, showError, t])
  const closeDelete = () => setHabitToDelete(null)
  const cancelDelete = () => { setHabitToDelete(null); setShowDeleteConfirm(false) }
  const cancelDuplicate = () => setHabitToDuplicate(null)
  const deleteConfirmation = habitToDelete ?? { name: '', descendantCount: 0 }
  return { showDeleteConfirm, deletePending, habitToDuplicate, deleteConfirmation, promptDelete,
    promptDuplicate: setHabitToDuplicate, confirmDelete, confirmDuplicate, closeDelete, cancelDelete, cancelDuplicate }
}

function startAddSubHabit(context: SubHabitInputs, parent: NormalizedHabit) {
  const { isOnline, setRefusedSubHabitParentId, collapsedIds, toggleExpand, setSubHabitParent, setShowSubHabitModal } = context

  const parentId = parent.id
  if (!isOnline) { setRefusedSubHabitParentId(parentId); return }
  if (collapsedIds.has(parentId)) toggleExpand(parentId)
  setSubHabitParent(parent)
  setShowSubHabitModal(true)
}

type SubHabitInputs = Pick<ReturnType<typeof useHabitListQueries>, 'isOnline'> & Pick<ReturnType<typeof useHabitListModalState>, 'setRefusedSubHabitParentId' | 'setSubHabitParent' | 'setShowSubHabitModal'> & Pick<ReturnType<typeof useHabitListCollapse>, 'collapsedIds' | 'toggleExpand'>

export function createHabitListSubHabitActions(context: SubHabitInputs) {
  return { startAddSubHabit: startAddSubHabit.bind(null, context) }
}
