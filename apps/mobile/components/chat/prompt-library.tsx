import { Sheet } from '@/components/ui/sheet'
import { IconButton } from '@/components/ui/icon-button'
import { X, ChevronLeft, ChevronRight, Search } from '@/components/ui/icons'
import { useEffect, useReducer, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { buildPromptPage } from '@orbit/shared/chat/prompt-library'
import { createUsePromptLibrary, groupPromptIdeas, type PromptIdeaGroup } from '@orbit/shared/chat/prompt-library-core'
import type { ComposerSuggestions } from '@orbit/shared/contracts/composer'
import { SPACING } from '@orbit/shared/theme'
import { Input } from '@/components/ui/input'
import { ActionRow } from '@/components/ui/action-row'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { InsetFocusPressable } from '@/components/ui/inset-focus-pressable'
import { CatalogIdea, PromptIdea } from './prompt-idea'

import { useSheetTokens } from '@/components/kit/paper'
import { useKeyboardHeight } from '@/lib/use-keyboard-height'

const usePromptLibrary = createUsePromptLibrary({ useState, useReducer, useEffect, useRef })

type PromptLibraryProps = {
  visible?: boolean
  onExitComplete?: () => void
  onBack: () => void
  onSelect: (id: string, label: string, prompt: string) => void
  suggestions: ComposerSuggestions
  hasProAccess: boolean
  hasGoogleConnection: boolean
  disabledReason?: string
  mascotState?: 'parado' | 'descansando'
}

function CatalogGroup({ group, searching, disabled, onSelect }: Readonly<{ group: PromptIdeaGroup; searching: boolean; disabled: boolean; onSelect: PromptLibraryProps['onSelect'] }>) {
  const tokens = useSheetTokens()
  return <View role="group" accessibilityLabel={group.label}>
    {searching ? <Text accessibilityRole="header" style={[styles.groupTitle, { color: tokens.fg3 }]}>{group.label}</Text> : null}
    <View style={{ gap: SPACING.s12 }}>{group.templates.map(template => <CatalogIdea key={template.id} template={template} disabled={disabled} onSelect={onSelect} />)}</View>
  </View>
}

/** The ideas are a sheet over the conversation. A search tool sits beside the close button and opens the field only when it is pressed. */
export function PromptLibrary(props: Readonly<PromptLibraryProps>) {
  const { t, i18n } = useTranslation()
  const visibleLayer = props.visible ?? true
  const tokens = useSheetTokens()
  const { onExitComplete } = props
  const { filters, dispatch, select } = usePromptLibrary(visibleLayer, props.disabledReason)
  const [searching, setSearching] = useState(false)
  const keyboardHeight = useKeyboardHeight()
  const { query } = filters
  const { categories, activeCategory, matches, lastPage, currentPage, visible } = buildPromptPage({ ...props, filters, locale: i18n.language, translate: t })
  useEffect(() => { if (!visibleLayer) onExitComplete?.() }, [visibleLayer, onExitComplete])
  if (!visibleLayer) return null
  const searchOpen = searching || query.trim() !== ''
  const tool = <IconButton label={t('chat.templates.searchQuestion')} onClick={() => setSearching(true)}><Search size={20} strokeWidth={1.5} accessible={false} /></IconButton>

  return <Sheet title={t('chat.templates.title')} onClose={props.onBack} boundedBody headerAccessory={searchOpen ? undefined : tool}>
    <View testID="prompt-library" style={styles.body}>
    <View style={styles.controls}>
      {props.disabledReason ? <CapacityNotice message={props.disabledReason} mascotState={props.mascotState === 'descansando' ? 'descansando' : undefined} /> : null}
      {searchOpen ? <Input kind="search" autoFocus autoComplete="off" hideLabel label={t('chat.templates.searchQuestion')} placeholder={t('chat.templates.search')} value={query} onChange={value => dispatch({ type: 'query', query: value })} /> : null}
      {keyboardHeight > 0 ? null : <View testID="prompt-categories" style={styles.categories}>
        {categories.map(item => { const on = item === activeCategory && !query.trim(); return <InsetFocusPressable key={item} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => { dispatch({ type: 'category', category: item }) }} style={{ minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8 }}>{on ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: tokens.primarySoft }} /> : null}<Text style={{ color: on ? tokens.fg1 : tokens.fg3, fontFamily: 'Geist_500Medium', fontSize: 17 }}>{t(`chat.templates.categories.${item}`)}</Text></InsetFocusPressable> })}
      </View>}
    </View>
    <ScrollView style={{ flexShrink: 1 }} testID="prompt-results" contentContainerStyle={{ paddingVertical: keyboardHeight > 0 ? SPACING.s8 : SPACING.s16, gap: SPACING.s24 }} keyboardShouldPersistTaps="handled">
      {props.suggestions.length > 0 && !query.trim() ? <View role="group" accessibilityLabel={t('chat.templates.forYou')}>
        <Text accessibilityRole="header" style={[styles.groupTitle, { color: tokens.fg3 }]}>{t('chat.templates.forYou')}</Text>
        <View style={{ gap: SPACING.s12 }}>{props.suggestions.map(suggestion => <PromptIdea key={suggestion.id} label={suggestion.label} icon={suggestion.icon} disabled={!!props.disabledReason} onSelect={() => select(() => { suggestion.onSelect(); props.onBack() })} />)}</View>
      </View> : null}
      {groupPromptIdeas(visible, t).map(group => <CatalogGroup key={group.category} group={group} searching={!!query.trim()} disabled={!!props.disabledReason} onSelect={(...selection) => select(() => props.onSelect(...selection))} />)}
      <View style={matches.length === 0 ? styles.empty : styles.silentStatus}>
        <Text accessibilityLiveRegion="polite" style={matches.length === 0 ? { fontFamily: 'Geist_400Regular', fontSize: 14, color: tokens.fg3 } : styles.silentStatus}>{matches.length === 0 ? t('chat.templates.noMatches', { query: query.trim() }) : ''}</Text>
        {matches.length === 0 ? <IconButton edge="start" label={t('chat.templates.clearSearch')} onClick={() => { dispatch({ type: 'query', query: '' }) }}><X size={20} strokeWidth={1.5} accessible={false} /></IconButton> : null}
      </View>
      {lastPage > 0 ? <View style={styles.pages}><ActionRow>
        <IconButton label={t('chat.templates.previous')} disabled={currentPage === 0} onClick={() => dispatch({ type: 'page', page: currentPage - 1 })}><ChevronLeft size={20} strokeWidth={1.5} accessible={false} /></IconButton>
        <IconButton label={t('chat.templates.more')} disabled={currentPage === lastPage} onClick={() => dispatch({ type: 'page', page: currentPage + 1 })}><ChevronRight size={20} strokeWidth={1.5} accessible={false} /></IconButton>
      </ActionRow></View> : null}
    </ScrollView>
    </View>
  </Sheet>
}

const styles = StyleSheet.create({
  body: { flexShrink: 1, minHeight: 0 },
  groupTitle: { fontFamily: 'Geist_500Medium', fontSize: 13, paddingBottom: SPACING.s8 },
  controls: { gap: 12 },
  categories: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 },
  silentStatus: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  empty: { alignItems: 'flex-start', gap: 12, paddingVertical: SPACING.s24 },
  pages: { paddingTop: SPACING.s16 },
})
