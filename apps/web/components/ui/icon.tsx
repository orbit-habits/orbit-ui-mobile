import type { ComponentType } from 'react'
import type { IconProps } from '@orbit/shared/contracts/brand'
import { createIconGlyphResolver } from '@orbit/shared/utils'
import { OrbitMascotIcon } from '@/components/ui/orbit-mascot'
import { Archive, ArrowsMove, ArrowUpRight, CalendarEvent, Checkbox, ChevronDown, ChevronsDown, ChevronsUp, Clipboard, Copy, Download, Eye, FileText, Flag, Flame, Home, Image, ListTree, Mic, Pencil, Plus, RefreshCw, SkipForward, Snowflake, Subtask, Target, Template, Trash2, Trophy, X, type IconProps as TablerIconProps } from '@/components/ui/icons'

const ICON_COMPONENTS = createIconGlyphResolver<ComponentType<TablerIconProps>>({
  Archive, ArrowsMove, ArrowUpRight, CalendarEvent, Checkbox, ChevronDown, ChevronsDown, ChevronsUp, Clipboard, Copy, Download, Eye, FileText, Flag, Flame, Home, Image, ListTree, Mic, Pencil, Plus, RefreshCw, SkipForward, Snowflake, Subtask, Target, Template, Trash2, Trophy, X,
})

export function Icon({ name, size = 24, strokeWidth = 1.5, filled = false, color, label }: Readonly<IconProps>) {
  const Glyph = name === 'ai' ? OrbitMascotIcon : ICON_COMPONENTS[name]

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
