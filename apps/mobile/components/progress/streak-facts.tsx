import { StyleSheet, View } from 'react-native'
import type { FreezeBankProps } from '@orbit/shared/contracts/display'
import { Fact, Facts } from '@/components/kit/facts'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import { Skeleton } from '@/components/ui/skeleton'
import { LegendKeys } from './streak-strip'

/** The keys of the strip, the numbers and the rows of the streak, with the parts of Sequência. While the freezes load, the same parts wait under one skeleton. */
export function StreakFacts(props: Readonly<FreezeBankProps>) {
  const loading = props.loadingLabel !== undefined
  const { words } = props
  const protectedDays = props.protectedDays.map((day) => day.dateLabel).join(', ')
  return (
    <View testID="streak-facts" style={styles.root}>
      <LegendKeys />
      <View accessible={loading} accessibilityState={{ busy: loading }} accessibilityLabel={props.loadingLabel}>
        <View accessibilityElementsHidden={loading} importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'} pointerEvents={loading ? 'none' : 'auto'} style={[styles.root, loading && styles.hidden]}>
          <Facts>
            <Fact value={String(props.longestValue)} label={props.longestLabel} />
            <Fact value={`${props.banked} / ${props.ceiling}`} label={words.bankedLabel} />
            <Fact value={String(props.usedThisMonth)} label={words.usedLabel} />
          </Facts>
          <SettingsGroup>
            <ListRow placement="column" textMode="label" readOnly title={props.tierLabel} value={props.tierValue} />
            <ListRow placement="column" textMode="label" readOnly title={words.protectedLabel} value={protectedDays || words.protectedEmpty} />
            {props.banked < props.ceiling ? <ListRow placement="column" textMode="label" readOnly title={words.nextLabel} value={words.nextFreezeProgress} /> : null}
          </SettingsGroup>
        </View>
        {loading ? <View pointerEvents="none" style={StyleSheet.absoluteFill}><Skeleton variant="fill" grouped /></View> : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: { gap: 16, minWidth: 0 },
  hidden: { opacity: 0 },
})
