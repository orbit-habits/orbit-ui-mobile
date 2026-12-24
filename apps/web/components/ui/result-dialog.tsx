'use client'

import { useRef } from 'react'
import { useTranslations } from 'next-intl'
import type { ResultDialogProps } from '@orbit/shared/contracts/flow'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { PillButton } from '@/components/ui/pill-button'

/** The result of an act: the full orange screen, or the dark page with a way back for a change, Orbit in the sky, one sentence and the ways on. It asks nothing. */
export function ResultDialog({ title, sentence, primaryLabel, onPrimary, secondaryLabel, onSecondary, onClose, orbitState = 'feliz', quiet = false }: Readonly<ResultDialogProps>) {
  const t = useTranslations()
  const paper = quiet ? 'page' : 'moment'
  const primaryRef = useRef<HTMLButtonElement>(null)
  return (
    <MomentOverlay label={title} description={sentence} paper={paper} initialFocus={primaryRef} onClose={onClose} dataAttributes={{ 'data-result-dialog': '', 'data-orbit-state': orbitState }}>
      <MomentScreen
        paper={paper}
        top={quiet ? <TopBar onBack={onClose} backLabel={t('common.back')} /> : undefined}
        max={46}
        scene={{ act: 'system', options: { target: 'sky', party: orbitState === 'feliz', size: 1.4 } }}
        title={title}
        line={sentence}
        ways={<>
          <PillButton buttonRef={primaryRef} onClick={onPrimary}>{primaryLabel}</PillButton>
          {secondaryLabel && onSecondary ? <PillButton variant="ghost" onClick={onSecondary}>{secondaryLabel}</PillButton> : null}
        </>}
      />
    </MomentOverlay>
  )
}
