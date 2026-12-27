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

export interface NamedGlyphIcons<TGlyph> {
  Archive: TGlyph
  ArrowsMove: TGlyph
  ArrowUpRight: TGlyph
  CalendarEvent: TGlyph
  Checkbox: TGlyph
  ChevronDown: TGlyph
  ChevronsDown: TGlyph
  ChevronsUp: TGlyph
  Clipboard: TGlyph
  Copy: TGlyph
  Download: TGlyph
  Eye: TGlyph
  FileText: TGlyph
  Flag: TGlyph
  Flame: TGlyph
  Home: TGlyph
  Image: TGlyph
  ListTree: TGlyph
  Mic: TGlyph
  Pencil: TGlyph
  Plus: TGlyph
  RefreshCw: TGlyph
  SkipForward: TGlyph
  Snowflake: TGlyph
  Subtask: TGlyph
  Target: TGlyph
  Template: TGlyph
  Trash2: TGlyph
  Trophy: TGlyph
  X: TGlyph
}

export function createIconGlyphResolver<TGlyph>(icons: NamedGlyphIcons<TGlyph>): Readonly<Record<string, TGlyph>> {
  return {
    'arrows-move': icons.ArrowsMove,
    'calendar-event': icons.CalendarEvent,
    checkbox: icons.Checkbox,
    copy: icons.Copy,
    clipboard: icons.Clipboard,
    'chevrons-down': icons.ChevronsDown,
    'chevron-down': icons.ChevronDown,
    'chevrons-up': icons.ChevronsUp,
    download: icons.Download,
    eye: icons.Eye,
    flag: icons.Flag,
    archive: icons.Archive,
    'external-link': icons.ArrowUpRight,
    home: icons.Home,
    photo: icons.Image,
    file: icons.FileText,
    microphone: icons.Mic,
    'list-tree': icons.ListTree,
    plus: icons.Plus,
    pencil: icons.Pencil,
    refresh: icons.RefreshCw,
    'player-skip-forward': icons.SkipForward,
    snowflake: icons.Snowflake,
    target: icons.Target,
    flame: icons.Flame,
    trophy: icons.Trophy,
    template: icons.Template,
    trash: icons.Trash2,
    subtask: icons.Subtask,
    x: icons.X,
  }
}
