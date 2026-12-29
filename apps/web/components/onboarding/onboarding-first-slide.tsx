'use client'

import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { isValidReferralCode } from '@orbit/shared/utils'
import { IntroScreen, InviteScreen, WideIntro } from './guided-onboarding-flow'

const SLIDE = 'flex min-h-0 flex-1 flex-col'
const noop = () => undefined

/**
 * The first slide of the first use, as the server draws it before the saved draft is read. Both widths come in the HTML and CSS shows
 * one, because the server does not know the width. A press waits in `lib/early-press.ts` until the flow replays it.
 */
export function OnboardingFirstSlide() {
  const t = useTranslations()
  const invited = isValidReferralCode(useSearchParams().get('ref'))
  return (
    <div data-first-slide="" className="z-modal fixed inset-0 flex flex-col overflow-hidden bg-[var(--bg)] pt-[var(--safe-top)] pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)]">
      {invited ? (
        <div data-first-slide-variant="" className={SLIDE}><InviteScreen t={t} onContinue={noop} onAccount={noop} /></div>
      ) : (
        <>
          <div data-first-slide-variant="" className={`${SLIDE} min-[1024px]:hidden`}><IntroScreen screen="talk" t={t} onNext={noop} onSkip={noop} /></div>
          <div data-first-slide-variant="" className={`${SLIDE} max-[1023px]:hidden`}><WideIntro t={t} onContinue={noop} onAccount={noop} signedOut /></div>
        </>
      )}
    </div>
  )
}
