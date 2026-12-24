import type { Profile } from '../types/profile'
import { resolveHourCycle } from './locale-format'
import { parseSentence, timeZoneCity, type SentencePart } from './sentence-parts'

export type PreferenceWordId = 'language' | 'theme' | 'clock' | 'zone' | 'week' | 'general' | 'motion'

export interface PreferenceSentenceInput {
  /** The message `profile.sentence.text`, as it is written, with its tags. */
  message: string
  translate: (key: string) => string
  profile: Pick<Profile, 'timeZone' | 'weekStartDay' | 'uses24HourClock'> | undefined
  selectedLanguage: string
  languageLabel: string | undefined
  dark: boolean
  showGeneral: boolean
  motion: boolean
}

/** The preferences as one sentence: each word that a person can change is a part with its id. */
export function buildPreferenceSentence(input: Readonly<PreferenceSentenceInput>): SentencePart[] {
  const { translate, profile } = input
  const hour24 = resolveHourCycle(profile?.uses24HourClock, input.selectedLanguage) === 'h23'
  return parseSentence(input.message, {
    language: input.selectedLanguage === 'pt-BR' ? 'português' : (input.languageLabel ?? ''),
    theme: translate(input.dark ? 'profile.sentence.dark' : 'profile.sentence.light'),
    clock: translate(hour24 ? 'settings.clock.hour24' : 'settings.clock.hour12'),
    zone: timeZoneCity(profile?.timeZone, input.selectedLanguage) || translate('profile.settingsRows.timezone'),
    week: translate(profile?.weekStartDay === 0 ? 'profile.sentence.weekSunday' : 'profile.sentence.weekMonday'),
    general: translate(input.showGeneral ? 'profile.sentence.generalOn' : 'profile.sentence.generalOff'),
    motion: translate(input.motion ? 'profile.sentence.motionOn' : 'profile.sentence.motionOff'),
  })
}
