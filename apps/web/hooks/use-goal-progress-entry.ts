'use client'

import { useReducer, useRef } from 'react'
import { createGoalProgressEntry, getGoalProgressEntryRequest, reduceGoalProgressEntry } from '@orbit/shared/hooks'
import { readTypedNumber } from '@orbit/shared/utils'
import type { UpdateGoalProgressRequest } from '@orbit/shared/types/goal'

export function useGoalProgressEntry(initialValue: number, targetValue: number, save: (request: UpdateGoalProgressRequest) => Promise<unknown>, refetchDetail: () => Promise<unknown>, locale: string) {
  const [draft, dispatch] = useReducer(reduceGoalProgressEntry, initialValue, (value) => createGoalProgressEntry(value, locale))
  const pending = useRef(false)
  const parsed = getGoalProgressEntryRequest(draft.value, draft.note, targetValue)

  const noteInvalid = 'errorField' in parsed && parsed.errorField === 'note'

  async function submit() {
    if (pending.current) return false
    if (!parsed.request) {
      dispatch({ type: 'invalid', field: noteInvalid ? 'note' : undefined })
      return false
    }
    pending.current = true
    dispatch({ type: 'begin' })
    try {
      await save(parsed.request)
      void refetchDetail()
      return true
    } catch (failure: unknown) {
      dispatch({ type: 'failure', failure })
      pending.current = false
      dispatch({ type: 'finish' })
      return false
    }
  }

  return {
    ...draft, submit,
    setValue: (value: string) => dispatch({ type: 'value', value }),
    setNote: (note: string) => dispatch({ type: 'note', note }),
    errorKey: draft.submitted && !noteInvalid ? parsed.errorKey : null,
    noteErrorKey: draft.submitted && noteInvalid ? parsed.errorKey : null,
    exceedsTarget: (readTypedNumber(draft.value) ?? 0) > targetValue,
    isDirty: draft.value !== draft.initialText || draft.note.trim().length > 0,
  }
}
