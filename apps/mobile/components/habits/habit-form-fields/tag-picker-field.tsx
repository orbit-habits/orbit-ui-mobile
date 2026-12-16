import { IconButton } from '@/components/ui/icon-button'
import { useHabitFormInteraction } from './habit-form-interaction'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { PickerRow } from '@/components/ui/picker-row'
import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import { MotionPressable as Pressable } from '@/components/ui/motion-pressable'
import { useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { Pencil, Trash2, Plus } from '@/components/ui/icons'
import type { HabitTag } from '@orbit/shared/types/habit'
import type { createTokensV2 } from '@/lib/theme'
import { useThemeTokens } from '@/hooks/use-theme-tokens'
import { BottomSheetAppTextInput } from '@/components/ui/bottom-sheet-app-text-input'
import { ListRow } from '@/components/ui/list-row'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { KeyboardAwareFlatList } from '@/components/ui/keyboard-aware-scroll-view'

interface TagPickerFieldProps {
  editorDirty?: boolean
  onDiscardEditor?: () => void
  tags: HabitTag[]
  selectedIds: string[]
  atLimit: boolean
  disabled: boolean
  editor?: ReactNode
  suggestions?: ReactNode
  onToggle: (id: string) => void
  onCreate: () => void
  onEdit: (tag: HabitTag) => void
  onDelete: (id: string) => void
  editLabel: string
  deleteLabel: string
}

function TagPreview({ tags, moreLabel, styles }: Readonly<{ tags: HabitTag[]; moreLabel: string; styles: ReturnType<typeof createStyles> }>) {
  if (tags.length === 0) return null
  return <View style={styles.chips}>{tags.slice(0, 3).map((tag) => <View key={tag.id} style={styles.chip}><PersonalTextDetails lines={1} typography={{ size: 'sm', weight: 500, leading: 'readable', tone: 'fg2' }}>{tag.name}</PersonalTextDetails></View>)}{tags.length > 3 ? <View style={[styles.chip, { paddingHorizontal: SPACING.s8, paddingVertical: SPACING.s8 }]}><Text style={styles.chipText}>{moreLabel}</Text></View> : null}</View>
}

/** One tag: a press toggles it, and its own controls rename and delete it. */
export function TagPickerRow({ tag, selected, atLimit, disabled, onToggle, onEdit, onDelete, editLabel, deleteLabel }: Readonly<{
  tag: HabitTag
  selected: boolean
  atLimit: boolean
  disabled: boolean
  onToggle: (id: string) => void
  onEdit: (tag: HabitTag) => void
  onDelete: (id: string) => void
  editLabel: string
  deleteLabel: string
}>) {
  const tokens = useThemeTokens()
  const styles = useMemo(() => createStyles(tokens), [tokens])
  return <PickerRow name={tag.name} selected={selected} disabled={disabled || (!selected && atLimit)} onToggle={() => onToggle(tag.id)} value={selected ? '✓' : ''} valueHidden><Pressable accessibilityRole="button" accessibilityLabel={`${editLabel}: ${tag.name}`} disabled={disabled} style={({ pressed }) => [styles.iconButton, disabled ? styles.disabled : null, pressed ? styles.pressed : null]} onPress={() => onEdit(tag)}><Pencil size={16} color={tokens.fg3} strokeWidth={2} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel={`${deleteLabel}: ${tag.name}`} disabled={disabled} style={({ pressed }) => [styles.iconButton, disabled ? styles.disabled : null, pressed ? styles.pressed : null]} onPress={() => onDelete(tag.id)}><Trash2 size={16} color={tokens.fg3} strokeWidth={2} /></Pressable></PickerRow>
}

export function TagPickerField({ editorDirty = false, onDiscardEditor, tags, selectedIds, atLimit, disabled, editor, suggestions, onToggle, onCreate, onEdit, onDelete, editLabel, deleteLabel }: Readonly<TagPickerFieldProps>) {
  const { disabled: formDisabled, guard, isDisabled } = useHabitFormInteraction()
  disabled = disabled || formDisabled
  const { t } = useTranslation()
  const tokens = useThemeTokens()
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const [open, setOpen] = useState(false)
  const { sheetRef, closeSheet } = useSheetHost()
  const finishClose = () => { setOpen(false); setQuery(''); onDiscardEditor?.() }
  const dismiss = useDismissGuard({ isDirty: editorDirty, onDismiss: () => closeSheet(finishClose) })
  const requestDismiss = () => { if (!disabled) dismiss.requestDismiss() }

  const [query, setQuery] = useState('')
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const selectedTags = tags.filter((tag) => selectedSet.has(tag.id))
  const filtered = tags.filter((tag) => tag.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const renderTag = ({ item: tag }: { item: HabitTag }) => <TagPickerRow tag={tag} selected={selectedSet.has(tag.id)} atLimit={atLimit} disabled={disabled} onToggle={onToggle} onEdit={onEdit} onDelete={onDelete} editLabel={editLabel} deleteLabel={deleteLabel} />
  const trailingControls = <>
    {tags.length > 0 && !editor ? <IconButton label={t('habits.form.newTag')} disabled={disabled} onPress={guard(onCreate)}><Plus size={20} strokeWidth={1.5} accessible={false} /></IconButton> : null}
    {editor}
    {suggestions}
  </>
  return <>
    <ListRow disabled={disabled} title={t('habits.form.tags')} value={t('habits.form.selectedCount', { count: selectedIds.length })} placement="field" onClick={() => setOpen(true)} />
    <TagPreview tags={selectedTags} moreLabel={t('habits.form.moreSelected', { count: Math.max(0, selectedTags.length - 3) })} styles={styles} />
    {open ? <Sheet ref={sheetRef} open title={t('habits.form.tags')} virtualizedBody={tags.length >= 21} onClose={!disabled && dismiss.canDismiss ? finishClose : undefined} onAttemptDismiss={requestDismiss}><View style={styles.list}>
      {tags.length >= 8 ? <Text style={styles.count}>{t('habits.form.availableCount', { count: tags.length })}</Text> : null}
      {tags.length >= 21 ? <BottomSheetAppTextInput isChangeDisabled={isDisabled} editable={!disabled} accessibilityState={{ disabled }} value={query} onChangeText={guard(setQuery)} accessibilityLabel={t('habits.form.searchTags')} placeholder={t('habits.form.searchTags')} style={styles.search} /> : null}
      {tags.length === 0 && !editor ? <View style={styles.empty}><Text numberOfLines={1} style={styles.emptyTitle}>{t('habits.form.noTags')}</Text><IconButton label={t('habits.form.newTag')} disabled={disabled} onPress={guard(onCreate)}><Plus size={20} strokeWidth={1.5} accessible={false} /></IconButton></View> : null}
      {tags.length >= 21 ? <KeyboardAwareFlatList key={query} data={filtered} renderItem={renderTag} keyExtractor={(tag) => tag.id} style={styles.virtualList} initialNumToRender={8} windowSize={5} nestedScrollEnabled keyboardShouldPersistTaps="handled" ListFooterComponent={trailingControls} /> : <>{filtered.map((tag) => <View key={tag.id}>{renderTag({ item: tag })}</View>)}{trailingControls}</>}
    </View><DiscardChangesSheet open={dismiss.showDiscardDialog} onKeepEditing={dismiss.cancelDismiss} onDiscard={dismiss.confirmDismiss} />
      </Sheet> : null}
  </>
}

type Tokens = ReturnType<typeof createTokensV2>
function createStyles(tokens: Tokens) { return StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: SPACING.s8 }, chip: { backgroundColor: tokens.bgWell, borderRadius: 8, minWidth: 0, maxWidth: '100%' }, chipText: { color: tokens.fg2, flexShrink: 1, fontFamily: 'Geist_500Medium', fontSize: 14 },
  list: { flexShrink: 1, gap: 4 }, count: { color: tokens.fg3, fontFamily: 'GeistMono_400Regular', fontSize: 12, padding: SPACING.s8 }, search: { marginBottom: SPACING.s8 }, virtualList: { maxHeight: 320 },
  iconButton: { alignItems: 'center', borderRadius: 999, overflow: 'hidden', height: TOUCH_TARGET_MIN, justifyContent: 'center', width: TOUCH_TARGET_MIN }, disabled: { opacity: 0.4 }, pressed: { backgroundColor: tokens.bgHover },
  empty: { alignItems: 'center', gap: 16, padding: SPACING.s32 }, emptyTitle: { color: tokens.fg1, fontFamily: 'Geist_500Medium', fontSize: 20, textAlign: 'center' },
}) }
