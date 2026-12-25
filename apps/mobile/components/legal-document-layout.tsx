import { StyleSheet, Text, View } from 'react-native'
import { PageScreen } from '@/components/kit/screens'
import { TopBar } from '@/components/kit/top-bar'
import { Caption } from '@/components/kit/words'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

export type LegalDocumentSection = Readonly<{
  id: string
  title: string
  paragraphs: readonly string[]
}>

type LegalDocumentLayoutProps = Readonly<{
  title: string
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
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  return (
    <View style={styles.section}>
      <Text testID="legal-document-section-title" accessibilityRole="header" style={[styles.sectionTitle, { color: tokens.fg1 }]}>{section.title}</Text>
      {section.paragraphs.map((paragraph) => <Text key={paragraph} style={[styles.body, { color: tokens.fg2 }]}>{paragraph}</Text>)}
    </View>
  )
}

/** A legal text as a page: the title, the date of the last change, then each section in plain words. */
export function LegalDocumentLayout({ title, lastUpdated, sections, closingNote, backLabel, onBack }: LegalDocumentLayoutProps) {
  return (
    <PageScreen top={<TopBar onBack={onBack} backLabel={backLabel} />} title={legalTitle(title)}>
      <View testID="legal-document" style={styles.document}>
        <Caption>{lastUpdated}</Caption>
        <View testID="legal-document-sections" style={styles.document}>{sections.map((section) => <Section key={section.id} section={section} />)}</View>
        <View testID="legal-document-closing"><Section section={closingNote} /></View>
      </View>
    </PageScreen>
  )
}

const styles = StyleSheet.create({
  document: { minWidth: 0, gap: 24 },
  section: { minWidth: 0, gap: 8 },
  sectionTitle: { minWidth: 0, fontFamily: 'Geist_500Medium', fontSize: 17, lineHeight: 24 },
  body: { minWidth: 0, maxWidth: 620, flexShrink: 1, fontFamily: 'Geist_400Regular', fontSize: 15, lineHeight: 24 },
})
