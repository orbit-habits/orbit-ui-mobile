'use client'

import { IconButton } from '@/components/ui/icon-button'
import { InlineLoadError } from '@/components/ui/inline-load-error'
import { ChevronLeft, ChevronRight } from '@/components/ui/icons'
import { ActionRow } from '@/components/ui/action-row'

import { type KeyboardEvent, useEffect } from 'react'
import { requestHabitCreateNavigation } from '@/hooks/use-habit-create-navigation-guard'
import { useRouter } from 'next/navigation'
import { setRouteTransitionIntent } from '@/lib/motion/route-intent'
import { useTranslations } from 'next-intl'
import { Command, CommandEmpty, CommandGroup, CommandList } from 'cmdk'
import { buildSearchEntries, buildSearchSections, searchCommands, type SearchCommandId, type SearchCommandPage } from '@orbit/shared/utils'
import { useHabitSearch } from '@/hooks/use-habit-search'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { Searching } from '@/components/search/search-results'

import { useAppToast } from '@/hooks/use-app-toast'
import { useOffline } from '@/hooks/use-offline'
import { useLogHabit, useSkipHabit } from '@/hooks/use-habit-logging'
import { CommandHabitItems, commandHabitValue } from './command-habit-items'
import { CommandGroups } from './command-groups'
import { CommandHabitSkeleton, CommandKeyHint, CommandSearchField, GROUP_CLASS } from './command-menu-chrome'
import type { CommandNavigationItem } from './command-palette'

interface CommandMenuProps {
  navItems: readonly CommandNavigationItem[]
  onCreateHabit: (title?: string) => void
  onClose: () => void
}

function useCreateRefusal(onCreateHabit: (title?: string) => void, onClose: () => void) {
  const [createRefusal, setCreateRefusal] = useAccountScopedState(false)
  const { isOnline } = useOffline()
  useEffect(() => { if (isOnline) setCreateRefusal(false) }, [isOnline, setCreateRefusal])
  function createHabit(title?: string) {
    if (!isOnline) { setCreateRefusal(true); return }
    onCreateHabit(title)
    onClose()
  }
  return { createRefusal: !isOnline && createRefusal, createHabit }
}

function HabitSearchLoading({ show, text, heading }: Readonly<{ show: boolean; text: string; heading: string }>) {
  if (!show) return null
  return text.trim() ? <Searching /> : <CommandHabitSkeleton heading={heading} />
}

export function CommandMenu({ navItems, onCreateHabit, onClose }: Readonly<CommandMenuProps>) {
  const search = useHabitSearch()
  const t = useTranslations()
  const router = useRouter()
  const [page, setPage] = useAccountScopedState<SearchCommandPage>(null)
  const { createRefusal, createHabit } = useCreateRefusal(onCreateHabit, onClose)
  const { showError } = useAppToast()
  const onActionError = () => showError(t('errors.updateHabit'))
  const logHabit = useLogHabit()
  const skipHabit = useSkipHabit()
  const entries = buildSearchEntries(search.data, search.query, page, search.today)
  const sections = buildSearchSections(entries)
  const pageLabel = page === 'log' ? t('command.page.log') : t('command.page.skip')
  const showHabits = page !== null || search.text.trim() !== ''
  const visibleEntries = showHabits && !search.busy && !search.isError ? entries : []
  const found = page === null ? searchCommands(search.text, null, t) : []
  const commands = [...found.filter((command) => command.group === 'actions'), ...found.filter((command) => command.group === 'create')]
  const destinations = page === null ? navItems.filter((item) => item.label.toLocaleLowerCase().includes(search.text.trim().toLocaleLowerCase())) : []
  const values = [...visibleEntries.map(commandHabitValue), ...commands.map((command) => command.id), ...destinations.map((item) => item.id)]
  const [selection, setSelection] = useAccountScopedState({ text: search.text, page, resultPage: search.page, value: '' })
  const selectionMatchesSearch = selection.text === search.text && selection.page === page && selection.resultPage === search.page
  if (!selectionMatchesSearch) setSelection({ text: search.text, page, resultPage: search.page, value: '' })
  const selectedValue = selectionMatchesSearch && values.includes(selection.value) ? selection.value : values[0] ?? ''
  function run(action: () => void) {
    requestHabitCreateNavigation(() => { setRouteTransitionIntent('instant'); action() })
    onClose()
  }
  function back() { setPage(null); search.changeText('') }
  function chooseCommand(id: SearchCommandId) {
    if (id === 'create') createHabit()
    else if (id === 'log' || id === 'skip') { setPage(id); search.changeText('') }
  }
  function chooseHabit(id: string) {
    if (logHabit.isPending || skipHabit.isPending) return
    if (page === 'log') logHabit.mutate({ habitId: id, intent: 'log' }, { onSuccess: () => { back(); onClose() } })
    else if (page === 'skip') skipHabit.mutate({ habitId: id }, { onSuccess: () => { back(); onClose() }, onError: onActionError })
    else run(() => router.push(`/habits/${id}`))
  }
  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (page && (event.key === 'Escape' || (event.key === 'Backspace' && search.text === ''))) {
      event.preventDefault(); event.stopPropagation(); back()
    }
  }
  return <Command shouldFilter={false} value={selectedValue} onValueChange={(value) => setSelection({ text: search.text, page, resultPage: search.page, value })} label={t('command.placeholder')} role="group" aria-label={t('command.title')} className="flex min-h-0 flex-1 flex-col overflow-hidden" onKeyDown={handleKeyDown}>
    <CommandSearchField search={search.text} setSearch={search.changeText} activePageLabel={page === null ? null : pageLabel} onBack={back} />
    <CommandList label={t('command.title')} aria-busy={search.busy} className="max-h-[min(60vh,400px)] min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain py-2 lg:[&_[cmdk-list-sizer]]:grid lg:[&_[cmdk-list-sizer]]:grid-cols-2 lg:[&_[cmdk-list-sizer]]:items-start lg:[&_[cmdk-list-sizer]]:gap-x-8">
      {showHabits && search.isSuccess && !search.busy && <CommandEmpty className="py-3 text-[13px] text-[var(--fg-3)] lg:col-span-2">{t('command.empty')}</CommandEmpty>}
      {showHabits && search.isError && <div className="px-4 py-3"><InlineLoadError message={t('habits.search.loadError')} onRetry={() => void search.refetch()} /></div>}
      <HabitSearchLoading show={showHabits && search.showLoading} text={search.text} heading={t('command.groups.search')} />
      {showHabits && !search.busy && !search.isError && sections.map((section) => <CommandGroup key={section.id} heading={t(section.headingKey)} className={GROUP_CLASS} data-command-group={section.id}><CommandHabitItems today={search.today} disclose={page !== null} disabled={logHabit.isPending || skipHabit.isPending} entries={section.entries} query={search.query} onSelectHabit={(habit) => chooseHabit(habit.id)} /></CommandGroup>)}
      {page === null && <CommandGroups query={search.text} navItems={navItems} onSelect={chooseCommand} onNavigate={run} createRefusal={createRefusal} />}
      {showHabits && <div className="flex gap-3"><ActionRow>
        {search.page > 1 && <IconButton label={t('habits.search.previous')} disabled={search.busy} onClick={() => search.setPage(search.page - 1)}><ChevronLeft size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>}
        {(search.data?.totalPages ?? 0) > search.page && <IconButton label={t('habits.search.next')} disabled={search.busy} onClick={() => search.setPage(search.page + 1)}><ChevronRight size={20} strokeWidth={1.5} aria-hidden="true" /></IconButton>}
      </ActionRow></div>}
    </CommandList>
    <div className="flex flex-wrap items-center gap-6 pt-4">
      <CommandKeyHint keys={['↑↓']} label={t('command.hints.navigate')} />
      <CommandKeyHint keys={['↵']} label={t('command.hints.select')} />
      <CommandKeyHint keys={['esc']} label={t(page ? 'command.hints.back' : 'command.hints.close')} />
    </div>
  </Command>
}
