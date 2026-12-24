import { getHabitChecklistProgress, getHabitRowCleanDays, getHabitRowTypeLabelKey, HABIT_ROW_META_TOKEN_GAP, stripInlineMarkdown, type HabitCardTranslationAdapter } from '@orbit/shared/utils'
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

interface HabitRowContentProps {
  habit: NormalizedHabit
  titleSize: HabitRowTitleSize
  titleTone: HabitRowTitleTone
  expanded?: boolean
  fullTitle?: boolean
  descriptionId?: string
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
  descriptionId,
  largeText = false,
  typeOnSupportingLine = false,
  visibleMeta,
  hiddenNextDueLabel,
}: Readonly<HabitRowContentProps>) {
  const description = stripInlineMarkdown(habit.description ?? '')
  return (
    <div data-habit-row-title-block="" className="flex-1 min-w-0 flex flex-col" style={{ gap: 4 }}>
      <TitleText expanded={expanded} unclamped={fullTitle} title={habit.title} size={titleSize} tone={titleTone} />
      {description ? <span id={descriptionId} aria-hidden={descriptionId ? true : undefined} data-habit-row-description=""
        className={`habit-row-description min-w-0 overflow-hidden ${largeText ? 'line-clamp-2' : 'block whitespace-nowrap text-ellipsis'}`}
        style={{ fontFamily: 'var(--font-sans)', fontSize: '0.875rem', fontWeight: 400, lineHeight: 1.55, overflowWrap: 'anywhere' }}>
        {description}
      </span> : null}
      {typeOnSupportingLine ? null : <MetaStrip tokens={visibleMeta} largeText={largeText} />}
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
  const text = <PersonalText expanded={expanded} unclamped={unclamped} size={size} weight={500} leading="readable" tone={tone === 'meta' ? undefined : tone}>{title}</PersonalText>
  return tone === 'meta' ? <span className="min-w-0 text-[var(--habit-row-meta-color)]">{text}</span> : text
}

interface MetaStripProps {
  tokens: HabitRowMetaToken[]
  largeText?: boolean
  supportingLine?: boolean
}

export function MetaStrip({ tokens, largeText = false, supportingLine = false }: Readonly<MetaStripProps>) {
  const wrapDateStatus = largeText || supportingLine
  if (!tokens.some((token) => typeof token === 'string' || token.kind !== 'type')) return null
  return (
    <span
      data-habit-row-meta=""
      aria-hidden="true"
      className="habit-row-meta flex min-w-0 flex-wrap items-center"
      style={{
        gap: HABIT_ROW_META_TOKEN_GAP,
        fontFamily: 'var(--font-sans)',
        fontSize: '0.8125rem',
        lineHeight: 1.4,
      }}
    >
      {tokens.filter((token) => typeof token === 'string' || token.kind !== 'type').map((token, i, shown) => (
        <span key={metaTokenKey(token, i)} data-habit-row-meta-token="" className={`inline-flex items-center gap-[4px] ${wrapDateStatus && typeof token !== 'string' && token.kind === 'date-status' ? 'min-w-0 max-w-full shrink whitespace-normal' : 'shrink-0 whitespace-nowrap'}`}>
          {renderMetaToken(token, largeText, wrapDateStatus)}
          {i < shown.length - 1 && <span>·</span>}
        </span>
      ))}
    </span>
  )
}

function metaTokenKey(token: HabitRowMetaToken, index: number): string {
  if (typeof token === 'string') return `s:${index}:${token}`
  return `${token.kind}:${index}`
}

function renderMetaToken(token: HabitRowMetaToken, largeText: boolean, wrapDateStatus: boolean): ReactNode {
  if (typeof token === 'string') return token
  if (token.kind === 'type') return <span data-habit-row-type="">{token.label}</span>
  if (token.kind === 'checklist') return <span data-habit-row-checklist="" className="inline-flex shrink-0 items-center gap-[4px] whitespace-nowrap">
    <ListChecks size={largeText ? 24 : 16} strokeWidth={1.5} aria-hidden="true" focusable="false" />
    <span>{`${token.done}/${token.total}`}</span>
  </span>
  const color = token.kind === 'overdue'
    ? 'var(--status-overdue-text)'
    : token.kind === 'bad'
      ? 'var(--status-bad-text)'
      : undefined
  return <span data-habit-row-meta-state={token.kind}
    className={wrapDateStatus && token.kind === 'date-status' ? 'min-w-0 [overflow-wrap:anywhere]' : undefined}
    style={color ? { color, fontWeight: 500 } : {}}>{token.label}</span>
}
