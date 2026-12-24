'use client'

import { IconButton } from '@/components/ui/icon-button'
import { X, ChevronLeft, ChevronRight, Search } from '@/components/ui/icons'
import { useEffect, useReducer, useRef, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { buildPromptPage } from '@orbit/shared/chat/prompt-library'
import { createUsePromptLibrary, groupPromptIdeas, type PromptIdeaGroup } from '@orbit/shared/chat/prompt-library-core'
import type { ComposerSuggestions } from '@orbit/shared/contracts/composer'
import { ActionRow } from '@/components/ui/action-row'
import { Sheet } from '@/components/ui/sheet'
import { CapacityNotice } from '@/components/ui/capacity-notice'
import { Input } from '@/components/ui/input'
import { CatalogIdea, PromptIdea } from './prompt-idea'

const usePromptLibrary = createUsePromptLibrary({ useState, useReducer, useEffect, useRef })

type PromptLibraryProps = {
  onBack: () => void
  onSelect: (id: string, label: string, prompt: string) => void
  suggestions: ComposerSuggestions
  hasProAccess: boolean
  hasGoogleConnection: boolean
  disabledReason?: string
  mascotState?: 'parado' | 'descansando'
}

function CatalogGroup({ group, searching, disabled, onSelect }: Readonly<{ group: PromptIdeaGroup; searching: boolean; disabled: boolean; onSelect: PromptLibraryProps['onSelect'] }>) {
  return <section aria-label={group.label}>
    {searching ? <h2 className="cv-group">{group.label}</h2> : null}
    <div className="flex flex-col gap-3">{group.templates.map(template => <CatalogIdea key={template.id} template={template} disabled={disabled} onSelect={onSelect} />)}</div>
  </section>
}

/** The ideas are a sheet over the conversation. A search tool sits beside the close button and opens the field only when it is pressed. */
export function PromptLibrary(props: Readonly<PromptLibraryProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const { filters, dispatch, select } = usePromptLibrary(true, props.disabledReason)
  const [searching, setSearching] = useState(false)
  const controlsRef = useRef<HTMLDivElement>(null)
  const { query } = filters
  const { categories, activeCategory, matches, lastPage, currentPage, visible } = buildPromptPage({ ...props, filters, locale, translate: t })
  const searchOpen = searching || query.trim() !== ''
  useEffect(() => { if (searching) controlsRef.current?.querySelector<HTMLInputElement>('input')?.focus() }, [searching])
  const tool = <IconButton label={t('chat.templates.searchQuestion')} aria-expanded={searchOpen} onClick={() => setSearching(true)}><Search size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>

  return <Sheet open title={t('chat.templates.title')} onClose={props.onBack} boundedBody headerAccessory={searchOpen ? undefined : tool}>
    <div data-prompt-library="" className="flex min-h-0 flex-1 flex-col">
    <div ref={controlsRef} className="flex shrink-0 flex-col gap-3">
      {props.disabledReason ? <CapacityNotice message={props.disabledReason} mascotState={props.mascotState === 'descansando' ? 'descansando' : undefined} /> : null}
      {searchOpen ? <Input kind="search" name="prompt-search" autoComplete="off" hideLabel label={t('chat.templates.searchQuestion')} placeholder={t('chat.templates.search')} value={query} onChange={value => dispatch({ type: 'query', query: value })} /> : null}
      <fieldset aria-label={t('chat.templates.title')} data-prompt-categories="" className="min-w-0 k-words k-line !flex-wrap !overflow-visible">
        {categories.map(item => <button key={item} type="button" aria-pressed={item === activeCategory && !query.trim()} className={item === activeCategory && !query.trim() ? 'k-on' : undefined} onClick={() => { dispatch({ type: 'category', category: item }) }}>{t(`chat.templates.categories.${item}`)}</button>)}
      </fieldset>
    </div>
    <div data-prompt-results="" className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto overscroll-contain py-4">
      {props.suggestions.length > 0 && !query.trim() ? <section aria-label={t('chat.templates.forYou')}>
        <h2 className="cv-group">{t('chat.templates.forYou')}</h2>
        <div className="flex flex-col gap-3">{props.suggestions.map(suggestion => <PromptIdea key={suggestion.id} label={suggestion.label} icon={suggestion.icon} disabled={!!props.disabledReason} onSelect={() => select(() => { suggestion.onSelect(); props.onBack() })} />)}</div>
      </section> : null}
      {groupPromptIdeas(visible, t).map(group => <CatalogGroup key={group.category} group={group} searching={!!query.trim()} disabled={!!props.disabledReason} onSelect={(...selection) => select(() => props.onSelect(...selection))} />)}
      <div className={matches.length === 0 ? 'flex flex-col items-start gap-3 py-6' : 'sr-only'}>
        <p role="status" className={matches.length === 0 ? 'text-sm text-[var(--fg-3)]' : 'sr-only'}>{matches.length === 0 ? t('chat.templates.noMatches', { query: query.trim() }) : ''}</p>
        {matches.length === 0 ? <IconButton edge="start" label={t('chat.templates.clearSearch')} onClick={() => { dispatch({ type: 'query', query: '' }) }}><X size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton> : null}
      </div>
      {lastPage > 0 ? <div className="pt-4"><ActionRow>
        <IconButton label={t('chat.templates.previous')} disabled={currentPage === 0} onClick={() => dispatch({ type: 'page', page: currentPage - 1 })}><ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
        <IconButton label={t('chat.templates.more')} disabled={currentPage === lastPage} onClick={() => dispatch({ type: 'page', page: currentPage + 1 })}><ChevronRight size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>
      </ActionRow></div> : null}
    </div>
    </div>
  </Sheet>
}
