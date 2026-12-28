import { useState } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { SkipToDaySheetProps } from '@orbit/shared/contracts/overlay'
import { getAccountDay, getTomorrowDateString } from '@orbit/shared/utils'
import { SkipForward } from '@/components/ui/icons'
import { ToolPill } from '@/components/kit/tool-pill'
import { DateField } from '@/components/ui/date-field'
import { Sheet, useSheetHost } from '@/components/ui/sheet'
import { useProfile } from '@/hooks/use-profile'


export function SkipToDaySheet({ open, ...rest }: Readonly<SkipToDaySheetProps>) {
  return open ? <SkipToDaySheetOpen {...rest} /> : null
}

function SkipToDaySheetOpen({
  today,
  picksDay = true,
  title,
  firstWayLabel,
  onClose,
  onSkipNextOccurrence,
  onSkipToDate,
}: Readonly<Omit<SkipToDaySheetProps, 'open'>>) {
  const { t } = useTranslation()
  const { profile } = useProfile()
  const { sheetRef, closeSheet } = useSheetHost()
  const [openedAt] = useState(() => new Date())
  const minDate = getTomorrowDateString(today ?? getAccountDay(openedAt, profile?.timeZone ?? undefined))

  const chooseNextOccurrence = () => {
    const finish = () => {
      onClose()
      onSkipNextOccurrence()
    }
    closeSheet(finish, finish)
  }

  const chooseDate = (toDate: string) => {
    if (!toDate) return
    const finish = () => {
      onClose()
      onSkipToDate(toDate)
    }
    closeSheet(finish, finish)
  }

  return (
    <Sheet ref={sheetRef} open title={title ?? t('habits.bulkSkip.title')} onClose={onClose}>
      <View style={{ gap: 16 }}>
        <ToolPill icon={SkipForward} onPress={chooseNextOccurrence}>
          {firstWayLabel ?? t('habits.bulkSkip.nextOccurrence')}
        </ToolPill>
        {picksDay ? (
          <DateField
            value=""
            placeholder={t('habits.bulkSkip.pickDay')}
            minDate={minDate}
            onChange={chooseDate}
          />
        ) : null}
      </View>
    </Sheet>
  )
}
