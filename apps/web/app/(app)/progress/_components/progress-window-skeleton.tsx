'use client'

// WHY: A prefetch of a linked route loads its loading boundary, so `/` pays for each import here. This module imports no Progresso screen code. https://nextjs.org/docs/app/getting-started/linking-and-navigating#prefetching
import { useId, type ReactNode, type Ref } from 'react'
import { useTranslations } from 'next-intl'
import type { OrbitLookTarget } from '@orbit/shared/contracts/brand'
import { RootNotificationHeader } from '@/components/navigation/root-notification-header'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { Skeleton } from '@/components/ui/skeleton'
import { StatTile } from '@/components/ui/stat-tile'

export function WindowFigureGrid({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="flex flex-wrap gap-4">{children}</div>
}

export function WindowFigureLoading({ label }: Readonly<{ label: string }>) {
  const t = useTranslations()
  return (
    <div role="progressbar" aria-busy="true" aria-label={label} className="flex flex-col gap-3">
      <Skeleton variant="bar-chart" grouped />
      <WindowFigureGrid>
        {(['completionRate', 'activeDays', 'bestWeekday'] as const).map((key) => <div key={key} aria-hidden="true" className="flex flex-1" style={{ minWidth: 'max-content' }}><StatTile state="loading" loadingLabel={label} label={t(`progressScreen.window.${key}`)} /></div>)}
      </WindowFigureGrid>
      <Skeleton variant="habit-row" grouped />
    </div>
  )
}

export function WindowFrame({ children, title, statusText = '' }: Readonly<{ children: ReactNode; title: string; statusText?: string }>) {
  const headingId = useId()
  return (
    <section className="flex flex-col gap-section-title-gap" aria-labelledby={headingId}>
      <h2 id={headingId} className="text-[20px] font-medium text-[var(--fg-1)]">{title}</h2>
      <p role="status" aria-live="polite" className="sr-only">{statusText}</p>
      {children}
    </section>
  )
}

export function ProgressOrbitFrame({ children, mascotRef, lookAt = null }: Readonly<{
  children?: ReactNode
  mascotRef?: Ref<HTMLSpanElement>
  lookAt?: OrbitLookTarget | null
}>) {
  const size = useStateMascotSize()
  return (
    <div data-progress-orbit="" className="flex flex-col items-center gap-3 text-center">
      <span ref={mascotRef} aria-hidden="true"><OrbitMascot size={size} state="parado" lookAt={lookAt} /></span>
      {children}
    </div>
  )
}

export function GuidedProgressFrame({ children, routeLoading }: Readonly<{ children: ReactNode; routeLoading?: boolean }>) {
  const t = useTranslations()
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-[740px] flex-col" data-progress-screen="overview" data-progress-guided="" data-route-loading={routeLoading ? '' : undefined}>
      <RootNotificationHeader />
      <div className="flex min-w-0 flex-col gap-section-stack-gap px-screen-gutter py-4">
        <h1 className="sr-only" tabIndex={-1}>{t('progressScreen.title')}</h1>
        {children}
      </div>
    </div>
  )
}

export function GuidedWindowLoading() {
  const t = useTranslations()
  return <WindowFrame title={t('progressScreen.sections.windowQuestion')} statusText={t('progressScreen.loading')}><WindowFigureLoading label={t('progressScreen.loading')} /></WindowFrame>
}

/** The route fallback of the guided root: the frame that it draws while its read is pending. */
export function GuidedProgressLoading() {
  return (
    <GuidedProgressFrame routeLoading>
      <ProgressOrbitFrame />
      <GuidedWindowLoading />
    </GuidedProgressFrame>
  )
}
