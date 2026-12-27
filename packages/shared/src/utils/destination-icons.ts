import type { ShellDestinationId } from './shell-destinations'

export const DESTINATION_ICONS = {
  hoje: { labelKey: 'nav.today', commandId: 'today', icon: 'CheckCircle' },
  calendario: { labelKey: 'nav.calendar', commandId: 'calendar', icon: 'Calendar' },
  progresso: { labelKey: 'nav.progress', commandId: 'progress', icon: 'BarChart3' },
  perfil: { labelKey: 'nav.profile', commandId: 'profile', icon: 'User' },
} as const satisfies Record<ShellDestinationId, { labelKey: string; commandId: string; icon: string }>

export const SHELL_DESTINATION_IDS = Object.keys(DESTINATION_ICONS) as ShellDestinationId[]
export type DestinationIconName = (typeof DESTINATION_ICONS)[ShellDestinationId]['icon']

export function getDestinationForCommand(commandId: string): ShellDestinationId | undefined {
  return SHELL_DESTINATION_IDS.find((id) => DESTINATION_ICONS[id].commandId === commandId)
}
