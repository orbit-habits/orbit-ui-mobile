'use client'

import { useId } from 'react'
import { MAX_BULK_OPERATION_SIZE } from '@orbit/shared/api'
import { Check, SkipForward, ArrowsMove, Trash2, type Icon } from '@/components/ui/icons'
import { useTranslations } from 'next-intl'
import { Desk } from '@/components/kit/desk'

/** The actions of a selection. The count, select all and the way out stand in the top of the page. */
export interface SelectionTrayProps {
  selectedCount: number
  skippableCount?: number
  onBulkLog: () => void
  onBulkSkip: () => void
  onBulkMove: () => void
  onBulkDelete: () => void
  completionReadOnly?: boolean
}

interface CellProps {
  icon: Icon
  label: string
  shown: string
  danger?: boolean
  onClick: () => void
  disabled?: boolean
  reason?: string
  descriptionId?: string
}

function Cell({ icon: Glyph, label, shown, danger = false, onClick, disabled = false, reason, descriptionId }: Readonly<CellProps>) {
  const reasonId = useId()
  return (
    <button type="button" onClick={() => { if (!disabled) onClick() }} aria-label={label}
      disabled={disabled && !reason} aria-disabled={disabled && reason ? true : undefined}
      aria-describedby={disabled && reason ? descriptionId ?? reasonId : undefined} title={disabled ? reason : undefined}
      className={`flex min-h-[50px] cursor-pointer items-center gap-3 k-press border-0 bg-transparent p-0 text-start text-[15px] focus-visible:outline-2 focus-visible:outline-[var(--fg-1)] ${danger ? 'text-[var(--status-bad-text)]' : 'text-[var(--fg-1)]'} ${disabled ? 'opacity-45' : ''}`}>
      <Glyph size={20} strokeWidth={2} aria-hidden="true" className={danger ? undefined : 'text-[var(--fg-2)]'} />
      <span aria-hidden="true">{shown}</span>
      {disabled && reason && !descriptionId ? <span id={reasonId} className="sr-only">{reason}</span> : null}
    </button>
  )
}

export function SelectionTray({ selectedCount, skippableCount = selectedCount, onBulkLog, onBulkSkip, onBulkMove, onBulkDelete, completionReadOnly = false }: Readonly<SelectionTrayProps>) {
  const t = useTranslations()
  const nothingSelected = selectedCount === 0
  const moveLimitId = useId()
  const moveLimitReason = selectedCount > MAX_BULK_OPERATION_SIZE ? t('habits.bulkBar.moveLimit', { limit: MAX_BULK_OPERATION_SIZE }) : undefined
  const completionReason = completionReadOnly ? t('habits.todayBoundary.readOnly') : undefined
  return (
    <div data-testid="bulk-action-bar" className="mx-auto w-full lg:max-w-[740px] lg:pb-6 lg:[&>.k-desk]:rounded-[30px] lg:[&>.k-desk]:py-4">
      <Desk>
        <div className="grid grid-cols-2 gap-x-6 min-[640px]:grid-cols-4 lg:flex lg:justify-between">
          <Cell icon={Check} label={t('habits.bulkBar.log')} shown={t('habits.bulkLogConfirm')} onClick={onBulkLog} disabled={nothingSelected || completionReadOnly} reason={completionReason} />
          <Cell icon={ArrowsMove} label={t('habits.bulkBar.move')} shown={t('habits.moveParent.confirm')} onClick={onBulkMove} disabled={nothingSelected || Boolean(moveLimitReason)} reason={moveLimitReason} descriptionId={moveLimitId} />
          {skippableCount > 0 || nothingSelected ? <Cell icon={SkipForward} label={t('habits.bulkBar.skip')} shown={t('habits.actions.skip')} onClick={onBulkSkip} disabled={skippableCount === 0 || completionReadOnly} reason={completionReason} /> : null}
          <Cell icon={Trash2} label={t('habits.bulkBar.delete')} shown={t('common.delete')} danger onClick={onBulkDelete} disabled={nothingSelected} />
        </div>
        {skippableCount > 0 && skippableCount < selectedCount ? <p className="m-0 text-[13px] text-[var(--fg-2)]">{t('habits.bulkBar.skipEligible', { count: skippableCount })}</p> : null}
        {moveLimitReason ? <p id={moveLimitId} className="m-0 text-[13px] text-[var(--fg-2)]">{moveLimitReason}</p> : null}
      </Desk>
    </div>
  )
}
