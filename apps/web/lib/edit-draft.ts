'use client'

import { useEffect, useRef, useState } from 'react'
import { createUseEditDraft, type EditDraft, type EditDraftInput } from '@orbit/shared/hooks'
import type { EditDraftValues } from '@orbit/shared/utils'
import { webCreationDraftStorage } from './creation-draft-cleanup'
import { openDraftScreenForSignIn } from './draft-resume'

const useStoredEditDraft = createUseEditDraft({ useState, useEffect, useRef }, webCreationDraftStorage)

/** The edit draft of the web app. While its screen is open, a sign-in after an ended session returns to it. */
export function useEditDraft<Values extends EditDraftValues>(input: EditDraftInput<Values> & { returnPath?: string }): EditDraft {
  const { flow, entityId, returnPath } = input
  useEffect(() => {
    if (!entityId) return
    return openDraftScreenForSignIn(flow, entityId, returnPath)
  }, [entityId, flow, returnPath])
  return useStoredEditDraft(input)
}
