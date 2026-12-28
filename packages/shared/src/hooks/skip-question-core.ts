import { askWhatToSkip, requestSkip, type SkipQuestion, type SkipRequest } from '../stores/skip-question-store'
import type { HabitsFilter, NormalizedHabit } from '../types/habit'
import { childrenReader, getFriendlyErrorMessage } from '../utils'
import { chooseSkipItem, habitsThatLeave, isSkipItemChosen, skipQuestionItems } from '../utils/skip-question'
import type { StateHook } from './state-adapter'

export interface SkipChoice {
  ids: readonly string[]
  /** The chosen habits with no open sub-habit that stays. */
  leaving: readonly string[]
}

export interface SkipWithQuestionInput {
  habit: NormalizedHabit
  getChildren: (id: string) => readonly NormalizedHabit[]
  date: string
  today: string
  isSettled?: (id: string) => boolean
  /** Runs before the question opens. */
  onAsk?: () => void
  /** Runs before the write, when the person knows what to skip. */
  onStart?: (choice: SkipChoice) => void
  skipOne: (habitId: string) => Promise<unknown>
  skipGroup: (habitIds: readonly string[]) => Promise<unknown>
}

/** Skips a habit at once, or first asks what to skip when it holds open sub-habits. Gives false when the person closed the question. */
export async function skipWithQuestion({ habit, getChildren, date, today, isSettled, onAsk, onStart, skipOne, skipGroup }: SkipWithQuestionInput): Promise<boolean> {
  const items = skipQuestionItems(habit, getChildren, { date, today, isSettled })
  if (items.length > 1) onAsk?.()
  const ids = items.length === 1 ? [habit.id] : await askWhatToSkip(items)
  if (!ids || ids.length === 0) return false
  onStart?.({ ids, leaving: habitsThatLeave(items, new Set(ids)) })
  if (ids.length === 1) await skipOne(ids[0]!)
  else await skipGroup(ids)
  return true
}

interface SkipGroupItem { habitId: string; date: string }

export interface SkipGroupInput {
  items: SkipGroupItem[]
  write: (items: SkipGroupItem[]) => Promise<{ results: readonly { habitId: string; status: string }[] }>
  showError: (message: string) => void
  t: (key: string, values?: Record<string, string | number | Date>) => string
}

/** Writes the skip of a group as one request with one undo. Says how many stayed, and gives their ids. */
export async function writeSkipGroup({ items, write, showError, t }: SkipGroupInput): Promise<string[]> {
  try {
    const { results } = await write(items)
    const saved = new Set(results.flatMap(({ habitId, status }) => status === 'Success' ? [habitId] : []))
    const failed = items.flatMap(({ habitId }) => saved.has(habitId) ? [] : [habitId])
    if (failed.length > 0) showError(t('habits.skipQuestion.failed', { count: failed.length }))
    return failed
  } catch (error) {
    showError(getFriendlyErrorMessage(error, t, 'undo.skipFailed'))
    return items.map(({ habitId }) => habitId)
  }
}

interface AnswerSkipRequestInput extends Pick<SkipGroupInput, 'write' | 'showError' | 't'> {
  request: SkipRequest
  day: Parameters<typeof childrenReader>[0]
  skipOne: (item: SkipGroupItem) => Promise<unknown>
}

/** The day that holds each sub-habit that a skip on this date can touch. */
export function skipDayFilter(date: string): HabitsFilter {
  return { dateFrom: date, dateTo: date, includeOverdue: true, includeGeneral: true }
}

/** Asks for one request with the day that the host read, writes the answer, and closes the request. */
export async function answerSkipRequest({ request, day, skipOne, write, showError, t }: AnswerSkipRequestInput): Promise<void> {
  const { date } = request
  let written = true
  const answered = await skipWithQuestion({
    ...request,
    getChildren: childrenReader(day),
    skipOne: (habitId) => skipOne({ habitId, date }).catch(() => { written = false }),
    skipGroup: async (habitIds) => { written = (await writeSkipGroup({ items: habitIds.map((habitId) => ({ habitId, date })), write, showError, t })).length === 0 },
  })
  request.done(answered && written)
}

/** Skips a habit from outside of Today. A habit with sub-habits goes to the host, which asks first. Gives true when the skip is written. */
export function skipFromOutside(input: Omit<SkipRequest, 'done'>, skipOne: (item: SkipGroupItem) => Promise<unknown>): Promise<boolean> {
  if (input.habit.hasSubHabits) return requestSkip(input)
  return skipOne({ habitId: input.habit.id, date: input.date }).then(() => true, () => false)
}

/** The state of the window. The first step holds three ways, and the second one lists all the levels to choose from. */
export function createUseSkipQuestionSheet(useState: StateHook) {
  return function useSkipQuestionSheet({ items }: Pick<SkipQuestion, 'items'>) {
    const [picking, setPicking] = useState(false)
    const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set<string>())
    const everyId = items.flatMap(({ id, skips }) => skips ? [id] : [])
    return {
      picking,
      setPicking,
      name: items[0]?.title ?? '',
      everyId,
      onlyId: everyId.slice(0, 1),
      chosenIds: everyId.filter((id) => chosen.has(id)),
      rows: items.map((item, index) => ({ item, checked: isSkipItemChosen(items, chosen, index), onChange: (checked: boolean) => setChosen((now) => chooseSkipItem(items, now, index, checked)) })),
    }
  }
}
