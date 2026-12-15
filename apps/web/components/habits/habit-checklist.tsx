'use client'

import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { IconButton } from '@/components/ui/icon-button'
import { ListMotionItem, ListPresence } from '@/components/motion/list-motion'
import { TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { PersonalTextAction } from '@/components/ui/personal-text-action'
import { useCallback, useId, useState } from 'react'
import { GripHorizontal, X, Copy, MoreVertical, Plus, RotateCcw, Trash2 } from '@/components/ui/icons'
import * as Menu from '@/components/ui/dropdown-menu'
import { useDragAccessibility } from '@/components/ui/drag-accessibility'
import { useTranslations } from 'next-intl'
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  sortableKeyboardCoordinates,
  arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { MAX_CHECKLIST_ITEMS } from '@orbit/shared/validation'
import { useChecklistItemKeys } from '@/hooks/use-checklist-item-keys'
import { ProgressBar } from '@/components/ui/progress-bar'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { Proposed } from '@/components/ui/proposed'
import { useAccountScopedState } from '@/hooks/use-session-reset'

interface HabitChecklistProps {
  pendingItemText?: string
  onPendingItemChange?: (text: string) => void
  items: ChecklistItem[]
  interactive?: boolean
  editable?: boolean
  flow?: boolean
  proposedItemCount?: number
  onItemsChange?: (items: ChecklistItem[]) => void
  onToggle?: (index: number) => void
  onReset?: () => void
}

export function HabitChecklist({
  items,
  interactive = false,
  editable = false,
  flow = false,
  proposedItemCount = 0,
  onItemsChange,
  onPendingItemChange,
  pendingItemText,
  onToggle,
  onReset,
}: Readonly<HabitChecklistProps>) {
  const t = useTranslations()
  const dndContextId = useId()
  const [itemDraft, setItemDraft] = useAccountScopedState('')
  const newItemText = pendingItemText ?? itemDraft
  const changeNewItemText = useCallback((value: string) => {
    setItemDraft(value)
    onPendingItemChange?.(value)
  }, [onPendingItemChange, setItemDraft])
  const [confirmClearOpen, setConfirmClearOpen] = useState(false)
  const sortableIds = useChecklistItemKeys(items)

  const dragAccessibility = useDragAccessibility(t, (id) => items[sortableIds.indexOf(String(id))]?.text)

  const checkedCount = items.filter((i) => i.isChecked).length
  const atItemLimit = items.length >= MAX_CHECKLIST_ITEMS

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id) return
      const oldIndex = sortableIds.indexOf(active.id as string)
      const newIndex = sortableIds.indexOf(over.id as string)
      if (oldIndex === -1 || newIndex === -1) return
      onItemsChange?.(arrayMove(items, oldIndex, newIndex))
    },
    [items, sortableIds, onItemsChange],
  )

  const addItem = useCallback(() => {
    const text = newItemText.trim()
    if (!text || atItemLimit) return
    const next = [...items, { text, isChecked: false }]
    onItemsChange?.(next)
    changeNewItemText('')
  }, [atItemLimit, items, newItemText, onItemsChange, changeNewItemText])

  const removeItem = useCallback(
    (index: number) => {
      const next = items.filter((_, i) => i !== index)
      onItemsChange?.(next)
    },
    [items, onItemsChange],
  )

  const updateItemText = useCallback(
    (index: number, text: string) => {
      const next = items.map((item, i) => (i === index ? { ...item, text } : item))
      onItemsChange?.(next)
    },
    [items, onItemsChange],
  )

  const duplicateItem = useCallback(
    (index: number) => {
      const item = items[index]
      if (!item || atItemLimit) return
      const clone: ChecklistItem = { text: item.text, isChecked: false }
      const next = [...items]
      next.splice(index + 1, 0, clone)
      onItemsChange?.(next)
    },
    [atItemLimit, items, onItemsChange],
  )

  const clearAll = useCallback(() => {
    setConfirmClearOpen(false)
    onItemsChange?.([])
  }, [onItemsChange])

  const handleToggle = useCallback(
    (index: number) => {
      onToggle?.(index)
    },
    [onToggle],
  )

  if (!editable && items.length === 0) return null

  return (
    <div className="flex flex-col gap-3">
      {items.length > 0 && !editable && (
        <div className="flex items-center gap-2">
          <ProgressBar
            value={items.length > 0 ? checkedCount / items.length : 0} max={1}
            label={`${checkedCount}/${items.length}`}

          />
          <span
            className="text-[var(--fg-3)]"
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
              fontVariantNumeric: 'tabular-nums',
            }}
            aria-hidden="true"
          >
            {checkedCount}/{items.length}
          </span>
          {interactive && checkedCount > 0 && (
            <button
              type="button"
              aria-label={t('habits.form.resetChecklist')}
              className="press-hit-layer touch-target shrink-0 inline-flex items-center justify-center rounded-full text-[var(--primary)] enabled:hover:text-[var(--fg-2)] enabled:active:text-[var(--fg-2)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] transition-[background-color,color,scale] [transition-duration:var(--dur-hover-control),var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-standard),var(--ease-out)]"
              style={{ minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN }}
              onClick={onReset}
            >
              <RotateCcw size={16} strokeWidth={2} aria-hidden="true" />
            </button>
          )}

        </div>
      )}

      {editable && items.length > 0 ? (
        <ChecklistHeader count={items.length} onClear={() => setConfirmClearOpen(true)} />
      ) : null}

      {editable ? (
        <DndContext
          id={dndContextId}
          accessibility={dragAccessibility}
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={sortableIds} strategy={verticalListSortingStrategy}>
            <div className="@container flex flex-col gap-1"><ListPresence>
              {items.map((item, index) => (<ListMotionItem key={sortableIds[index]} layoutMotion={false}>
                <Proposed
                  keepMounted
                  proposed={index >= items.length - proposedItemCount}
                  scope="row"
                  label={t('habits.detail.proposed')}
                >
                  <SortableChecklistItem
                    id={sortableIds[index]!}
                    item={item}
                    index={index}
                    isLast={index === items.length - 1}
                    onMove={(to) => { if (to >= 0 && to < items.length) onItemsChange?.(arrayMove(items, index, to)) }}
                    onUpdateText={updateItemText}
                    onDuplicate={duplicateItem}
                    onRemove={removeItem}
                    duplicateDisabled={atItemLimit}
                    flow={flow}
                  />
                </Proposed></ListMotionItem>
              ))}</ListPresence>
            </div>
          </SortableContext>
        </DndContext>
      ) : (
        items.length > 0 && (
          <div
            data-focus-inset="panel"
            style={{
              borderRadius: 18,
              background: 'var(--bg-card)',
              boxShadow: 'inset 0 0 0 1px var(--hairline)',
              overflow: 'hidden',
            }}
          >
            {items.map((item, index) => (
              <InteractiveChecklistItem
                // react-doctor-disable-next-line no-array-index-as-key -- fixed-order display of the habit's checklist items in this non-editable interactive path (no reorder/filter); ChecklistItem has no id and text may repeat, so the index disambiguates the composite key https://github.com/thomasluizon/orbit-ui-mobile/issues/243
                key={`${item.text}-${index}`}
                item={item}
                index={index}
                itemsLength={items.length}
                interactive={interactive}
                onToggle={handleToggle}
              />
            ))}
          </div>
        )
      )}

      {editable && (
        <div className="flex flex-col gap-2">
          <ChecklistAddRow
            value={newItemText}
            onChangeText={changeNewItemText}
            onAdd={addItem}
            disabled={atItemLimit}
            flow={flow}
          />
          {atItemLimit ? (
            <output className="text-xs text-[var(--fg-3)]">
              {t('habits.form.checklistItemLimit')}
            </output>
          ) : null}
        </div>
      )}

      {editable ? (
        <ConfirmSheet
          open={confirmClearOpen}
          title={t('habits.form.clearChecklistConfirmTitle')}
          message={t('habits.form.clearChecklistConfirmMessage', { count: items.length })}
          confirmLabel={t('common.clear')}
          minimumActionHeight={TOUCH_TARGET_MIN}
          destructive
          onCancel={() => setConfirmClearOpen(false)}
          onConfirm={clearAll}
        />
      ) : null}
    </div>
  )
}

function ChecklistHeader({ count, onClear }: Readonly<{ count: number; onClear: () => void }>) {
  const t = useTranslations()
  return (
    <div data-checklist-header="" className="flex items-center justify-between gap-2" style={{ minHeight: TOUCH_TARGET_MIN }}>
      <span
        className="min-w-0 break-words text-xs text-[var(--fg-3)]"
        style={{ fontFamily: 'var(--font-mono)', fontVariantNumeric: 'tabular-nums' }}
      >
        {t('habits.form.templateItemCount', { count })}
      </span>
      <IconButton label={t('habits.form.clearChecklist')} onClick={onClear}><Trash2 size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
    </div>
  )
}

function SortableChecklistItem({
  id,
  item,
  index,
  isLast,
  onMove,
  onUpdateText,
  onDuplicate,
  onRemove,
  duplicateDisabled,
  flow,
}: Readonly<{
  id: string
  item: ChecklistItem
  index: number
  isLast: boolean
  onMove: (to: number) => void
  onUpdateText: (index: number, text: string) => void
  onDuplicate: (index: number) => void
  onRemove: (index: number) => void
  duplicateDisabled: boolean
  flow: boolean
}>) {
  const t = useTranslations()
  const [menuOpen, setMenuOpen] = useState(false)
  const menuId = useId()
  const name = item.text.trim()
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, attributes: { roleDescription: t('dragAndDrop.roleDescription') } })

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  }

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex items-center gap-1 group ${flow ? '' : 'py-1'}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t('dragAndDrop.handle', { name: item.text })}
        className="orbit-focus-inset checklist-drag-handle touch-target shrink-0 hidden @[296px]:inline-flex items-center justify-center rounded-full cursor-grab active:cursor-grabbing text-[var(--fg-3)] enabled:hover:text-[var(--fg-2)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] transition-[color,background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] touch-none"
        style={{ minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN }}
      >
        <GripHorizontal size={16} strokeWidth={2} aria-hidden="true" />
      </button>

      <div
        aria-hidden="true"
        className="shrink-0"
        style={{
          width: 26,
          height: 26,
          borderRadius: 8,
          boxShadow: 'inset 0 0 0 2px var(--fg-3)',
        }}
      />

      <input
        value={item.text}
        type="text"
        aria-label={t('habits.form.checklistItemLabel', { n: index + 1 })}
        className="flex-1 min-w-0 bg-transparent text-sm text-[var(--fg-1)] py-1 px-2 border-0 border-b border-transparent focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--primary)]"
        onChange={(e) => onUpdateText(index, e.target.value)}
      />

      <button
        type="button"
        aria-label={t('habits.form.duplicateChecklistItem')}
        className="press-hit-layer touch-target shrink-0 hidden @[296px]:inline-flex items-center justify-center rounded-full text-[var(--fg-3)] enabled:hover:text-[var(--fg-1)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:transition-none transition-[color,background-color,opacity,scale] [transition-duration:var(--dur-hover-control),var(--dur-hover-control),var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-standard),var(--ease-standard),var(--ease-out)]"
        style={{ minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN }}
        disabled={duplicateDisabled}
        onClick={() => onDuplicate(index)}
      >
        <Copy size={16} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        aria-label={t('habits.form.removeChecklistItem')}
        className="press-hit-layer touch-target group/remove shrink-0 hidden @[296px]:inline-flex items-center justify-center rounded-full text-[var(--fg-3)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 focus-visible:transition-none transition-[color,background-color,opacity,scale] [transition-duration:var(--dur-hover-control),var(--dur-hover-control),var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-standard),var(--ease-standard),var(--ease-out)]"
        style={{ minWidth: TOUCH_TARGET_MIN, minHeight: TOUCH_TARGET_MIN }}
        onClick={() => onRemove(index)}
      >
        <X size={16} strokeWidth={2} aria-hidden="true" className="transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)] group-enabled/remove:group-hover/remove:text-[var(--status-bad)]" />
      </button>

      <Menu.Root open={menuOpen} onOpenChange={setMenuOpen}>
        <span className="contents @[296px]:hidden">
          <Menu.Trigger asChild>
            <IconButton label={t('habits.actions.more')} hasPopup="menu" expanded={menuOpen} controlsId={menuId}>
              <MoreVertical size={20} strokeWidth={2} aria-hidden="true" />
            </IconButton>
          </Menu.Trigger>
        </span>
        <Menu.Content id={menuId} title={name || t('habits.form.checklistItemLabel', { n: index + 1 })} titleMode={name ? 'typed' : 'label'}
          items={[
            { id: 'up', label: t('habits.form.moveChecklistItemUp'), disabled: index === 0 },
            { id: 'down', label: t('habits.form.moveChecklistItemDown'), disabled: isLast },
            { id: 'duplicate', label: t('habits.form.duplicateChecklistItem'), disabled: duplicateDisabled },
            { id: 'remove', label: t('habits.form.removeChecklistItem'), destructive: true },
          ]}
          onSelect={(action) => { if (action === 'up') onMove(index - 1); else if (action === 'down') onMove(index + 1); else if (action === 'duplicate') onDuplicate(index); else onRemove(index) }} />
      </Menu.Root>
    </div>
  )
}

function InteractiveChecklistItem({
  item,
  index,
  itemsLength,
  interactive,
  onToggle,
}: Readonly<{
  item: ChecklistItem
  index: number
  itemsLength: number
  interactive: boolean
  onToggle: (index: number) => void
}>) {
  const rowStyle: React.CSSProperties = {
    borderBottom: index < itemsLength - 1 ? '1px solid var(--hairline)' : 'none',
  }
  return (
    <div className="flex min-w-0 items-start gap-2 p-1" style={rowStyle}>
      {interactive ? <PersonalTextAction
        className="group/checklist-item flex-1"
        label={item.text}
        contentClassName="flex min-h-12 min-w-0 items-center rounded-[12px] px-2 py-1"
        control={<button type="button" aria-label={item.text} onClick={() => onToggle(index)} className="orbit-hover-text min-h-12 w-full rounded-[12px] text-start touch-manipulation enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 transition-colors duration-[var(--dur-hover-control)] ease-[var(--ease-standard)]">
          <span className={`block min-w-0 flex-1 whitespace-pre-wrap break-words text-base leading-[1.4] ${item.isChecked ? 'text-[var(--fg-3)] group-hover/checklist-item:text-[var(--fg-2)] group-focus-within/checklist-item:text-[var(--fg-2)] group-active/checklist-item:text-[var(--fg-2)]' : 'text-[var(--fg-1)]'}`}>{item.text}</span>
        </button>}
      /> : <div className="min-w-0 flex-1 px-2 py-1"><span className="block min-w-0 whitespace-pre-wrap break-words text-base leading-[1.4]" style={{ color: item.isChecked ? 'var(--fg-3)' : 'var(--fg-1)' }}>{item.text}</span></div>}
      {interactive ? <Checkbox label={item.text} checked={item.isChecked} onChange={() => onToggle(index)} /> : null}
    </div>
  )
}

function ChecklistAddRow({
  value,
  onChangeText,
  onAdd,
  disabled,
  flow,
}: Readonly<{
  value: string
  onChangeText: (text: string) => void
  onAdd: () => void
  disabled: boolean
  flow: boolean
}>) {
  const t = useTranslations()
  if (flow) return <FlowAddRow value={value} onChangeText={onChangeText} onAdd={onAdd} disabled={disabled} />
  return (
    <div data-checklist-add-row="" className="flex items-center gap-2" style={{ minHeight: TOUCH_TARGET_MIN }}>
      <div className="min-w-0 flex-1">
        <Input
          label={t('habits.form.checklistPlaceholder')}
          hideLabel
          name="checklistItem"
          autoComplete="off"
          value={value}
          disabled={disabled}
          placeholder={t('habits.form.checklistPlaceholder')}
          onChange={onChangeText}
          onSubmit={onAdd}
        />
      </div>
      <PillButton
        variant="ghost"
        size="sm"
        iconOnly
        label={t('common.add')}
        disabled={disabled || !value.trim()}
        onClick={onAdd}
      >
        <Plus size={20} strokeWidth={2} aria-hidden="true" focusable="false" />
      </PillButton>
    </div>
  )
}

const SQUARE_BUTTON = 'press-hit-layer flex size-14 shrink-0 items-center justify-center rounded-[16px] text-[var(--fg-1)] outline-0 shadow-[inset_0_0_0_1px_var(--border-control)] enabled:hover:bg-[var(--bg-hover)] enabled:active:bg-[var(--bg-hover)] motion-safe:enabled:active:scale-[0.96] focus-visible:shadow-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--fg-1)] focus-visible:-outline-offset-2 disabled:opacity-40 transition-[background-color,scale] [transition-duration:var(--dur-hover-control),var(--dur-press)] [transition-timing-function:var(--ease-standard),var(--ease-out)]'

function FlowAddRow({ value, onChangeText, onAdd, disabled }: Readonly<{ value: string; onChangeText: (text: string) => void; onAdd: () => void; disabled: boolean }>) {
  const t = useTranslations()
  return (
    <div data-checklist-add-row="" className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <Input
          label={t('habits.form.checklistPlaceholder')}
          hideLabel
          radius={16}
          name="checklistItem"
          autoComplete="off"
          value={value}
          disabled={disabled}
          placeholder={t('habits.form.checklistPlaceholder')}
          onChange={onChangeText}
          onSubmit={onAdd}
        />
      </div>
      <button type="button" data-checklist-add-button="" aria-label={t('common.add')} className={SQUARE_BUTTON} disabled={disabled || !value.trim()} onClick={onAdd}>
        <Plus size={24} strokeWidth={2} aria-hidden="true" focusable="false" />
      </button>
    </div>
  )
}
