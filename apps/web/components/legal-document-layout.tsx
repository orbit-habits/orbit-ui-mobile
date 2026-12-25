'use client'

import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption } from '@/components/kit/words'

export type LegalDocumentSection = Readonly<{
  id: string
  title: string
  paragraphs: readonly string[]
}>

type LegalDocumentLayoutProps = Readonly<{
  title: string
  headerTitle: string
  lastUpdated: string
  sections: readonly LegalDocumentSection[]
  closingNote: LegalDocumentSection
  backLabel: string
  onBack: () => void
}>

/** The title breaks after its first word, so the second line has the accent. */
export function legalTitle(title: string) {
  return title.includes('|') ? title : title.replace(' ', '|')
}

function Section({ section }: Readonly<{ section: LegalDocumentSection }>) {
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h2 className="m-0 text-[17px] font-medium leading-[24px] text-[var(--fg-1)]">{section.title}</h2>
      {section.paragraphs.map((paragraph) => <p key={paragraph} className="m-0 min-w-0 max-w-[62ch] text-pretty text-[15px] leading-[24px] text-[var(--fg-2)] [overflow-wrap:anywhere]">{paragraph}</p>)}
    </section>
  )
}

/** A legal text as a page: the title, the date of the last change, then each section in plain words. */
export function LegalDocumentLayout({ title, lastUpdated, sections, closingNote, backLabel, onBack }: LegalDocumentLayoutProps) {
  return (
    <div data-legal-document="" data-measure="62ch" data-reflow="wrap" className="contents">
      <PageScreen top={<TopBar onBack={onBack} backLabel={backLabel} />} title={legalTitle(title)}>
        <div data-legal-document-content="" className="flex min-w-0 flex-col gap-6 pb-6">
          <Caption>{lastUpdated}</Caption>
          <div data-legal-document-sections="" className="flex min-w-0 flex-col gap-6">{sections.map((section) => <Section key={section.id} section={section} />)}</div>
          <div data-legal-document-closing=""><Section section={closingNote} /></div>
        </div>
      </PageScreen>
    </div>
  )
}
