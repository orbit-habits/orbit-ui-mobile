'use client'

import { useTranslations } from 'next-intl'
import { RootNotificationHeader } from '@/components/navigation/root-notification-header'
import { useFlag } from '@/hooks/use-flag'
import { GuidedProgressLoading } from '../_components/guided-progress-overview'
import { WindowFigureLoading, WindowFrame } from '../_components/progress-window'

function CurrentProgressLoading() {
  const t = useTranslations()
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[740px] flex-col" data-progress-screen="overview" data-route-loading="">
      <RootNotificationHeader />
      <div className="flex min-w-0 flex-col gap-section-stack-gap px-screen-gutter py-4">
        <h1 className="sr-only" tabIndex={-1}>{t('progressScreen.title')}</h1>
        <WindowFrame title={t('progressScreen.sections.window')} statusText={t('progressScreen.loading')}>
          <WindowFigureLoading label={t('progressScreen.loading')} />
        </WindowFrame>
      </div>
    </div>
  )
}

export default function ProgressLoading() {
  return useFlag('orbit_guided_flows') ? <GuidedProgressLoading /> : <CurrentProgressLoading />
}
