'use client'


import { useId } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { ProactiveItem } from '@orbit/shared/types'
import { createAstraAllowanceTranslator, proactiveActionLabelKey } from '@orbit/shared/utils'
import { useProactiveAction } from '@/hooks/use-proactive-action'
import { SkeletonFace } from '@/components/ui/skeleton'


export function ProactiveAction({ item, acted, isOnline, onSend }: Readonly<{
  item: ProactiveItem
  acted: boolean
  isOnline: boolean
  onSend: (prompt: string) => Promise<void>
}>) {
  const t = useTranslations()
  const reasonId = useId()
  const { reason, waiting, allowance, act, aiMessagesPeriod } = useProactiveAction(item, acted, isOnline, onSend)
  const allowanceText = createAstraAllowanceTranslator(t, { aiMessagesPeriod }, useLocale())
  const label = item.actionLabel || t(proactiveActionLabelKey(item.trigger))
  const explanation = reason ? allowanceText(reason, { allowance }) : undefined
  return <div className="flex flex-col items-start py-[8px]" style={{ gap: 8 }}>
    <button type="button" aria-label={label} disabled={reason !== null || waiting} aria-busy={waiting || undefined} aria-describedby={explanation ? reasonId : undefined} onClick={act} className={`cv-link relative isolate ${waiting ? '' : 'disabled:opacity-50'}`}>{waiting ? <SkeletonFace /> : null}<span>{label}</span></button>
    <p id={reasonId} role="status" className="empty:absolute text-sm text-[var(--fg-2)]">{explanation}</p>
  </div>
}
