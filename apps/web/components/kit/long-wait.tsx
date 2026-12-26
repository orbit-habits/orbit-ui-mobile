'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { LONG_WAIT_MS } from '@orbit/shared/utils/load-module'

function LongWaitWords() {
  const t = useTranslations()
  return <p role="status" className="absolute inset-x-0 bottom-0 z-[1] bg-[var(--bg)] px-[var(--screen-margin)] py-4 text-sm leading-5 text-[var(--fg-2)]">{t('common.longWait')}</p>
}

/** The words of a page that waits for the server much longer than usual. They stand over the end of the skeleton, so nothing moves when they come. */
export function LongWait() {
  const [late, setLate] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), LONG_WAIT_MS)
    return () => clearTimeout(timer)
  }, [])
  return late ? <LongWaitWords /> : null
}
