'use client'

import { useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { getChatFollowUps } from '@orbit/shared/chat'
import type { ChatMessage } from '@orbit/shared/types/chat'

export function FollowUpChips({ followUps, followUpContext, onSelect }: Readonly<{
  followUps: readonly string[]
  followUpContext?: ChatMessage['followUpContext']
  onSelect: (text: string) => void
}>) {
  const t = useTranslations()
  const selected = useRef(false)
  const [submitted, setSubmitted] = useState(false)
  const chips = getChatFollowUps({ followUps: [...followUps], followUpContext })
  if (!chips.length) return null
  return <fieldset aria-label={t('chat.followUps.label')} className="min-w-0 cv-strip">
    {chips.map(item => <button key={item.question} type="button" aria-label={item.label} disabled={submitted} onClick={() => {
      if (selected.current) return
      selected.current = true
      setSubmitted(true)
      onSelect(item.question)
    }}>{item.label}</button>)}
  </fieldset>
}
