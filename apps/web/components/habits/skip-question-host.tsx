'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { leaveSkipQuestion, skipQuestionStore, skipRequestStore } from '@orbit/shared/stores'
import { DeferredModal } from '@/components/ui/deferred-modal'
import { useResetOnAccountChange } from '@/hooks/use-session-reset'
import { onDemand } from '@/lib/on-demand'

const { useModule: useSheetModule } = onDemand(() => import('./skip-question-sheet'))

/** The one place that shows the question of a skip, for the wheel, the list, the page of a habit and the search. */
export function SkipQuestionHost() {
  const question = useSyncExternalStore(skipQuestionStore.subscribe, skipQuestionStore.get, skipQuestionStore.getOnServer)
  const request = useSyncExternalStore(skipRequestStore.subscribe, skipRequestStore.get, skipRequestStore.getOnServer)
  const { module: sheet, failed } = useSheetModule(question !== null || request !== null)
  useResetOnAccountChange(leaveSkipQuestion)
  useEffect(() => leaveSkipQuestion, [])
  useEffect(() => { if (failed) leaveSkipQuestion() }, [failed])
  return <>
    {request && sheet ? <sheet.SkipRequestRunner request={request} /> : null}
    <DeferredModal open={question !== null}>{question && sheet ? <sheet.SkipQuestionSheet question={question} /> : null}</DeferredModal>
  </>
}
