'use client'

import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { useTranslations } from 'next-intl'
import type { SceneSpec } from '@orbit/shared/contracts/kit'
import type { PromptMomentProps as PromptMomentContract } from '@orbit/shared/contracts/overlay'
import { MomentScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorText } from '@/components/kit/words'
import { splitTitle } from '@orbit/shared/utils/split-title'
import { PillButton } from '@/components/ui/pill-button'
import { useOverlayEscape } from '@/hooks/use-overlay-escape'
import type { SheetHandle } from '@/hooks/use-sheet-host'

const DEFAULT_SCENE: SceneSpec = { act: 'present', options: { target: 'sky', calm: true, size: 0.9 } }

export type PromptMomentProps = PromptMomentContract & { scene?: SceneSpec; ref?: Ref<SheetHandle> }

/**
 * One question over the day, as a moment: Orbit, a short title, one sentence, the yes and the no. A close runs `onClose`, and `ref.requestClose(after)` runs `after` at once, because a moment has no exit slide.
 */
export function PromptMomentPage({ title, sentence, sentenceError, onClose, onAttemptDismiss, scene = DEFAULT_SCENE, primaryLabel, onPrimary, primaryBusy, secondaryLabel, onSecondary, secondaryBusy, tertiaryLabel, onTertiary, notice, children, ref }: Readonly<PromptMomentProps>) {
  const t = useTranslations()
  const leave = onAttemptDismiss ?? onClose
  const leaveRef = useRef(leave)
  useEffect(() => { leaveRef.current = leave }, [leave])
  useImperativeHandle(ref, () => ({ requestClose: (after) => { if (after) after(); else leaveRef.current?.() } }), [])
  const root = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLButtonElement>(null)
  useOverlayEscape({ open: true, onDismiss: () => leave?.(), initialFocusRef: primary, panelRef: root })
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={title.replace('|', ' ')} className="fixed inset-0 z-modal flex flex-col bg-[var(--bg)] pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]" data-prompt-moment="">
      <MomentScreen
        top={leave ? <TopBar onBack={leave} backLabel={t('common.close')} /> : undefined}
        title={splitTitle(title)}
        max={38}
        line={sentence}
        scene={scene}
        ways={<>
          {notice}
          <PillButton buttonRef={primary} loading={primaryBusy} disabled={primaryBusy} onClick={onPrimary}>{primaryLabel}</PillButton>
          {secondaryLabel && onSecondary ? <PillButton variant="ghost" loading={secondaryBusy} disabled={secondaryBusy} onClick={onSecondary}>{secondaryLabel}</PillButton> : null}
          {tertiaryLabel && onTertiary ? <PillButton variant="ghost" onClick={onTertiary}>{tertiaryLabel}</PillButton> : null}
        </>}
      >
        {sentenceError ? <ErrorText>{sentenceError}</ErrorText> : null}
        {children}
      </MomentScreen>
    </div>
  )
}
