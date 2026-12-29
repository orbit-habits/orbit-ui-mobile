'use client'

import { lazy, Suspense, useState, useSyncExternalStore } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import type { ChatMessage, HabitSuggestionDraft, HabitSuggestionsCard as Suggestions } from '@orbit/shared/types'
import { habitSuggestionSchedule, createUseHabitSuggestionView, type HabitSuggestionView } from '@orbit/shared/chat'
import { useHabitSuggestionActions } from '@/hooks/use-habit-suggestion-actions'
import { useChatCardOperation } from '@/hooks/use-chat-card-operation'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useHabitDetail } from '@/hooks/use-habit-queries'
import { BlockFrame } from './block-frame'
import { IconButton } from '@/components/ui/icon-button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Plus, Pencil, RefreshCw, ArrowUp } from '@/components/ui/icons'
import { HabitBlockRow } from './habit-block-row'

const HabitSuggestionEditor = lazy(async () => ({ default: (await import('./habit-suggestion-editor')).HabitSuggestionEditor }))

const useHabitSuggestionView = createUseHabitSuggestionView({ useState, useSyncExternalStore })

function SuggestionRow({ draft, view, isOnline }: Readonly<{ draft: HabitSuggestionDraft; view: HabitSuggestionView; isOnline: boolean }>) {
  const t = useTranslations()
  const locale = useLocale()
  const { displayTime } = useTimeFormat()
  const current = useHabitDetail(draft.existingHabitId ?? null)
  const disabled = view.disabled || !view.available(draft.id)
  const error = view.state.errors[draft.id]
  const revision = view.state.revisions[draft.id] ?? 0
  let currentSchedule: string | null = null
  if (current.data) currentSchedule = habitSuggestionSchedule(current.data, locale, t, displayTime)
  else if (current.isError) currentSchedule = t('chat.habitSuggestions.scheduleError')
  return <div className="flex min-w-0 flex-col gap-1" data-suggestion-id={draft.id} aria-busy={view.state.busy === draft.id}>
    <div key={revision} className={`cv-idea${revision ? ' habit-suggestion-swap' : ''}`}>
      <span className="sr-only">{t('chat.habitSuggestions.proposed')}</span>
      <HabitBlockRow proposed title={draft.title} emoji={draft.emoji} meta={habitSuggestionSchedule(draft, locale, t, displayTime)} reason={draft.reason} />
      <button type="button" className="cv-put" aria-label={t('chat.habitSuggestions.addNamed', { name: draft.title })} disabled={disabled || view.state.busy === draft.id} onClick={() => void view.add(draft.id)}><Plus size={20} strokeWidth={2.5} aria-hidden="true" /></button>
    </div>
    {draft.existingHabitId ? <div className="flex flex-col gap-2 text-xs text-[var(--fg-3)]">
      <span>{t('chat.habitSuggestions.existing')}</span>
      <div className="flex flex-wrap gap-3">
        <div className="min-w-0 flex-1"><span className="text-[var(--fg-2)]">{t('chat.habitSuggestions.current')}</span>{currentSchedule === null ? <span data-current-schedule-skeleton="" className="block h-4 w-2/3"><Skeleton variant="fill" label={t('common.loading')} /></span> : <p>{currentSchedule}</p>}</div>
        <div className="min-w-0 flex-1"><span className="text-[var(--fg-2)]">{t('chat.habitSuggestions.proposed')}</span><p>{habitSuggestionSchedule(draft, locale, t, displayTime)}</p></div>
      </div>
      {current.isError ? <IconButton edge="start" label={t('common.retry')} disabled={!isOnline} onClick={() => void current.refetch()}><RefreshCw size={20} /></IconButton> : null}
    </div> : null}
    <div className="cv-actions">
      <IconButton edge="start" label={t('chat.habitSuggestions.editNamed', { name: draft.title })} disabled={disabled || Boolean(draft.existingHabitId && !current.data)} onClick={() => view.edit(draft.id)}><Pencil size={20} strokeWidth={2} /></IconButton>
      <button type="button" className="k-quiet" aria-label={t('chat.habitSuggestions.tweakNamed', { name: draft.title })} disabled={disabled} aria-expanded={view.state.tweaking === draft.id} onClick={() => view.controller.tweak(draft.id)}>{t('chat.habitSuggestions.tweak')}</button>
      <button type="button" className="k-quiet" aria-label={t('chat.habitSuggestions.swapNamed', { name: draft.title })} disabled={disabled || (view.state.busy === draft.id && view.state.phase === 'refine' && view.state.tweaking !== draft.id)} onClick={() => void view.refine(draft.id, t('chat.habitSuggestions.swapInstruction'))}>{t('chat.habitSuggestions.swap')}</button>
      {!view.available(draft.id) ? <span className="cv-sub">{t('chat.habitSuggestions.review')}</span> : null}
    </div>
    {view.state.tweaking === draft.id ? <Input autoFocus hideLabel label={t('chat.habitSuggestions.promptQuestion')} placeholder={t('chat.habitSuggestions.prompt')} value={view.state.instruction} onChange={view.controller.setInstruction} disabled={disabled} onCancel={() => view.controller.tweak(draft.id)} onSubmit={() => void view.refine(draft.id, view.state.instruction)} trailing={<IconButton label={t('chat.habitSuggestions.apply')} loading={view.state.busy === draft.id && view.state.phase === 'refine'} disabled={disabled || !view.state.instruction.trim()} onClick={() => void view.refine(draft.id, view.state.instruction)}><ArrowUp size={20} /></IconButton>} /> : null}
    <div role="status" aria-live="polite" className="flex flex-col items-start text-sm text-[var(--status-bad-text)]">{error ? <><p>{t(error)}</p><IconButton edge="start" label={t('common.retry')} disabled={view.disabled} onClick={() => void view.retry(draft.id)}><RefreshCw size={20} color="var(--fg-2)" /></IconButton></> : null}</div>
  </div>
}

export function HabitSuggestionsCard({ card, message, isOnline = true }: Readonly<{ card: Suggestions; message: ChatMessage; isOnline?: boolean }>) {
  const t = useTranslations()
  const actions = useHabitSuggestionActions(message.id, card.language)
  const track = useChatCardOperation()
  const view = useHabitSuggestionView(card, message, { ...actions, refine: (...args) => track(() => actions.refine(...args)), preview: (...args) => track(() => actions.preview(...args)) }, isOnline)
  const error = view.state.errors.all
  return <>
    <BlockFrame title={t('chat.habitSuggestions.title')} count={null} state={view.state.busy ? 'acting' : 'resting'} items={[]} body={<div className="flex min-w-0 flex-col gap-4">{view.drafts.map(draft => <SuggestionRow key={draft.id} draft={draft} view={view} isOnline={isOnline} />)}{!view.drafts.length ? <p className="text-sm text-[var(--fg-3)]">{t('chat.habitSuggestions.added')}</p> : null}</div>} actions={<div className="flex flex-col items-start gap-2">
      {view.drafts.some(draft => view.available(draft.id)) ? <button type="button" className="cv-link" disabled={view.disabled} aria-busy={view.state.busy === 'all'} onClick={() => void view.addAll()}>{t('chat.habitSuggestions.addAll')}</button> : null}
      <div role="status" aria-live="polite" className="flex flex-col items-start text-sm text-[var(--status-bad-text)]">{error ? <><p>{t(error)}</p><IconButton edge="start" label={t('common.retry')} disabled={view.disabled} onClick={() => void view.retry('all')}><RefreshCw size={20} color="var(--fg-2)" /></IconButton></> : null}</div>
      {!isOnline ? <p className="text-sm text-[var(--fg-3)]">{t('chat.habitSuggestions.offline')}</p> : null}
    </div>} />
    {view.editing ? <Suspense fallback={null}><HabitSuggestionEditor key={view.editing.id} draft={view.editing} onClose={() => view.edit(null)} onSaved={() => view.applied(view.editing!.id)} /></Suspense> : null}
  </>
}
