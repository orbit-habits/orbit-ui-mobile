import { StyleSheet, View } from 'react-native'
import { habitKeys } from '@orbit/shared/query'
import { ProgressContent } from '@/components/progress/progress-content'
import { useRefreshOnFocus } from '@/hooks/use-refresh-on-focus'

const SHOWN_QUERY_KEYS = [habitKeys.retrospectivePrefix(), habitKeys.lists()]

export default function ProgressScreen() {
  useRefreshOnFocus(SHOWN_QUERY_KEYS)
  return (
    <View style={styles.root}>
      <ProgressContent />
    </View>
  )
}

const styles = StyleSheet.create({ root: { alignSelf: 'center', flex: 1, maxWidth: 740, width: '100%' } })
