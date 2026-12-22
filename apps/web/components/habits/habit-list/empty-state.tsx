'use client'

import { IconButton } from '@/components/ui/icon-button'
import { RefreshCw } from '@/components/ui/icons'
import { OrbitHop } from '@/components/ui/orbit-hop'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { orbitMascotHeight } from '@orbit/shared/contracts/brand'

import { SPACING, TOUCH_TARGET_MIN } from '@orbit/shared/theme'

import { ActionRow } from '@/components/ui/action-row'

import { PillButton } from '@/components/ui/pill-button'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from 'next-intl'
import { OfflineRefusal } from '@/components/ui/offline-refusal'
import { HABIT_FREQUENCY_FILTER_OPTIONS } from '@orbit/shared/utils/habit-frequency-filter'
import type { HabitFrequencyFilter } from '@orbit/shared/stores'
import { useUIStore } from '@/stores/ui-store'
import { useIsWideDesktop } from '@/hooks/use-is-desktop'
import { useFlag } from '@/hooks/use-flag'

const SECONDARY_ACTION_STYLE = {
  fontFamily: 'var(--font-sans)',
  fontSize: 14,
  fontWeight: 500,
  minHeight: TOUCH_TARGET_MIN,
  minWidth: TOUCH_TARGET_MIN,
  padding: "var(--orbit-space-12) var(--orbit-space-16)",
  margin: "calc(-1 * var(--orbit-space-4)) var(--orbit-space-0)",
  textDecoration: 'underline',
  textUnderlineOffset: 4,
  textDecorationThickness: 1,
  textDecorationColor: 'var(--hairline-strong)',
} as const

interface HabitListEmptyStateProps {
  title: string
  description: string
  actionIcon?: 'refresh'
  actionLabel?: string
  onAction?: () => void
  createRefusal?: boolean
  askAstraLabel?: string
  onAskAstra?: () => void
  variant?: 'primary' | 'secondary'
}

export function HabitListEmptyState({
  title,
  description,
  actionIcon,
  actionLabel,
  onAction,
  createRefusal,
  askAstraLabel,
  onAskAstra,
  variant = 'primary',
}: Readonly<HabitListEmptyStateProps>) {
  const t = useTranslations()
  const mascotSize = useStateMascotSize()
  const wide = useIsWideDesktop()
  const isAstraPrompt = variant === 'primary'
  const hasDistinctDescription =
    Boolean(description) && description !== title
  const showAstraAction = isAstraPrompt && Boolean(askAstraLabel) && Boolean(onAskAstra)
  const showActions = showAstraAction || (isAstraPrompt && Boolean(actionLabel))

  return (
    <div
      className="flex flex-col items-center justify-center text-center"
      style={{ padding: "var(--orbit-space-64) var(--orbit-space-32)", gap: 16 }}
    >
      <OrbitMascot size={mascotSize} />
      <div
        style={{
          fontFamily: 'var(--font-sans)',
          fontSize: 20,
          fontWeight: 500,
          color: 'var(--fg-1)',
          textWrap: 'balance',
        }}
      >
        {title}
      </div>
      {hasDistinctDescription && (
        <div
          className="max-w-[300px] max-lg:max-w-[calc(100%-120px)]"
          style={{
            fontFamily: 'var(--font-sans)',
            fontSize: 16,
            color: 'var(--fg-2)',
            lineHeight: 1.5,
            textWrap: 'pretty',
          }}
        >
          {description}
        </div>
      )}
      {showActions ? (
        <div
          className="flex w-full max-w-[300px] flex-col items-stretch"
          style={{ marginTop: SPACING.s8, gap: 12 }}
        ><ActionRow align="center">
          {actionLabel && (
            <PillButton
              variant="ghost"

              onClick={onAction}

            >
              {actionLabel}
            </PillButton>
          )}
          {showAstraAction && askAstraLabel && (
            <PillButton
              variant={wide ? 'secondary' : 'primary'}
            onClick={onAskAstra}

            >
              {askAstraLabel}
            </PillButton>
          )}
        </ActionRow></div>
      ) : (
        actionLabel && (
          actionIcon ? <IconButton label={actionLabel} onClick={onAction}><RefreshCw size={20} aria-hidden="true" /></IconButton> : <button
            type="button"
            onClick={onAction}
            className="touch-target inline-flex items-center justify-center rounded-full overflow-hidden whitespace-nowrap appearance-none border-0 bg-transparent cursor-pointer text-[var(--fg-1)] hover:bg-[var(--bg-hover)] active:bg-[var(--bg-hover)] transition-[background-color] duration-[var(--dur-hover-control)] ease-[var(--ease-standard)]"
            style={SECONDARY_ACTION_STYLE}
          >
            {actionLabel}
          </button>
        )
      )}
      <div aria-live="polite" aria-atomic="true" className="w-full max-w-[300px]">
        {createRefusal ? <OfflineRefusal icon="create" title={t('offline.create.title')} reason={t('offline.create.reason')} /> : null}
      </div>
    </div>
  )
}

/** The completed day: Orbit in Feliz. With the guided flows on, it draws at the state size and hops once while the celebration of the completed day is the active one, and never on a later visit. With them off, it draws at 96 with no hop. */
export function HabitListAllDone({ onSeeUpcoming }: Readonly<{ onSeeUpcoming?: () => void }>) {
  const t = useTranslations()
  const guided = useFlag('orbit_guided_flows')
  const stateSize = useStateMascotSize()
  const mascotSize = guided ? stateSize : 96
  const celebrating = useUIStore((state) => state.activeCelebration?.kind === 'all-done')
  return (
    <div data-testid="habit-list-all-done" className="flex min-w-0 flex-col items-center text-center" style={{ gap: 24, padding: 'var(--orbit-space-48) var(--orbit-space-24)' }}>
      <div data-testid="completed-day-mark" className="relative flex shrink-0 items-center justify-center" style={{ width: mascotSize, height: orbitMascotHeight(mascotSize) }} aria-hidden="true">
        {guided ? <OrbitHop active={celebrating} className="flex"><OrbitMascot size={mascotSize} state="feliz" /></OrbitHop> : <OrbitMascot size={mascotSize} state="feliz" />}
      </div>
      <div className="flex min-w-0 flex-col items-center" style={{ gap: 8 }}>
        <p style={{ fontFamily: 'var(--font-display)', fontSize: 22, lineHeight: 1.2, fontWeight: 500, letterSpacing: '-0.02em', color: 'var(--fg-1)', textWrap: 'pretty' }}>
          {t('habits.allDoneToday')}
        </p>
        <p className="max-lg:max-w-[calc(100%-120px)]" style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--fg-2)', textWrap: 'pretty' }}>
          {t('habits.allDoneHint')}
        </p>
      </div>
      {onSeeUpcoming ? (
        <PillButton variant="ghost" size="sm" onClick={onSeeUpcoming}>
          {t('habits.seeUpcoming')}
        </PillButton>
      ) : null}
    </div>
  )
}

export function HabitListNothingOpen() {
  const t = useTranslations()
  return <p style={{ fontSize: 14, lineHeight: 1.55, color: 'var(--fg-3)', textWrap: 'pretty' }}>{t('habits.nothingOpen')}</p>
}

export function HabitListFrequencyEmptyState({ frequencyUnit }: Readonly<{ frequencyUnit: HabitFrequencyFilter }>) {
  const t = useTranslations()
  const option = HABIT_FREQUENCY_FILTER_OPTIONS.find(({ value }) => value === frequencyUnit)!
  return <HabitListEmptyState
    title={t(option.labelKey)} description={t('habits.nothingOpen')}
    actionLabel={t('common.all')}
    onAction={() => useUIStore.getState().setFilters({ frequencyUnit: undefined })}
  />
}

/** `grouped` makes every unit decoration, for a region whose parent already announces the load. */
export function HabitListSkeleton({ grouped }: Readonly<{ grouped?: boolean }> = {}) {
  const t = useTranslations()

  return (
    <div className="flex flex-col gap-3 px-4" aria-busy={grouped ? undefined : true}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Skeleton key={i} variant="habit-row" {...(grouped ? { grouped: true as const } : { label: t('common.loading') })} />
      ))}
    </div>
  )
}
