'use client'

import { MomentScreen } from '@/components/kit/screens'
import { Caption } from '@/components/kit/words'

import { useEffect, useState, useTransition } from 'react'
import { useTranslations } from 'next-intl'
import { getErrorSurface, getFriendlyErrorKey, getRetryCountdown } from '@orbit/shared/utils'
import { PillButton } from '@/components/ui/pill-button'
import { OfflineMoment } from '@/components/pro/offline-moment'
import { useOffline } from '@/hooks/use-offline'

function failureBodyKey(accountChanged: boolean, throttled: boolean): string {
  if (accountChanged) return 'errors.api.accountChanged'
  return throttled ? 'errorScreen.throttleBody' : 'errorScreen.body'
}

function failureLook(throttled: boolean, accountChanged: boolean, t: ReturnType<typeof useTranslations>) {
  return {
    title: throttled ? t('pro.slow.title') : t('errorScreen.title').replace(/ (?=\S+$)/, '|'),
    scene: throttled ? { act: 'nap', options: { target: 'sky', size: 1.5 } } : { act: 'tumble', options: { target: 'sky' } },
    retryLabel: t(accountChanged ? 'errorScreen.reload' : 'errorScreen.retry'),
  }
}

export function FailureScreen({ error, retry }: Readonly<{ error: unknown; retry: () => void | Promise<void> }>) {
  const t = useTranslations()
  const { isOnline } = useOffline()
  const accountChanged = getFriendlyErrorKey(error, '') === 'errors.api.accountChanged'
  const surface = getErrorSurface(error)
  const requestId = surface.requestId
  const retryAt = surface.retryAt === null ? null : Number(surface.retryAt)
  const [now, setNow] = useState(() => Date.now())
  const [retrying, startRetry] = useTransition()
  useEffect(() => {
    if (retryAt === null) return
    const update = () => setNow(Date.now())
    const interval = setInterval(update, 250)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', update)
    }
  }, [retryAt])
  const countdown = retryAt === null ? null : getRetryCountdown(retryAt, now)
  const waiting = countdown !== null && countdown.seconds > 0
  const handleRetry = () => {
    if (retryAt !== null && getRetryCountdown(retryAt, Date.now()).seconds > 0) return
    startRetry(async () => { await retry() })
  }
  if (!isOnline && countdown === null && !accountChanged) return <OfflineMoment onRetry={handleRetry} />
  const { title, scene, retryLabel } = failureLook(countdown !== null, accountChanged, t)
  const onRetry = accountChanged ? () => window.location.reload() : handleRetry
  return (
    <div data-state={countdown ? 'throttle' : 'failure'} aria-busy={retrying || undefined} className="flex flex-1 flex-col">
      <MomentScreen
        announce="alert"
        bar={false}
        title={title}
        line={t(failureBodyKey(accountChanged, countdown !== null))}
        scene={scene}
        ways={<>
          <PillButton variant={waiting ? 'ghost' : 'primary'} disabled={waiting} loading={retrying}
            onClick={onRetry}>{retryLabel}</PillButton>
          {!countdown && requestId ? <Caption>{t('errorScreen.reference', { requestId })}</Caption> : null}
        </>}
      >
        {countdown ? <p role="timer" style={{ fontSize: 20, fontVariantNumeric: 'tabular-nums' }}>{countdown.label}</p> : null}
      </MomentScreen>
    </div>
  )
}
