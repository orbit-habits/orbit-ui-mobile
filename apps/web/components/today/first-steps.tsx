'use client'

import { useId } from 'react'
import { useTranslations } from 'next-intl'
import { ErrorText } from '@/components/kit/words'
import { Check, X } from '@/components/ui/icons'
import { useUIStore } from '@/stores/ui-store'
import { useSetupSteps } from './use-setup-steps'

/** The first steps as quiet rows, where the wheel of the day does not show them as moons: an account with no habit, and the lists. A press on an open step takes the person to it. */
export function FirstSteps({ onCreate, onLog }: Readonly<{ onCreate: () => void; onLog: () => void }>) {
  const t = useTranslations()
  const titleId = useId()
  const setup = useSetupSteps(true)
  if (!setup) return null
  const total = setup.items.length
  const go = { createHabit: onCreate, logHabit: onLog, tryAstra: () => useUIStore.getState().setAstraConversationOpen(true) }
  return (
    <section aria-labelledby={titleId} data-first-steps="" className="k-first-steps">
      <div className="flex min-h-[44px] items-center gap-3">
        <h2 id={titleId} className="k-cap whitespace-nowrap">{t('today.setupChecklist.title')}</h2>
        <p role="status" className="k-cap ml-auto whitespace-nowrap">{setup.done === total ? t('today.setupChecklist.complete') : t('today.setupChecklist.progress', { done: setup.done, total })}</p>
        <button type="button" className="k-ib -mr-3" aria-label={t('today.setupChecklist.dismiss')} title={t('today.setupChecklist.dismiss')} onClick={setup.dismiss}><X size={16} strokeWidth={2} aria-hidden="true" /></button>
      </div>
      {setup.failed ? <ErrorText>{t('today.setupChecklist.dismissError')}</ErrorText> : null}
      <ul>
        {setup.items.map(({ key, done }) => {
          const words = <><span className={done ? 'k-dot k-on' : 'k-dot'} aria-hidden="true">{done ? <Check size={16} strokeWidth={3.2} /> : null}</span><span className="k-txt"><b>{t(`today.setupChecklist.items.${key}`)}</b></span></>
          return (
            <li key={key} className={done ? 'k-row k-done' : 'k-row'}>
              {done ? <span className="k-open">{words}<span className="sr-only">{t('habits.statusDot.done')}</span></span> : <button type="button" className="k-open text-start" onClick={go[key]}>{words}</button>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
