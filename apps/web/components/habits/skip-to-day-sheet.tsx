'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { getAccountDay, getTomorrowDateString } from '@orbit/shared/utils'
import { SkipForward } from '@/components/ui/icons'
import { DateField } from '@/components/ui/date-field'
import { Sheet } from '@/components/ui/sheet'
import { useSheetHost } from '@/hooks/use-sheet-host'
import { useProfile } from '@/hooks/use-profile'

export interface SkipToDaySheetProps {
  open: boolean
  today?: string
  /** The title of the sheet. The selection keeps "Skip to when?". */
  title?: string
  /** The label of the first way. The selection keeps "Next occurrence". */
  firstWayLabel?: string
  onClose: () => void
  onSkipNextOccurrence: () => void
  onSkipToDate: (toDate: string) => void
}

export function SkipToDaySheet({ open, ...rest }: Readonly<SkipToDaySheetProps>) {
  return open ? <SkipToDaySheetOpen {...rest} /> : null
}

function SkipToDaySheetOpen({
  today,
  title,
  firstWayLabel,
  onClose,
  onSkipNextOccurrence,
  onSkipToDate,
}: Readonly<Omit<SkipToDaySheetProps, 'open'>>) {
  const t = useTranslations()
  const { profile } = useProfile()
  const { sheetRef, closeSheet } = useSheetHost()
  const nextOccurrenceRef = useRef<HTMLButtonElement>(null)
  const [openedAt] = useState(() => new Date())
  const minDate = getTomorrowDateString(today ?? getAccountDay(openedAt, profile?.timeZone ?? undefined))

  return (
    <Sheet
      ref={sheetRef}
      open
      title={title ?? t('habits.bulkSkip.title')}
      initialFocus={nextOccurrenceRef}
      onClose={onClose}
    >
      <div className="flex min-w-0 flex-col gap-4">
        <button
          ref={nextOccurrenceRef}
          type="button"
          className="k-tool k-press self-start"
          onClick={() => closeSheet(() => {
            onClose()
            onSkipNextOccurrence()
          })}
        >
          <SkipForward size={20} strokeWidth={1.8} aria-hidden="true" />
          {firstWayLabel ?? t('habits.bulkSkip.nextOccurrence')}
        </button>
        <DateField
          value=""
          placeholder={t('habits.bulkSkip.pickDay')}
          minDate={minDate}
          onChange={(toDate) => {
            if (!toDate) return
            closeSheet(() => {
              onClose()
              onSkipToDate(toDate)
            })
          }}
        />
      </div>
    </Sheet>
  )
}
