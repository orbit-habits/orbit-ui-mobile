import { Fragment, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { bandOutcomes, formatPreviewMeta, type BandOutcome } from '@orbit/shared/chat'
import { useTranslation } from 'react-i18next'
import { Band } from '@/components/kit/band'
import { HabitMark } from '@/components/kit/habit-mark'
import { usePaperTokens } from '@/components/kit/paper'
import { ShieldAlert } from '@/components/ui/icons'
import { KeyboardRevealActionContext } from '@/components/ui/keyboard-reveal-group'
import { kitType } from '@/lib/theme'
import { PreviewItemTitle } from './preview-item-title'
import { usePendingActionRow } from './pending-action-scroll'
import type { PendingOperationCardRenderers } from './shared-pending-operation-card'

type Frame = Parameters<PendingOperationCardRenderers['blockFrame']>[0]
type FrameItem = Frame['items'][number]

/** The name of a change, with its emoji, its detail and the rename control. The row meta stays with the caller. */
export function previewTitleOf(item: FrameItem, withMeta: boolean): ReactNode {
  if (typeof item.label !== 'string' || item.id === 'remaining') return item.label
  return <PreviewItemTitle key={item.id} title={item.label} meta={withMeta ? item.meta : undefined} detail={item.detail} icon={item.icon} habit={item.habit} rename={item.rename} proposed={item.proposed} />
}

function Outcome({ item }: Readonly<{ item: FrameItem }>) {
  const tokens = usePaperTokens()
  const lines = item.lines ?? [{ after: item.meta }]
  if (lines.length === 1 && !lines[0]!.before && !item.editedLabel) return <Text testID="preview-item-meta" style={[kitType.bandTitle, { color: tokens.fg1 }]}>{formatPreviewMeta(lines[0]!.after)}</Text>
  const spoken = [item.editedLabel, ...lines.map((line) => [line.before, line.after].filter(Boolean).join(' '))].filter(Boolean).join(' · ')
  return <View testID="preview-item-meta" accessible accessibilityLabel={formatPreviewMeta(spoken)}>
    {item.editedLabel ? <Text style={[kitType.note, { color: tokens.fg1 }]}>{item.editedLabel}</Text> : null}
    {lines.map((line, index) => <Fragment key={index}>
      {line.before ? <Text style={[kitType.value, styles.before, { color: tokens.fg1 }]}>{formatPreviewMeta(line.before)}</Text> : null}
      <Text style={[kitType.bandTitle, { color: tokens.fg1 }]}>{line.renames && item.icon ? `${item.icon} ` : ''}{formatPreviewMeta(line.after)}</Text>
    </Fragment>)}
  </View>
}

function Stays({ item, follows }: Readonly<{ item: FrameItem; follows: boolean }>) {
  const tokens = usePaperTokens()
  return <View testID={`block-frame-item-${item.id}-stays`} style={[styles.stays, follows && styles.follows, { paddingStart: 24 * (item.depth ?? 0) }]}>
    {item.meta ? <Text style={[kitType.note, { color: tokens.fg1 }]}>{item.meta}</Text> : null}
    <View style={styles.stay}><HabitMark emoji={item.icon} title={typeof item.label === 'string' ? item.label : ''} size="small" /><Text style={[kitType.note, styles.stayName, { color: tokens.fg1 }]}>{item.label}</Text></View>
  </View>
}

function Change({ item, frame, outcome }: Readonly<{ item: FrameItem; frame: Frame; outcome: BandOutcome }>) {
  const tokens = usePaperTokens()
  return <View testID={`block-frame-item-${item.id}-pending${item.proposed ? '-proposed' : ''}`} accessibilityLabel={item.proposed ? frame.proposedLabel : undefined} style={[styles.item, item.depth ? { paddingStart: 24 * item.depth, marginTop: -8 } : null]}>
    {item.groupHeading ? <Text accessibilityRole="header" style={[kitType.note, { color: tokens.fg1 }]}>{item.groupHeading}</Text> : null}
    {outcome === 'lead' ? <Outcome item={item} /> : null}
    {item.named ? null : <View style={styles.name}><View style={styles.label}>{previewTitleOf(item, outcome === 'small')}</View>{item.control}</View>}
    {outcome === 'large' ? <Outcome item={item} /> : null}
    {item.irreversible && frame.irreversibleLabel ? <View style={styles.mark}><ShieldAlert size={16} strokeWidth={2} color={tokens.fg1} /><Text style={[kitType.note, { color: tokens.fg1 }]}>{frame.irreversibleLabel}</Text></View> : null}
    {item.body ? <View>{item.body}</View> : null}
  </View>
}

function Note({ children, live }: Readonly<{ children: string; live?: boolean }>) {
  const tokens = usePaperTokens()
  return <Text accessibilityLiveRegion={live ? 'polite' : undefined} style={[kitType.note, { color: tokens.fg1 }]}>{children}</Text>
}

/** A change that waits for a yes crosses the screen as a band: the old value struck out, the new one large, and the two answers below. The row of answers is the action of the fields, so both rise together above the keyboard. */
export function PendingBand({ frame, framed }: Readonly<{ frame: Frame; framed: ReactNode }>) {
  const { t } = useTranslation()
  const waiting = (frame.state === 'resting' || frame.state === 'acting') && frame.items.length > 0 && frame.items.every((item) => item.status === undefined)
  const waysRef = usePendingActionRow(waiting)
  if (!waiting) return framed
  const irreversible = frame.items.some((item) => item.irreversible)
  const outcomes = bandOutcomes(frame.items)
  return <KeyboardRevealActionContext.Provider value={waysRef}><Band testID="pending-band" note={frame.title} ways={frame.actions} waysRef={waysRef} waysTestID="block-frame-action-row">
    <View testID="block-frame-body" accessibilityState={frame.state === 'acting' ? { busy: true } : undefined} accessibilityLiveRegion={frame.state === 'acting' ? 'polite' : undefined} style={styles.items}>
      {frame.items.map((item, index) => item.stays ? <Stays key={item.id} item={item} follows={frame.items[index - 1]?.stays === true} /> : <Change key={item.id} item={item} frame={frame} outcome={outcomes[index]!} />)}
      {irreversible && frame.confirmNote ? <Note>{frame.confirmNote}</Note> : null}
      {frame.body}
      {frame.state === 'acting' ? <Note live>{t('blockFrame.status.acting')}</Note> : null}
    </View>
  </Band></KeyboardRevealActionContext.Provider>
}

const styles = StyleSheet.create({
  items: { gap: 12 },
  item: { gap: 4 },
  stays: { gap: 4 },
  follows: { marginTop: -4 },
  stay: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24 },
  stayName: { flex: 1, minWidth: 0 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { flex: 1, minWidth: 0 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  before: { textDecorationLine: 'line-through', opacity: 0.85 },
})
