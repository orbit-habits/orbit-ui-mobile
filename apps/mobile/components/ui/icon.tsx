import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import type { ComponentType } from 'react'
import type { IconProps } from '@orbit/shared/contracts/brand'
import { View } from 'react-native'
import {
  AdjustmentsHorizontal,
  AlertTriangle,
  Archive,
  ArrowLeft,
  ArrowsMove,
  ArrowUpRight,
  Bell,
  CalendarEvent,
  CalendarTime,
  Checkbox,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  Clipboard,
  Copy,
  CreditCard,
  DeviceFloppy,
  Download,
  Eye,
  EyeOff,
  FileText,
  Flag,
  Flame,
  Home,
  Image,
  ListTree,
  Mic,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Satellite,
  ShieldAlert,
  SkipForward,
  Snowflake,
  Subtask,
  Target,
  Template,
  Trash2,
  Trophy,
  type IconProps as TablerIconProps,
  WifiOff,
  X,
} from '@/components/ui/icons'

type TablerIcon = ComponentType<TablerIconProps>

const ICON_COMPONENTS: Readonly<Record<string, TablerIcon>> = {
  'adjustments-horizontal': AdjustmentsHorizontal,
  'alert-triangle': AlertTriangle,
  'arrow-left': ArrowLeft,
  'arrows-move': ArrowsMove,
  'calendar-event': CalendarEvent,
  'calendar-time': CalendarTime,
  bell: Bell,
  'shield-alert': ShieldAlert,
  checkbox: Checkbox,
  copy: Copy,
  clipboard: Clipboard,
  'chevrons-down': ChevronsDown,
  'chevron-down': ChevronDown,
  'chevrons-up': ChevronsUp,
  'chevron-left': ChevronLeft,
  'chevron-right': ChevronRight,
  'credit-card': CreditCard,
  'device-floppy': DeviceFloppy,
  download: Download,
  eye: Eye,
  'eye-off': EyeOff,
  flag: Flag,
  archive: Archive,
  'external-link': ArrowUpRight,
  home: Home,
  photo: Image,
  file: FileText,
  microphone: Mic,
  'list-tree': ListTree,
  minus: Minus,
  plus: Plus,
  pencil: Pencil,
  refresh: RefreshCw,
  satellite: Satellite,
  'player-skip-forward': SkipForward,
  snowflake: Snowflake,
  target: Target,
  flame: Flame,
  trophy: Trophy,
  template: Template,
  trash: Trash2,
  subtask: Subtask,
  'wifi-off': WifiOff,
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
