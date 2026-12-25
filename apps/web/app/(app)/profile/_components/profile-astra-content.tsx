'use client'

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { parseSentence } from '@orbit/shared/utils'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import type { Profile } from '@orbit/shared/types/profile'
import { PillButton } from '@/components/ui/pill-button'
import { MomentScreen, PageScreen, SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { AstraConnections } from '@/components/profile/astra-connections'
import { useAstraSettingsController } from '@/components/profile/astra-settings-controller'
import { FlowScreen } from '@/components/ui/flow-screen'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { ProfileMcp } from '@/components/profile/profile-mcp'
import { ErrorState } from '@/components/ui/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { useStripeCheckoutReturn } from '@/hooks/use-stripe-checkout-return'
import { useConfig } from '@/hooks/use-config'
import { useAccountScopedState } from '@/hooks/use-session-reset'
import { isStepUpVerified } from '@/lib/step-up-storage'
import { RetryWay } from '@/components/kit/ways'
import { ProfileSubscreenBack } from './profile-subscreen-back'

interface ProfileContentProps {
  profile: Profile | undefined
  patchProfile: (patch: Partial<Profile>) => void
  top?: ReactNode
}

/** The Orbit page is one sentence in the first person. Each word that can change is a button. */
export function ProfileAstraContent({ profile, patchProfile, top }: Readonly<ProfileContentProps>) {
  const t = useTranslations()
  const router = useRouter()
  const { hasReturnError, isSettling, retryReturn } = useStripeCheckoutReturn()
  const settings = useAstraSettingsController(profile, patchProfile)
  const [apiKeysUnlocked] = useAccountScopedState(() => isStepUpVerified('keys'))
  const opensKeys = useSearchParams().get('view') === 'keys'
  const [view, setView] = useState<'main' | 'keys' | 'mcp'>(opensKeys ? 'keys' : 'main')
  const cameBack = useRef(false)
  const backToMain = () => { cameBack.current = true; setView('main') }
  const focusKeysWord = useCallback((main: HTMLDivElement | null) => {
    if (!main || !cameBack.current) return
    cameBack.current = false
    main.querySelector<HTMLElement>('[data-part="keys"]')?.focus()
  }, [])
  const [notionRequest, setNotionRequest] = useState(0)
  const { config } = useConfig()
  const sentenceKey = config.features.notion_integration?.enabled === true ? 'profile.orbit.sentence' : 'profile.orbit.sentenceNoNotion'
  const pro = Boolean(profile?.hasProAccess)
  const upgrade = () => router.push('/upgrade?from=%2Fprofile%2Fai')
  if (isSettling || hasReturnError) {
    return (
      <PageScreen top={top} title={t('profile.groups.astra')}>
        {isSettling
          ? <Skeleton variant="settings" rows={8} label={t('profile.loading')} />
          : <ErrorState message={t('upgrade.billing.error')} action={<RetryWay label={t('upgrade.billing.retry')} onRetry={retryReturn} />} />}
      </PageScreen>
    )
  }
  if (view === 'mcp') return <ProfileMcp top={<ProfileSubscreenBack onBack={() => setView('keys')} />} />
  if (view === 'keys' && !pro) {
    return (
      <FlowScreen label={t('orbitMcp.apiKeys')} onDismiss={backToMain}>
        <MomentScreen
          top={<ProfileSubscreenBack onBack={backToMain} />}
          scene={PROFILE_SCENES.keysLock}
          title={t('profile.keys.lockTitle')}
          line={t('profile.apiKeys.description')}
          // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42.
          ways={<PillButton onClick={upgrade}>{t('profile.apiKeys.unlock')}</PillButton>}
        />
      </FlowScreen>
    )
  }
  if (view === 'keys') return <ProfileApiKeys profile={profile} unlocked={apiKeysUnlocked} top={<ProfileSubscreenBack onBack={backToMain} />} onBack={backToMain} onMcp={() => setView('mcp')} />
  const words = {
    proactive: { text: t(settings.proactiveAstraEnabled ? 'profile.orbit.proactiveOn' : 'profile.orbit.proactiveOff'), press: pro ? settings.onToggleProactive : upgrade },
    summary: { text: t(settings.aiSummaryEnabled ? 'profile.orbit.summaryOn' : 'profile.orbit.summaryOff'), press: pro ? settings.onToggleSummary : upgrade },
    notion: { text: 'Notion', press: () => setNotionRequest((count) => count + 1) },
    calendar: { text: t('profile.connections.googleCalendar'), press: () => router.push('/calendar?import=1') },
    keys: { text: t('profile.orbit.keysWord', { count: profile?.activeApiKeyCount ?? 0 }), press: () => setView('keys') },
  }
  const parts = parseSentence(t.raw(sentenceKey) as string, Object.fromEntries(Object.entries(words).map(([id, word]) => [id, word.text])))
  return (
    <div ref={focusKeysWord} className="contents">
    <h1 tabIndex={-1} className="sr-only">{t('profile.groups.astra')}</h1>
    <SentenceScreen
      top={top}
      scene={PROFILE_SCENES.orbit}
      talk
      desk={null}
      sentence={(
        <>
          <Sentence>
            {parts.map((part, index) => {
              if (typeof part === 'string') return part
              const word = words[part.id as keyof typeof words]
              return <SentenceWord key={index} part={part.id} label={t('profile.orbit.change', { value: part.text })} onPress={word.press}>{part.text}</SentenceWord>
            })}
          </Sentence>
          <AstraConnections hasProAccess={pro} request={notionRequest} />
        </>
      )}
    />
    </div>
  )
}
