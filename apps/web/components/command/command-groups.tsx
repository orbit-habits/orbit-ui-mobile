'use client'

import { useTranslations } from 'next-intl'
import { CommandGroup } from 'cmdk'
import { searchCommands, type SearchCommandId } from '@orbit/shared/utils'
import type { CommandNavigationItem } from './command-palette'
import { CommandRow } from './command-row'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { GROUP_CLASS } from './command-menu-chrome'

export function CommandGroups({ query, navItems, onSelect, onNavigate, createRefusal = false }: Readonly<{
  createRefusal?: boolean; query: string; navItems: readonly CommandNavigationItem[]
  onSelect: (id: SearchCommandId) => void; onNavigate: (action: () => void) => void
}>) {
  const t = useTranslations()
  const commands = searchCommands(query, null, t)
  const actions = [...commands.filter((command) => command.group === 'actions'), ...commands.filter((command) => command.group === 'create')]
  const destinations = navItems.filter((item) => item.label.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  return <>
    {actions.length > 0 && <CommandGroup heading={t('command.groups.actions')} className={GROUP_CLASS} data-command-group="actions">
      {actions.map((entry) => <CommandRow key={entry.id} label={t(entry.label)} value={entry.id} onSelect={() => onSelect(entry.id)} />)}
      <div aria-live="polite" aria-atomic="true" className={createRefusal ? 'p-2' : ''}>
        {createRefusal ? <OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}
      </div>
    </CommandGroup>}
    {destinations.length > 0 && <CommandGroup heading={t('command.groups.destinations')} className={GROUP_CLASS} data-command-group="destinations">
      {destinations.map((item) => <CommandRow key={item.id} label={item.label} value={item.id} onSelect={() => onNavigate(item.onSelect)} />)}
    </CommandGroup>}
  </>
}
