import { getStoreName } from './store-name'

export type LegalDocumentSection = Readonly<{
  id: string
  title: string
  paragraphs: readonly string[]
}>

/** The title breaks after its first word, so the second line has the accent. */
export function legalTitle(title: string): string {
  return title.includes('|') ? title : title.replace(' ', '|')
}

export function getTermsSections(t: (key: string, values?: Record<string, string>) => string, store: string): LegalDocumentSection[] {
  return [
    { id: 'intro', title: t('terms.intro.title'), paragraphs: [t('terms.intro.body')] },
    { id: 'provider', title: t('terms.provider.title'), paragraphs: [t('terms.provider.body')] },
    { id: 'eligibility', title: t('terms.eligibility.title'), paragraphs: [t('terms.eligibility.body')] },
    { id: 'license', title: t('terms.license.title'), paragraphs: [t('terms.license.body')] },
    { id: 'subscription', title: t('terms.subscription.title'), paragraphs: [
      t('terms.subscription.intro', { store }), t('terms.subscription.autoRenew'),
      t('terms.subscription.cancel'), t('terms.subscription.refunds'),
    ] },
    { id: 'ai', title: t('terms.ai.title'), paragraphs: [t('terms.ai.body')] },
    { id: 'no-medical-advice', title: t('terms.noMedicalAdvice.title'), paragraphs: [t('terms.noMedicalAdvice.body')] },
    { id: 'warranty', title: t('terms.warranty.title'), paragraphs: [t('terms.warranty.body')] },
    { id: 'liability', title: t('terms.liability.title'), paragraphs: [t('terms.liability.body')] },
    { id: 'termination', title: t('terms.termination.title'), paragraphs: [t('terms.termination.body')] },
    { id: 'governing-law', title: t('terms.governingLaw.title'), paragraphs: [t('terms.governingLaw.body')] },
    { id: 'changes', title: t('terms.changes.title'), paragraphs: [t('terms.changes.body')] },
  ]
}

export function getPrivacySections(
  t: (key: string, values?: Record<string, string>) => string,
  platform: string,
): LegalDocumentSection[] {
  const store = getStoreName(platform)
  return [
    { id: 'intro', title: t('privacy.intro.title'), paragraphs: [t('privacy.intro.body')] },
    { id: 'controller', title: t('privacy.controller.title'), paragraphs: [t('privacy.controller.body')] },
    { id: 'data-collected', title: t('privacy.dataCollected.title'), paragraphs: [
      t('privacy.dataCollected.account'), t('privacy.dataCollected.habits'),
      t('privacy.dataCollected.chat'), t('privacy.dataCollected.preferences'),
      t('privacy.dataCollected.device'),
    ] },
    { id: 'how-we-use', title: t('privacy.howWeUse.title'), paragraphs: [
      t('privacy.howWeUse.provide'), t('privacy.howWeUse.personalize'),
      t('privacy.howWeUse.notifications'),
    ] },
    { id: 'third-party', title: t('privacy.thirdParty.title'), paragraphs: [
      t('privacy.thirdParty.intro'), t('privacy.thirdParty.google'),
      ...(platform === 'web' ? [t('privacy.thirdParty.stripe')] : []),
      t('privacy.thirdParty.firebase'),
      t('privacy.thirdParty.wns'), t('privacy.thirdParty.webPush'),
      t('privacy.thirdParty.openai'), t('privacy.thirdParty.ses'),
      ...(platform === 'ios' ? [] : [t('privacy.thirdParty.googlePlay')]),
      t('privacy.thirdParty.apple'),
      t('privacy.thirdParty.sentry'), t('privacy.thirdParty.posthog'), t('privacy.thirdParty.posthogBeforeAccount'),
      t('privacy.thirdParty.render'), t('privacy.thirdParty.s3'),
      t('privacy.thirdParty.turnstile'), t('privacy.thirdParty.notion'),
    ] },
    { id: 'cookies', title: t('privacy.cookies.title'), paragraphs: [
      t('privacy.cookies.essential'), t('privacy.cookies.analytics', { store }),
      t('privacy.cookies.withdraw'),
    ] },
    { id: 'retention', title: t('privacy.retention.title'), paragraphs: [
      t('privacy.retention.intro'), t('privacy.retention.account'),
      t('privacy.retention.sessions'), t('privacy.retention.ai'),
      t('privacy.retention.reminderHistory'), t('privacy.retention.syncRecords'),
      t('privacy.retention.calendarSuggestions'), t('privacy.retention.billingRecords', { store }),
      t('privacy.retention.afterDeletion'), t('privacy.retention.notion'),
    ] },
    { id: 'google-scopes', title: t('privacy.googleScopes.title'), paragraphs: [
      t('privacy.googleScopes.intro'), t('privacy.googleScopes.auth'),
      t('privacy.googleScopes.calendar'), t('privacy.googleScopes.control'),
    ] },
    { id: 'data-residency', title: t('privacy.dataResidency.title'), paragraphs: [t('privacy.dataResidency.body', { store })] },
    { id: 'automated-processing', title: t('privacy.automatedProcessing.title'), paragraphs: [t('privacy.automatedProcessing.body')] },
    { id: 'minors', title: t('privacy.minors.title'), paragraphs: [t('privacy.minors.body')] },
    { id: 'export', title: t('privacy.export.title'), paragraphs: [t('privacy.export.body')] },
    { id: 'no-sell', title: t('privacy.noSell.title'), paragraphs: [t('privacy.noSell.body')] },
    { id: 'security', title: t('privacy.security.title'), paragraphs: [t('privacy.security.body', { store })] },
    { id: 'deletion', title: t('privacy.deletion.title'), paragraphs: [
      t('privacy.deletion.body'), t('privacy.deletion.step1'),
      t('privacy.deletion.step2'), t('privacy.deletion.step3'),
      t('privacy.deletion.step4'),
    ] },
  ]
}
