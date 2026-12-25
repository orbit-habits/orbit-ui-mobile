import { useRef, type ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { bandOutcomes, formatPreviewMeta, type BandOutcome } from '@orbit/shared/chat'
import { useTranslation } from 'react-i18next'
import { Band } from '@/components/kit/band'
import { usePaperTokens } from '@/components/kit/paper'
import { ShieldAlert } from '@/components/ui/icons'
import { KeyboardRevealActionContext } from '@/components/ui/keyboard-reveal-group'
import { kitType } from '@/lib/theme'
import { PreviewItemTitle } from './preview-item-title'
import type { PendingOperationCardRenderers } from './shared-pending-operation-card'

type Frame = Parameters<PendingOperationCardRenderers['blockFrame']>[0]
type FrameItem = Frame['items'][number]
const ARROW = ' → '

/** The name of a change, with its emoji, its detail and the rename control. The row meta stays with the caller. */
export function previewTitleOf(item: FrameItem, withMeta: boolean): ReactNode {
  if (typeof item.label !== 'string' || item.id === 'remaining') return item.label
  return <PreviewItemTitle key={item.id} title={item.label} meta={withMeta ? item.meta : undefined} detail={item.detail} icon={item.icon} habit={item.habit} rename={item.rename} proposed={item.proposed} />
}

function namedByNote(item: FrameItem, frame: Frame): boolean {
  return frame.items.length === 1 && !item.rename && !item.detail && !item.groupHeading && item.meta.includes(ARROW)
}

function Outcome({ meta }: Readonly<{ meta: string }>) {
  const tokens = usePaperTokens()
  const [before, ...after] = meta.split(ARROW)
  if (after.length === 0) return <Text testID="preview-item-meta" style={[kitType.bandTitle, { color: tokens.fg1 }]}>{formatPreviewMeta(meta)}</Text>
  return <View testID="preview-item-meta" accessible accessibilityLabel={formatPreviewMeta(meta).replace(ARROW, ' ')}>
    <Text style={[kitType.value, styles.before, { color: tokens.fg1 }]}>{formatPreviewMeta(before!)}</Text>
    <Text style={[kitType.bandTitle, { color: tokens.fg1 }]}>{formatPreviewMeta(after.join(ARROW))}</Text>
  </View>
}

function Change({ item, frame, outcome }: Readonly<{ item: FrameItem; frame: Frame; outcome: BandOutcome }>) {
  const tokens = usePaperTokens()
  const { t } = useTranslation()
  return <View testID={`block-frame-item-${item.id}-pending${item.proposed ? '-proposed' : ''}`} accessibilityLabel={item.proposed ? frame.proposedLabel : undefined} style={[styles.item, item.indented && { paddingStart: 24 }]}>
    {item.groupHeading ? <Text accessibilityRole="header" style={[kitType.note, { color: tokens.fg1 }]}>{item.groupHeading}</Text> : null}
    {outcome === 'lead' ? <Outcome meta={item.meta} /> : null}
    {namedByNote(item, frame) ? null : <View style={styles.name}><View style={styles.label}>{previewTitleOf(item, outcome === 'small')}</View>{item.control}</View>}
    {outcome === 'large' ? <Outcome meta={item.meta} /> : null}
    {item.irreversible && frame.irreversibleLabel ? <View style={styles.mark}><ShieldAlert size={16} strokeWidth={2} color={tokens.fg1} /><Text style={[kitType.note, { color: tokens.fg1 }]}>{frame.irreversibleLabel}</Text></View> : null}
    {item.body ? <View>{item.body}</View> : null}
    {frame.state === 'acting' ? <Text accessibilityLiveRegion="polite" style={[kitType.note, { color: tokens.fg1 }]}>{t('blockFrame.status.acting')}</Text> : null}
  </View>
}

/** A change that waits for a yes crosses the screen as a band: the old value struck out, the new one large, and the two answers below. The row of answers is the action of the fields, so both rise together above the keyboard. */
export function PendingBand({ frame, framed }: Readonly<{ frame: Frame; framed: ReactNode }>) {
  const tokens = usePaperTokens()
  const waysRef = useRef<View>(null)
  const waiting = (frame.state === 'resting' || frame.state === 'acting') && frame.items.length > 0 && frame.items.every((item) => item.status === undefined)
  if (!waiting) return framed
  const irreversible = frame.items.some((item) => item.irreversible)
  const outcomes = bandOutcomes(frame.items)
  return <KeyboardRevealActionContext.Provider value={waysRef}><Band testID="pending-band" note={frame.title} ways={frame.actions} waysRef={waysRef} waysTestID="block-frame-action-row">
    <View testID="block-frame-body" accessibilityState={frame.state === 'acting' ? { busy: true } : undefined} accessibilityLiveRegion={frame.state === 'acting' ? 'polite' : undefined} style={styles.items}>
      {frame.items.map((item, index) => <Change key={item.id} item={item} frame={frame} outcome={outcomes[index]!} />)}
      {irreversible && frame.confirmNote ? <Text style={[kitType.note, { color: tokens.fg1 }]}>{frame.confirmNote}</Text> : null}
      {frame.body}
    </View>
  </Band></KeyboardRevealActionContext.Provider>
}

const styles = StyleSheet.create({
  items: { gap: 12 },
  item: { gap: 4 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { flex: 1, minWidth: 0 },
  mark: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  before: { textDecorationLine: 'line-through', opacity: 0.85 },
})
