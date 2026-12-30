'use client'

import { SPACING } from '@orbit/shared/theme'
import { getHabitCheckLabelKeys } from '@orbit/shared/utils'
import { useCallback, useId, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { MoreVertical } from '@/components/ui/icons'
import { HabitCheck } from './habit-check'
import * as Menu from '@/components/ui/dropdown-menu'
import { CheckCircle } from './habit-row-check-circle'
import type { HabitRowActions } from './habit-row'
import type { MenuPosition } from '@/components/ui/menu-position'
import { useRowMenuGesture } from './use-row-menu-gesture'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import type { HabitStatus } from '@orbit/shared/contracts/lists'

function completionIsDisabled(completionReadOnly: boolean, canLog: boolean, isDone: boolean): boolean {
  return completionReadOnly || (!canLog && !isDone)
}

function availableStatusLabel(unavailable: boolean, label: string): string | undefined {
  return unavailable ? undefined : label
}

function showParentRing(hasChildren: boolean, unavailable: boolean): boolean {
  return hasChildren && !unavailable
}

function completionReasonId(disabled: boolean, reason: string | undefined, id: string): string | undefined {
  return disabled && reason ? id : undefined
}

function CompletionReason({ id, disabled, reason }: Readonly<{ id: string; disabled: boolean; reason?: string }>) {
  return disabled && reason ? <span id={id} className="sr-only">{reason}</span> : null
}

function parentRingLabel(status: string | undefined, action: string, title: string, progress?: { done: number; total: number }): string {
  const actionLabel = progress ? `${action}: ${title}, ${progress.done}/${progress.total}` : `${action}: ${title}`
  return status ? `${status}, ${actionLabel}` : actionLabel
}

function triggerParentCompletion(event: React.MouseEvent, disabled: boolean, onToggleStatus: () => void): void {
  event.stopPropagation()
  if (!disabled) onToggleStatus()
}

interface HabitRowTrailingProps {
  habit: NormalizedHabit
  hasChildren: boolean
  childProgress?: { done: number; total: number }
  state: HabitStatus
  isDone: boolean
  canLog: boolean
  menuItems: MenuItem[]
  onMenuPress?: (id: string) => void
  onMenuSelect: (id: string) => void
  onMenuClose?: () => void
  actions: HabitRowActions
  onToggleStatus: () => void
  completionReadOnly: boolean
  completionReason?: string
  completionStatusUnavailable: boolean
}

function InteractiveParentRing({
  habit, childProgress, state, isDone, canLog, onToggleStatus,
  completionReadOnly, completionReason, completionStatusUnavailable,
}: Readonly<HabitRowTrailingProps>) {
  const t = useTranslations()
  const reasonId = useId()
  const keys = getHabitCheckLabelKeys(habit.isBadHabit, state, isDone)
  const statusLabel = availableStatusLabel(completionStatusUnavailable || !keys.statusKey, keys.statusKey ? t(keys.statusKey) : '')
  const toggleLabel = t(keys.actionKey)
  const disabled = completionIsDisabled(completionReadOnly, canLog, isDone)
  return (
    <button type="button" data-habit-row-control="check"
      aria-label={parentRingLabel(statusLabel, toggleLabel, habit.title, childProgress)}
      onClick={(event) => triggerParentCompletion(event, disabled, onToggleStatus)}
      disabled={disabled && !completionReason}
      aria-disabled={disabled && completionReason ? true : undefined}
      aria-describedby={completionReasonId(disabled, completionReason, reasonId)}
      title={disabled ? completionReason : undefined}
      className={`appearance-none border-0 bg-transparent flex min-h-[48px] w-[48px] items-center justify-center rounded-[20px] transition-transform duration-[var(--dur-press)] ease-[var(--ease-out)] ${disabled ? 'cursor-default opacity-40' : 'press-hit-layer cursor-pointer motion-safe:active:scale-[0.96]'}`}>
      <HabitCheck status={state} progress={childProgress ?? { done: 0, total: 0 }} slipped={habit.isBadHabit ? isDone : undefined} />
      <CompletionReason id={reasonId} disabled={disabled} reason={completionReason} />
    </button>
  )
}

/** The check of a row: a ring with the progress for a parent, a round check for the others. */
export function HabitRowCompletion(props: Readonly<HabitRowTrailingProps>) {
  const t = useTranslations()
  if (showParentRing(props.hasChildren, props.completionStatusUnavailable)) {
    return <InteractiveParentRing {...props} />
  }
  const keys = getHabitCheckLabelKeys(props.habit.isBadHabit, props.state, props.isDone)
  const statusLabel = availableStatusLabel(props.completionStatusUnavailable || !keys.statusKey, keys.statusKey ? t(keys.statusKey) : '')
  const toggleLabel = t(keys.actionKey)
  return <CheckCircle state={props.state} slipped={props.habit.isBadHabit ? props.isDone : undefined} unavailable={props.completionStatusUnavailable}
    onToggle={props.onToggleStatus}
    disabled={completionIsDisabled(props.completionReadOnly, props.canLog, props.isDone)}
    disabledReason={props.completionReason}
    ariaLabel={parentRingLabel(statusLabel, toggleLabel, props.habit.title)} />
}

/** Trailing habit check and overflow actions. */
// react-doctor-disable-next-line no-many-boolean-props -- these are derived per-row display flags computed once by HabitRow and passed straight through; they are not independent configuration axes and splitting the cluster adds indirection without benefit https://github.com/orbit-habits/orbit-ui-mobile/issues/243
export function HabitRowTrailing(props: Readonly<HabitRowTrailingProps & { leadCheck?: boolean }>) {
  const { habit, menuItems, onMenuPress, onMenuSelect, onMenuClose, leadCheck = false } = props
  const t = useTranslations()
  const [menu, setMenu] = useState<MenuPosition | boolean>(false)
  const menuOpen = Boolean(menu)
  const menuAnchorRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const hasMenu = menuItems.length > 0
  const openMenu = useCallback((position?: MenuPosition) => setMenu(position ?? true), [])
  useRowMenuGesture(menuAnchorRef, hasMenu, openMenu)

  return (
    <Menu.Root open={menuOpen} position={typeof menu === 'object' ? menu : undefined} onOpenChange={(open) => { setMenu(open); if (!open && menuOpen) onMenuClose?.() }}>
      <div className={leadCheck ? 'contents' : 'flex items-center shrink-0'} style={{ gap: SPACING.s8 }}>
        {leadCheck ? null : <HabitRowCompletion {...props} />}
        {menuItems.length > 0 && (
          <>
            <Menu.Trigger asChild><button
              ref={menuAnchorRef}
              type="button"
              data-habit-row-control="menu"
              aria-label={t('habits.actions.more')}
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={(event) => {
                event.stopPropagation()
              }}
              className={leadCheck ? 'press-hit-layer flex size-12 shrink-0 cursor-pointer appearance-none items-center justify-center rounded-full border-0 bg-transparent text-[var(--fg-3)] transition-[background-color,scale] [transition-duration:var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)] motion-safe:active:scale-[0.96]' : 'sr-only'}
            >
              {leadCheck ? <MoreVertical size={20} strokeWidth={2} aria-hidden="true" /> : null}
            </button>
            </Menu.Trigger>
            <Menu.Content
              id={menuId}
              title={habit.title || t('habits.actions.menuTitle')}
              titleMode={habit.title ? 'typed' : 'label'}
              items={menuItems}
              onItemPress={onMenuPress}
              onSelect={onMenuSelect}
            />
          </>
        )}
      </div>
    </Menu.Root>
  )
}
