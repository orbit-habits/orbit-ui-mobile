'use client'

import { useEffect, useSyncExternalStore } from 'react'
import { skipQuestionStore } from '@orbit/shared/stores'
import { DeferredModal } from '@/components/ui/deferred-modal'
import { useResetOnAccountChange } from '@/hooks/use-session-reset'
import { onDemand } from '@/lib/on-demand'

const { useModule: useSheetModule } = onDemand(() => import('./skip-question-sheet'))
const leaveOpenQuestion = () => { skipQuestionStore.get()?.answer(null) }

/** The one place that shows the question of a skip, for the wheel, the list, the page of a habit and the search. */
export function SkipQuestionHost() {
  const question = useSyncExternalStore(skipQuestionStore.subscribe, skipQuestionStore.get, skipQuestionStore.getOnServer)
  const { module: sheet, failed } = useSheetModule(question !== null)
  useResetOnAccountChange(leaveOpenQuestion)
  useEffect(() => leaveOpenQuestion, [])
  useEffect(() => { if (failed) leaveOpenQuestion() }, [failed])
  return <DeferredModal open={question !== null}>{question && sheet ? <sheet.SkipQuestionSheet question={question} /> : null}</DeferredModal>
}
