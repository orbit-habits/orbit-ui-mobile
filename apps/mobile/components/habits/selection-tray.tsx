import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { MAX_BULK_OPERATION_SIZE } from '@orbit/shared/api'
import { ShellContent } from '@/components/shell/shell-content'
import { Paper, usePaperTokens } from '@/components/kit/paper'
import { Press } from '@/components/kit/press'
import { Check, SkipForward, ArrowsMove, Trash2 } from '@/components/ui/icons'
import { kitType } from '@/lib/theme'

interface SelectionTrayProps {
  count: number
  skippableCount?: number
  logLabel: string
  skipLabel: string
  moveLabel: string
  deleteLabel: string
  onLog: () => void
  onSkip: () => void
  onMove: () => void
  onDelete: () => void
  completionReadOnly?: boolean
  completionReason?: string
}

function Cell({ label, hint, disabled, danger, onPress, children }: Readonly<{ label: string; hint?: string; disabled: boolean; danger?: boolean; onPress: () => void; children: (color: string) => ReactNode }>) {
  const tokens = usePaperTokens()
  const color = danger ? tokens.statusBadText : tokens.fg1
  return (
    <Press pressScale={0.96} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={[styles.cell, disabled ? styles.off : null]}>
      {children(danger ? color : tokens.fg2)}
      <Text maxFontSizeMultiplier={1.3} style={[kitType.value, { color }]}>{label}</Text>
    </Press>
  )
}

function Note({ children }: Readonly<{ children: string }>) {
  const tokens = usePaperTokens()
  return <Text maxFontSizeMultiplier={1.3} style={[kitType.note, { color: tokens.fg2 }]}>{children}</Text>
}

/** The desk of a selection: four actions in two columns on the opposite paper. The count and select all are in the top of the page. */
export function SelectionTray({ count, skippableCount = count, logLabel, skipLabel, moveLabel, deleteLabel, onLog, onSkip, onMove, onDelete, completionReadOnly = false, completionReason }: Readonly<SelectionTrayProps>) {
  const { t } = useTranslation()
  const empty = count === 0
  const moveLimit = count > MAX_BULK_OPERATION_SIZE ? t('habits.bulkBar.moveLimit', { limit: MAX_BULK_OPERATION_SIZE }) : undefined
  const hint = completionReadOnly ? completionReason : undefined
  return (
    <ShellContent>
      <Paper tone="flip" testID="selection-tray-bar" style={styles.desk}>
        <View style={styles.grid}>
          <Cell label={logLabel} hint={hint} disabled={empty || completionReadOnly} onPress={onLog}>{(color) => <Check size={20} color={color} strokeWidth={2} />}</Cell>
          <Cell label={moveLabel} hint={moveLimit} disabled={empty || Boolean(moveLimit)} onPress={onMove}>{(color) => <ArrowsMove size={20} color={color} strokeWidth={2} />}</Cell>
          {skippableCount > 0 || empty ? <Cell label={skipLabel} hint={hint} disabled={skippableCount === 0 || completionReadOnly} onPress={onSkip}>{(color) => <SkipForward size={20} color={color} strokeWidth={2} />}</Cell> : null}
          <Cell label={deleteLabel} danger disabled={empty} onPress={onDelete}>{(color) => <Trash2 size={20} color={color} strokeWidth={2} />}</Cell>
        </View>
        {skippableCount > 0 && skippableCount < count ? <Note>{t('habits.bulkBar.skipEligible', { count: skippableCount })}</Note> : null}
        {moveLimit ? <Note>{moveLimit}</Note> : null}
      </Paper>
    </ShellContent>
  )
}

const styles = StyleSheet.create({
  desk: { borderTopLeftRadius: 30, borderTopRightRadius: 30, paddingHorizontal: 24, paddingTop: 24, paddingBottom: 24, gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: '50%', minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12 },
  off: { opacity: 0.45 },
})
