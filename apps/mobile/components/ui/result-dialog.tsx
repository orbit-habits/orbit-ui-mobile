import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import type { ResultDialogProps } from '@orbit/shared/contracts/flow'
import { focusAfterMount } from '@/lib/focus-after-mount'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { PillButton } from '@/components/ui/pill-button'

interface ResultDialogHostProps {
  visible?: boolean
  onDismissed?: () => void
}

/** The result of an act: the full orange screen, or the dark page with a way back for a change, Orbit in the sky, one sentence and the ways on. It asks nothing. */
export function ResultDialog({ visible, onDismissed, title, sentence, primaryLabel, onPrimary, secondaryLabel, onSecondary, onClose, orbitState = 'feliz', quiet = false }: Readonly<ResultDialogProps & ResultDialogHostProps>) {
  const { t } = useTranslation()
  const primaryRef = useRef<View>(null)
  useEffect(() => focusAfterMount(primaryRef.current), [])
  return (
    <MomentOverlay visible={visible} onDismissed={onDismissed} label={title} hint={sentence} testID="result-dialog" onClose={onClose}>
      <MomentScreen
        paper={quiet ? 'page' : 'moment'}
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
