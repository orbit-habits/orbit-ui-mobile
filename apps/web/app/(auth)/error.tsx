'use client'

import { useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { useTranslations } from 'next-intl'
import { ErrorState } from '@/components/ui/error-state'
import { RetryWay } from '@/components/kit/ways'

export default function AuthError({ error, reset }: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  const t = useTranslations()
  useEffect(() => { Sentry.captureException(error) }, [error])
  return <ErrorState fullSurface message={t('auth.genericError')} action={
    <RetryWay label={t('common.retry')} onRetry={reset} />
  } />
}
