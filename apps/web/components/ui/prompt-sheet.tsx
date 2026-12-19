'use client'

import type { Ref } from 'react'
import { PROMPT_SHEET_SHORT_PHONE_QUERY, PROMPT_SHEET_SHORT_WINDOW_HEIGHT, promptSheetOrbitFor, type PromptSheetProps } from '@orbit/shared/contracts/overlay'
import { ActionRow } from '@/components/ui/action-row'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { PillButton } from '@/components/ui/pill-button'
import { Sheet, type SheetHandle } from '@/components/ui/sheet'
import { Text } from '@/components/ui/text'
import { useViewportMatch } from '@/hooks/use-viewport-match'

const STACK_ITEM = 'w-full max-w-[420px]'
const SHORT_WINDOW = `(max-height: ${PROMPT_SHEET_SHORT_WINDOW_HEIGHT - 1}px)`

/** The button stack of a prompt sheet: a notice, then a filled action, a ghost action and a quiet one, all of one width on the centre line. */
export function PromptActions({ primaryLabel, onPrimary, primaryBusy, secondaryLabel, onSecondary, secondaryBusy, tertiaryLabel, onTertiary, notice }: Readonly<Pick<PromptSheetProps, 'primaryLabel' | 'onPrimary' | 'primaryBusy' | 'secondaryLabel' | 'onSecondary' | 'secondaryBusy' | 'tertiaryLabel' | 'onTertiary' | 'notice'>>) {
  return (
    <>
      {notice}
      <ActionRow align="center">
        <div className={STACK_ITEM}><PillButton size="sm" matchedWidth loading={primaryBusy} disabled={primaryBusy} onClick={onPrimary}>{primaryLabel}</PillButton></div>
        {secondaryLabel && onSecondary ? <div className={STACK_ITEM}><PillButton size="sm" variant="ghost" matchedWidth loading={secondaryBusy} disabled={secondaryBusy} onClick={onSecondary}>{secondaryLabel}</PillButton></div> : null}
        {tertiaryLabel && onTertiary ? <div className={STACK_ITEM}><PillButton size="sm" variant="ghost" quiet matchedWidth onClick={onTertiary}>{tertiaryLabel}</PillButton></div> : null}
      </ActionRow>
    </>
  )
}

/** A sheet in which Orbit offers one thing: Orbit at 96 (48 in a short window, and in the header row when extra content shares a window 700 or less tall), a title, one sentence, a filled action and a ghost action under it, all centred on one axis. The header row holds only the close control. */
export function PromptSheet({ title, sentence, sentenceError, orbitState = 'parado', onClose, onAttemptDismiss, children, ref, ...actions }: Readonly<PromptSheetProps & { ref?: Ref<SheetHandle> }>) {
  const shortWindow = useViewportMatch(SHORT_WINDOW)
  const shortPhone = useViewportMatch(PROMPT_SHEET_SHORT_PHONE_QUERY)
  const { size, inHeader } = promptSheetOrbitFor(shortWindow, shortPhone, children != null)
  const hasClose = Boolean(onClose || onAttemptDismiss)
  const headerOrbit = inHeader ? <div aria-hidden="true" className={`pointer-events-none flex h-12 min-w-0 flex-1 items-center justify-center${hasClose ? ' ps-16' : ''}`}><OrbitMascot size={size} state={orbitState} /></div> : undefined
  const gap = inHeader ? 'gap-2' : 'gap-3'
  const spaceToActions = inHeader ? ' -mb-6' : shortWindow ? ' -mb-4' : ''
  return (
    <Sheet ref={ref} open accessibleTitle={title} onClose={onClose} onAttemptDismiss={onAttemptDismiss} headerAccessory={headerOrbit} actions={<PromptActions {...actions} />}>
      <div data-prompt-sheet="" data-orbit-state={orbitState} className={`-mt-2 mx-auto flex w-full max-w-[420px] flex-col items-center ${gap} text-center${spaceToActions}`}>
        {inHeader ? null : <OrbitMascot size={size} state={orbitState} />}
        <div className={`flex flex-col ${gap} text-balance`}>
          <Text aria-hidden="true" role="h1" fit="prose" align="center">{title}</Text>
          {sentenceError ? <div role="alert"><Text role="body" tone="statusBadText" fit="prose" align="center">{sentenceError}</Text></div> : sentence ? <Text role="body" tone="fg2" fit="prose" align="center">{sentence}</Text> : null}
        </div>
        {children}
      </div>
    </Sheet>
  )
}
