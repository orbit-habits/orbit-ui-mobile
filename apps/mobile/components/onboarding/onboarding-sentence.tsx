import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import {
  buildOnboardingSentenceText,
  deriveOnboardingSentenceView,
  type OnboardingFlowView,
  type OnboardingQuestionStep,
  type OnboardingSchedule,
  type OnboardingSentenceText as SentenceText,
} from '@orbit/shared/utils'
import { Sentence, SentenceQuestion, SentenceWord } from '@/components/kit/sentence'
import { useTimeFormat } from '@/hooks/use-time-format'

export type { SentenceText }

export function useSentenceText(schedule: OnboardingSchedule, title: string): SentenceText {
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  return buildOnboardingSentenceText(schedule, title, { translate: (key, values) => t(key, values), locale: i18n.language, displayTime })
}

export function HabitSentence({ view, schedule, text, proposed, onOpen }: Readonly<{
  view: OnboardingFlowView
  schedule: OnboardingSchedule
  text: SentenceText
  proposed: boolean
  onOpen: (step: OnboardingQuestionStep) => void
}>) {
  const { t } = useTranslation()
  const s = deriveOnboardingSentenceView(view, schedule, text, t)
  return (
    <View accessibilityRole="header">
      <Sentence>
        {t('onboarding.flow.sentence.want')}
        <SentenceWord label={s.label('what', text.habit)} end={s.cadenceShown ? undefined : '.'} onPress={() => onOpen('what')}>{text.habit}</SentenceWord>
        {s.cadenceShown ? <SentenceWord label={s.label('mode', text.cadence)} active={s.detailActive} offer={proposed} end={s.cadenceEnd} onPress={() => onOpen('mode')}>{text.cadence}</SentenceWord> : null}
        {s.timeShown && s.hasTime ? t('onboarding.flow.sentence.timeLead') : null}
        {s.timeShown ? <SentenceWord label={s.label('time', s.timeText)} active={view === 'time'} offer={proposed && s.hasTime} end="." onPress={() => onOpen('time')}>{s.timeText}</SentenceWord> : null}
        {s.questionKey ? <SentenceQuestion>{t(s.questionKey)}</SentenceQuestion> : null}
      </Sentence>
    </View>
  )
}
