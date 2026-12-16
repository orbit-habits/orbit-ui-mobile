import { describe, expect, it } from 'vitest'
import en from '../i18n/en.json'
import ptBR from '../i18n/pt-BR.json'
import {
  DEFAULT_FREE_COLOR_SCHEME,
  canAccessEntitlement,
  resolveAccessibleColorScheme,
  resolveUpgradeEntitlementDenial,
  getUpgradeTierReservation,
} from '../utils/upgrade'

function getMessageValue(
  messages: Record<string, unknown>,
  dottedKey: string,
): unknown {
  return dottedKey.split('.').reduce<unknown>((current, segment) => {
    if (current && typeof current === 'object' && segment in current) {
      return (current as Record<string, unknown>)[segment]
    }
    return undefined
  }, messages)
}

describe('upgrade utils', () => {
  it.each([en, ptBR])('reserves complete annual and monthly content in each locale before a price response', (messages) => {
    const t = (key: string, params?: Record<string, unknown>) => {
      const message = getMessageValue(messages, key)
      if (typeof message !== 'string') throw new Error(`Missing message: ${key}`)
      return message.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name]))
    }
    const annual = getUpgradeTierReservation('yearly', t)
    const monthly = getUpgradeTierReservation('monthly', t)
    expect(annual.heroLine).toBe(messages.upgrade.plans.yearly.heroLine)
    expect(annual.secondLine).toContain(messages.upgrade.plans.loading)
    expect(annual.couponLine).toBe(monthly.couponLine)
    expect(annual.couponLine).toContain(messages.upgrade.plans.loading)
    expect(monthly.heroLine).toBeUndefined()
    expect(monthly.secondLine).toBeUndefined()
    expect(annual.price).toBe(messages.upgrade.plans.loading)
    expect(monthly.price).toBe(messages.upgrade.plans.loading)
  })

  it('keeps removed feature and preference copy accurate in both locales', () => {
    const removedKeys = [
      'trial.expired.allColors',
      'upgrade.features.colors',
      'upgrade.plans.proFeatures.themes',
    ]

    for (const locale of [en, ptBR]) {
      for (const key of removedKeys) {
        expect(getMessageValue(locale as Record<string, unknown>, key)).toBeUndefined()
      }
    }

    expect(en.profile.freshStart.preservePreferences).toBe(
      'Theme, language, and time zone',
    )
    expect(ptBR.profile.freshStart.preservePreferences).toBe(
      'Tema, idioma e fuso horário',
    )
    expect(en.privacy.dataCollected.preferences).toContain('color scheme')
    expect(ptBR.privacy.dataCollected.preferences).toContain('cor do tema')
  })

  it('keeps the D70 plan breakdown on the rendered upgrade screen in both locales', () => {
    expect(en.upgrade.convert).toMatchObject({
      promise: 'The plan changes what Orbit can do, never your habits and logs.',
      freeHeading: '7x more AI messages.',
      trialHeading: '250 a week.',
      freeAllowance: '5',
      proAllowance: '250',
      perDay: 'messages/day',
      perWeek: 'messages/week',
    })
    expect(ptBR.upgrade.convert).toMatchObject({
      promise: 'O plano muda o que o Orbit pode fazer, nunca os seus hábitos e registros.',
      freeHeading: 'Cota de IA 7x maior.',
      trialHeading: '250 por semana.',
      freeAllowance: '5',
      proAllowance: '250',
      perDay: 'por dia',
      perWeek: 'por semana',
    })
    for (const messages of [en, ptBR]) {
      expect(Object.keys(messages.upgrade.outcomes)).toEqual(['label', 'astra', 'calendar', 'retrospective', 'noticing'])
      expect(messages.upgrade.outcomes.astra).toContain('250')
      expect(messages.upgrade.outcomes.calendar).toContain(messages === en ? 'Google Calendar' : 'Google Agenda')
      expect(messages.upgrade.outcomes.noticing).toContain('Orbit')
    }
  })

  it('has matching locale entries for the allowance pitch and no matrix copy', () => {
    const copyKeys = [
      'upgrade.convert.promise',
      'upgrade.convert.freeHeading',
      'upgrade.convert.freeEyebrow',
      'upgrade.convert.trialEyebrow',
      'upgrade.convert.trialDaysLeft',
      'upgrade.convert.trialLastDay',
      'upgrade.convert.trialHeading',
      'upgrade.convert.promise',
      'upgrade.convert.trustLine',
      'upgrade.convert.cancelAnytime',
      'upgrade.convert.handOff',
      'upgrade.plans.renewalNote',
      'upgrade.convert.allowanceLabel',
      'upgrade.convert.freeAllowance',
      'upgrade.convert.proAllowance',
      'upgrade.convert.perDay',
      'upgrade.convert.allowanceNote',
      'upgrade.outcomes.label',
      'upgrade.outcomes.astra',
      'upgrade.outcomes.calendar',
      'upgrade.outcomes.retrospective',
      'upgrade.outcomes.noticing',
      'upgrade.plans.loading',
      'upgrade.plans.intervalLabel',
      'upgrade.plans.interval.monthly',
      'upgrade.plans.interval.annual',
      'upgrade.plans.recommended',
      'upgrade.plans.cta',
      'upgrade.plans.yearly.heroLine',
      'upgrade.plans.yearly.equivalent',
      'upgrade.plans.coupon.line',
    ]

    for (const locale of [en, ptBR]) {
      for (const key of copyKeys) {
        expect(getMessageValue(locale as Record<string, unknown>, key)).toEqual(
          expect.any(String),
        )
      }
      expect(getMessageValue(locale as Record<string, unknown>, 'upgrade.matrix')).toBeUndefined()
      expect(
        getMessageValue(
          locale as Record<string, unknown>,
          'upgrade.features.subHabits.tooltip',
        ),
      ).toBeUndefined()
    }
    expect(en.upgrade.plans.renewalNote).toBe(
      '{store, select, googlePlay {Your subscription renews automatically until you cancel. Manage or cancel it in Google Play under Subscriptions.} other {The subscription renews itself at the end of the period, and you can turn that off in the portal.}}',
    )
    expect(ptBR.upgrade.plans.renewalNote).toBe(
      '{store, select, googlePlay {A assinatura é renovada automaticamente até você cancelar. Gerencie ou cancele no Google Play, em Assinaturas.} other {A assinatura renova sozinha no fim do período, e dá para desligar isso no portal.}}',
    )
  })

  it('applies plan checks consistently', () => {
    expect(canAccessEntitlement(null, null)).toBe(true)
    expect(
      canAccessEntitlement(
        { hasProAccess: false, subscriptionInterval: null, isLifetimePro: false },
        'pro',
      ),
    ).toBe(false)
    expect(
      canAccessEntitlement(
        { hasProAccess: true, subscriptionInterval: 'monthly', isLifetimePro: false },
        'pro',
      ),
    ).toBe(true)
    expect(
      canAccessEntitlement(
        { hasProAccess: true, subscriptionInterval: 'monthly', isLifetimePro: false },
        'pro',
      ),
    ).toBe(true)
    expect(
      canAccessEntitlement(
        { hasProAccess: true, subscriptionInterval: 'yearly', isLifetimePro: false },
        'pro',
      ),
    ).toBe(true)
  })

  it('falls back to the default free color scheme', () => {
    for (const stored of ['purple', 'blue', 'green', 'rose', 'orange', 'cyan', null]) {
      expect(resolveAccessibleColorScheme(stored, true)).toBe(DEFAULT_FREE_COLOR_SCHEME)
      expect(resolveAccessibleColorScheme(stored, false)).toBe(DEFAULT_FREE_COLOR_SCHEME)
    }
  })

  it('parses premium denials into upgrade actions', () => {
    expect(resolveUpgradeEntitlementDenial({ code: 'PAY_GATE' })).toEqual({
      shouldUpgrade: true,
      requirement: 'pro',
      reason: null,
    })

    expect(
      resolveUpgradeEntitlementDenial({
        reason: 'feature_plan_required:ai_retrospective:YearlyPro',
      }),
    ).toEqual({
      shouldUpgrade: true,
      requirement: 'pro',
      reason: 'feature_plan_required:ai_retrospective:YearlyPro',
    })
  })

  it('does not infer an upgrade path from a generic message-limit denial reason', () => {
    expect(
      resolveUpgradeEntitlementDenial({
        status: 403,
        reason: "You've reached your monthly AI message limit (500).",
      }),
    ).toEqual({
      shouldUpgrade: false,
      requirement: null,
      reason: "You've reached your monthly AI message limit (500).",
    })
  })
})
