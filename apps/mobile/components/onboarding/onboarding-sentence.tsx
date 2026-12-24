import { View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { formatOnboardingCadence, type FlowValueFormat, type OnboardingFlowView, type OnboardingQuestionStep, type OnboardingSchedule } from '@orbit/shared/utils'
import { Sentence, SentenceQuestion, SentenceWord } from '@/components/kit/sentence'
import { useTimeFormat } from '@/hooks/use-time-format'

export interface SentenceText {
  habit: string
  cadence: string
  time: string
}

function lowerFirst(title: string, locale: string): string {
  const [first = '', second = ''] = title
  if (second !== '' && second === second.toLocaleUpperCase(locale) && second !== second.toLocaleLowerCase(locale)) return title
  return first.toLocaleLowerCase(locale) + title.slice(1)
}

/** The three pieces of the sentence of the first habit, in the words of the person's language and clock. */
export function useSentenceText(schedule: OnboardingSchedule, title: string): SentenceText {
  const { t, i18n } = useTranslation()
  const { displayTime } = useTimeFormat()
  const format: FlowValueFormat = { translate: (key, values) => t(key, values), locale: i18n.language, displayTime }
  return { habit: lowerFirst(title, i18n.language), cadence: formatOnboardingCadence(schedule, false, format), time: displayTime(schedule.dueTime) }
}

const DETAIL_VIEWS: readonly OnboardingFlowView[] = ['days', 'quantity', 'interval']

interface HabitSentenceProps {
  view: OnboardingFlowView
  schedule: OnboardingSchedule
  text: SentenceText
  proposed: boolean
  onOpen: (step: OnboardingQuestionStep) => void
}

type Question = 'mode' | 'days' | 'time' | null

function shapeOf(view: OnboardingFlowView, schedule: OnboardingSchedule) {
  const hasTime = Boolean(schedule.dueTime)
  const daysMissing = view === 'days' && schedule.days.length === 0
  const question: Question = view === 'mode' ? 'mode' : daysMissing ? 'days' : view === 'time' && !hasTime ? 'time' : null
  return {
    hasTime,
    question,
    cadenceShown: (view === 'summary' || view === 'time' || DETAIL_VIEWS.includes(view)) && !daysMissing,
    timeShown: view === 'summary' || (view === 'time' && hasTime),
  }
}

const QUESTION_KEY: Record<Exclude<Question, null>, string> = {
  mode: 'onboarding.flow.sentence.modeQuestion',
  days: 'onboarding.flow.when.daysLabel',
  time: 'onboarding.flow.guided.time.question',
}

/**
 * The sentence is complete at each step: it holds only what the person already said and ends with a full stop.
 * What is missing is one whole question below it.
 */
export function HabitSentence({ view, schedule, text, proposed, onOpen }: Readonly<HabitSentenceProps>) {
  const { t } = useTranslation()
  const label = (part: OnboardingQuestionStep, value: string) => t('onboarding.flow.sentence.change', { part: t(`onboarding.flow.guided.summary.${part}`), value })
  const { hasTime, question, cadenceShown, timeShown } = shapeOf(view, schedule)
  const timeText = hasTime ? text.time : t('onboarding.flow.when.anyTime')
  const comma = t('onboarding.flow.sentence.timeComma')
  return (
    <View accessibilityRole="header">
      <Sentence>
        {t('onboarding.flow.sentence.want')}
        <SentenceWord label={label('what', text.habit)} end={cadenceShown ? undefined : '.'} onPress={() => onOpen('what')}>{text.habit}</SentenceWord>
        {cadenceShown ? <SentenceWord label={label('mode', text.cadence)} active={DETAIL_VIEWS.includes(view)} offer={proposed} end={(timeShown ? comma : '.') || undefined} onPress={() => onOpen('mode')}>{text.cadence}</SentenceWord> : null}
        {timeShown && hasTime ? t('onboarding.flow.sentence.timeLead') : null}
        {timeShown ? <SentenceWord label={label('time', timeText)} active={view === 'time'} offer={proposed && hasTime} end="." onPress={() => onOpen('time')}>{timeText}</SentenceWord> : null}
        {question ? <SentenceQuestion>{t(QUESTION_KEY[question])}</SentenceQuestion> : null}
      </Sentence>
    </View>
  )
}
