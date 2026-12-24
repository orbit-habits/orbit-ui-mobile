'use client'

import { Fragment, type ReactNode } from 'react'
import { buildPreferenceSentence, deriveProfilePreferenceValues, type PreferenceWordId } from '@orbit/shared/utils'
import { Sentence, SentenceWord } from '@/components/kit/sentence'
import { SentenceScreen } from '@/components/kit/screens'
import { useColorScheme } from '@/hooks/use-color-scheme'
import { PreferenceDesk } from '@/components/profile/preference-desk'
import { usePreferenceControls } from '@/app/(app)/preferences/_components/use-preference-controls'

import type { Profile } from '@orbit/shared/types/profile'
import { useTranslations } from 'next-intl'

interface ProfileContentProps {
  profile: Profile | undefined
  patchProfile: (patch: Partial<Profile>) => void
  top?: ReactNode
}

const TIED = /^[,.;:]/

function tiedMark(parts: readonly unknown[], index: number) {
  const next = parts[index + 1]
  return typeof next === 'string' && TIED.test(next) ? next[0] : undefined
}

export function ProfilePreferencesContent({ profile, top }: Readonly<ProfileContentProps>) {
  const t = useTranslations()
  const controls = usePreferenceControls()
  const { currentTheme, toggleTheme } = useColorScheme()
  const { languageLabel } = deriveProfilePreferenceValues({ profile, selectedLanguage: controls.selectedLanguage, translate: t })
  const parts = buildPreferenceSentence({
    message: t.raw('profile.sentence.text') as string,
    translate: t,
    profile,
    selectedLanguage: controls.selectedLanguage,
    languageLabel,
    dark: currentTheme === 'dark',
    showGeneral: controls.showGeneralOnToday,
    motion: controls.mascotMotion.enabled,
  })
  const press: Record<PreferenceWordId, () => void> = {
    language: () => controls.setActivePicker('language'),
    theme: toggleTheme,
    clock: () => controls.setActivePicker('clock'),
    zone: () => controls.setActivePicker('timeZone'),
    week: () => controls.setActivePicker('weekStart'),
    general: controls.toggleShowGeneral,
    motion: controls.mascotMotion.toggle,
  }
  const active: Partial<Record<PreferenceWordId, string>> = { language: 'language', clock: 'clock', zone: 'timeZone', week: 'weekStart' }
  const picker = controls.activePicker
  return <div data-testid="profile-settings-group-preferences" className="contents">
    <h1 tabIndex={-1} className="sr-only">{t('profile.submenus.preferences')}</h1>
    <SentenceScreen
      top={top}
      scene={{ act: 'beside', options: { target: 'sky', name: 'clock', thing: 1.7, size: 1.1 } }}
      talk
      bar={!picker}
      desk={picker ? <PreferenceDesk picker={picker} selectedLanguage={controls.selectedLanguage} timeZone={profile?.timeZone} weekStartDay={profile?.weekStartDay} uses24HourClock={profile?.uses24HourClock} onClose={() => controls.setActivePicker(null)} onLanguageChange={(locale) => void controls.handleLanguageChange(locale)} onTimeZoneChange={(timeZone) => controls.timeZoneMutation.mutate(timeZone)} onWeekStartChange={(day) => controls.weekStartMutation.mutate(day)} onClockFormatChange={(value) => controls.clockFormatMutation.mutate(value)} /> : null}
      sentence={<Sentence>
      {parts.map((part, index) => {
        if (typeof part === 'string') return <Fragment key={index}>{typeof parts[index - 1] === 'object' && TIED.test(part) ? part.slice(1) : part}</Fragment>
        return <SentenceWord key={index} label={t('profile.sentence.change', { value: part.text })} active={controls.activePicker !== null && controls.activePicker === active[part.id as PreferenceWordId]} end={tiedMark(parts, index)} onPress={press[part.id as PreferenceWordId]}>{part.text}</SentenceWord>
      })}
    </Sentence>} />
  </div>
}
