'use client'

import { useEffect } from 'react'
import * as Sentry from '@sentry/nextjs'
import { FailureScreen } from '@/components/ui/failure-screen'
import { retryAfterCrash } from '@/lib/crash-retry'

export default function AppError({ error, retry }: Readonly<{ error: Error & { digest?: string }; retry: () => void }>) {
  useEffect(() => { Sentry.captureException(error) }, [error])
  return <FailureScreen error={error} retry={() => retryAfterCrash(retry)} />
}
