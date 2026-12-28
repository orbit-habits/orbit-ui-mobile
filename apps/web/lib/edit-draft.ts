'use client'

import { useEffect, useRef, useState } from 'react'
import { createUseEditDraft, type EditDraft, type EditDraftInput } from '@orbit/shared/hooks'
import type { EditDraftFlow, EditDraftValues } from '@orbit/shared/utils'
import { webCreationDraftStorage } from './creation-draft-cleanup'

const useStoredEditDraft = createUseEditDraft({ useState, useEffect, useRef }, webCreationDraftStorage)

const RESUME_STORAGE_KEY = 'orbit-draft-resume'

interface OpenDraftScreen {
  flow: EditDraftFlow
  entityId: string
  returnPath: string
}

let openDraftScreen: OpenDraftScreen | null = null

function currentPath(): string {
  return `${globalThis.location.pathname}${globalThis.location.search}`
}

/** The edit draft of the web app. While its screen is open, a sign-in after an ended session returns to it. */
export function useEditDraft<Values extends EditDraftValues>(input: EditDraftInput<Values> & { returnPath?: string }): EditDraft {
  const { flow, entityId, returnPath } = input
  useEffect(() => {
    if (!entityId) return
    const screen = { flow, entityId, returnPath: returnPath ?? currentPath() }
    openDraftScreen = screen
    return () => {
      if (openDraftScreen === screen) openDraftScreen = null
    }
  }, [entityId, flow, returnPath])
  return useStoredEditDraft(input)
}

/**
 * Notes the open edit for the sign-in that follows an ended session, and names the page to return to.
 * The note lives in the tab, so only this tab and this account open the edit again.
 */
export function rememberDraftScreenForSignIn(accountId: string | null): string {
  const screen = openDraftScreen
  try {
    if (screen && accountId) globalThis.sessionStorage.setItem(RESUME_STORAGE_KEY, JSON.stringify({ ...screen, accountId }))
    else globalThis.sessionStorage.removeItem(RESUME_STORAGE_KEY)
  } catch {
    // WHY: a browser that refuses session storage throws here, and the sign-in still returns to the page, only without the open edit: https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage#exceptions
  }
  return screen?.returnPath ?? currentPath()
}

/** True once, when the sign-in returned to this edit of this account. */
export function takeDraftResume(flow: EditDraftFlow, entityId: string | null | undefined, accountId: string | null): boolean {
  if (!entityId || !accountId) return false
  try {
    const raw = globalThis.sessionStorage.getItem(RESUME_STORAGE_KEY)
    if (!raw) return false
    const note = JSON.parse(raw) as Partial<OpenDraftScreen & { accountId: string }>
    if (note.flow !== flow || note.entityId !== entityId || note.accountId !== accountId) return false
    globalThis.sessionStorage.removeItem(RESUME_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}
