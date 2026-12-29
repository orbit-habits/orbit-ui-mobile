import { useMemo, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { EntranceView } from '@/components/ui/entrance'
import { useTranslation } from 'react-i18next'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import { isLocalChecklistTemplate } from '@orbit/shared/query'
import type { ChecklistTemplate } from '@orbit/shared/types/checklist-template'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { applyChecklistTemplate } from '@orbit/shared/utils'
import { Icon } from '@/components/ui/icon'
import { Input } from '@/components/ui/input'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { Answers } from '@/components/kit/answers'
import { useSheetTokens } from '@/components/kit/paper'
import { PillButton } from '@/components/ui/pill-button'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { useChecklistTemplates, useCreateChecklistTemplate, useDeleteChecklistTemplate } from '@/hooks/use-checklist-templates'
import { isRowHighlighted, nestedPressFill, useRowPressFeedback } from '@/hooks/use-row-feedback'
import { useListRowMotion } from './list-row-motion'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { useSubmitHold } from '@/hooks/use-submit-hold'
import { useAppToast } from '@/hooks/use-app-toast'
import { useUndoToast } from '@/hooks/use-undo-toast'
import { getAccountGeneration } from '@/lib/session-epoch'

const QUICK_TEMPLATES = 4

type Tokens = ReturnType<typeof useSheetTokens>

function TemplateRow({ template, label, loadable, tokens, onLoad, onDelete }: Readonly<{
  template: ChecklistTemplate
  label: string
  loadable: boolean
  tokens: Tokens
  onLoad: () => void
  onDelete: () => void
}>) {
  const { t } = useTranslation()
  const loadFeedback = useRowPressFeedback(false)
  const deleteFeedback = useRowPressFeedback(false)
  const styles = useMemo(() => createStyles(tokens), [tokens])
  const name = <Text style={styles.name}>{label}</Text>
  return (
    <View testID="template-row" style={styles.row}>
      {loadable
        ? <MotionPressable accessibilityRole="button" accessibilityLabel={label} {...loadFeedback.handlers} style={({ pressed }) => [styles.load, { backgroundColor: isRowHighlighted(loadFeedback.state, pressed) ? tokens.bgHover : 'transparent' }]} onPress={onLoad}>{name}</MotionPressable>
        : <View style={styles.load}>{name}</View>}
      <MotionPressable accessibilityRole="button" accessibilityLabel={`${t('common.delete')}: ${template.name}`} disabled={isLocalChecklistTemplate(template.id)} focusInset {...deleteFeedback.handlers}
        style={({ pressed }) => [styles.delete, { backgroundColor: nestedPressFill(deleteFeedback.state, tokens, pressed) }]} onPress={onDelete}>
        <Icon name="trash" size={20} color={tokens.statusBad} />
      </MotionPressable>
    </View>
  )
}

/**
 * The question "Qual modelo você quer usar?": a press on a template loads its items. Delete stays on each template.
 * `showing` tells the rows when the question is on screen, so the templates there when it opens stay still, as on web.
 */
export function useTemplateQuestionView({ showing, onLoad, onWrite }: Readonly<{ showing: boolean; onLoad: (items: ChecklistItem[]) => void; onWrite: () => void }>): FlowStepView {
  const { t } = useTranslation()
  const tokens = useSheetTokens()
  const { data: templates = [], isLoading, isError, refetch } = useChecklistTemplates()
  const motion = useListRowMotion(templates.map((template) => template.id), showing && !isLoading)
  const { showError } = useAppToast()
  const showUndoToast = useUndoToast()
  const restoreTemplate = useCreateChecklistTemplate(() => showError(t('undo.restoreFailed')))
  const deleteTemplate = useDeleteChecklistTemplate(({ name, items }) => {
    const accountGeneration = getAccountGeneration()
    showUndoToast(t('undo.templateDeleted'), () => {
      if (getAccountGeneration() === accountGeneration) restoreTemplate.mutate({ name, items })
    })
  })
  const [deleteError, setDeleteError] = useState('')
  const label = (template: ChecklistTemplate) => t('habits.flow.templates.option', { name: template.name, count: template.items.length })
  const load = (template: ChecklistTemplate) => onLoad(applyChecklistTemplate(template))
  const remove = (id: string) => {
    setDeleteError('')
    deleteTemplate.mutate(id, { onError: () => setDeleteError(t('habits.form.deleteTemplateError')) })
  }
  const empty = !isLoading && !isError && templates.length === 0
  let free = <View style={{ alignItems: 'flex-start' }}><PillButton variant="ghost" onClick={onWrite}>{t('habits.flow.templates.write')}</PillButton></View>
  if (isLoading) free = <Skeleton variant="settings" rows={2} label={t('common.loading')} />
  else if (isError) free = <><InlineLoadError message={t('habits.flow.templates.loadError')} onRetry={() => void refetch()} />{free}</>
  else if (!empty) free = <View style={staticStyles.rows}>
    {templates.map((template) => <EntranceView key={template.id} motion={motion.entranceFor(template.id)} exiting={motion.exiting} layout={motion.layout}>
      <TemplateRow template={template} label={label(template)} loadable={templates.length > QUICK_TEMPLATES} tokens={tokens} onLoad={() => load(template)} onDelete={() => remove(template.id)} />
    </EntranceView>)}
    {deleteError ? <Text accessibilityRole="alert" style={[staticStyles.error, { color: tokens.statusBadText }]}>{deleteError}</Text> : null}
  </View>
  return {
    question: t('habits.flow.templates.question'),
    line: empty ? t('habits.flow.templates.lineEmpty') : t('habits.flow.templates.line'),
    options: templates.length > 0
      ? <Answers label={t('habits.flow.templates.question')} value={null} onChange={(id) => { const picked = templates.find((template) => template.id === id); if (picked) load(picked) }}
          options={templates.slice(0, QUICK_TEMPLATES).map((template) => ({ value: template.id, label: template.name, hint: String(template.items.length) }))} />
      : empty ? <Answers label={t('habits.flow.templates.question')} value={null} onChange={onWrite} options={[{ value: 'write', label: t('habits.flow.templates.write') }]} /> : undefined,
    free: empty ? undefined : free,
  }
}

/** The question "Qual o nome do modelo?": one name field keeps the current list as a template. */
export function useSaveTemplateView({ items, onSaved }: Readonly<{ items: ChecklistItem[]; onSaved: () => void }>): FlowStepView {
  const { t } = useTranslation()
  const tokens = useSheetTokens()
  const createTemplate = useCreateChecklistTemplate()
  const submission = useSubmitHold()
  const [name, setName] = useAccountScopedState('')
  const [hint, setHint] = useState<string | undefined>()
  const [focusRequest, setFocusRequest] = useState(0)
  const [saveError, setSaveError] = useState('')
  const save = () => void submission.run(async (startRequest) => {
    const trimmed = name.trim()
    if (!trimmed) { setHint(t('habits.flow.templates.nameHint')); setFocusRequest((request) => request + 1); return 'stay' }
    setSaveError('')
    startRequest()
    try {
      await createTemplate.mutateAsync({ name: trimmed, items: items.map((item) => item.text) })
      setName('')
      onSaved()
    } catch {
      setSaveError(t('habits.form.saveTemplateError'))
    }
    return 'stay'
  })
  return {
    question: t('habits.flow.templates.saveQuestion'),
    line: t('habits.flow.templates.saveLine'),
    free: <>
      <Input autoFocus label={t('habits.flow.templates.saveQuestion')} hideLabel value={name} placeholder={t('habits.form.templateNamePlaceholder')}
        error={hint} focusRequest={focusRequest} onChange={(value) => { setHint(undefined); setName(value) }} onSubmit={save} />
      {saveError ? <Text accessibilityRole="alert" style={[staticStyles.error, { color: tokens.statusBadText }]}>{saveError}</Text> : null}
    </>,
    primary: { label: t('common.save'), onPress: save, loading: submission.waiting },
  }
}

const staticStyles = StyleSheet.create({
  rows: { gap: 4 },
  error: { fontFamily: 'Geist_400Regular', fontSize: 14, lineHeight: 20 },
})

function createStyles(tokens: Tokens) {
  return StyleSheet.create({
    row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
    load: { overflow: 'hidden', flex: 1, minWidth: 0, minHeight: 50, justifyContent: 'center', borderRadius: 12, paddingHorizontal: 12 },
    name: { color: tokens.fg1, fontFamily: 'Geist_400Regular', fontSize: 16, lineHeight: 24 },
    delete: { overflow: 'hidden', width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  })
}
