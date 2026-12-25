import { Fragment, type ReactNode } from 'react'
import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { buildPreferenceSentence, deriveProfilePreferenceValues, type PreferencePicker, type PreferenceWordId } from '@orbit/shared/utils'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { SentenceScreen } from '@/components/kit/screens'
import { ScreenReaderHeading } from '@/components/ui/screen-reader-heading'
import { usePreferenceControls } from '@/app/use-preference-controls'
import { PreferenceDesk } from '@/components/profile/preference-desk'
import { useOverlayBack } from '@/hooks/use-overlay-back'
import { useAppTheme } from '@/lib/use-app-theme'

import type { Profile } from '@orbit/shared/types/profile'

interface ProfileContentProps {
  profile: Profile | undefined
  patchProfile: (patch: Partial<Profile>) => void
  top?: ReactNode
}

export function ProfilePreferencesContent({ profile, top }: Readonly<ProfileContentProps>) {
  const { t, i18n } = useTranslation()
  const controls = usePreferenceControls()
  const { toggleTheme } = useAppTheme()
  const { languageLabel } = deriveProfilePreferenceValues({ profile, selectedLanguage: controls.selectedLanguage, translate: t })
  const parts = buildPreferenceSentence({
    message: String(i18n.getResource(i18n.language, 'translation', 'profile.sentence.text') ?? ''),
    translate: t,
    profile,
    selectedLanguage: controls.selectedLanguage,
    languageLabel,
    dark: controls.currentTheme === 'dark',
    showGeneral: controls.showGeneralOnToday,
    motion: controls.mascotMotion.enabled,
  })
  const { activePicker: picker, setActivePicker } = controls
  const toggle = (next: PreferencePicker) => () => setActivePicker(picker === next ? null : next)
  useOverlayBack(picker !== null, () => setActivePicker(null))
  const press: Record<PreferenceWordId, () => void> = {
    language: toggle('language'),
    theme: toggleTheme,
    clock: toggle('clock'),
    zone: toggle('timeZone'),
    week: toggle('weekStart'),
    general: () => void controls.handleShowGeneralToggle(!controls.showGeneralOnToday),
    motion: controls.mascotMotion.toggle,
  }
  const active: Partial<Record<PreferenceWordId, string>> = { language: 'language', clock: 'clock', zone: 'timeZone', week: 'weekStart' }
  return (
    <View testID="profile-settings-group-preferences" style={{ flex: 1 }}>
      <ScreenReaderHeading title={t('profile.submenus.preferences')} />
      <SentenceScreen
        top={top}
        scene={{ act: 'beside', options: { target: 'sky', name: 'clock', thing: 1.7, size: 1.1 } }}
        talk
        bar={!picker}
        desk={picker ? <PreferenceDesk picker={picker} selectedLanguage={controls.selectedLanguage} timeZone={profile?.timeZone} weekStartDay={profile?.weekStartDay} uses24HourClock={profile?.uses24HourClock} onClose={() => setActivePicker(null)} onLanguageChange={(locale) => void controls.handleLanguageChange(locale)} onTimeZoneChange={(timeZone) => controls.timeZoneMutation.mutate(timeZone)} onWeekStartChange={(day) => controls.weekStartMutation.mutate(day)} onClockFormatChange={(value) => controls.clockFormatMutation.mutate(value)} /> : null}
        sentence={<Sentence>
          {parts.map((part, index) => typeof part === 'string' ? <Fragment key={index}>{part}</Fragment> : (
            <SentenceWord key={index} label={t('profile.sentence.change', { value: part.text })} active={picker !== null && picker === active[part.id as PreferenceWordId]} onPress={press[part.id as PreferenceWordId]}>{part.text}</SentenceWord>
          ))}
        </Sentence>}
      />
    </View>
  )
}
