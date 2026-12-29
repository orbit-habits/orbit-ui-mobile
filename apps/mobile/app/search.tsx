import { useEffect, useRef } from 'react'
import { ScrollView, StyleSheet, TextInput, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { PageScreen } from '@/components/kit/screens'
import { TopBar, TopTool } from '@/components/kit/top-bar'
import { usePaperTokens } from '@/components/kit/paper'
import { useSceneAnchor } from '@/components/kit/scene-slot'
import { Caption } from '@/components/kit/words'
import { useScreen } from '@/components/kit/use-screen'
import { X } from '@/components/ui/icons'
import { SearchList } from '@/components/search/search-list'
import { useSearchScreen } from '@/components/search/use-search-screen'
import { kitType } from '@/lib/theme'

/** The search: Orbit above, the habits that match as plain rows, and the words of the person near the thumb. */
export default function SearchScreen() {
  const { t } = useTranslation()
  const model = useSearchScreen()
  const { search, entries, commandPage } = model
  const tokens = usePaperTokens()
  const { margin } = useScreen()
  const sky = useSceneAnchor('sky')
  const field = useRef<TextInput>(null)
  useEffect(() => { field.current?.focus() }, [commandPage])
  const hasQuery = search.text.trim().length > 0
  const found = (hasQuery || commandPage !== null) && entries.length > 0
  const clear = hasQuery ? <TopTool label={t('common.clear')} onPress={() => search.changeText('')}><X size={20} color={tokens.fg2} /></TopTool> : undefined
  return (
    <PageScreen fill scene={{ act: found ? 'guide' : 'search', options: { target: 'sky', size: 1.6 } }} top={<TopBar onBack={model.back} backLabel={t('common.back')} tools={clear} />}>
      <View style={styles.page}>
        <View ref={sky} collapsable={false} pointerEvents="none" style={found ? styles.resultsSky : styles.sky} />
        <ScrollView role="list" keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" style={found ? styles.resultsWithRows : styles.results} contentContainerStyle={{ paddingHorizontal: margin }} accessibilityState={{ busy: search.busy }}>
          <SearchList model={model} />
        </ScrollView>
        <View style={[styles.field, { paddingHorizontal: margin }]}>
          {commandPage ? <Caption>{t(commandPage === 'log' ? 'command.page.log' : 'command.page.skip')}</Caption> : null}
          <TextInput ref={field} accessibilityLabel={t('habits.search.question')} value={search.text} onChangeText={search.changeText} placeholder={t('habits.search.title')}
            placeholderTextColor={tokens.fg3} selectionColor={tokens.primary} cursorColor={tokens.primary} autoCorrect={false} returnKeyType="search"
            style={[kitType.sentence, styles.input, { color: tokens.fg1 }]} />
        </View>
      </View>
    </PageScreen>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  sky: { flex: 1, minHeight: 84 },
  resultsSky: { height: 84 },
  results: { flexGrow: 0, flexShrink: 1, maxHeight: '55%' },
  resultsWithRows: { flex: 1 },
  field: { paddingTop: 8, paddingBottom: 24 },
  input: { padding: 0, minHeight: 48 },
})
