import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { NextIntlClientProvider } from 'next-intl'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { Composer } from '@/components/shell/composer'
import { TodayHeader } from '@/__tests__/support/today-day-row'
import { SidebarAccount } from '@/components/shell/sidebar-account'
import { CalendarOptions } from '@/app/(app)/calendar/_components/calendar-options'

const configuration = JSON.parse(document.getElementById('configuration')!.textContent!) as {
  locale: 'en' | 'pt-BR'
  surface: 'habit' | 'composer' | 'frequency' | 'account' | 'calendar'
}
const words = configuration.locale === 'en' ? en : ptBR
const branchTitle = 'Branch child with a long title about preparing the room and collecting every book and notebook for the next reading session'

function HabitMenus() {
  const [depth, setDepth] = useState(0)
  const title = depth === 0 ? 'Parent' : branchTitle
  return <main style={{ padding: 16 }}>
    <h2>{title}</h2>
    <div style={{ height: depth === 0 ? 0 : 250 }} />
    {depth < 2 ? <HabitRow key={depth} habit={createMockHabit({ id: String(depth), title })} hasSubHabits hasChildren
      childProgress={{ done: 0, total: 2 }} actions={{
        onAddSubHabit: () => {}, onMoveParent: () => {}, onSkip: () => {}, onEdit: () => {},
        onDuplicate: () => {}, onEnterSelectMode: () => {}, onDrillInto: () => setDepth(depth + 1), onDelete: () => {},
      }} /> : <output>Deepest child</output>}
  </main>
}

function ComposerMenu() {
  const [selections, setSelections] = useState(0)
  const [value, setValue] = useState('Retained draft')
  const [state, setState] = useState<'idle' | 'sending'>('idle')
  const composerState = state === 'idle' ? { state: 'idle' as const } : { state: 'sending' as const }
  return <div data-shell>
    <div style={{ position: 'fixed', bottom: 48, width: '100%' }}>
        <Composer {...composerState} value={value} onChangeValue={setValue} onSend={() => { setValue(''); setState('sending') }} words={words.shell.composer}
          suggestions={[]} onAttachFile={() => {}} onAttachImage={() => setSelections((count) => count + 1)} onVoice={() => {}}
          attachWords={{ ...words.shell.composer.attach, remove: (name) => name }} voiceWords={words.shell.composer.voice} />
    </div>
    <output aria-label="Composer selections">{selections}</output>
  </div>
}

function FrequencyMenu() {
  const noop = () => {}
  return <TodayHeader dayName={words.dates.today} numericDate="04/09" isTodaySelected nextDisabled={false}
    previousLabel={words.dates.previousDay} goToTodayLabel={words.dates.goToToday}
    nextLabel={words.dates.nextDay} moreLabel={words.habits.listOptions} menuHeading={words.common.options}
    selectLabel={words.common.select} collapseLabel={words.habits.collapseAll} allCollapsed={false}
    refreshLabel={words.habits.refresh} completedLabel={words.habits.showCompleted} showCompleted={false}
    isFetching={false} searchLabel={words.habits.search.title} onSearch={noop}
    onToggleSelect={noop} onToggleCollapse={noop} onRefresh={noop} onToggleCompleted={noop}
    onGoToPreviousDay={noop} onGoToToday={noop} onGoToNextDay={noop} />
}

function Surface() {
  const [clicks, setClicks] = useState(0)
  return <>
    {configuration.surface === 'habit' ? <HabitMenus /> : configuration.surface === 'composer' ? <ComposerMenu />
      : configuration.surface === 'account' ? <SidebarAccount account="Person" accountEmail="person@example.com" collapsed={false} />
        : configuration.surface === 'calendar' ? <CalendarOptions onPickMonth={() => {}} /> : <FrequencyMenu />}
    <button style={{ position: 'fixed', left: 16, bottom: 16, minHeight: 48 }} onClick={() => setClicks(clicks + 1)}>After menu</button>
    <output aria-label="Outside clicks">{clicks}</output>
  </>
}

const queryClient = new QueryClient()

createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><NextIntlClientProvider locale={configuration.locale} messages={words} timeZone="UTC"><Surface /></NextIntlClientProvider></QueryClientProvider>)
