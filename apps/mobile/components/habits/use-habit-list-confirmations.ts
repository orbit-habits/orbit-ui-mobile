import { useCallback,useState } from 'react'
import { useTranslation } from 'react-i18next'
import { captureException } from '@sentry/react-native'
import { getHabitDeleteConfirmation } from '@orbit/shared/hooks'
import { getFriendlyErrorMessage } from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { useAppToast } from '@/hooks/use-app-toast'
import type { useHabitListQueries } from './use-habit-list-state'



type ConfirmationQueries = Pick<ReturnType<typeof useHabitListQueries>, 'habitsById' | 'childrenByParent' | 'deleteMutation' | 'duplicateMutation'>

export function useHabitListConfirmations(queries: { queries: ConfirmationQueries }['queries']) {
  const { habitsById, childrenByParent, deleteMutation, duplicateMutation } = queries
  const { t } = useTranslation()
  const { showError } = useAppToast()
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deletePending, setDeletePending] = useState(false)
  const [habitToDelete, setHabitToDelete] = useState<{ id: string; name: string; descendantCount: number } | null>(null)
  const [habitToDuplicate, setHabitToDuplicate] = useState<NormalizedHabit | null>(null)
  const promptDelete = useCallback((habitId: string) => {
    setHabitToDelete({ id: habitId, ...getHabitDeleteConfirmation(habitId, habitsById, childrenByParent) })
    setShowDeleteConfirm(true)
  }, [habitsById, childrenByParent, setHabitToDelete, setShowDeleteConfirm])
  const confirmDelete = useCallback(async () => {
    if (!habitToDelete) return
    setDeletePending(true)
    setShowDeleteConfirm(false)
    try {
      await deleteMutation.mutateAsync(habitToDelete.id)
    } catch {
      // WHY: The delete mutation puts the habit back in the list on failure, which shows it to the user: https://github.com/orbit-habits/orbit-tickets/issues/2704
    } finally {
      setDeletePending(false)
    }
  }, [deleteMutation, habitToDelete, setDeletePending, setShowDeleteConfirm])
  const confirmDuplicate = useCallback(async () => {
    if (!habitToDuplicate) return
    setHabitToDuplicate(null)
    try {
      await duplicateMutation.mutateAsync(habitToDuplicate.id)
    } catch (error) {
      captureException(error)
      showError(getFriendlyErrorMessage(error, (key, values) => t(key, values), 'habits.errors.duplicateFailed'))
    }
  }, [duplicateMutation, habitToDuplicate, setHabitToDuplicate, showError, t])
  const closeDelete = () => setHabitToDelete(null)
  const cancelDelete = () => { setHabitToDelete(null); setShowDeleteConfirm(false) }
  const cancelDuplicate = () => setHabitToDuplicate(null)
  const deleteConfirmation = habitToDelete ?? { name: '', descendantCount: 0 }
  return { showDeleteConfirm, deletePending, habitToDuplicate, deleteConfirmation, promptDelete,
    promptDuplicate: setHabitToDuplicate, confirmDelete, confirmDuplicate, closeDelete, cancelDelete, cancelDuplicate }
}
