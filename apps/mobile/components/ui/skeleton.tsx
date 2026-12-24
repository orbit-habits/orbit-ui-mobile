import { useMemo } from 'react'
import type { SkeletonProps } from '@orbit/shared/contracts/feedback'
import { SPACING } from '@orbit/shared/theme'
import { StyleSheet, View } from 'react-native'
import { Bone } from '@/components/ui/bone'
import { createTokensV2, radius, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'

function HabitRowSkeleton({ tokens }: Readonly<{ tokens: AppTokensV2}>) {
  return (
    <View style={styles.habitRow}>
      <Bone style={styles.habitEmoji} tokens={tokens} />
      <View style={styles.copy}>
        <Bone style={styles.habitTitle} tokens={tokens} />
        <Bone style={styles.habitMeta} tokens={tokens} />
      </View>
      <Bone style={styles.habitStatus} tokens={tokens} />
    </View>
  )
}

function SettingsSkeleton({ rows = 1, tokens }: Readonly<{ rows?: number; tokens: AppTokensV2}>) {
  return (
    <View>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} testID="settings-skeleton-row" style={styles.settingsRow}>
          <Bone line={index} style={styles.settingsIcon} tokens={tokens} />
          <View style={styles.copy}>
            <Bone line={index} style={styles.settingsTitle} tokens={tokens} />
            <Bone line={index} style={styles.settingsMeta} tokens={tokens} />
          </View>
          <Bone line={index} style={styles.settingsValue} tokens={tokens} />
        </View>
      ))}
    </View>
  )
}

/** One accessible placeholder unit shaped like the content that replaces it, or decoration inside a grouped one. */
export function Skeleton(props: Readonly<SkeletonProps>) {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )

  return (
    <View
      accessible={!props.grouped}
      accessibilityElementsHidden={props.grouped}
      importantForAccessibility={props.grouped ? 'no-hide-descendants' : 'auto'}
      accessibilityLabel={props.label}
      accessibilityRole={props.grouped ? undefined : 'progressbar'}
      accessibilityState={props.grouped ? undefined : { busy: true }}
      style={[styles.unit, props.variant === 'fill' && styles.fill]}
      testID={`skeleton-unit-${props.variant}`}
    >
      {props.variant === 'fill' ? <Bone style={styles.fill} tokens={tokens} /> : null}
      {props.variant === 'habit-row' ? <HabitRowSkeleton tokens={tokens} /> : null}
      {props.variant === 'settings' ? <SettingsSkeleton rows={props.rows} tokens={tokens} /> : null}
    </View>
  )
}

function SkeletonFaceLayer({ tokens }: Readonly<{ tokens: AppTokensV2 }>) {
  return (
    <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" testID="skeleton-face" style={StyleSheet.absoluteFill}>
      <Bone style={styles.fill} tokens={tokens} />
    </View>
  )
}

function ThemedSkeletonFace() {
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(() => createTokensV2(currentScheme, currentTheme), [currentScheme, currentTheme])
  return <SkeletonFaceLayer tokens={tokens} />
}

/**
 * The face of a control that waits for its own request: the `fill` skeleton block and pulse behind its label. The
 * control renders it as its first child and clips it to its own shape. A control drawn without the app theme, such as
 * the error screen's `ThemedButton`, passes its own tokens.
 */
export function SkeletonFace({ tokens }: Readonly<{ tokens?: AppTokensV2 }>) {
  return tokens ? <SkeletonFaceLayer tokens={tokens} /> : <ThemedSkeletonFace />
}

const styles = StyleSheet.create({
  unit: { width: '100%' },
  fill: { width: '100%', height: '100%' },
  copy: { flex: 1, gap: 8 },
  habitRow: { minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: SPACING.s16 },
  habitEmoji: { width: 24, height: 24, borderRadius: radius.full },
  habitTitle: { width: '66%', height: 14 },
  habitMeta: { width: '33%', height: 10 },
  habitStatus: { width: 24, height: 24, borderRadius: radius.full },
  settingsRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: SPACING.s16 },
  settingsIcon: { width: 22, height: 22, borderRadius: radius.full },
  settingsTitle: { width: '50%', height: 14 },
  settingsMeta: { width: '66%', height: 10 },
  settingsValue: { width: 48, height: 14 },
})
