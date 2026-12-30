'use client'

import { createFirstSession, firstSessionTransport } from '@orbit/shared/utils/first-session'

const key = 'orbit-first-session-v2'
const token = process.env.NEXT_PUBLIC_FACTORY_ANALYTICS ? 'local' : process.env.NEXT_PUBLIC_POSTHOG_KEY
const uuid = () => crypto.randomUUID()

export const firstSession = token ? createFirstSession({
  platform: 'web', build: process.env.NEXT_PUBLIC_WEB_COMMIT_SHA ?? 'unknown', uuid,
  optedOut: () => localStorage.getItem('analytics-opt-out') === 'true',
  read: () => localStorage.getItem(key),
  write: value => localStorage.setItem(key, value),
  exclusive: work => 'locks' in navigator ? navigator.locks.request(key, { signal: AbortSignal.timeout(1000) }, work) : work(),
  capture: firstSessionTransport('/ingest', token, uuid),
}) : null
