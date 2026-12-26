import type { ErrorStateProps } from '@orbit/shared/contracts/feedback'
import { StyleSheet, Text, View } from 'react-native'
import { usePaperTokens } from '@/components/kit/paper'
import { Ways } from '@/components/kit/ways'
import { kitType } from '@/lib/theme'

/** A part that did not load: what happened, in the caller's words, and the way to try again. */
export function ErrorState({ message, action }: Readonly<Omit<ErrorStateProps, 'fullSurface'>>) {
  const tokens = usePaperTokens()
  return (
    <View style={styles.container} testID="error-state">
      <Text
        accessible
        accessibilityLabel={message}
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        style={[kitType.lead, { color: tokens.fg1 }]}
      >
        {message}
      </Text>
      {action ? <View testID="error-state-action" style={styles.action}><Ways>{action}</Ways></View> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { alignItems: 'flex-start', gap: 16, paddingVertical: 32 },
  action: { alignSelf: 'stretch' },
})
