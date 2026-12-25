import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import type { ComponentType } from 'react'
import type { IconProps } from '@orbit/shared/contracts/brand'
import {
  Archive,
  ArrowsMove,
  ArrowUpRight,
  CalendarEvent,
  Checkbox,
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  Clipboard,
  Copy,
  Download,
  Eye,
  FileText,
  Flag,
  Flame,
  Home,
  Image,
  ListTree,
  Mic,
  Pencil,
  Plus,
  RefreshCw,
  SkipForward,
  Snowflake,
  Subtask,
  Target,
  Template,
  Trash2,
  Trophy,
  type IconProps as TablerIconProps,
  X,
} from '@/components/ui/icons'

type TablerIcon = ComponentType<TablerIconProps>

const ICON_COMPONENTS: Readonly<Record<string, TablerIcon>> = {
  'arrows-move': ArrowsMove,
  'calendar-event': CalendarEvent,
  checkbox: Checkbox,
  copy: Copy,
  clipboard: Clipboard,
  'chevrons-down': ChevronsDown,
  'chevron-down': ChevronDown,
  'chevrons-up': ChevronsUp,
  download: Download,
  eye: Eye,
  flag: Flag,
  archive: Archive,
  'external-link': ArrowUpRight,
  home: Home,
  photo: Image,
  file: FileText,
  microphone: Mic,
  'list-tree': ListTree,
  plus: Plus,
  pencil: Pencil,
  refresh: RefreshCw,
  'player-skip-forward': SkipForward,
  snowflake: Snowflake,
  target: Target,
  flame: Flame,
  trophy: Trophy,
  template: Template,
  trash: Trash2,
  subtask: Subtask,
  x: X,
}

export function Icon({ name, size = 24, strokeWidth = 1.5, filled = false, color, label }: Readonly<IconProps>) {
  const Glyph = name === 'astra' ? OrbitMascotIcon : ICON_COMPONENTS[name]

  return (
    <span
      role={label == null ? undefined : 'img'}
      aria-label={label}
      aria-hidden={label == null ? true : undefined}
      data-icon={name}
      data-filled={filled ? '' : undefined}
      style={{
        alignItems: 'center',
        color,
        display: 'inline-flex',
        height: size,
        justifyContent: 'center',
        lineHeight: 1,
        width: size,
      }}
    >
      {Glyph == null ? null : (
        <Glyph
          aria-hidden="true"
          color="currentColor"
          fill={filled ? 'currentColor' : 'none'}
          size={size}
          strokeWidth={filled ? 2 : strokeWidth}
        />
      )}
    </span>
  )
}
