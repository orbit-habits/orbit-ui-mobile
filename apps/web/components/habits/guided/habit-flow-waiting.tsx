'use client'

import { useTranslations } from 'next-intl'
import { HABIT_CREATE_DOTS } from '@orbit/shared/utils'
import { PageSkeleton } from '@/components/kit/page-skeleton'
import { FlowTop } from '@/components/kit/top-bar'

/** The page of a new habit while its parts load: the real top line with its dots and close control, then the shape of the first step. */
export function HabitFlowWaiting({ onClose }: Readonly<{ onClose: () => void }>) {
  const t = useTranslations()
  return <PageSkeleton shape="flow" label={t('common.loading')}
    top={<FlowTop position={1} total={HABIT_CREATE_DOTS} progressLabel={t('habits.flow.progress', { position: 1, total: HABIT_CREATE_DOTS })} backLabel={t('habits.flow.back')} onClose={onClose} closeLabel={t('habits.flow.close')} />} />
}
