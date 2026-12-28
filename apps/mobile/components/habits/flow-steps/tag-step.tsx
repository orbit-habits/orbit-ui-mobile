import { useMemo, useRef, useState } from 'react'
import { StyleSheet, Text } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { continueWithTypedTag, hasTagDraftChanges } from '@orbit/shared/hooks'
import type { HabitTag, NormalizedHabit } from '@orbit/shared/types/habit'
import { buildTagLineItems, leadingQuickOptions } from '@orbit/shared/utils'
import { MAX_TAG_NAME_LENGTH } from '@orbit/shared/validation'
import { TagSuggestions } from '@/components/habits/habit-form-fields/tag-suggestions'
import { IconButton } from '@/components/ui/icon-button'
import { Plus, Tag } from '@/components/ui/icons'
import { Input } from '@/components/ui/input'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Answers } from '@/components/kit/answers'
import { DiscardChangesSheet } from '@/components/ui/discard-changes-sheet'
import { useAiAllowanceCopy } from '@/hooks/use-ai-allowance-copy'
import { useDismissGuard } from '@/hooks/use-dismiss-guard'
import { useHabits } from '@/hooks/use-habit-queries'
import type { TagSelectionState } from '@/hooks/use-tag-selection'
import { useTagStepActions, type TagStepActions } from '@/hooks/use-tag-step-actions'
import { useThemeTokens } from '@/hooks/use-theme-tokens'
import { TagStepRows } from './tag-step-list'

const NO_TAG = '__none'
const QUICK_TAGS = 8

export interface TagStepProps {
  /** The tag selection the habit form owns. The step is a view over it. */
  tags: TagSelectionState
  /** The habit title and description: the context of the tag suggestion. */
  title: string
  description: string
  open: boolean
  /** The step's own continue, and the answer `Sem tag`. */
  onContinue: () => void
}

const CACHE_ONLY = { enabled: false }

function useTagLine(pressedTagId: string | null, available: readonly HabitTag[]): string {
  const { t, i18n } = useTranslation()
  const { data } = useHabits({}, CACHE_ONLY)
  const tag = available.find((candidate) => candidate.id === pressedTagId)
  return useMemo(() => {
    if (!tag) return t('habits.flow.tags.lineIntro')
    const habits: NormalizedHabit[] | undefined = data ? [...data.habitsById.values()] : undefined
    const items = buildTagLineItems(tag.id, habits, i18n.language, (count) => t('habits.flow.tags.more', { count }))
    if (items === null) return t('habits.flow.tags.lineIntro')
    return items.kind === 'empty' ? t('habits.flow.tags.lineEmpty', { tag: tag.name }) : t('habits.flow.tags.lineHas', { tag: tag.name, items: items.items })
  }, [tag, data, i18n.language, t])
}

function TagStepFree({ tags, actions, managing, onPressTag }: Readonly<{ tags: TagSelectionState; actions: TagStepActions; managing: boolean; onPressTag: (tagId: string) => void }>) {
  const { t } = useTranslation()
  const tokens = useThemeTokens()
  const allowanceText = useAiAllowanceCopy()
  const [query, setQuery] = useState('')
  const create = () => void actions.createNewTag()
  return (
    <>
      {tags.atTagLimit ? <Text testID="tag-limit" style={[styles.note, { color: tokens.fg3 }]}>{t('habits.form.tagLimit')}</Text> : null}
      <Input label={t('habits.form.newTag')} hideLabel value={tags.newTagName} maxLength={MAX_TAG_NAME_LENGTH} placeholder={t('habits.form.tagName')}
        error={actions.newTagError} focusRequest={actions.newTagFocusRequest} disabled={actions.creating || tags.atTagLimit} onChange={actions.changeNewTagName} onSubmit={create}
        trailing={<IconButton label={t('common.add')} loading={actions.creating} disabled={tags.atTagLimit} onPress={create}><Plus size={20} color={tokens.fg1} strokeWidth={1.5} /></IconButton>} />
      {actions.availableTags.length > QUICK_TAGS ? <Input kind="search" label={t('habits.form.searchTags')} value={query} onChange={setQuery} /> : null}
      <TagStepRows tags={tags} actions={actions} query={query} managing={managing} onPressTag={onPressTag} />
      {actions.deleteError ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.error, { color: tokens.statusBadText }]}>{actions.deleteError}</Text> : null}
      <TagSuggestions translateError={allowanceText} suggestions={actions.suggestions} atLimit={tags.atTagLimit} disabled={actions.pending} />
    </>
  )
}

function useTagEditorGuard(tags: TagSelectionState, actions: TagStepActions) {
  const next = useRef<() => void>(() => {})
  const initialName = actions.availableTags.find((tag) => tag.id === tags.editingTagId)?.name ?? ''
  const dirty = hasTagDraftChanges({ ...tags, showNewTag: false }, initialName)
  const guard = useDismissGuard({ isDirty: dirty, onDismiss: () => { actions.discardEditor(); next.current() } })
  return {
    leave: (then: () => void) => { next.current = then; guard.requestDismiss() },
    sheet: <DiscardChangesSheet open={guard.showDiscardDialog} onKeepEditing={guard.cancelDismiss} onDiscard={guard.confirmDismiss} />,
  }
}

function TagAnswers({ actions, children }: Readonly<{ actions: TagStepActions; children: React.ReactNode }>) {
  const { t } = useTranslation()
  if (actions.tagsLoading) return <Skeleton variant="settings" rows={2} label={t('common.loading')} />
  return <>{actions.tagsFailed ? <InlineLoadError message={t('habits.flow.tags.loadError')} onRetry={actions.retryTags} /> : null}{children}</>
}

/** The tag step: "Juntar com itens parecidos?". A press on a tag toggles it and shows what is already in it. The step continues on its own action. */
export function useTagStepView({ tags, title, description, open, onContinue }: Readonly<TagStepProps>): FlowStepView {
  const { t } = useTranslation()
  const actions = useTagStepActions(tags, { title, description })
  const [pressedTagId, setPressedTagId] = useState<string | null>(null)
  const [managing, setManaging] = useState(false)
  const [held, setHeld] = useState<ReadonlySet<string> | null>(null)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) { setWasOpen(open); setHeld(null) }
  const selected = new Set(tags.selectedTagIds)
  const leading = held ?? selected
  const line = useTagLine(open ? pressedTagId : null, actions.availableTags)
  const pressTag = (tagId: string) => { setHeld(leading); tags.toggleTag(tagId); setPressedTagId(tagId) }
  const editor = useTagEditorGuard(tags, actions)
  const continueStep = () => editor.leave(() => continueWithTypedTag(tags, actions.createNewTag, onContinue))
  return {
    question: t('habits.flow.optional.tags'),
    line,
    options: <TagAnswers actions={actions}><Answers multiple label={t('habits.flow.optional.tags')} value={[...selected]} onChange={(value) => { if (value === NO_TAG) editor.leave(() => { actions.discardEditor(); tags.resetTags([]); onContinue() }); else pressTag(value) }} options={[
      ...leadingQuickOptions(actions.availableTags, leading, QUICK_TAGS).map((tag) => ({ value: tag.id, label: tag.name, swatch: tag.color, disabled: !selected.has(tag.id) && tags.atTagLimit })),
      { value: NO_TAG, label: t('habits.flow.tags.none') },
    ]} /></TagAnswers>,
    free: <><TagStepFree tags={tags} actions={actions} managing={managing} onPressTag={pressTag} />{editor.sheet}</>,
    leave: editor.leave,
    primary: { next: true, label: t('habits.flow.continue'), loading: actions.creating, onPress: continueStep },
    secondary: actions.availableTags.length > 0 ? { label: t('habits.sentence.manageTags'), icon: Tag, onPress: () => setManaging((open) => !open) } : undefined,
  }
}

const styles = StyleSheet.create({
  note: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 21 },
  error: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 21 },
})
