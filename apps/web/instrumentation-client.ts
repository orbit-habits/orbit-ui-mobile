import * as Sentry from '@sentry/nextjs'
import { scrubSpanEvent } from '@orbit/shared/utils/auth-navigation-privacy'
import { sampleOrbitSpan } from '@orbit/shared/utils/tap-response'
import { startTodayLaunch } from '@/lib/today-launch'
import { startTapResponse } from '@/lib/tap-response'
import { beforeSendEvent } from '@/lib/sentry-scrub'
import { installStaleBuildRecovery } from '@/lib/stale-build-recovery'
import { claimRouteTransitionIntent } from '@/lib/motion/route-intent'
import { SENTRY_TUNNEL_ROUTE } from '@/lib/public-paths'

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN

Sentry.init({
  dsn,
  release: process.env.NEXT_PUBLIC_WEB_COMMIT_SHA || undefined,
  enabled: Boolean(dsn),
  environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || 'production',
  tracesSampler: sampleOrbitSpan,
  tunnel: SENTRY_TUNNEL_ROUTE,
  sendDefaultPii: false,
  beforeSend: beforeSendEvent,
  beforeSendTransaction: scrubSpanEvent,
})

startTodayLaunch()
startTapResponse()
installStaleBuildRecovery()

export function onRouterTransitionStart(href: string, navigationType: string) {
  claimRouteTransitionIntent(href, navigationType)
  Sentry.captureRouterTransitionStart(href, navigationType)
}
