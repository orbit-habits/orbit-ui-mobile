import { useCallback, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { SPACING, zLayers } from '@orbit/shared/theme'
import { mutationTypeSchema } from '@orbit/shared/types/sync'
import { useOffline } from '@/hooks/use-offline'
import { useDeleteHabit } from '@/hooks/use-delete-habit'
import { useOfflineSyncStore } from '@/stores/offline-sync-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { AppToast, Toast } from '@/components/ui/app-toast'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { AlertTriangle, RefreshCw, WifiOff } from '@/components/ui/icons'
import { buildHabitCreateHref } from '@orbit/shared/utils'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { enqueue, getAll } from '@/lib/offline-queue'
import { accountTimezoneDependency, buildQueuedMutation, getMutationScope, wasHabitDeleteQueuedAsChildless, type DroppedMutation } from '@/lib/offline-mutations'
import { canRetryDroppedMutation, getDroppedItemName, getRecoveryDate, getRecoveryMessage, needsHabitCreation } from '@/lib/offline-recovery'

function RefusedHabitDeleteNotice({ drop }: Readonly<{ drop: DroppedMutation }>) {
  const { t } = useTranslation()
  const [confirming, setConfirming] = useState(false)
  const deleteHabit = useDeleteHabit({ requiresConnection: true })
  const dismissDrop = useOfflineSyncStore((state) => state.dismissDrop)

  function retry() {
    if (!useOfflineSyncStore.getState().drops.some((entry) => entry.id === drop.id)) return
    const habitId = drop.mutation.targetEntityId
    if (!habitId) return
    deleteHabit.mutate(habitId, {
      onSuccess: () => dismissDrop(drop.id),
      onSettled: () => setConfirming(false),
    })
  }

  return <>
    <Toast persistent kind="lost" message={t('habits.detail.deleteError')} detail={t('common.syncChangeDroppedDetail')}
      actionLabel={t('common.syncRetryAction')} onAction={() => setConfirming(true)} onDismiss={() => dismissDrop(drop.id)} />
    <ConfirmSheet open={confirming} title={t('habits.deleteConfirmTitle')}
      message={t('habits.deleteConfirmMessage')} confirmLabel={t('habits.deleteHabit')}
      destructive loading={deleteHabit.isPending} onCancel={() => setConfirming(false)} onConfirm={retry} />
  </>
}

function DroppedNotice(props: Readonly<{ drop: DroppedMutation; remaining: number }>) {
  return wasHabitDeleteQueuedAsChildless(props.drop.mutation)
    ? <RefusedHabitDeleteNotice drop={props.drop} />
    : <RetryableMutationNotice {...props} />
}

function RetryableMutationNotice({ drop, remaining }: Readonly<{ drop: DroppedMutation; remaining: number }>) {
  const { t } = useTranslation()
  const router = useRouter()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const dismissDrop = useOfflineSyncStore((state) => state.dismissDrop)
  const mutation = drop.mutation
  const timezoneRecoveryRequired = mutation.type === 'setTimeZone'
    && getAll().some((entry) => entry.dependsOn?.includes(accountTimezoneDependency(mutation.id)))
  const needsCreation = needsHabitCreation(mutation)
  const retryable = canRetryDroppedMutation(mutation)
  const scope = mutation.scope ?? getMutationScope(mutation.type) ?? 'profile'
  const date = getRecoveryDate(mutation)
  const item = drop.itemName ?? getDroppedItemName(mutation) ?? t(`common.syncEntity.${scope}`)
  const message = getRecoveryMessage(mutation, item, t)
  const actionLabel = needsCreation ? t('habits.createHabit')
    : t(retryable ? (mutation.type === 'logHabit' ? 'common.syncDroppedAction' : 'common.syncRetryAction') : 'common.syncReviewAction')

  function recover() {
    if (!useOfflineSyncStore.getState().drops.some((entry) => entry.id === drop.id)) return
    if (needsCreation) {
      router.push(buildHabitCreateHref({ date, recoveryId: drop.id }))
      return
    }
    if (retryable) {
      const retry = buildQueuedMutation({ ...mutation, scope, type: mutationTypeSchema.parse(mutation.type) })
      enqueue(mutation.type === 'setTimeZone' ? { ...retry, id: mutation.id } : retry)
    } else {
      router.push(scope === 'habits' || scope === 'goals' || scope === 'tags' ? '/' : '/profile')
    }
    dismissDrop(drop.id)
  }

  return (
    <Toast persistent kind="lost" message={message}
      detail={t(needsCreation ? 'common.syncOrphanedDetail' : remaining > 0 ? 'common.syncDroppedPending' : mutation.type === 'logHabit' ? 'common.syncDroppedDetail' : 'common.syncChangeDroppedDetail')}
      icon={<AlertTriangle size={20} color={tokens.statusBad} />}
      actionLabel={actionLabel} onAction={recover} onDismiss={timezoneRecoveryRequired ? undefined : () => dismissDrop(drop.id)} />
  )
}

export function useOfflineNoticeContent() {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { isOnline, pendingCount, sendingCount, isFlushing, hasFailed } = useOffline()
  const drop = useOfflineSyncStore((state) => state.drops[0])
  const currentToast = useAppToastStore((state) => state.currentToast)
  const [sawPending, setSawPending] = useState(false)
  const clearSynced = useCallback(() => setSawPending(false), [])
  const pendingNoticeVisible = pendingCount > 0 && (!isOnline || !hasFailed || isFlushing)
  if (pendingNoticeVisible && !sawPending && !drop) setSawPending(true)
  if (drop && sawPending) setSawPending(false)

  let notice
  if (drop) notice = <DroppedNotice key={drop.id} drop={drop} remaining={pendingCount} />
  else if (pendingCount > 0 && (isFlushing || sendingCount > 0)) notice = <Toast kind="working" message={t('common.syncing', { count: pendingCount })} />
  else if (pendingCount > 0 && isOnline && hasFailed) notice = <Toast kind="neutral" icon={<RefreshCw size={20} color={tokens.fg2} />} message={t('common.syncRetrying')} />
  else if (pendingCount > 0) notice = <Toast kind="neutral" icon={<WifiOff size={20} color={tokens.fg2} />} message={t('common.queued', { count: pendingCount })} />
  else if (sawPending && !isFlushing) notice = <Toast kind="done" message={t('common.synced')} onDone={clearSynced} />
  if (!notice && !currentToast) return null

  return <View style={styles.host} testID="offline-notice">{notice}<AppToast placement="slot" /></View>
}

const styles = StyleSheet.create({
  host: { paddingVertical: SPACING.s16, gap: 12, zIndex: zLayers.toast },
})
