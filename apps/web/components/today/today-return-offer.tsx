'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import type { ReturnBacklog } from '@orbit/shared/utils'
import { useOptionalShellChat } from '@/components/chat/chat-composer-context'
import { MomentScreen } from '@/components/kit/screens'
import { PillButton } from '@/components/ui/pill-button'
import { useUIStore } from '@/stores/ui-store'

function Count({ label, count }: Readonly<{ label: string; count: number }>) {
  if (!count) return null
  return <li data-scene="row" className="k-row k-lead1"><span className="k-txt"><b>{label}</b></span> <b className="k-count">{count}</b></li>
}

/** The day after days away with a lot left behind: Orbit says how much there is, and one press lets it make the plan. */
export function TodayReturnOffer({ top, backlog, onAnswer }: Readonly<{ top: ReactNode; backlog: ReturnBacklog; onAnswer: () => void }>) {
  const t = useTranslations()
  const chat = useOptionalShellChat()
  const reorganize = () => {
    onAnswer()
    useUIStore.getState().setAiConversationOpen(true)
    void chat?.sendMessage(t('today.return.prompt'))
  }
  return (
    <MomentScreen name={t('nav.today')} paper="moment" top={top} title={t('today.return.offerTitle')} line={t('today.return.offerLine')} max={44} talk scene={{ act: 'lift', options: { target: 'sky', name: 'bottle', thing: 2.1, size: 1.3 } }}
      ways={<><PillButton onClick={reorganize}>{t('today.return.reorganize')}</PillButton><PillButton variant="ghost" onClick={onAnswer}>{t('today.return.seeDay')}</PillButton></>}>
      <ul className="m-0 list-none p-0"><Count label={t('today.return.lateTasks')} count={backlog.lateTasks} /><Count label={t('today.return.stoppedHabits')} count={backlog.stoppedHabits} /></ul>
    </MomentScreen>
  )
}
