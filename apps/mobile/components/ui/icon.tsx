import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import type { ComponentType } from 'react'
import type { IconProps } from '@orbit/shared/contracts/brand'
import { View } from 'react-native'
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
    <View
      accessible={label != null}
      accessibilityRole={label == null ? undefined : 'image'}
      accessibilityLabel={label}
      accessibilityElementsHidden={label == null}
      importantForAccessibility={label == null ? 'no-hide-descendants' : 'yes'}
      testID={`icon-${name}`}
      style={{
        alignItems: 'center',
        height: size,
        justifyContent: 'center',
        width: size,
      }}
    >
      {Glyph == null ? null : (
        <Glyph
          accessible={false}
          color={color}
          fill={filled ? color ?? 'currentColor' : 'none'}
          size={size}
          strokeWidth={filled ? 2 : strokeWidth}
        />
      )}
    </View>
  )
}
