import { useState, type ReactNode } from 'react'
import { useIsFocused, useLocalSearchParams, useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { parseSentence } from '@orbit/shared/utils'
import { PROFILE_SCENES } from '@orbit/shared/utils/profile-scenes'
import type { Profile } from '@orbit/shared/types/profile'
import { PillButton } from '@/components/ui/pill-button'
import { MomentScreen, SentenceScreen } from '@/components/kit/screens'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { TopBar } from '@/components/kit/top-bar'
import { AstraConnections } from '@/components/profile/astra-connections'
import { useAstraSettingsController } from '@/components/profile/astra-settings-controller'
import { ScreenReaderHeading } from '@/components/ui/screen-reader-heading'
import { FlowScreen } from '@/components/ui/flow-screen'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { ProfileMcp } from '@/components/profile/profile-mcp'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { useConfig } from '@/hooks/use-config'
import { isStepUpVerified } from '@/lib/step-up-storage'
import { buildUpgradeHref } from '@/lib/upgrade-route'

interface ProfileContentProps {
  profile: Profile | undefined
  patchProfile: (patch: Partial<Profile>) => void
  top?: ReactNode
}

/** The Orbit page is one sentence in the first person. Each word that can change is a button. */
export function ProfileAstraContent({ profile, patchProfile, top }: Readonly<ProfileContentProps>) {
  const { t, i18n } = useTranslation()
  const router = useRouter()
  const settings = useAstraSettingsController(profile, patchProfile)
  const [apiKeysUnlocked] = useState(() => isStepUpVerified('keys'))
  const opensKeys = useLocalSearchParams<{ view?: string }>().view === 'keys'
  const [view, setView] = useState<'main' | 'keys' | 'mcp'>(opensKeys ? 'keys' : 'main')
  const focused = useIsFocused()
  useOverlayBack(focused && view !== 'main', () => setView(view === 'mcp' ? 'keys' : 'main'))
  const [notionRequest, setNotionRequest] = useState(0)
  const { config } = useConfig()
  const sentenceKey = config.features.notion_integration?.enabled === true ? 'profile.orbit.sentence' : 'profile.orbit.sentenceNoNotion'
  const pro = Boolean(profile?.hasProAccess)
  const upgrade = () => router.push(buildUpgradeHref('/profile/ai'))
  if (view === 'mcp') return <ProfileMcp top={<TopBar onBack={() => setView('keys')} backLabel={t('common.back')} />} />
  if (view === 'keys' && !pro) {
    return (
      <FlowScreen presentation="route" label={t('orbitMcp.apiKeys')} onDismiss={() => setView('main')}>
        <MomentScreen
          bar={false}
          top={<TopBar onBack={() => setView('main')} backLabel={t('common.back')} />}
          scene={PROFILE_SCENES.keysLock}
          title={t('profile.keys.lockTitle')}
          line={t('profile.apiKeys.description')}
          // eslint-disable-next-line local/max-button-words -- Canvas Orbit Perfil draws this label under D42.
          ways={<PillButton onPress={upgrade}>{t('profile.apiKeys.unlock')}</PillButton>}
        />
      </FlowScreen>
    )
  }
  if (view === 'keys') return <ProfileApiKeys profile={profile} unlocked={apiKeysUnlocked} top={<TopBar onBack={() => setView('main')} backLabel={t('common.back')} />} onBack={() => setView('main')} onMcp={() => setView('mcp')} />
  const words = {
    proactive: { text: t(settings.proactiveAstraEnabled ? 'profile.orbit.proactiveOn' : 'profile.orbit.proactiveOff'), press: pro ? settings.onToggleProactive : upgrade },
    summary: { text: t(settings.aiSummaryEnabled ? 'profile.orbit.summaryOn' : 'profile.orbit.summaryOff'), press: pro ? settings.onToggleSummary : upgrade },
    notion: { text: 'Notion', press: () => setNotionRequest((count) => count + 1) },
    calendar: { text: t('profile.connections.googleCalendar'), press: () => router.push('/calendar?import=1') },
    keys: { text: t('profile.orbit.keysWord', { count: profile?.activeApiKeyCount ?? 0 }), press: () => setView('keys') },
  }
  const message = String(i18n.getResource(i18n.language, 'translation', sentenceKey) ?? '')
  const parts = parseSentence(message, Object.fromEntries(Object.entries(words).map(([id, word]) => [id, word.text])))
  return (
    <>
    <ScreenReaderHeading title={t('profile.groups.astra')} />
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
              return <SentenceWord key={index} label={t('profile.orbit.change', { value: part.text })} onPress={word.press}>{part.text}</SentenceWord>
            })}
          </Sentence>
          <AstraConnections hasProAccess={pro} request={notionRequest} />
        </>
      )}
    />
    </>
  )
}
