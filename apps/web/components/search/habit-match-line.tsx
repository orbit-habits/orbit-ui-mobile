'use client'

import { Fragment } from 'react'
import { PersonalText } from '@/components/ui/personal-text'
import { useTranslations } from 'next-intl'
import { buildSearchMatchLines } from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'

/** Where the query matched: the place in plain words, and the matching words when the match is in a text. */
export function HabitMatchLine({ habit, query }: Readonly<{ habit: NormalizedHabit; query: string }>) {
  const t = useTranslations()
  return buildSearchMatchLines(query, habit, t).map((match) => (
    <Fragment key={match.id}>{' '}<small aria-label={match.text} className="flex min-w-0 flex-wrap gap-x-1 text-[13px] text-[var(--fg-3)]">
      <span data-habit-row-meta-token="">{match.label}</span>
      {match.fragment !== null && <span className="min-w-0 text-[var(--fg-2)]"><PersonalText>{match.fragment}</PersonalText></span>}
    </small></Fragment>
  ))
}
