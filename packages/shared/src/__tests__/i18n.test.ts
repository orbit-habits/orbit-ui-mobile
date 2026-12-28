import { describe, expect, it } from 'vitest'
import { IntlMessageFormat } from 'intl-messageformat'
import {
  isArgumentElement,
  isLiteralElement,
  isNumberElement,
  isPluralElement,
  isPoundElement,
  isSelectElement,
  parse,
  type MessageFormatElement,
} from '@formatjs/icu-messageformat-parser'
import {
  defaultLocale,
  loadLocale,
  supportedLocales,
} from '../i18n'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'

type JsonValue = string | { [key: string]: JsonValue }

const compareStrings = (left: string, right: string) => left.localeCompare(right)

function flatten(value: JsonValue, prefix = ''): Map<string, string> {
  const out = new Map<string, string>()
  if (typeof value === 'string') {
    out.set(prefix, value)
    return out
  }
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key
    for (const [leafPath, leafValue] of flatten(child, path)) {
      out.set(leafPath, leafValue)
    }
  }
  return out
}

function placeholderNames(value: string): Set<string> {
  return new Set(allMessageElements(parse(value, { ignoreTag: true }))
    .filter((element) => !isLiteralElement(element) && !isPoundElement(element))
    .map((element) => element.value))
}

function allMessageElements(elements: MessageFormatElement[]): MessageFormatElement[] {
  return elements.flatMap((element) => {
    if (isPluralElement(element) || isSelectElement(element)) {
      return [element, ...Object.values(element.options).flatMap((option) => allMessageElements(option.value))]
    }
    return [element]
  })
}

function pluralAtZero(elements: MessageFormatElement[]): MessageFormatElement[] {
  return elements.map((element) => {
    if (!isPluralElement(element) && !isSelectElement(element)) return element
    const options = Object.fromEntries(Object.entries(element.options).map(([key, option]) => [
      key, { value: pluralAtZero(option.value) },
    ]))
    if (isPluralElement(element)) options['=0'] = options.other!
    return { ...element, options }
  })
}

describe('Portuguese ICU zero plurals', () => {
  const messages = [...flatten(ptBR)].map(([key, message]) => ({
    key, message, elements: parse(message, { ignoreTag: true }),
  })).filter(({ elements }) => allMessageElements(elements).some(isPluralElement))
  const customZeroMessages = new Map([
    ['habits.count', 'nenhum hábito'],
    ['chat.preview.summary.monthDays', 'No mesmo dia do início'],
    ['habits.deleteListConfirmMessage', 'name sai da sua lista. Você pode desfazer pela mensagem que aparece.'],
    ['habits.breakdown.createCount', 'nenhum hábito'],
    ['habits.breakdown.createdSuccess', 'nenhum hábito criado'],
    ['goals.detail.derivedStreak', 'O progresso da sequência é calculado automaticamente, então não pode ser editado aqui.'],
    ['goals.detail.line.daysLeft', 'O prazo é hoje.'],
    ['notifications.newCount', 'nenhum novo'],
    ['calendar.pickTitle', 'Achei|nenhum evento'],
    ['profile.orbit.keys', 'nenhuma chave de API'],
    ['profile.keys.title', 'Nenhuma chave|ativa'],
    ['profile.allowance.left', 'nenhuma livre'],
    ['wrapped.slides.goals.some', 'Você não concluiu metas neste período.'],
    ['celebration.day.line', 'O dia ficou completo.'],
    ['pro.wrapped.goals', 'nenhuma meta|concluída'],
    ['wrapped.slides.streak.caption', 'Seu próximo registro começa uma nova sequência.'],
    ['progressScreen.streak.covered', 'Um congelamento cobriu date. Não resta nenhum.'],
    ['progressScreen.streak.automaticCovered', 'O Orbit cobriu date automaticamente com um congelamento. Não resta nenhum.'],
    ['chat.toolResult.deletedHabits', 'Apaguei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.deletedHabitsPartial', 'Apaguei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.loggedHabits', 'Registrei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.loggedHabitsPartial', 'Registrei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.rescheduledHabits', 'Reagendei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.rescheduledHabitsPartial', 'Reagendei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.skippedHabits', 'Pulei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.skippedHabitsPartial', 'Pulei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.updatedEmojis', 'Atualizei os emojis de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.updatedEmojisPartial', 'Atualizei os emojis de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.updatedHabits', 'Atualizei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.updatedHabitsPartial', 'Atualizei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.movedHabits', 'Movi 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.movedHabitsPartial', 'Movi 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.unloggedHabits', 'Desfiz o registro de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.unloggedHabitsPartial', 'Desfiz o registro de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.undidSkipHabits', 'Desfiz o pulo de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.undidSkipHabitsPartial', 'Desfiz o pulo de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.duplicatedHabits', 'Dupliquei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.duplicatedHabitsPartial', 'Dupliquei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.updatedChecklists', 'Atualizei o checklist de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.updatedChecklistsPartial', 'Atualizei o checklist de 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.linkedGoals', 'Vinculei metas a 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.linkedGoalsPartial', 'Vinculei metas a 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.restoredHabits', 'Restaurei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['chat.toolResult.restoredHabitsPartial', 'Restaurei 0 de 0 hábitos. Nenhum ficou de fora.'],
    ['profile.orbit.keysWord', 'nenhuma chave de API'],
    ['habits.skipQuestion.confirm', 'Pular'],
    ['habits.detail.ring.day', 'Nenhum dia ainda'],
    ['habits.detail.ring.scheduledDay', 'Nenhum dia agendado ainda'],
    ['habits.detail.ring.week', 'Nenhuma semana ainda'],
    ['habits.detail.ring.month', 'Nenhum mês ainda'],
    ['habits.detail.ring.year', 'Nenhum ano ainda'],
    ['habits.detail.ring.dayBlock', 'Nenhum período de every dias ainda'],
    ['habits.detail.ring.weekBlock', 'Nenhum período de every semanas ainda'],
    ['habits.detail.ring.monthBlock', 'Nenhum período de every meses ainda'],
    ['habits.detail.ring.yearBlock', 'Nenhum período de every anos ainda'],
  ])

  it('requires an explicit zero arm in every Portuguese plural, including nested arguments', () => {
    const missing = messages.flatMap(({ key, elements }) => allMessageElements(elements)
      .filter(isPluralElement)
      .filter((element) => element.options['=0'] === undefined)
      .map((element) => `${key}:${element.value}`))

    expect(messages.length).toBeGreaterThan(0)
    expect(missing).toEqual([])
  })

  it.each(messages)('renders $key with zero using plural copy or its custom zero message', ({ key, message, elements }) => {
    const numericArguments = new Set(allMessageElements(elements)
      .filter((element) => isPluralElement(element) || isNumberElement(element))
      .map((element) => element.value))
    const values = Object.fromEntries(allMessageElements(elements)
      .filter((element) => !isLiteralElement(element) && !isPoundElement(element))
      .map((element) => [element.value, numericArguments.has(element.value) ? 0 : element.value]))
    const expected = customZeroMessages.get(key)
      ?? new IntlMessageFormat(pluralAtZero(elements), 'pt-BR').format(values)

    expect(new IntlMessageFormat(message, 'pt-BR').format(values)).toBe(expected)
  })
})

function unsafeIcuApostropheOffsets(value: string): number[] {
  const offsets: number[] = []

  for (let index = 0; index < value.length;) {
    if (value[index] !== "'") {
      index += 1
      continue
    }

    const start = index
    while (value[index] === "'") index += 1
    const hasUnpairedApostrophe = (index - start) % 2 === 1
    const quotesLiteralBrace = hasUnpairedApostrophe
      && (value[index] === '{' || value[index] === '}')
      && value[index + 1] === "'"
    if (quotesLiteralBrace) {
      index += 2
      continue
    }
    const bordersIcuSyntax = value[index] === '{' || value[index] === '}' || value[index] === '#'
    if (hasUnpairedApostrophe && bordersIcuSyntax) offsets.push(start)
  }

  return offsets
}

describe('shared i18n exports', () => {
  it('exposes the default locale and supported locales', () => {
    expect(defaultLocale).toBe('en')
    expect(supportedLocales).toEqual(['en', 'pt-BR'])
  })

  it('loads the english locale bundle', async () => {
    const locale = await loadLocale('en')

    expect(locale).toHaveProperty('default')
  })

  it('loads the portuguese locale bundle', async () => {
    const locale = await loadLocale('pt-BR')

    expect(locale).toHaveProperty('default')
  })
})

function isInstructionOrFormatExample(value: string): boolean {
  return value.trim().split(/\s+/).length >= 2
    || /\d|^HH:MM$|^(?:e\.g\.|ex[.:])|^\S+@\S+\.\S+$/.test(value)
    || value === 'ORBIT'
}

describe('the share card', () => {
  it('has one Portuguese name on each text of its screen and of its guide', () => {
    const { shareCard, onboarding } = ptBR
    expect(shareCard.failTitle).toBe('Seu card|não abriu')
    expect(onboarding.featureGuide.rewardsSection.milestoneShareDesc).toContain('compartilhar o card')
    for (const text of flatten(shareCard as JsonValue).values()) expect(text).not.toMatch(/cartão/i)
  })
})

describe('bad-habit logging instructions', () => {
  it.each([
    { locale: 'en', messages: en, action: 'Log slip' },
    { locale: 'pt-BR', messages: ptBR, action: 'Registrar deslize' },
  ])('says a bad habit is logged when it happens in $locale', ({ messages, action }) => {
    expect(messages.habits.actions.logSlip).toBe(action)
  })

  it.each([
    { locale: 'en', messages: en, instruction: 'Log each slip', cleanDays: 'days without a slip', occurrence: 'logged slips' },
    { locale: 'pt-BR', messages: ptBR, instruction: 'Registre cada deslize', cleanDays: 'dias sem deslize', occurrence: 'deslize registrado' },
  ])('uses the same slip vocabulary in help and streak goals in $locale', ({ messages, instruction, cleanDays, occurrence }) => {
    expect(messages.onboarding.featureGuide.habitsSection.badHabitsDesc).toContain(instruction)
    expect(messages.habits.cleanDays).toContain(cleanDays)
    expect(messages.goals.form.loggedSlips).toContain(occurrence)
  })
})

describe('the card that a person shares', () => {
  it('has one name in Portuguese, so it is never the payment card', () => {
    const texts = [...flatten(ptBR.shareCard as JsonValue).values(), ptBR.onboarding.featureGuide.rewardsSection.milestoneShareDesc]
    expect(texts.filter((text) => /cartão/i.test(text))).toEqual([])
    expect(ptBR.shareCard.failTitle).toBe('Seu card|não abriu')
  })
})

describe('i18n locale parity', () => {
  const enFlat = flatten(en as JsonValue)
  const ptFlat = flatten(ptBR as JsonValue)

  it.each([
    { locale: 'en', catalog: en, tasks: 'Undated tasks', task: 'Undated task', noDate: 'No date', tab: 'General' },
    { locale: 'pt-BR', catalog: ptBR, tasks: 'Tarefas sem data', task: 'Tarefa sem data', noDate: 'Sem data', tab: 'Geral' },
  ])('names undated tasks consistently while retaining the navigation label in $locale', ({ catalog, tasks, task, noDate, tab }) => {
    expect(catalog.habits.viewGeneral).toBe(tab)
    expect(catalog.habits.form.noSchedule).toBe(noDate)
    expect(catalog.chat.preview.itemGroup.General).toBe(tasks)
    expect(catalog.chat.preview.summary.anytime).toBe(noDate)
    expect(catalog.chat.operation.field.is_general).toBe(noDate)
    expect(catalog.onboarding.flow.done.generalPending).toBe(task)
    expect(catalog.settings.homeScreen.showGeneral.toLowerCase()).toContain(tasks.toLowerCase())
    expect(catalog.habits.emptyGeneral.toLowerCase()).toContain(task.toLowerCase())
    for (const [key, value] of flatten(catalog)) {
      expect(value, key).not.toMatch(/sem dia fixo|sem dia certo|general habits?|hábitos? gera(?:l|is)/i)
    }
  })

  it.each([['en', enFlat], ['pt-BR', ptFlat]])('uses instructions or format examples for every %s placeholder', (_locale, catalog) => {
    const violations = [...catalog].filter(([key, value]) => /placeholder$/i.test(key) && !isInstructionOrFormatExample(value))
    expect(violations).toEqual([])
  })

  it('rejects a bare assistant name as a placeholder', () => {
    expect(isInstructionOrFormatExample('Orbit')).toBe(false)
  })

  it.each([en, ptBR])('keeps the idle composer words in its accessible name', (catalog) => {
    expect(catalog.shell.composer.inputLabel).toBe(catalog.shell.composer.placeholder)
  })

  it.each([
    { locale: 'en', catalog: en, task: 'One-time task', habit: 'Habit' },
    { locale: 'pt-BR', catalog: ptBR, task: 'Tarefa única', habit: 'Hábito' },
  ])('keeps the explicit type choices exact and distinct in $locale', ({ catalog, task, habit }) => {
    expect(catalog.habits.form.typeTask).toBe(task)
    expect(catalog.habits.form.typeHabit).toBe(habit)
    expect(new Set([catalog.habits.form.typeTask, catalog.habits.form.typeHabit]).size).toBe(2)
  })

  it.each([
    { locale: 'en', catalog: en, task: 'Task', habit: 'Habit' },
    { locale: 'pt-BR', catalog: ptBR, task: 'Tarefa', habit: 'Hábito' },
  ])('keeps the short row type nouns exact and distinct in $locale', ({ catalog, task, habit }) => {
    expect(catalog.habits.rowTypeTask).toBe(task)
    expect(catalog.habits.form.typeHabit).toBe(habit)
    expect(catalog.habits.rowTypeTask).not.toBe(catalog.habits.form.typeTask)
    expect(new Set([catalog.habits.rowTypeTask, catalog.habits.form.typeHabit]).size).toBe(2)
  })

  it('keeps internal habit type names out of copy while retaining named General surfaces', () => {
    const otherMeanings = new Set([
      'preferences.general',
      'profile.sentence.text',
      'chat.insight.overview',
      'privacy.intro.body',
      'onboarding.featureGuide.aiSection.cannotDoDesc',
      'result.task.undated',
    ])
    for (const { catalog, locale, task, internal, general } of [
      { catalog: ptFlat, locale: 'pt-BR', task: 'Tarefa única', internal: /recorrente|flexíve(l|is)|tarefas? únicas?/i, general: /\bgera(l|is)\b/i },
      { catalog: enFlat, locale: 'en', task: 'One-time task', internal: /\brecurring\b|\bflexible\b|\bone-time\b/i, general: /\bgeneral\b/i },
    ]) {
      for (const [key, value] of catalog) {
        if (otherMeanings.has(key)) continue
        if (key === 'habits.form.typeTask' && value === task) continue
        expect(value, `${locale}: ${key}`).not.toMatch(internal)
        if (key !== 'habits.viewGeneral') {
          expect(value, `${locale}: ${key}`).not.toMatch(general)
        }
      }
    }
  })

  it.each([en, ptBR])('uses the invalid-email example in the sign-in placeholder', (catalog) => {
    expect(catalog.auth.errors.invalidEmail).toContain(catalog.auth.emailPlaceholder)
  })

  it('labels the Progresso streak tier tile in both locales', () => {
    expect(en.streakDisplay.detail.tierTileLabel).toBe('Streak tier')
    expect(ptBR.streakDisplay.detail.tierTileLabel).toBe('Nível da sequência')
  })

  it.each([en, ptBR])('keeps both consent links in a valid complete template', (catalog) => {
    const template = catalog.auth.legalConsent
    const links = [...template.matchAll(/<([a-z]+)>([^<>]+)<\/\1>/g)]
    expect(links.map((match) => match[1] ?? '').sort(compareStrings)).toEqual(['privacy', 'terms'])
    expect(template.replace(/<([a-z]+)>([^<>]+)<\/\1>/g, '')).not.toMatch(/[<>]/)
  })

  it.each([['en', en], ['pt-BR', ptBR]] as const)('keeps legal document names consistent in %s', (_locale, catalog) => {
    const legalCopy = [...flatten(catalog)].filter(([key]) =>
      /^(?:terms|privacy|about|onboarding)\./.test(key) || key === 'auth.legalConsent',
    )
    const oldNames = legalCopy.filter(([, value]) =>
      /terms of service|termos de serviço/i.test(value)
      || /Privacy Policy|Política de Privacidade/.test(value),
    )

    expect(oldNames).toEqual([])
    expect(catalog.terms.intro.body).toContain(catalog.terms.title.toLowerCase())
  })

  it('uses lowercase Portuguese month names in legal update lines', () => {
    for (const document of [ptBR.terms, ptBR.privacy]) {
      expect(document.lastUpdated).toMatch(/^Última atualização: [a-zç]+ de \d{4}$/)
    }
  })

  it('names the next due day of a logged parent, and of every other row, in both locales', () => {
    expect([en.habits.schedule.nextDueTomorrow, ptBR.habits.schedule.nextDueTomorrow]).toEqual(['due tomorrow', 'volta amanhã'])
    expect([en.habits.schedule.dueTomorrow, ptBR.habits.schedule.dueTomorrow]).toEqual(['due tomorrow', 'amanhã'])
    expect([en.habits.schedule.dueInDays, ptBR.habits.schedule.dueInDays]).toEqual(['in {count}d', 'em {count}d'])
  })

  it('describes Undo after deleting habits or a goal in both locales', () => {
    for (const [locale, undoLabel, permanence] of [
      [en, 'undo', /cannot be undone/i],
      [ptBR, 'desfazer', /não dá para desfazer/i],
    ] as const) {
      for (const message of [
        locale.habits.deleteConfirmMessage,
        ...[0, 1, 2].map((count) => String(new IntlMessageFormat(locale.habits.bulkDeleteMessage).format({ count }))),
        ...[0, 1, 2].map((count) => String(new IntlMessageFormat(locale.habits.deleteListConfirmMessage).format({ count, name: 'List' }))),
        locale.goals.detail.deleteConfirm,
      ]) {
        expect(message.toLowerCase()).toContain(undoLabel)
        expect(message).not.toMatch(permanence)
      }
    }
  })

  it('keeps zero, one, and many forms for habit deletion in both locales', () => {
    for (const locale of [en, ptBR]) {
      const formatter = new IntlMessageFormat(locale.habits.deleteListConfirmMessage)
      const [zero, one, many] = [0, 1, 2].map((count) => String(formatter.format({ count, name: 'List' })))
      expect(zero).toContain('List')
      expect(zero).not.toMatch(/\d/)
      expect(one).toContain('1 item ')
      expect(many).toContain(locale === en ? '2 items ' : '2 itens ')
    }
    expect(en.habits.deleteConfirmTitle).toBe('Delete this habit?')
    expect(ptBR.habits.deleteConfirmTitle).toBe('Apagar este hábito?')
    expect(en.habits.deleteHabit).toBe('Delete habit')
    expect([ptBR.habits.deleteHabit, ptBR.habits.detail.delete, ptBR.undo.habitDeleted]).toEqual(['Apagar hábito', 'Apagar hábito', 'Hábito apagado'])
  })

  it('describes the AI daily limit without promising an upgrade removes it', () => {
    expect(en.chat.limitReachedError).toContain('midnight, your time')
    expect(ptBR.chat.limitReachedError).toContain('meia-noite, no seu fuso horário')
    for (const locale of [en, ptBR]) {
      expect(locale.errors.api.aiLimit).toBe(locale.chat.limitReachedError)
      expect(locale.chat.limitReachedError).not.toMatch(/upgrade|pro\b/i)
    }
  })

  it.each([['en', en], ['pt-BR', ptBR]] as const)('uses one localized active-habit boundary sentence in %s', (locale, messages) => {
    expect(messages.habits.form.capacityBody).toBe(messages.errors.api.habitLimit)
    const body = new IntlMessageFormat(messages.habits.form.capacityBody, locale).format({ limit: 1000 })
    expect(body).toContain(locale === 'pt-BR' ? '1.000' : '1,000')
    expect(body).toContain(locale === 'pt-BR' ? 'Sub-hábitos não contam.' : "Sub-habits don't count.")
  })

  it('spells out the local timezone in every Portuguese renewal hint', () => {
    const renewals = [...ptFlat].filter(([, message]) => message.includes('no seu fuso'))
    expect(renewals.length).toBeGreaterThan(0)
    for (const [key, message] of renewals) expect(message, key).toContain('no seu fuso horário')
  })

  it('uses masculine agreement for Orbit throughout the Portuguese catalog', () => {
    for (const [key, value] of ptFlat) {
      if (!value.includes('Orbit')) continue
      expect(value, key).not.toMatch(/(?<![\p{L}])(?:a|à|da|na|pela|uma) Orbit\b/u)
    }
    expect(ptBR.upgrade.outcomes.noticing).toMatch(/^O Orbit percebe\b/)
    expect(ptBR.terms.ai.body).toContain('um assistente de IA que usa')
    expect(ptBR.privacy.dataCollected.chat).toContain('com o Orbit')
  })

  it('separates timed-out mobile copy from confirmed web sign-out copy', () => {
    expect(en.auth.sessionExpired).toBe('Your session timed out.')
    expect(ptBR.auth.sessionExpired).toBe('Sua sessão expirou.')
    expect(en.auth.sessionSignedOut).toBe(
      'You were signed out. Sign in to pick up where you left off.',
    )
    expect(ptBR.auth.sessionSignedOut).toBe(
      'Você saiu da conta. Entre para continuar de onde parou.',
    )
    expect(en.auth.sessionRefreshFailed).toBe(
      "I couldn't refresh your session. Try again.",
    )
    expect(ptBR.auth.sessionRefreshFailed).toBe(
      'Não consegui atualizar sua sessão. Tente novamente.',
    )
  })

  it('has identical key-path sets across en and pt-BR', () => {
    const enKeys = new Set(enFlat.keys())
    const ptKeys = new Set(ptFlat.keys())

    const missingInPt = [...enKeys].filter((key) => !ptKeys.has(key)).sort(compareStrings)
    const missingInEn = [...ptKeys].filter((key) => !enKeys.has(key)).sort(compareStrings)

    expect(missingInPt).toEqual([])
    expect(missingInEn).toEqual([])
  })

  it('counts ICU arguments without mistaking plural option text for placeholders', () => {
    expect([...placeholderNames('Delete {count, plural, one {habit} other {habits}}?')]).toEqual(['count'])
    expect([...placeholderNames('{count, plural, one {{name} leaves.} other {{name} and # others leave.}}')].sort(compareStrings)).toEqual(['count', 'name'])
  })

  it('has matching placeholder names per key across en and pt-BR', () => {
    const mismatches: Array<{ key: string; en: string[]; pt: string[] }> = []

    for (const [key, enValue] of enFlat) {
      const ptValue = ptFlat.get(key)
      if (ptValue === undefined) continue
      const enNames = [...placeholderNames(enValue)].sort(compareStrings)
      const ptNames = [...placeholderNames(ptValue)].sort(compareStrings)
      if (enNames.join('|') !== ptNames.join('|')) {
        mismatches.push({ key, en: enNames, pt: ptNames })
      }
    }

    expect(mismatches).toEqual([])
  })

  it('escapes apostrophes bordering ICU syntax in every locale message', () => {
    const violations: string[] = []

    for (const [locale, messages] of [['en', enFlat], ['pt-BR', ptFlat]] as const) {
      for (const [key, value] of messages) {
        for (const offset of unsafeIcuApostropheOffsets(value)) {
          violations.push(`${locale}:${key}@${offset}`)
        }
      }
    }

    expect(violations).toEqual([])
  })

  it.each([
    { locale: 'en', message: "Remind me to '{'habit'}' at '{'time'}'.", expected: 'Remind me to {habit} at {time}.' },
    { locale: 'pt-BR', message: "Me lembre de '{'hábito'}' às '{'hora'}'.", expected: 'Me lembre de {hábito} às {hora}.' },
  ])('accepts paired literal-brace quotes without treating them as unsafe apostrophes in $locale', ({ locale, message, expected }) => {
    expect(new IntlMessageFormat(message, locale).format()).toBe(expected)
    expect(unsafeIcuApostropheOffsets(message)).toEqual([])
  })

  it('flags an unpaired apostrophe before an ICU closing brace', () => {
    const key = 'apostropheBeforeClosingBrace'
    const value = "{count, plural, one {day'} other {days}}"
    const violations = unsafeIcuApostropheOffsets(value).map(
      (offset) => `fixture:${key}@${offset}`,
    )

    expect(violations).toEqual(['fixture:apostropheBeforeClosingBrace@24'])
  })

  it('does not expose retired relationship translation groups', () => {
    const retiredRootKey = ['chall', 'enges'].join('')
    const removedRootKey = ['so', 'cial'].join('')
    const removedProfileKey = ['public', 'Profile'].join('')

    for (const locale of [en, ptBR]) {
      const localeRecord = locale as Record<string, unknown>
      expect(localeRecord).not.toHaveProperty(retiredRootKey)
      expect(localeRecord).not.toHaveProperty(removedRootKey)
      expect(localeRecord.profile).not.toHaveProperty(removedProfileKey)
      expect(localeRecord.nav).not.toHaveProperty(removedRootKey)
      expect(
        (localeRecord.onboarding as Record<string, Record<string, unknown>>).featureGuide,
      ).not.toHaveProperty(removedRootKey)
    }
  })

  it('keeps goal filter copy under the Progress screen namespace', () => {
    for (const locale of [en, ptBR]) {
      const localeRecord = locale as Record<string, unknown>
      const goals = localeRecord.goals as Record<string, unknown>

      expect(goals).not.toHaveProperty('filters')
      expect(locale.progressScreen.goals.filterEmpty).toBeTruthy()
      expect(locale.progressScreen.goals.clearFilter).toBeTruthy()
    }
  })

  it('uses apagar for Portuguese deletion verbs', () => {
    const offenders = [...ptFlat].filter(([, value]) => /\bexclu(?:ir|indo|íd[oa]s?|[aioe]\w*)\b/i.test(value)).map(([key]) => key)

    expect(offenders).toEqual([])
  })

  it('keeps sharing and referral guide rows under rewards', () => {
    for (const flat of [enFlat, ptFlat]) {
      expect(flat.get('onboarding.featureGuide.rewardsSection.milestoneShareTitle')).toBeTruthy()
      expect(flat.get('onboarding.featureGuide.rewardsSection.referralsTitle')).toBeTruthy()
    }
  })

  it('enforces unslop-ui chart readout, unread key removal, count-free tool titles, and single-sentence feature guide copy', () => {
    expect(en.charts.bar.selectedDay).toBe('{date} · {done} of {scheduled}')
    expect(ptBR.charts.bar.selectedDay).toBe('{date} · {done} de {scheduled}')
    const removedKeys = [
      ['aiRail', 'title'].join('.'), ['aiRail', 'subtitle'].join('.'),
      `profile.subscription.${['pro', 'Hint'].join('')}`, `profile.subscription.${['free', 'Hint'].join('')}`, `profile.subscription.${['trialEnded', 'Hint'].join('')}`,
    ]
    for (const [locale, flat] of [['en', enFlat], ['pt-BR', ptFlat]] as const) {
      for (const removed of removedKeys) {
        expect(flat.has(removed), `${locale}: ${removed}`).toBe(false)
      }
      expect(flat.get('onboarding.featureGuide.aiSection.toolsBreadthTitle'), locale).not.toMatch(/\d/)
      expect(flat.get('onboarding.featureGuide.connectSection.assistantCanDoTitle'), locale).not.toMatch(/\d/)
      for (const [key, value] of flat) {
        if (!key.startsWith('onboarding.featureGuide.') || !key.endsWith('Desc') && !key.endsWith('DescIos')) continue
        expect(value, `${locale}: ${key}`).toMatch(/^[^.!?]+\.$/)
        expect(value, `${locale}: ${key}`).not.toMatch(/\b(?:71|93)\b|circle|círculo|colorid|in color|search icon|ícone de busca|\bflag\b|\bbandeira\b|chips below|filtros abaixo/i)
      }
    }
    for (const [key, value] of enFlat) {
      if (!key.startsWith('onboarding.featureGuide.') || !key.endsWith('Title')) continue
      const trailingWords = value.split(/\s+/).slice(1).filter((word) => !/^(?:Orbit|Wrapped|Progress|Profile|Today|Google|Calendar|Android|MCP|XP|API)$/.test(word))
      expect(trailingWords.filter((word) => /^\p{Lu}/u.test(word)), key).toEqual([])
    }
  })

})


describe('Calendar any-time overflow label', () => {
  it.each([{ locale: 'en', messages: en }, { locale: 'pt-BR', messages: ptBR }])('shows the hidden count in the overflow label in $locale', ({ locale, messages }) => {
    const label = new IntlMessageFormat(messages.calendar.timeGrid.moreLabel, locale)
    for (const count of [0, 1, 2, 7]) expect(String(label.format({ count }))).toContain(String(count))
  })
})

describe('native plural messages', () => {
  it('prevents pipe plurals from reaching plain translation calls on either platform', () => {
    for (const messages of [en, ptBR]) {
      expect([...flatten(messages)].filter(([, message]) => message.includes(' | ')).map(([key]) => key)).toEqual([])
    }
  })
})


describe('counted message grammar', () => {
  const cardinalArguments = new Set([
    'count', 'n', 'days', 'minutes', 'hours', 'allowance', 'limit', 'max',
    'total', 'done', 'used', 'shown', 'current', 'banked', 'ceiling', 'due', 'scheduled',
    'needed', 'overage', 'proDays', 'skippedCount', 'totalCount',
  ])
  const invariantMessages = {
    abbreviatedUnits: [
      'notifications.minutesAgo', 'notifications.hoursAgo', 'notifications.daysAgo',
      'habits.schedule.dueInDays', 'habits.frequency.flexibleLabel',
    ],
    positionsAndNumericReadouts: [
      'auth.codeDigit', 'habits.reorderMoved', 'habits.reorderBoundary',
      'habits.moveParent.invalidDepth', 'habits.rowProgress',
      'habits.form.checklistItemLabel', 'calendar.showingCount',
      'charts.bar.selectedDay', 'charts.bar.readout', 'chat.choice.position',
      'chat.habitList.count', 'chat.plan.count', 'chat.insight.pageAnnounce', 'chat.streakCard.xp',
      'chat.recordList.count', 'chat.preview.summary.repeatInterval',
      'wrapped.progressLabel', 'onboarding.flow.step', 'habits.flow.progress', 'upgrade.billing.usage.aiMessagesOf',
      'progressScreen.streak.freezesCount',
      'progressScreen.goals.position', 'progressScreen.goals.reorderMoved',
      'progressScreen.goals.reorderBoundary', 'progressScreen.achievements.xp',
      'progressScreen.achievements.progress', 'progressScreen.achievements.progressLabel',
      'progressScreen.orbit.day', 'progressScreen.streak.nextOf', 'progressSun.title',
    ],
    formattedWeekdayNames: [
      'habits.form.understoodDay', 'habits.form.understoodDayAt',
      'habits.form.understoodDays', 'habits.form.understoodDaysAt',
      'calendar.recurrenceWeeklyDays', 'onboarding.flow.when.cadence.fixed',
      'onboarding.flow.when.cadence.fixedAt',
    ],
    formattedMonthDays: ['habits.frequency.onMonthDays'],
    suppliedUnitOrUnitlessQuantity: [
      'chat.goalList.progress', 'goals.progressOf', 'progressScreen.goals.progress',
    ],
    invariantQuantifiers: [
      'notifications.bellWithCount', 'shell.composer.usage', 'shell.composer.usageWeekly',
      'calendar.timeGrid.moreLabel',
      'chat.preview.more', 'chat.daySummary.wheelOf',
    ],
  }

  it('requires ICU plurals for cardinal messages unless their grammar is count invariant', () => {
    const invariantKeys = new Set(Object.values(invariantMessages).flat())
    const violations: string[] = []
    for (const [locale, messages] of [['en', en], ['pt-BR', ptBR]] as const) {
      for (const [key, message] of flatten(messages)) {
        const elements = allMessageElements(parse(message, { ignoreTag: true }))
        if (!elements.some((element) => (isArgumentElement(element) || isNumberElement(element)) && cardinalArguments.has(element.value))) continue
        if (elements.some(isPluralElement) || invariantKeys.has(key)) continue
        violations.push(`${locale}:${key}`)
      }
    }
    expect(violations).toEqual([])
  })
})
