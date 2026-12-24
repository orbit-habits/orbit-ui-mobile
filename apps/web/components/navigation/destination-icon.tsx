import { DESTINATION_ICONS, type DestinationIconName, type ShellDestinationId } from '@orbit/shared/utils'
import { BarChart3, Calendar, CheckCircle, User } from '@/components/ui/icons'

const DESTINATION_ICON_COMPONENTS = { BarChart3, Calendar, CheckCircle, User } satisfies Record<DestinationIconName, typeof User>

export function getDestinationIcon(destination: ShellDestinationId) {
  return DESTINATION_ICON_COMPONENTS[DESTINATION_ICONS[destination].icon]
}

export function DestinationIcon({ destination, size = 24, color }: Readonly<{
  destination: ShellDestinationId
  size?: 16 | 20 | 24
  color?: string
}>) {
  const Icon = DESTINATION_ICON_COMPONENTS[DESTINATION_ICONS[destination].icon]
  return <Icon size={size} strokeWidth={2} color={color} aria-hidden="true" />
}
