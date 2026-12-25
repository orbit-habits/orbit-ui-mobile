import { getHabitChecklistProgress, getHabitRowCleanDays, getHabitRowTypeLabelKey, HABIT_ROW_DESCRIPTION_MIN_WIDTH, HABIT_ROW_META_TOKEN_GAP, type HabitCardTranslationAdapter } from '@orbit/shared/utils'
import { PersonalText } from '@/components/ui/personal-text'
import { ListChecks } from '@/components/ui/icons'
import type { ReactNode } from 'react'
import type { NormalizedHabit } from '@orbit/shared/types/habit'

/** Inline meta token rendered between dots in the row's meta strip.
 *  String tokens follow the row body's interaction color; tagged tokens get status color. */
export type HabitRowMetaToken =
  | string
  | { kind: 'overdue'; label: string }
  | { kind: 'bad'; label: string }
  | { kind: 'future'; label: string }
  | { kind: 'date-status'; label: string }
  | { kind: 'type'; label: string }
  | { kind: 'checklist'; label: string; done: number; total: number }

export function buildHabitRowMetaTokens(habit: NormalizedHabit, meta: HabitRowMetaToken[], t: HabitCardTranslationAdapter): HabitRowMetaToken[] {
  const checklist = getHabitChecklistProgress(habit)
  const cleanDays = getHabitRowCleanDays(habit)
  return [
    ...(getHabitRowTypeLabelKey(habit) === 'habits.rowTypeTask' ? [{ kind: 'type' as const, label: t('habits.rowTypeTask') }] : []),
    ...(cleanDays === null ? [] : [t('habits.cleanDays', { count: cleanDays })]),
    ...meta,
    ...(checklist ? [{ kind: 'checklist' as const, ...checklist, label: `${t('habits.form.checklist')}, ${t('habits.rowProgress', checklist)}` }] : []),
  ]
}

export type HabitRowTitleSize = 'md' | 'sm'
export type HabitRowTitleTone = 'fg1' | 'fg2' | 'meta'

/** The text of the description, and the id that names it for a screen reader. */
export interface HabitRowDescription { id: string; text: string }

interface HabitRowContentProps {
  habit: NormalizedHabit
  titleSize: HabitRowTitleSize
  titleTone: HabitRowTitleTone
  expanded?: boolean
  fullTitle?: boolean
  description?: HabitRowDescription
  largeText?: boolean
  typeOnSupportingLine?: boolean
  visibleMeta: HabitRowMetaToken[]
  hiddenNextDueLabel?: string
}

export function HabitRowContent({
  habit,
  titleSize,
  titleTone,
  expanded = false,
  fullTitle = false,
  description,
  largeText = false,
  typeOnSupportingLine = false,
  visibleMeta,
  hiddenNextDueLabel,
}: Readonly<HabitRowContentProps>) {
  return (
    <div data-habit-row-title-block="" className="flex-1 min-w-0 flex flex-col" style={{ gap: 4 }}>
      <TitleText expanded={expanded} unclamped={fullTitle} title={habit.title} size={titleSize} tone={titleTone} />
      {typeOnSupportingLine ? null : <MetaStrip tokens={visibleMeta} description={description} largeText={largeText} />}
      {hiddenNextDueLabel === undefined ? null : <span className="sr-only">{hiddenNextDueLabel}</span>}
    </div>
  )
}

interface TitleTextProps {
  expanded?: boolean
  unclamped?: boolean
  title: string
  size: HabitRowTitleSize
  tone: HabitRowTitleTone
}

function TitleText({ title, size, tone, expanded, unclamped }: Readonly<TitleTextProps>) {
  const text = <PersonalText expanded={expanded} unclamped={unclamped} flush size={size} weight={500} leading="readable" tone={tone === 'meta' ? undefined : tone}>{title}</PersonalText>
  return tone === 'meta' ? <span className="min-w-0 text-[var(--habit-row-meta-color)]">{text}</span> : text
}

interface MetaStripProps {
  tokens: HabitRowMetaToken[]
  description?: HabitRowDescription
  largeText?: boolean
  supportingLine?: boolean
}

const isChecklist = (token: HabitRowMetaToken) => typeof token !== 'string' && token.kind === 'checklist'

/** The one quiet line of a row: its facts, then its description, which ends in an ellipsis. It wraps only at a large text size. */
export function MetaStrip({ tokens, description, largeText = false, supportingLine = false }: Readonly<MetaStripProps>) {
  const shown = tokens.filter((token) => typeof token === 'string' || token.kind !== 'type')
  if (shown.length === 0 && !description) return null
  const cut = supportingLine && !largeText ? shown.map(isChecklist).lastIndexOf(false) : -1
  return (
    <span
      data-habit-row-meta=""
      aria-hidden="true"
      className={`habit-row-meta flex min-w-0 items-center ${largeText ? 'flex-wrap' : 'overflow-hidden whitespace-nowrap'}`}
      style={{
        gap: HABIT_ROW_META_TOKEN_GAP,
        fontFamily: 'var(--font-sans)',
        fontSize: '0.8125rem',
        lineHeight: 1.4,
      }}
    >
      {shown.map((token, i) => (
        <span key={metaTokenKey(token, i)} data-habit-row-meta-token="" className={`inline-flex items-center gap-[4px] ${largeText || i === cut ? 'min-w-0 max-w-full shrink' : 'shrink-0'}`}>
          {renderMetaToken(token, largeText, i === cut)}
          {i < shown.length - 1 || description ? <span className="shrink-0">·</span> : null}
        </span>
      ))}
      {description ? <span id={description.id} data-habit-row-description="" className="max-w-full shrink-[1000] truncate"
        style={{ minWidth: HABIT_ROW_DESCRIPTION_MIN_WIDTH }}>{description.text}</span> : null}
    </span>
  )
}

function metaTokenKey(token: HabitRowMetaToken, index: number): string {
  if (typeof token === 'string') return `s:${index}:${token}`
  return `${token.kind}:${index}`
}

function renderMetaToken(token: HabitRowMetaToken, largeText: boolean, cut: boolean): ReactNode {
  const fit = cut ? 'min-w-0 truncate' : largeText ? 'min-w-0 [overflow-wrap:anywhere]' : undefined
  if (typeof token === 'string') return <span className={fit}>{token}</span>
  if (token.kind === 'type') return <span data-habit-row-type="">{token.label}</span>
  if (token.kind === 'checklist') return <span data-habit-row-checklist="" className="inline-flex shrink-0 items-center gap-[4px] whitespace-nowrap">
    <ListChecks size={largeText ? 24 : 16} strokeWidth={1.5} aria-hidden="true" focusable="false" />
    <span>{`${token.done}/${token.total}`}</span>
  </span>
  const color = token.kind === 'overdue'
    ? 'var(--status-overdue-text)'
    : token.kind === 'bad'
      ? 'var(--fg-2)'
      : undefined
  return <span data-habit-row-meta-state={token.kind} className={fit}
    style={color ? { color, fontWeight: 500 } : {}}>{token.label}</span>
}
