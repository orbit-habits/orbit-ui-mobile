'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { BigTitle } from '@/components/kit/big-title'
import { Lead } from '@/components/kit/words'

/** The empty thread: its title stands above Orbit, and Orbit lives in the scene of the conversation. A thread that rests (offline or at the limit) says why in one line. */
export function ChatEmptyState({ title, line, ways }: Readonly<{ title: string; line?: string; ways?: ReactNode }>) {
  const t = useTranslations()
  return <div className="cv-ask" aria-live="off">
    <BigTitle level={2}>{title}</BigTitle>
    {line ? <Lead>{line}</Lead> : null}
    {ways ? <div className="cv-ways">{ways}</div> : null}
    <p data-testid="ai-ai-disclosure" className="cv-disclosure">{t('aiDisclosure.notMedicalAdvice')}</p>
  </div>
}
