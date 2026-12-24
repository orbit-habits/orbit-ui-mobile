import { useImperativeHandle, useRef, useEffect, type Ref } from 'react'
import { MomentOverlay } from '@/components/ui/moment-overlay'
import { useTranslation } from 'react-i18next'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import type { PromptMomentProps as PromptMomentContract } from '@orbit/shared/contracts/overlay'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { PillButton } from '@/components/ui/pill-button'
import type { SheetHandle } from '@/components/ui/sheet'

const DEFAULT_SCENE: SceneSpec = { act: 'present', options: { target: 'sky', calm: true, size: 0.9 } }

type PromptMomentProps = PromptMomentContract & { scene?: SceneSpec; ref?: Ref<SheetHandle> }

/**
 * One question over the day, as a moment: Orbit, a short title, one sentence, the yes and the no. A close runs `onClose`, and `ref.requestClose(after)` runs `after` at once, because a moment has no exit slide.
 */
export function PromptMoment({ title, sentence, sentenceError, onClose, onAttemptDismiss, scene = DEFAULT_SCENE, primaryLabel, onPrimary, primaryBusy, secondaryLabel, onSecondary, secondaryBusy, tertiaryLabel, onTertiary, notice, children, ref }: Readonly<PromptMomentProps>) {
  const { t } = useTranslation()
  const leave = onAttemptDismiss ?? onClose
  const leaveRef = useRef(leave)
  useEffect(() => { leaveRef.current = leave }, [leave])
  useImperativeHandle(ref, () => ({ requestClose: (after?: () => void) => { if (after) after(); else leaveRef.current?.() }, isDismissed: () => false }), [])
  return (
    <MomentOverlay label={title.replace('|', ' ')} onClose={() => leaveRef.current?.()}>
      <MomentScreen
        top={leave ? <TopBar onBack={leave} backLabel={t('common.close')} /> : undefined}
        title={splitTitle(title)}
        max={38}
        line={sentence}
        scene={scene}
        ways={<>
          {notice}
          <PillButton loading={primaryBusy} disabled={primaryBusy} onClick={onPrimary}>{primaryLabel}</PillButton>
          {secondaryLabel && onSecondary ? <PillButton variant="ghost" loading={secondaryBusy} disabled={secondaryBusy} onClick={onSecondary}>{secondaryLabel}</PillButton> : null}
          {tertiaryLabel && onTertiary ? <PillButton variant="ghost" onClick={onTertiary}>{tertiaryLabel}</PillButton> : null}
        </>}
      >
        {sentenceError ? <ErrorText>{sentenceError}</ErrorText> : null}
        {children}
      </MomentScreen>
    </MomentOverlay>
  )
}
