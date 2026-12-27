import type { ComponentType } from 'react'
import type { IconProps } from '@orbit/shared/contracts/brand'
import { createIconGlyphResolver } from '@orbit/shared/utils'
import { View } from 'react-native'
import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import { Archive, ArrowsMove, ArrowUpRight, CalendarEvent, Checkbox, ChevronDown, ChevronsDown, ChevronsUp, Clipboard, Copy, Download, Eye, FileText, Flag, Flame, Home, Image, ListTree, Mic, Pencil, Plus, RefreshCw, SkipForward, Snowflake, Subtask, Target, Template, Trash2, Trophy, X, type IconProps as TablerIconProps } from '@/components/ui/icons'

const ICON_COMPONENTS = createIconGlyphResolver<ComponentType<TablerIconProps>>({
  Archive, ArrowsMove, ArrowUpRight, CalendarEvent, Checkbox, ChevronDown, ChevronsDown, ChevronsUp, Clipboard, Copy, Download, Eye, FileText, Flag, Flame, Home, Image, ListTree, Mic, Pencil, Plus, RefreshCw, SkipForward, Snowflake, Subtask, Target, Template, Trash2, Trophy, X,
})

export function Icon({ name, size = 24, strokeWidth = 1.5, filled = false, color, label }: Readonly<IconProps>) {
  const Glyph = name === 'ai' ? OrbitMascotIcon : ICON_COMPONENTS[name]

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
