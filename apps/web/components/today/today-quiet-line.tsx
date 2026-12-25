'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { Skeleton } from '@/components/ui/skeleton'
import { useFlag } from '@/hooks/use-flag'

interface TodayQuietLineProps {
  text: string
  destination: string
  href?: string
  onPress?: () => void
  disabled?: boolean
  busy?: boolean
  announce?: boolean
  loading?: boolean
}

// WHY: a one line sentence keeps the room of two lines, as the wait does (min-h-[2lh]), so the habit row below never moves when the sentence arrives https://github.com/thomasluizon/orbit-tickets/issues/3698
const LINE_CLASS = 'today-quiet-line block w-full min-h-[44px] py-1 text-start text-[15px] leading-[1.4] text-[var(--fg-3)]'

/** What Orbit has to say about the day, as quiet text in the dock under the dial, with the margin of the dock. Orbit itself stands in the scene. */
export function TodayQuietLine({ text, destination, href, onPress, disabled = false, busy = false, announce = false, loading = false }: Readonly<TodayQuietLineProps>) {
  const destinationId = useId()
  const guided = useFlag('orbit_guided_flows')
  const [shown, setShown] = useState(text)
  const [changes, setChanges] = useState(0)
  if (shown !== text) {
    setShown(text)
    setChanges(changes + 1)
  }
  const sentence = loading
    ? <span data-summary-skeleton aria-hidden="true" className="flex min-h-[2lh] w-2/3 items-center"><Skeleton variant="fill" grouped /></span>
    : <span key={changes} className="today-quiet-sentence line-clamp-2 min-h-[2lh]" data-sentence-change={guided && changes > 0 ? '' : undefined} aria-live={announce ? 'polite' : undefined}>{text}</span>
  return <div data-today-astra-slot aria-busy={busy || undefined}>
    {href
      ? <Link className={LINE_CLASS} href={href} aria-label={text} aria-describedby={destinationId}>{sentence}</Link>
      : <button type="button" className={LINE_CLASS} aria-label={text} aria-describedby={destinationId} disabled={disabled} onClick={onPress}>{sentence}</button>}
    <span id={destinationId} className="sr-only">{destination}</span>
  </div>
}
