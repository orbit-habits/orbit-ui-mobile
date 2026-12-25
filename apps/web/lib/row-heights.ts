import type { NormalizedHabit } from '@orbit/shared/types/habit'
import { getHabitChecklistProgress, getHabitRowCleanDays } from '@orbit/shared/utils'
import { textLines, textWidth, type RowRoom, type TextFace } from './text-lines'

const NOTE_LINE = 1.1375
const TITLE_LINE = 1.28

const titleFace = (rem: number, weight = 500): TextFace => ({ family: 'sans', weight, size: rem, tracking: -0.01 })
const noteFace = (rem: number): TextFace => ({ family: 'sans', weight: 400, size: 0.8125 * rem })

function wordsHeight(titleLines: number, noteLines: number, rem: number) {
  return titleLines * TITLE_LINE * rem + (noteLines > 0 ? 1 + noteLines * NOTE_LINE * rem : 0)
}

const CELL_MARK = 38
const CELL_NOTE_GAP = 8
const CELL_NOTE_EM = 34

function noteRows(notes: readonly string[], width: number, rem: number) {
  if (width <= 0) return Math.min(1, notes.length)
  const face = noteFace(rem)
  const room = Math.min(width, CELL_NOTE_EM * face.size)
  let lines = 0
  let used = 0
  for (const note of notes) {
    const size = textWidth(note, face)
    if (lines > 0 && used + CELL_NOTE_GAP + size <= room) { used += CELL_NOTE_GAP + size; continue }
    lines += textLines(note, room, face)
    used = Math.min(size, room)
  }
  return lines
}

/** The height of a row of a choice: its words between a mark at the left and a circle at the right. The notes stand beside each other while they fit. */
export function choiceRowHeight({ title, notes = [], marked, indent = 0 }: Readonly<{ title: string; notes?: readonly string[]; marked: boolean; indent?: number }>, { width, rem }: RowRoom): number {
  const room = width === 0 ? 0 : Math.max(1, width - indent - CELL_MARK - (marked ? CELL_MARK : 0))
  return Math.max(50, 10 + wordsHeight(textLines(title, room, titleFace(rem)), noteRows(notes, room, rem), rem))
}

const NOTICE_SIDE = 32
const UNREAD_DOT = 15

/** The height of a notice: its title, its words, and one line for its age. */
export function noticeRowHeight({ title, body, isRead }: Readonly<{ title: string; body: string; isRead: boolean }>, { width, rem }: RowRoom): number {
  const room = Math.max(0, width - NOTICE_SIDE)
  const titleLines = textLines(title, room, titleFace(rem, isRead ? 400 : 600), { tail: isRead ? 0 : UNREAD_DOT })
  return Math.max(64, 32 + wordsHeight(titleLines, textLines(body, room, noteFace(rem)) + 1, rem))
}

const DAY_ROW_SIDE = 74

/** The height of a habit in the day of the calendar. */
export function dayHabitHeight({ title, timed }: Readonly<{ title: string; timed: boolean }>, { width, rem }: RowRoom): number {
  return Math.max(56, 16 + wordsHeight(textLines(title, Math.max(0, width - DAY_ROW_SIDE), titleFace(rem)), timed ? 1 : 0, rem))
}

const HOUR_TIME = 96
const CAPTION = 18.85

/** The height of the name of a day in the agenda, with the space above it, and of the line that says that the day is free. */
export function agendaDayHeight({ empty, wide }: Readonly<{ empty: boolean; wide: boolean }>): number {
  return (wide ? 44 : 26) + CAPTION + 4 + (empty ? CAPTION : 0)
}

/** The height of an hour of the agenda: its words beside its time. A name of more than one line has the line height of a text that a person reads. */
export function agendaHourHeight({ title, note }: Readonly<{ title: string; note?: string }>, { width, rem }: RowRoom): number {
  const room = Math.max(0, width - HOUR_TIME)
  const lines = textLines(title, room, titleFace(rem), { wholeWords: true })
  const words = lines > 1 ? lines * 1.4 * rem : TITLE_LINE * rem
  return Math.max(58, 16 + words + (note ? 1 + textLines(note, room, noteFace(rem)) * NOTE_LINE * rem : 0))
}

const LANE_TITLE: TextFace = { family: 'display', weight: 600, size: 21, tracking: -0.03 }

/** The height of a goal with the space above it. The first goal has no space above, and its flag has more room below the title. */
export function goalLaneHeight({ title, index, abandoned }: Readonly<{ title: string; index: number; abandoned: boolean }>, { width }: RowRoom): number {
  const lines = textLines(title, width, LANE_TITLE)
  return Math.max(48, lines * 25.2 + (index === 0 ? 34 : 0) + (abandoned ? 14 : 32) + CAPTION) + (index === 0 ? 0 : 44)
}

const HABIT_SIDE = 88
const HABIT_INDENT = 16
const HABIT_DISCLOSURE = 52
const HABIT_CONTROL = 52

function hasFacts({ habit, hasChildren }: HabitRowItem) {
  return hasChildren || Boolean(habit.dueTime || habit.description || habit.nextReminderAtUtc || habit.isOverdue && !habit.isCompleted)
    || habit.isBadHabit && (habit.isCompleted || habit.isLoggedInRange) || getHabitRowCleanDays(habit) !== null || Boolean(getHabitChecklistProgress(habit))
}

interface HabitRowItem {
  habit: NormalizedHabit
  depth: number
  hasChildren: boolean
}

/** The height of a row of the habit list with the space above it: a habit, or the heading of a group of dates. */
export function habitRowHeight({ gap, item }: Readonly<{ gap: number; item?: HabitRowItem }>, { width, rem }: RowRoom): number {
  if (!item) return gap + CAPTION
  const child = item.depth > 0
  const size = (child ? 0.875 : 1.0625) * rem
  const room = width === 0 ? 0 : Math.max(1, width - HABIT_SIDE - item.depth * HABIT_INDENT - (item.hasChildren ? HABIT_DISCLOSURE : 0))
  const lines = textLines(item.habit.title, room, { family: 'sans', weight: 500, size }, { wholeWords: true })
  const shown = item.hasChildren ? lines : Math.min(2, lines)
  const content = shown * 1.4 * size + (lines > 1 && hasFacts(item) ? 4 + NOTE_LINE * rem : 0)
  return gap + Math.max(child ? HABIT_CONTROL : 56, 8 + content)
}
