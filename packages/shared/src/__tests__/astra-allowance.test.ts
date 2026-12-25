import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import { createAstraAllowanceTranslator } from '../utils/astra-allowance'

const translate = (key: string, values?: Record<string, string | number | Date>) => `${key}:${JSON.stringify(values ?? {})}`

describe('Astra allowance copy', () => {
  it.each([undefined, null, 'day'] as const)('retains daily wording for period %s', (aiMessagesPeriod) => {
    const copy = createAstraAllowanceTranslator(translate, { aiMessagesPeriod }, 'en')
    expect(copy('shell.composer.usage', { used: 2, limit: 5 })).toBe('shell.composer.usage:{"used":2,"limit":5}')
    expect(copy('shell.composer.limit.renewal')).toBe('shell.composer.limit.renewal:{}')
  })

  it.each([
    ['en', 'America/Sao_Paulo', '2026-11-09T02:00:00Z', 'Sunday'],
    ['en', 'Asia/Tokyo', '2026-11-08T15:00:00Z', 'Monday'],
    ['pt-BR', 'America/Sao_Paulo', '2026-11-09T02:00:00Z', 'domingo'],
    ['pt-BR', 'Europe/Lisbon', '2026-11-09T00:00:00Z', 'segunda-feira'],
  ])('uses the returned reset in %s and %s', (locale, timeZone, aiMessagesResetsAt, day) => {
    const copy = createAstraAllowanceTranslator(translate, { aiMessagesPeriod: 'week', aiMessagesResetsAt, timeZone }, locale)
    expect(copy('shell.composer.limit.renewal')).toBe(`shell.composer.limit.renewalWeekly:${JSON.stringify({ day })}`)
  })

  it('does not invent a reset when only the weekly period is present', () => {
    const copy = createAstraAllowanceTranslator(translate, { aiMessagesPeriod: 'week' }, 'en')
    expect(copy('shell.composer.limit.renewal')).toBe('shell.composer.limit.renewalWeeklyUnknown:{}')
    expect(copy('chat.dailyBudgetReached')).toBe('chat.dailyBudgetReached:{}')
    expect(copy('habits.form.dateBudgetReached')).toBe('habits.form.dateBudgetReached:{}')
  })

  it.each([['en', en], ['pt-BR', ptBR]] as const)('has a text in %s for each key that the weekly period changes', (locale, messages) => {
    const keys = new Set<string>()
    const collect = (group: object, head: string) => {
      for (const [name, value] of Object.entries(group)) {
        if (typeof value === 'string') keys.add(head + name)
        else collect(value as object, `${head}${name}.`)
      }
    }
    collect(messages, '')
    const missing: string[] = []
    let changed = 0
    for (const aiMessagesResetsAt of [undefined, '2026-11-09T02:00:00Z']) {
      const weekly = createAstraAllowanceTranslator((key) => key, { aiMessagesPeriod: 'week', aiMessagesResetsAt }, locale)
      for (const key of keys) {
        const used = weekly(key)
        if (used !== key) changed += 1
        if (!keys.has(used)) missing.push(used)
      }
    }
    expect(changed).toBeGreaterThan(0)
    expect(missing).toEqual([])
  })
})
