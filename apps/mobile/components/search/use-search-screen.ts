import { useMemo, useState } from 'react'
import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { buildHabitCreateHref, buildSearchEntries, buildSearchSections, searchCommands, type SearchCommandId, type SearchCommandPage } from '@orbit/shared/utils'
import { useLogHabit } from '@/hooks/use-habit-logging'
import { useSkipWithQuestion } from '@/hooks/use-skip-with-question'
import { useHabitSearch } from '@/hooks/use-habit-search'
import { useOverlayBack } from '@/hooks/use-overlay-back'

/** The state and the actions of the search screen. */
export function useSearchScreen() {
  const { t } = useTranslation()
  const router = useRouter()
  const search = useHabitSearch()
  const [commandPage, setCommandPage] = useState<SearchCommandPage>(null)
  const createHabit = (title = '') => router.push(buildHabitCreateHref({ title, from: '/search' }))
  const logHabit = useLogHabit()
  const skipHabit = useSkipWithQuestion()
  const { data, query, resultQuery, today } = search
  const entries = useMemo(() => buildSearchEntries(resultQuery || commandPage ? data : undefined, resultQuery, commandPage, today), [data, resultQuery, commandPage, today])
  const sections = useMemo(() => buildSearchSections(entries), [entries])
  const hideCreate = !!query && entries.length === 0 && !search.busy && !search.isError
  const commands = searchCommands(search.text, commandPage, t).filter((command) => !hideCreate || command.id !== 'create')
  const leaveCommandPage = () => { setCommandPage(null); search.changeText('') }
  function back() {
    if (commandPage) leaveCommandPage()
    else router.back()
  }
  useOverlayBack(commandPage !== null, leaveCommandPage)
  function selectCommand(id: SearchCommandId) {
    if (id === 'create') createHabit()
    else if (id === 'log' || id === 'skip') { setCommandPage(id); search.changeText('') }
    else router.push(id === 'today' ? '/' : `/${id}`)
  }
  async function skipFound(id: string) {
    const habit = data?.habitsById.get(id)
    if (habit && await skipHabit.skip({ habit, date: today, today })) back()
  }
  function selectHabit(id: string) {
    if (logHabit.isPending || skipHabit.isPending) return
    if (commandPage === 'log') logHabit.mutate({ habitId: id, intent: 'log' }, { onSuccess: back })
    else if (commandPage === 'skip') void skipFound(id)
    else router.push(`/habits/${id}`)
  }
  return {
    search, commandPage, entries, sections, hideCreate, commands,
    actionPending: logHabit.isPending || skipHabit.isPending, back, createHabit, selectCommand, selectHabit,
  }
}

export type SearchScreenModel = ReturnType<typeof useSearchScreen>
