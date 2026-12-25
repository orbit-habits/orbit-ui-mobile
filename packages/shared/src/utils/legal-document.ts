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
