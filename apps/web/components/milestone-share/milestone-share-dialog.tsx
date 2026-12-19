'use client'

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { useTranslations } from 'next-intl'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { Sheet, type SheetHandle } from '@/components/ui/sheet'
import { MILESTONE_SHARE_CARD_WIDTH } from './milestone-share-card'

function heightLeftInSheet(frame: HTMLElement): number {
  const panel = frame.closest('[data-prompt-sheet]') ? frame.closest<HTMLElement>('[role="dialog"]') : null
  const body = frame.closest<HTMLElement>('[data-slot="sheet-body"]')
  const cap = panel ? Number.parseFloat(getComputedStyle(panel).maxHeight) : Number.NaN
  if (!panel || !body || Number.isNaN(cap)) return Infinity
  return Math.floor(cap - (panel.clientHeight - body.clientHeight) - (body.scrollHeight - frame.offsetHeight))
}

/** Scales the card to fit the column width and, in a prompt sheet, the height that the sheet leaves, so the sheet never scrolls. Only the preview shrinks: the card keeps its 360 width for the capture. */
export function MilestoneCardPreview({ children }: Readonly<{ children: ReactNode }>) {
  const frameRef = useRef<HTMLDivElement>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState<{ scale: number; height: number | undefined }>({ scale: 1, height: undefined })
  useEffect(() => {
    const frame = frameRef.current
    const card = cardRef.current
    if (!frame || !card || typeof ResizeObserver === 'undefined') return undefined
    function measure() {
      if (!frame || !card || frame.clientWidth === 0 || card.offsetHeight === 0) return
      const scale = Math.max(0, Math.min(1, frame.clientWidth / MILESTONE_SHARE_CARD_WIDTH, heightLeftInSheet(frame) / card.offsetHeight))
      const height = card.offsetHeight * scale
      setFit((current) => (current.scale === scale && current.height === height ? current : { scale, height }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(frame)
    observer.observe(card)
    if (frame.closest('[data-prompt-sheet]')) for (const ancestor of [frame.closest('[role="dialog"]'), frame.closest('[data-slot="sheet-body"]')]) if (ancestor) observer.observe(ancestor)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  return (
    <div ref={frameRef} data-milestone-card-preview="" data-preview-scale={fit.scale} className="flex w-full items-start justify-center overflow-hidden" style={{ height: fit.height }}>
      <div ref={cardRef} style={{ width: MILESTONE_SHARE_CARD_WIDTH, flex: '0 0 auto', transform: `scale(${fit.scale})`, transformOrigin: 'top center' }}>{children}</div>
    </div>
  )
}

interface MilestoneShareDialogProps {
  card: ReactNode
  actions: ReactNode
  onDismiss: () => void
  ref?: Ref<SheetHandle>
}

/** The milestone share prompt under `orbit_guided_flows`: a centred dialog with Orbit in Feliz, with no hop, above the card. */
export function MilestoneShareDialog({ card, actions, onDismiss, ref }: Readonly<MilestoneShareDialogProps>) {
  const t = useTranslations()
  return (
    <Sheet ref={ref} open centred accessibleTitle={t('milestoneShare.title')} accessibleDescription={t('milestoneShare.body')} onAttemptDismiss={onDismiss} actions={actions}>
      <div data-milestone-share-dialog="" className="flex flex-col items-center gap-6 text-center">
        <span aria-hidden="true"><OrbitMascot size={96} state="feliz" /></span>
        <p aria-hidden="true" className="font-display text-[22px] font-medium leading-[1.2] tracking-[-0.02em] text-[var(--fg-1)]">{t('milestoneShare.title')}</p>
        <MilestoneCardPreview>{card}</MilestoneCardPreview>
        <p aria-hidden="true" className="text-base leading-6 text-[var(--fg-2)]">{t('milestoneShare.body')}</p>
      </div>
    </Sheet>
  )
}
