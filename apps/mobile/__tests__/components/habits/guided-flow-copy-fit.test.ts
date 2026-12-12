import { Resvg } from '@resvg/resvg-js'
import { IntlMessageFormat } from 'intl-messageformat'
import { describe, expect, it } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { PADDING } from '@orbit/shared/theme'

const WIDTHS = [360, 375, 412] as const
const CATALOGS = { en, 'pt-BR': ptBR } as const
const FONTS = {
  question: { family: 'Space Grotesk', size: 22, file: '@expo-google-fonts/space-grotesk/500Medium/SpaceGrotesk_500Medium.ttf' },
  line: { family: 'Geist', size: 14, file: '@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf' },
} as const
const BLOCK_MAX = 592

type Font = (typeof FONTS)[keyof typeof FONTS]
type Copy = typeof ptBR
type Locale = keyof typeof CATALOGS

function textWidth(text: string, font: Font) {
  const escaped = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="100"><text y="60" font-family="${font.family}" font-size="${font.size}">${escaped}</text></svg>`
  const bounds = new Resvg(svg, { font: { fontFiles: [require.resolve(font.file)], loadSystemFonts: false } }).getBBox()!
  return Math.ceil(bounds.x + bounds.width)
}

function lineCount(text: string, available: number, font: Font) {
  let lines = 1
  let current = ''
  for (const word of text.split(' ')) {
    const next = current ? `${current} ${word}` : word
    if (current && textWidth(next, font) > available) {
      lines += 1
      current = word
    } else current = next
  }
  return lines
}

function guidedCopy(copy: Copy, locale: Locale) {
  const format = (message: string, values: Record<string, string | number> = {}) => String(new IntlMessageFormat(message, locale).format(values))
  const flow = copy.habits.flow
  const goal = copy.goals
  const onboarding = copy.onboarding.flow
  const parts = locale === 'en' ? 'every day at 8:00 AM' : 'todo dia às 08:00'
  const time = locale === 'en' ? '8:00 PM' : '20:00'
  return {
    questions: {
      'habit what': flow.what.question,
      'habit when': flow.when.question,
      'habit time': flow.time.question,
      'habit reminder': format(flow.reminder.question, { time }),
      'habit confirm': flow.confirm.question,
      'habit type': flow.type.question,
      'habit repeat': flow.repeat.question,
      'habit duration': flow.duration.question,
      'habit reminder kind': flow.reminderKind.question,
      'habit more': flow.more,
      'habit description': flow.optional.description,
      'habit checklist': flow.optional.checklist,
      'habit sub-habits': flow.optional.subHabits,
      'habit avoid': flow.optional.avoid,
      'habit slip alert': flow.optional.slipAlert,
      'habit tags': flow.optional.tags,
      'habit goals': flow.optional.goals,
      'habit end date': flow.optional.endDate,
      'habit parent': flow.optional.parent,
      'habit templates': flow.templates.question,
      'habit template name': flow.templates.saveQuestion,
      'goal title': goal.form.title,
      'goal tracking': goal.form.typeQuestion,
      'goal amount': goal.form.targetValueQuestion,
      'goal deadline': goal.form.deadlineQuestion,
      'goal habits': goal.flow.habits.question,
      'onboarding talk': onboarding.guided.intro.talk.title,
      'onboarding routine': onboarding.guided.intro.routine.title,
      'onboarding restart': onboarding.guided.intro.restart.title,
      'onboarding what': onboarding.guided.what.question,
      'onboarding what legacy': onboarding.what.title,
      'onboarding mode': onboarding.when.scheduleMode,
      'onboarding days': onboarding.when.daysLabel,
      'onboarding unit': onboarding.when.frequencyUnitLabel,
      'onboarding quantity': onboarding.guided.quantity.question,
      'onboarding interval': onboarding.guided.interval.question,
      'onboarding time': onboarding.guided.time.question,
      'onboarding summary': onboarding.guided.summary.question,
      'onboarding remind': format(onboarding.guided.remind.question, { time }),
      'onboarding remind asked': onboarding.remind.title,
      'onboarding remind no time': onboarding.remind.noTimeTitle,
      'onboarding remind no day': onboarding.remind.noDayTitle,
      'onboarding remind denied': onboarding.remind.deniedTitle,
      'onboarding remind refused': onboarding.remind.refusedTitle,
      'onboarding remind unsupported': onboarding.remind.unsupportedTitle,
      'onboarding remind failed': onboarding.remind.failedTitle,
    },
    lines: {
      'habit what empty': flow.what.lineEmpty,
      'habit what typed': flow.what.lineTyped,
      'habit what understood': format(flow.what.lineUnderstood, { parts }),
      'habit what offline': flow.orbit.offline,
      'habit when': flow.when.line,
      'habit time': flow.time.line,
      'habit reminder': flow.reminder.line,
      'habit confirm': flow.confirm.line,
      'habit confirm from conversation': copy.habits.form.fromConversation,
      'habit type': flow.type.line,
      'habit repeat': flow.repeat.line,
      'habit checklist': flow.checklist.line,
      'habit templates': flow.templates.line,
      'habit templates empty': flow.templates.lineEmpty,
      'habit template name': flow.templates.saveLine,
      'habit tags intro': flow.tags.lineIntro,
      'habit tags empty': format(flow.tags.lineEmpty, { tag: 'Saúde' }),
      'habit goals': flow.goals.line,
      'habit goals empty': flow.goals.lineEmpty,
      'goal title': goal.flow.what.line,
      'goal tracking': goal.flow.track.line,
      'goal amount': goal.flow.amount.line,
      'goal amount streak': goal.flow.amount.streakLine,
      'goal deadline': goal.flow.deadline.line,
      'goal habits': goal.form.habitsExplainer,
      'goal habits empty': goal.form.habitsInvitation,
      'onboarding time': onboarding.guided.time.line,
      'onboarding summary': format(flow.what.lineUnderstood, { parts }),
      'onboarding remind': onboarding.guided.remind.line,
    },
  }
}

const cases = WIDTHS.flatMap((width) => (['en', 'pt-BR'] as const).map((locale) => ({ width, locale })))

describe('the guided habit, goal and onboarding copy on Android', () => {
  it.each(cases)('keeps each Orbit line at 14 and each question at 22 on one line at $width in $locale', ({ width, locale }) => {
    const available = Math.min(BLOCK_MAX, width - PADDING.screenGutter * 2)
    const { questions, lines } = guidedCopy(CATALOGS[locale], locale)
    expect(Object.keys(questions).length).toBeGreaterThan(40)
    for (const [name, question] of Object.entries(questions)) expect(lineCount(question, available, FONTS.question), `${name}: ${question}`).toBe(1)
    for (const [name, line] of Object.entries(lines)) expect(lineCount(line, available, FONTS.line), `${name}: ${line}`).toBe(1)
  })
})
