'use client'

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode, type Ref } from 'react'
import { createPortal } from 'react-dom'
import { IconButton } from '@/components/ui/icon-button'
import { ArrowLeft } from '@/components/ui/icons'

/** Tells the conversation that a question has its page, so that Orbit stands over the question. */
export const AskOpenContext = createContext<(open: boolean) => void>(() => {})

/** The place in the conversation where an open question stands: Orbit's question above, the answers on the desk below. A block with no such place draws itself where it is. */
export function useAskSlot() {
  const [slot, setSlot] = useState<HTMLElement | null>(null)
  const mark = useCallback((element: HTMLElement | null) => {
    setSlot(element?.closest('.cv')?.querySelector<HTMLElement>('[data-ask-slot]') ?? null)
  }, [])
  return { slot, mark }
}

type AskStageProps = Readonly<{
  heading: string
  caption?: ReactNode
  lead?: ReactNode
  back?: { label: string; onPress: () => void }
  stageRef?: Ref<HTMLDivElement>
  slot: HTMLElement | null
  ways: ReactNode
  status?: ReactNode
  children: ReactNode
}>

export function AskStage({ heading, caption, lead, back, stageRef, slot, ways, status, children }: AskStageProps) {
  const tellOpen = useContext(AskOpenContext)
  useEffect(() => {
    if (!slot) return
    tellOpen(true)
    return () => tellOpen(false)
  }, [slot, tellOpen])
  const stage = <div ref={stageRef} data-ask-stage="" className="cv-ask-stage">
    <div className="cv-ask-top">
      {back ? <IconButton label={back.label} onClick={back.onPress}><ArrowLeft size={20} aria-hidden="true" /></IconButton> : null}
      {caption}
    </div>
    <div className="cv-asking-in">
      <p role="heading" aria-level={2} tabIndex={-1} data-ask-heading="" className="cv-asking" style={{ outlineWidth: 0 }}>{heading}</p>
      {lead}
    </div>
    <section data-paper="flip" className="k-desk cv-desk cv-ask-desk">
      <div className="cv-desk-in">
        {children}
        <div className="cv-ways">{ways}</div>
        {status}
      </div>
    </section>
  </div>
  return slot ? createPortal(stage, slot) : stage
}
