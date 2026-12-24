import type { ErrorStateProps } from '@orbit/shared/contracts/feedback'
import { StyleSheet, Text, View } from 'react-native'
import { OfflineMoment } from '@/components/pro/offline-moment'
import { useOffline } from '@/hooks/use-offline'
import { OrbitMascot, useStateMascotSize } from '@/components/ui/orbit-mascot'
import { ShellCentredRegion } from '@/components/shell/shell-centred-region'
import { usePaperTokens } from '@/components/kit/paper'
import { useScreen } from '@/components/kit/use-screen'
import { Ways } from '@/components/kit/ways'
import { kitType } from '@/lib/theme'

function FullSurfaceMascot() {
  return <OrbitMascot size={useStateMascotSize()} />
}

/** A data-surface failure stated in the caller's words, with one optional text action. A full-surface error carries Orbit in Parado
 *  and centres its block in the free area of the shell, as every state surface does. */
export function ErrorState({ message, action, fullSurface = false }: Readonly<ErrorStateProps>) {
  const tokens = usePaperTokens()
  const { left, right } = useScreen()
  const { isOnline } = useOffline()
  if (fullSurface && !isOnline) return <OfflineMoment action={action} />

  const surface = (
    <View style={[styles.container, fullSurface ? { paddingLeft: left, paddingRight: right } : null]} testID="error-state">
      {fullSurface ? <FullSurfaceMascot /> : null}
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
  return fullSurface ? <ShellCentredRegion>{surface}</ShellCentredRegion> : surface
}

const styles = StyleSheet.create({
  container: { alignItems: 'flex-start', gap: 16, paddingVertical: 32 },
  action: { alignSelf: 'stretch' },
})
