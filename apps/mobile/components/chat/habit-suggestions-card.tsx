import { lazy, Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { Animated, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { ChatMessage, HabitSuggestionDraft, HabitSuggestionsCard as Suggestions } from '@orbit/shared/types'
import { habitSuggestionSchedule, createUseHabitSuggestionView, type HabitSuggestionView } from '@orbit/shared/chat'
import { motionDurations, motionEasings } from '@orbit/shared/theme'
import { useHabitSuggestionActions } from '@/hooks/use-habit-suggestion-actions'
import { useChatCardOperation } from '@/hooks/use-chat-card-operation'
import { useTimeFormat } from '@/hooks/use-time-format'
import { useHabitDetail } from '@/hooks/use-habit-queries'
import { useAppTheme } from '@/lib/use-app-theme'
import { createTokensV2 } from '@/lib/theme'
import { createAnimatedTimingConfig, usePrefersReducedMotion } from '@/lib/motion'
import { BlockFrame } from './block-frame'
import { IconButton } from '@/components/ui/icon-button'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Plus, Pencil, RefreshCw, ArrowUp } from '@/components/ui/icons'
import { HabitBlockRow } from './habit-block-row'

const HabitSuggestionEditor = lazy(async () => ({ default: (await import('./habit-suggestion-editor')).HabitSuggestionEditor }))

const useHabitSuggestionView = createUseHabitSuggestionView({ useState, useSyncExternalStore })

function QuietWord({ label, name, disabled, expanded, onPress, color }: Readonly<{ label: string; name: string; disabled: boolean; expanded?: boolean; onPress: () => void; color: string }>) {
  return <InsetFocusPressable accessibilityRole="button" accessibilityLabel={name} disabled={disabled} accessibilityState={{ disabled, expanded }} onPress={onPress} style={{ minHeight: 44, justifyContent: 'center', opacity: disabled ? 0.5 : 1 }}>
    <Text style={{ color, fontFamily: 'Geist_500Medium', fontSize: 15 }}>{label}</Text>
  </InsetFocusPressable>
}

function SuggestionRow({ draft, view, isOnline }: Readonly<{ draft: HabitSuggestionDraft; view: HabitSuggestionView; isOnline: boolean }>) {
  const { t, i18n } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { displayTime } = useTimeFormat()
  const current = useHabitDetail(draft.existingHabitId ?? null)
  const disabled = view.disabled || !view.available(draft.id)
  const error = view.state.errors[draft.id]
  const revision = view.state.revisions[draft.id] ?? 0
  let currentSchedule: string | null = null
  if (current.data) currentSchedule = habitSuggestionSchedule(current.data, i18n.language, t, displayTime)
  else if (current.isError) currentSchedule = t('chat.habitSuggestions.scheduleError')
  const opacity = useMemo(() => new Animated.Value(1), [])
  const reducedMotion = usePrefersReducedMotion()
  useEffect(() => {
    if (!revision || reducedMotion) { opacity.setValue(1); return }
    opacity.setValue(0)
    const animation = Animated.timing(opacity, createAnimatedTimingConfig(motionDurations.fast, motionEasings.standard))
    animation.start()
    return () => { animation.stop(); opacity.setValue(1) }
  }, [opacity, revision, reducedMotion])
  return <View testID={`suggestion-${draft.id}`} style={{ minWidth: 0, gap: 8 }} accessibilityState={{ busy: view.state.busy === draft.id }}>
    <Animated.View style={{ opacity, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View accessibilityLabel={t('chat.habitSuggestions.proposed')} style={{ flex: 1, minWidth: 0 }}>
        <HabitBlockRow proposed title={draft.title} emoji={draft.emoji} meta={habitSuggestionSchedule(draft, i18n.language, t, displayTime)} reason={draft.reason} />
      </View>
      <InsetFocusPressable accessibilityRole="button" accessibilityLabel={t('chat.habitSuggestions.addNamed', { name: draft.title })} disabled={disabled || view.state.busy === draft.id} accessibilityState={{ disabled: disabled || view.state.busy === draft.id, busy: view.state.busy === draft.id }} onPress={() => void view.add(draft.id)}
        style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: pressed ? tokens.primaryPressed : tokens.primary, opacity: disabled ? 0.5 : 1 })}><Plus size={20} strokeWidth={2.5} color={tokens.fgOnPrimary} /></InsetFocusPressable>
    </Animated.View>
    {draft.existingHabitId ? <View style={{ gap: 8 }}>
      <Text style={{ fontSize: 12, color: tokens.fg3 }}>{t('chat.habitSuggestions.existing')}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={{ fontSize: 12, color: tokens.fg2 }}>{t('chat.habitSuggestions.current')}</Text>{currentSchedule === null ? <View testID="current-schedule-skeleton" style={{ width: '66%', height: 16 }}><Skeleton variant="fill" label={t('common.loading')} /></View> : <Text style={{ fontSize: 12, color: tokens.fg3 }}>{currentSchedule}</Text>}</View>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={{ fontSize: 12, color: tokens.fg2 }}>{t('chat.habitSuggestions.proposed')}</Text><Text style={{ fontSize: 12, color: tokens.fg3 }}>{habitSuggestionSchedule(draft, i18n.language, t, displayTime)}</Text></View>
      </View>
      {current.isError ? <IconButton edge="start" label={t('common.retry')} disabled={!isOnline} onPress={() => void current.refetch()}><RefreshCw size={20} color={tokens.fg2} /></IconButton> : null}
    </View> : null}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 24 }}>
      <IconButton edge="start" label={t('chat.habitSuggestions.editNamed', { name: draft.title })} disabled={disabled || Boolean(draft.existingHabitId && !current.data)} onPress={() => view.edit(draft.id)}><Pencil size={20} color={tokens.fg2} /></IconButton>
      <QuietWord label={t('chat.habitSuggestions.tweak')} name={t('chat.habitSuggestions.tweakNamed', { name: draft.title })} disabled={disabled} expanded={view.state.tweaking === draft.id} onPress={() => view.controller.tweak(draft.id)} color={tokens.fg2} />
      <QuietWord label={t('chat.habitSuggestions.swap')} name={t('chat.habitSuggestions.swapNamed', { name: draft.title })} disabled={disabled || (view.state.busy === draft.id && view.state.phase === 'refine' && view.state.tweaking !== draft.id)} onPress={() => void view.refine(draft.id, t('chat.habitSuggestions.swapInstruction'))} color={tokens.fg2} />
      {!view.available(draft.id) ? <Text style={{ fontSize: 13, color: tokens.fg3 }}>{t('chat.habitSuggestions.review')}</Text> : null}
    </View>
    {view.state.tweaking === draft.id ? <Input autoFocus hideLabel label={t('chat.habitSuggestions.promptQuestion')} placeholder={t('chat.habitSuggestions.prompt')} value={view.state.instruction} onChange={view.controller.setInstruction} disabled={disabled} onCancel={() => view.controller.tweak(draft.id)} onSubmit={() => void view.refine(draft.id, view.state.instruction)} trailing={<IconButton label={t('chat.habitSuggestions.apply')} loading={view.state.busy === draft.id && view.state.phase === 'refine'} disabled={disabled || !view.state.instruction.trim()} onPress={() => void view.refine(draft.id, view.state.instruction)}><ArrowUp size={20} color={tokens.fg2} /></IconButton>} /> : null}
    <View accessibilityLiveRegion="polite">{error ? <><Text style={{ fontSize: 14, color: tokens.statusBadText }}>{t(error)}</Text><IconButton edge="start" label={t('common.retry')} disabled={view.disabled} onPress={() => void view.retry(draft.id)}><RefreshCw size={20} color={tokens.fg2} /></IconButton></> : null}</View>
  </View>
}

export function HabitSuggestionsCard({ card, message, isOnline = true }: Readonly<{ card: Suggestions; message: ChatMessage; isOnline?: boolean }>) {
  const { t } = useTranslation()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const actions = useHabitSuggestionActions(message.id, card.language)
  const track = useChatCardOperation()
  const view = useHabitSuggestionView(card, message, { ...actions, refine: (...args) => track(() => actions.refine(...args)), preview: (...args) => track(() => actions.preview(...args)) }, isOnline)
  const error = view.state.errors.all
  return <>
    <BlockFrame title={t('chat.habitSuggestions.title')} count={null} state={view.state.busy ? 'acting' : 'resting'} items={[]} body={<View style={{ minWidth: 0, gap: 16 }}>{view.drafts.map(draft => <SuggestionRow key={draft.id} draft={draft} view={view} isOnline={isOnline} />)}{!view.drafts.length ? <Text style={{ fontSize: 14, color: tokens.fg3 }}>{t('chat.habitSuggestions.added')}</Text> : null}</View>} actions={<View style={{ alignItems: 'flex-start', gap: 8 }}>
      {view.drafts.some(draft => view.available(draft.id)) ? <InsetFocusPressable accessibilityRole="button" accessibilityLabel={t('chat.habitSuggestions.addAll')} disabled={view.disabled} accessibilityState={{ disabled: view.disabled, busy: view.state.busy === 'all' }} onPress={() => void view.addAll()} style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}><Text style={{ color: tokens.primaryText, fontFamily: 'Geist_500Medium', fontSize: 15 }}>{t('chat.habitSuggestions.addAll')}</Text></InsetFocusPressable> : null}
      <View accessibilityLiveRegion="polite">{error ? <><Text style={{ fontSize: 14, color: tokens.statusBadText }}>{t(error)}</Text><IconButton edge="start" label={t('common.retry')} disabled={view.disabled} onPress={() => void view.retry('all')}><RefreshCw size={20} color={tokens.fg2} /></IconButton></> : null}</View>
      {!isOnline ? <Text style={{ fontSize: 14, color: tokens.fg3 }}>{t('chat.habitSuggestions.offline')}</Text> : null}
    </View>} />
    {view.editing ? <Suspense fallback={null}><HabitSuggestionEditor key={view.editing.id} draft={view.editing} onClose={() => view.edit(null)} onSaved={() => view.applied(view.editing!.id)} /></Suspense> : null}
  </>
}
