'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { Check, Search } from '@/components/ui/icons'
import { plural } from '@orbit/shared/utils/plural'
import { getMoveParentRowAvailability, getMoveParentPickerRows, type MoveParentOption, type MoveParentPickerProps, type MoveParentRowProps } from '@orbit/shared/utils/move-parent'
import { ErrorState } from '@/components/ui/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { RadioGroup, RadioItem } from '@/components/ui/radio-group'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { BigTitle } from '@/components/kit/big-title'
import { HabitMark } from '@/components/kit/habit-mark'
import { SceneSlot } from '@/components/kit/scene-slot'
import { TopBar } from '@/components/kit/top-bar'
import { RetryWay, Ways } from '@/components/kit/ways'
import { VirtualRows } from '@/components/ui/virtual-rows'
import { choiceRowHeight } from '@/lib/row-heights'
import type { RowRoom } from '@/lib/text-lines'

export type { MoveParentOption } from '@orbit/shared/utils/move-parent'

interface MoveParentOverlayProps extends MoveParentPickerProps {
  t: (key: string, params?: Record<string, string | number | Date>) => string
  open: boolean
  isMoving: boolean
}

const DEPTH_INDENT = 20

function moveRowNotes(option: MoveParentOption, isCurrentParent: boolean, currentLabel: string) {
  const availability = getMoveParentRowAvailability(option, currentLabel)
  const count = option.childCount > 0 ? String(option.childCount) : null
  const tag = isCurrentParent ? currentLabel : null
  const reason = availability.disabled && availability.reason !== tag ? availability.reason : null
  return [count, tag, reason].filter((note): note is string => note !== null)
}

function MoveTargetRow({ option, selected, isCurrentParent, currentLabel, onSelect }: Readonly<MoveParentRowProps>) {
  const availability = getMoveParentRowAvailability(option, currentLabel)
  const blocked = availability.disabled
  const isCurrentRow = blocked && availability.reason === currentLabel
  const on = isCurrentRow || (!blocked && selected)
  const notes = moveRowNotes(option, isCurrentParent, currentLabel)
  const name = [option.label, ...notes].join(', ')
  const dim = blocked && !isCurrentRow ? { opacity: 0.5 } : undefined
  const content = <>
    {option.id === null ? null : <span style={dim}><HabitMark emoji={option.emoji} title={option.label} /></span>}
    <span className="k-txt">
      <b data-text-mode={option.id === null ? undefined : 'personal'} style={dim}>{option.label}</b>
      {notes.length > 0 ? <small style={{ display: 'flex', flexWrap: 'wrap', columnGap: 8 }}>{notes.map((note) => <span key={note}>{note}</span>)}</small> : null}
    </span>
    <span className={`k-dot ml-auto${on ? ' k-on' : ''}`} aria-hidden="true"><Check size={16} strokeWidth={3.2} /></span>
  </>
  const style = { paddingInlineStart: option.depth * DEPTH_INDENT }
  if (blocked) return <div role="radio" aria-checked={on} aria-disabled="true" aria-label={name} className="k-cell text-left" style={style}>{content}</div>
  return (
    <RadioItem selected={on} onSelect={() => onSelect(option.id)}>
      <button type="button" role="radio" aria-checked={on} aria-label={name} className="k-cell text-left" style={style}>{content}</button>
    </RadioItem>
  )
}

function MoveInventoryStatus({ state, onRetry, t, selectionOnly }: Readonly<{
  selectionOnly: boolean; state: MoveParentPickerProps['inventoryState']; onRetry: MoveParentPickerProps['onRetryInventory']; t: MoveParentOverlayProps['t']
}>) {
  if (state === 'loading' && selectionOnly) return <Skeleton variant="settings" rows={3} label={t('common.loading')} />
  if (state === 'loading') return <Skeleton variant="habit-row" label={t('common.loading')} />
  return <>
    {state ? <ErrorState message={t(selectionOnly ? 'habits.loadError' : 'errors.fetchHabits')}
      action={<RetryWay label={t('common.retry')} onRetry={onRetry} />} /> : null}
  </>
}

function useMoveParentHeading(t: MoveParentOverlayProps['t'], selectionOnly: boolean, selectionTitle: string | undefined, movingHabitCount?: number) {
  const question = t('habits.moveParent.destinations', { count: movingHabitCount ?? 1 })
  const moveSubject = movingHabitCount === undefined ? t('habits.moveParent.title') : plural(t('habits.moveParent.titleMany', { count: movingHabitCount }), movingHabitCount)
  const subject = selectionOnly ? selectionTitle ?? t('habits.form.parentHabit') : moveSubject
  return { question, subject }
}

const MOVE_SCENE = { act: 'guide', options: { target: 'sky', name: 'shoe' } } as const

function MoveBody({ t, selectionOnly, options, rootOption, showSearch, treeRows, isSearchEmpty, searchQuery, onSearch, question, selectedMoveParentId, movingHabitParentId, movingHabitCount, movingHabitTitle, error, onSelectOption }: Readonly<{
  t: MoveParentOverlayProps['t']; selectionOnly: boolean; options: MoveParentOption[]; rootOption: MoveParentOption | null; showSearch: boolean; treeRows: MoveParentOption[]; isSearchEmpty: boolean
  searchQuery: string; onSearch: (query: string) => void; question: string; selectedMoveParentId: string | null | undefined; movingHabitParentId: string | null | undefined
  movingHabitCount?: number; movingHabitTitle: string | null; error?: string | null; onSelectOption: (id: string | null) => void
}>) {
  return <>
            {showSearch ? (
              <Input label={t('habits.moveParent.searchQuestion')} value={searchQuery} placeholder={t('habits.moveParent.searchPlaceholder')}
                trailing={<Search size={20} strokeWidth={1.5} color="var(--fg-3)" />}
                onChange={onSearch} />
            ) : null}
            <MoveDestinations question={question} rootOption={rootOption} treeRows={treeRows} selectedId={selectedMoveParentId} currentId={movingHabitParentId}
              currentLabel={t('habits.moveParent.currentParent')} onSelect={onSelectOption} />
            <p role="status" className={error ? 'text-sm text-[var(--fg-2)]' : 'sr-only'}>{error}</p>
            {options.length > 0 && options.every((option) => option.disabled) ? <p className="text-sm text-[var(--fg-3)]">{t('habits.moveParent.noDestinations')}</p> : null}
            {isSearchEmpty ? <p className="py-4 text-center text-sm text-[var(--fg-3)]">{t('habits.moveParent.noSearchResults')}</p> : null}
            {!selectionOnly && movingHabitCount === undefined && movingHabitTitle ? <p className="sr-only">{t('habits.moveParent.description', { name: movingHabitTitle })}</p> : null}
  </>
}

const ROOT_KEY = 'root'

function MoveDestinations({ question, rootOption, treeRows, selectedId, currentId, currentLabel, onSelect }: Readonly<{
  question: string; rootOption: MoveParentOption | null; treeRows: MoveParentOption[]; selectedId: string | null | undefined; currentId: string | null | undefined
  currentLabel: string; onSelect: (id: string | null) => void
}>) {
  const rows = useMemo(() => [...(rootOption ? [rootOption] : []), ...treeRows].map((option) => ({ key: option.id ?? ROOT_KEY, option })), [rootOption, treeRows])
  const rowHeight = useCallback(({ option }: (typeof rows)[number], room: RowRoom) => choiceRowHeight({
    title: option.label, notes: moveRowNotes(option, option.id === currentId, currentLabel), marked: option.id !== null, indent: option.depth * DEPTH_INDENT,
  }, room), [currentId, currentLabel])
  const renderRow = useCallback(({ option }: (typeof rows)[number]) => (
    <div data-move-parent-id={option.id ?? undefined} data-current-parent={option.id !== null && option.id === currentId}>
      <MoveTargetRow option={option} selected={option.id === selectedId} isCurrentParent={option.id === currentId} currentLabel={currentLabel} onSelect={onSelect} />
    </div>
  ), [selectedId, currentId, currentLabel, onSelect])
  return (
    <RadioGroup aria-label={question} data-move-parent-destinations="" className="k-list">
      <VirtualRows still rows={rows} estimate={rowHeight} renderRow={renderRow} keepKey={selectedId ?? currentId} startKey={currentId} />
    </RadioGroup>
  )
}

/** The page of a move, for one habit, for many habits and for the parent field of the flow: the question is the title and the places are rows. */
export function MoveParentOverlay({
  selectionOnly = false,
  selectionTitle,
  t,
  open,
  isMoving,
  movingHabitTitle,
  movingHabitParentId,
  movingHabitCount,
  error,
  options,
  inventoryState,
  onRetryInventory,
  selectedMoveParentId,
  canSubmit,
  onClose,
  onConfirm,
  onSelectOption,
}: Readonly<MoveParentOverlayProps>) {
  const [searchQuery, setSearchQuery] = useState('')
  const { question, subject } = useMoveParentHeading(t, selectionOnly, selectionTitle, movingHabitCount)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const ready = open && inventoryState !== 'loading' && inventoryState !== 'error'
  const { rootOption, showSearch, treeRows, isSearchEmpty } = useMemo(
    () => getMoveParentPickerRows(options, searchQuery), [options, searchQuery],
  )
  function finishClose() {
    setSearchQuery('')
    onClose()
  }
  async function confirmMove() {
    if (await onConfirm() === true) finishClose()
  }
  if (!open) return null
  return (
    <MomentOverlay label={subject} onClose={isMoving ? () => undefined : finishClose} dataAttributes={{ 'data-move-parent-questions': '' }}>
      <div data-screen="page" className="k-screen">
        <TopBar onBack={isMoving ? undefined : finishClose} backLabel={t('common.back')} />
        <div data-scene="sky" className="k-sky k-grow" />
        <div className="k-ask"><BigTitle>{question}</BigTitle></div>
        <div ref={scrollRef} data-slot={ready ? 'move-destinations-scroll' : undefined} className="k-scroll k-bare">
          <div className="grid" style={{ gap: 16 }}>
            <MoveInventoryStatus selectionOnly={selectionOnly} state={inventoryState} onRetry={onRetryInventory} t={t} />
            {ready ? <MoveBody t={t} selectionOnly={selectionOnly} options={options} rootOption={rootOption} showSearch={showSearch} treeRows={treeRows} isSearchEmpty={isSearchEmpty} searchQuery={searchQuery}
              onSearch={(query) => { setSearchQuery(query); if (scrollRef.current) scrollRef.current.scrollTop = 0 }} question={question} selectedMoveParentId={selectedMoveParentId}
              movingHabitParentId={movingHabitParentId} movingHabitCount={movingHabitCount} movingHabitTitle={movingHabitTitle} error={error} onSelectOption={onSelectOption} /> : null}
          </div>
        </div>
        {selectionOnly ? null : (
          <Ways>
            <PillButton disabled={!canSubmit} loading={isMoving} onClick={() => void confirmMove()}>{t('habits.moveParent.confirm')}</PillButton>
          </Ways>
        )}
        <SceneSlot scene={MOVE_SCENE} />
      </div>
    </MomentOverlay>
  )
}
