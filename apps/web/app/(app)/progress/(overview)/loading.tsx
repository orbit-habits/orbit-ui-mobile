'use client'

import { useTranslations } from 'next-intl'
import { WindowFigureLoading, WindowFrame } from '../_components/progress-window'

export default function ProgressLoading() {
  const t = useTranslations()
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[740px] flex-col gap-section-stack-gap px-screen-gutter py-4" data-progress-screen="overview">
      <h1 className="sr-only" tabIndex={-1}>{t('progressScreen.title')}</h1>
      <WindowFrame title={t('progressScreen.sections.window')} statusText={t('progressScreen.loading')}>
        <WindowFigureLoading label={t('progressScreen.loading')} />
      </WindowFrame>
    </div>
  )
}
