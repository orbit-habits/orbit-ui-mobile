'use client'

import type { FreezeBankProps } from '@orbit/shared/contracts/display'
import { Fact, Facts } from '@/components/kit/facts'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { Skeleton } from '@/components/ui/skeleton'
import { LegendKeys } from './streak-strip'

/** The keys of the strip, the numbers and the rows of the streak, with the parts of Sequência. While the freezes load, the same parts wait under one skeleton. */
export function StreakFacts(props: Readonly<FreezeBankProps>) {
  const loading = props.loadingLabel !== undefined
  const { words } = props
  const protectedDays = props.protectedDays.map((day) => day.dateLabel).join(', ')
  return (
    <div data-streak-facts="" className="flex min-w-0 flex-col gap-4">
      <LegendKeys />
      <div className="relative min-w-0" role={loading ? 'status' : undefined} aria-busy={loading || undefined} aria-label={props.loadingLabel}>
      <div inert={loading || undefined} aria-hidden={loading || undefined} className={`flex min-w-0 flex-col gap-4${loading ? ' invisible' : ''}`}>
        <Facts>
          <Fact value={String(props.longestValue)} label={props.longestLabel} />
          <Fact value={`${props.banked} / ${props.ceiling}`} label={words.bankedLabel} />
          <Fact value={String(props.usedThisMonth)} label={words.usedLabel} />
        </Facts>
        <SettingsGroup>
          <ListRow placement="column" textMode="label" readOnly title={props.tierLabel} value={props.tierValue} />
          <ListRow placement="column" textMode="label" readOnly title={words.protectedLabel} value={protectedDays || words.protectedEmpty} />
          {props.banked < props.ceiling ? <ListRow placement="column" textMode="label" readOnly title={words.nextLabel} value={words.nextFreezeProgress} /> : null}
        </SettingsGroup>
      </div>
      {loading ? <div className="pointer-events-none absolute inset-0"><Skeleton variant="fill" grouped /></div> : null}
      </div>
    </div>
  )
}
