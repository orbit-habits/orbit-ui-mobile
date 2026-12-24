import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { countedMessageExamples, pluralMessageCases } from '@orbit/shared/test-support/plural-messages'
import { testI18n } from '@/__tests__/support/i18n'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { i18n } from '@/lib/i18n'
import { plural } from '@/lib/plural'

describe('mobile i18n interpolation', () => {
  it.each([
    { locale: 'en', one: '1 step', other: '2 steps', diff: 'Date: from Not set to Monday', more: 'and 30 more' },
    { locale: 'pt-BR', one: '1 etapa', other: '2 etapas', diff: 'Data: de Não definido para segunda-feira', more: 'e mais 30' },
  ])('renders preview and trace copy in $locale', async ({ locale, one, other, diff, more }) => {
    await i18n.changeLanguage(locale)
    expect(i18n.t('chat.trace.steps', { count: 1 })).toBe(one)
    expect(i18n.t('chat.trace.steps', { count: 2 })).toBe(other)
    expect(i18n.t('chat.preview.diff', {
      field: locale === 'en' ? 'Date' : 'Data',
      old: locale === 'en' ? 'Not set' : 'Não definido',
      new: locale === 'en' ? 'Monday' : 'segunda-feira',
    })).toBe(diff)
    expect(i18n.t('chat.preview.more', { count: 30 })).toBe(more)
  })

  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it.each([
    {
      locale: 'en',
      open: 'This goal reached its target but is still open. Complete it when you are ready.',
    },
    {
      locale: 'pt-BR',
      open: 'Você bateu esta meta, mas ela continua ativa. Conclua quando quiser.',
    },
  ])('renders truthful goal completion copy through the app i18n instance in $locale', async ({ locale, open }) => {
    await i18n.changeLanguage(locale)

    expect(i18n.t('goals.detail.completeWhy')).toBe(open)
  })

  it('interpolates single-brace placeholders', () => {
    expect(
      i18n.t('profile.settingsRows.timezoneValue', { timeZone: 'America/Sao_Paulo' }),
    ).toBe('Time zone America/Sao_Paulo')
  })

  it('works with the plural helper for pipe-separated forms', () => {
    expect(plural(i18n.t('streakDisplay.badge.tooltip', { count: 1 }), 1)).toBe('1-day streak')
    expect(plural(i18n.t('streakDisplay.badge.tooltip', { count: 3 }), 3)).toBe('3-day streak')
  })

  it('matches web plural selection for scoped bulk and calendar copy', () => {
    expect(
      plural(i18n.t('habits.bulkDeleteMessage', { count: 1 }), 1),
    ).toBe('This removes 1 habit and any sub-habits. You can undo it from the message that appears.')
    expect(plural(i18n.t('undo.habitsDeleted', { count: 1 }), 1)).toBe('1 habit deleted')
    expect(plural(i18n.t('undo.habitsDeleted', { count: 2 }), 2)).toBe('2 habits deleted')
    expect(
      plural(i18n.t('habits.deleteListConfirmMessage', { name: 'Read', count: 1 }), 1),
    ).toBe('Read and 1 item inside it leave your list. You can undo it from the message that appears.')
    expect(
      plural(i18n.t('habits.deleteListConfirmMessage', { name: 'Read', count: 2 }), 2),
    ).toBe('Read and 2 items inside it leave your list. You can undo it from the message that appears.')
    expect(
      i18n.t('calendar.dayDetail.completionSummary', { done: 1, total: 1 }),
    ).toBe('1 of 1 logged')
    expect(plural(i18n.t('goals.deadline.daysLeft', { n: 1 }), 1)).toBe('1 day left')
    expect(plural(i18n.t('goals.deadline.daysLeft', { n: 3 }), 3)).toBe('3 days left')
    expect(plural(i18n.t('habits.frequency.everyNWeeks', { n: 2 }), 2)).toBe('Every 2 weeks')
    expect(plural(i18n.t('habits.breakdown.createdSuccess', { n: 2 }), 2)).toBe('Created 2 habits successfully')
  })

  it.each([
    { locale: 'en', count: 0, expected: 'Streak progress is calculated automatically, so it cannot be edited here.' },
    { locale: 'en', count: 1, expected: 'It comes from the current streak of the linked habit, so it cannot be edited here.' },
    { locale: 'en', count: 3, expected: 'It comes from the smallest current streak among the 3 linked habits, so it cannot be edited here.' },
    { locale: 'pt-BR', count: 0, expected: 'O progresso da sequência é calculado automaticamente, então não pode ser editado aqui.' },
    { locale: 'pt-BR', count: 1, expected: 'Vem da sequência atual do hábito ligado a esta meta, então não pode ser editado aqui.' },
    { locale: 'pt-BR', count: 3, expected: 'Vem da menor sequência atual entre os 3 hábitos ligados a esta meta, então não pode ser editado aqui.' },
  ])('renders derived streak copy in $locale at count $count', async ({ locale, count, expected }) => {
    await i18n.changeLanguage(locale)

    expect(plural(i18n.t('goals.detail.derivedStreak', { count }), count)).toBe(expected)

    await i18n.changeLanguage('en')
  })
})

const localeCases = [
  {
    locale: 'en',
    one: {
      stripWindow: 'Activity over the last 1 day',
      repairEmpty: 'The gap is still open, but no freeze is banked to cover it. This repair offer ends today.',
      daysLeft: '1 day left',
    },
    other: {
      stripWindow: 'Activity over the last 2 days',
      repairEmpty: 'The gap is still open, but no freeze is banked to cover it. This repair offer ends today.',
      daysLeft: '2 days left',
    },
    named: 'Completion on Monday: 80%',
    created: "Created 'Corrida'",
    streak: '4-day streak',
  },
  {
    locale: 'pt-BR',
    one: {
      stripWindow: 'Atividade nos últimos 1 dia',
      repairEmpty: 'A lacuna continua em aberto, mas não há congelamento guardado para cobri-la. Esta oferta de reparo termina hoje.',
      daysLeft: 'Falta 1 dia',
    },
    other: {
      stripWindow: 'Atividade nos últimos 2 dias',
      repairEmpty: 'A lacuna continua em aberto, mas não há congelamento guardado para cobri-la. Esta oferta de reparo termina hoje.',
      daysLeft: 'Faltam 2 dias',
    },
    named: 'Conclusão em segunda-feira: 80%',
    created: "'Corrida' criado",
    streak: 'Sequência de 4 dias',
  },
] as const

describe.each(localeCases)('mobile i18n in $locale', ({ locale, one, other, named, created, streak }) => {
  it('renders ICU plurals and plain interpolation through the real configuration', async () => {
    await i18n.changeLanguage(locale)

    expect(i18n.t('progressScreen.streak.stripWindow', { count: 1 })).toBe(one.stripWindow)
    expect(i18n.t('progressScreen.streak.stripWindow', { count: 2 })).toBe(other.stripWindow)
    expect(i18n.t('progressScreen.streak.repairEmpty', { count: 1 })).toBe(one.repairEmpty)
    expect(i18n.t('progressScreen.streak.repairEmpty', { count: 2 })).toBe(other.repairEmpty)
    expect(i18n.t('progressScreen.goals.daysLeft', { count: 1 })).toBe(one.daysLeft)
    expect(i18n.t('progressScreen.goals.daysLeft', { count: 2 })).toBe(other.daysLeft)
    expect(i18n.t('shareCard.weeklyBarLabel', { day: locale === 'en' ? 'Monday' : 'segunda-feira', percent: 80 })).toBe(named)
    expect(i18n.t('habits.clarification.successCreated', { name: 'Corrida' })).toBe(created)
    expect(i18n.t('shareCard.streak', { count: 4 })).toBe(streak)
  })
})

it.each([
  {
    locale: 'en',
    one: 'You completed one goal in this period.',
    other: 'You completed 4 goals in this period.',
  },
  {
    locale: 'pt-BR',
    one: 'Você concluiu uma meta neste período.',
    other: 'Você concluiu 4 metas neste período.',
  },
])('renders exact Wrapped goal captions in $locale', async ({ locale, one, other }) => {
  await i18n.changeLanguage(locale)

  expect(i18n.t('wrapped.slides.goals.some', { count: 1 })).toBe(one)
  expect(i18n.t('wrapped.slides.goals.some', { count: 4 })).toBe(other)
})

afterAll(async () => {
  await i18n.changeLanguage('en')
})

describe('native plural messages', () => {
  it.each([
    { locale: 'en', suffix: ['0 selected', '1 selected', '2 selected'], unit: ['days', 'day', 'days'], habit: ['no habits', 'one habit', '2 habits'], trial: ['0 trial days left', '1 trial day left', '2 trial days left'] },
    { locale: 'pt-BR', suffix: ['0 selecionados', '1 selecionado', '2 selecionados'], unit: ['dias', 'dia', 'dias'], habit: ['nenhum hábito', 'um hábito', '2 hábitos'], trial: ['Faltam 0 dias de teste', 'Falta 1 dia de teste', 'Faltam 2 dias de teste'] },
  ])('renders count, n and days selectors without a plural wrapper in $locale', async ({ locale, suffix, unit, habit, trial }) => {
    await i18n.changeLanguage(locale)
    for (const count of [0, 1, 2]) {
      expect(i18n.t('common.selected', { n: count })).toBe(suffix[count])
      expect(i18n.t('celebration.streak.unit', { count })).toBe(unit[count])
      expect(i18n.t('habits.count', { n: count })).toBe(habit[count])
      expect(i18n.t('upgrade.convert.trialDaysLeft', { days: count })).toBe(trial[count])
    }
  })
})

it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('never returns ICU source from the app or test formatter in $locale', ({ locale, messages }) => {
  for (const formatter of [i18n, testI18n]) {
    const t = formatter.getFixedT(locale)
    for (const { key, values } of pluralMessageCases(messages)) {
      for (const count of [0, 1, 2, 14, 100]) {
        expect(t(key, values(count)), `${key}, count=${count}`).not.toMatch(/,\s*plural\s*,/)
      }
    }
  }
})

it.each([
  { locale: 'en', singular: '1 event', plural: '2 events', day: '1 trial day left', days: '14 trial days left' },
  { locale: 'pt-BR', singular: '1 evento', plural: '2 eventos', day: 'Falta 1 dia de teste', days: 'Faltam 14 dias de teste' },
])('formats the event and trial branches in $locale', ({ locale, singular, plural, day, days }) => {
  const t = i18n.getFixedT(locale)
  expect(t('calendar.eventsFound', { count: 1 })).toBe(singular)
  expect(t('calendar.eventsFound', { count: 2 })).toBe(plural)
  expect(t('upgrade.convert.trialDaysLeft', { days: 1 })).toBe(day)
  expect(t('upgrade.convert.trialDaysLeft', { days: 14 })).toBe(days)
})


it.each(countedMessageExamples)('inflects queued changes, items and elapsed days in $locale', ({ locale, queued, syncing, items, days }) => {
  const t = i18n.getFixedT(locale)
  for (const count of [0, 1, 2]) {
    expect(t('common.queued', { count })).toBe(queued[count])
    expect(t('common.syncing', { count })).toBe(syncing[count])
    expect(t('chat.recordList.templateCount', { count })).toBe(items[count])
    expect(t('celebration.streak.line', { count })).toBe(days[count])
  }
})
