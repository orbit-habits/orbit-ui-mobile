'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { deriveStreakRepairState, extractBackendStatus, formatStreakRepairDates, getStreakRepairErrorMessageKey } from '@orbit/shared/utils'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import { captureGuidedFlowCompleted } from '@/lib/posthog'
import type { useRepairStreak } from '@/hooks/use-gamification'

interface StreakMendProps {
  state: ReturnType<typeof deriveStreakRepairState>
  repair: ReturnType<typeof useRepairStreak>
  onDone: (count: number) => void
  onLater: () => void
}

/** The question "repair the streak?". Keyboard focus moves to its title when it opens, so a screen reader reads the question first. */
export function StreakMend({ state, repair, onDone, onLater }: Readonly<StreakMendProps>) {
  const t = useTranslations()
  const locale = useLocale()
  const router = useRouter()
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => { root.current?.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true }) }, [])
  const status = extractBackendStatus(repair.error)
  const repairNow = () => {
    if (repair.isPending) return
    repair.mutate(state.dates, { onSuccess: (info) => { captureGuidedFlowCompleted('streak_repair', 1, false); onDone(info.currentStreak) } })
  }
  return (
    <div ref={root} style={{ display: 'contents' }}>
      <MomentScreen
        bar={false}
        top={<TopBar onBack={() => router.replace('/progress')} backLabel={t('progressScreen.back')} />}
        scene={{ act: 'frost', options: { target: 'sky', thaw: true } }}
        title={t('progressScreen.streak.repairFlow.question', { count: state.count })}
        line={t('progressScreen.streak.repairFlow.line', { count: state.count, dates: formatStreakRepairDates(state.dates, locale) })}
        ways={<><PillButton loading={repair.isPending} onClick={repairNow}>{t('progressScreen.streak.repairFlow.repair')}</PillButton><PillButton variant="ghost" onClick={onLater}>{t('progressScreen.streak.repairFlow.notNow')}</PillButton></>}
      >
        {repair.isError && status !== 409 ? <ErrorText>{t(getStreakRepairErrorMessageKey(status))}</ErrorText> : null}
      </MomentScreen>
    </div>
  )
}
