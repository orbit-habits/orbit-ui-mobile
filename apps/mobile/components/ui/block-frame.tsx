import Animated from 'react-native-reanimated'
import { ConversationChange, useConversationLayout } from '@/components/chat/conversation-motion'
import { IconButton } from '@/components/ui/icon-button'
import { KeyboardRevealActionContext } from '@/components/ui/keyboard-reveal-group'
import { OrbitMascot } from '@/components/ui/orbit-mascot'
import { ActionRow } from './action-row'

import { SPACING, SMALL_PILL_VISIBLE_MIN, TOUCH_TARGET_MIN } from '@orbit/shared/theme'
import type {
  BlockFrameItem,
  BlockFrameItemStatus,
  BlockFrameProps,
} from '@orbit/shared/contracts/blocks'
import {
  resolveBlockFrameState,
  PROPOSED_RADIUS,
  resolveBlockFrameRows,
} from '@orbit/shared/contracts/blocks'
import { Fragment, useRef, useState, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessibilityInfo, findNodeHandle, ScrollView, StyleSheet, Text, View } from 'react-native'
import {
  CheckCircle2,
  Pencil,
  RefreshCw,
  ShieldAlert,
  X,
  XCircle,
} from '@/components/ui/icons'
import { MotionPressable } from '@/components/ui/motion-pressable'
import { PersonalText } from '@/components/ui/personal-text'
import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { Proposed } from '@/components/ui/proposed'
import { createTokensV2, type AppTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import { insetHairlineRing } from '@/components/ui/inset-hairline-ring'
import { Skeleton } from '@/components/ui/skeleton'

const actionHitPadding = (TOUCH_TARGET_MIN - SMALL_PILL_VISIBLE_MIN) / 2

type FrameRowProps = Readonly<{
  item: BlockFrameItem
  frameState: BlockFrameProps['state']
  stackSettled: boolean
  statusLabel?: string
  irreversibleLabel?: string
  proposedLabel?: string
  editLabel?: string
  onEditItem?: (itemId: string) => void
  tokens: AppTokensV2
}>

type StatusLabels = Readonly<Record<BlockFrameItemStatus, string>>

function StatusView({ status, label, tokens }: Readonly<{
  status: BlockFrameItemStatus
  label: string
  tokens: AppTokensV2
}>) {
  const Glyph = status === 'done' ? CheckCircle2 : status === 'failed' ? XCircle : RefreshCw
  const statusColors = {
    iconColor: status === 'failed' ? tokens.statusBad : status === 'done' ? tokens.fg1 : tokens.fg2,
  }
  const labelColor = status === 'failed' ? tokens.statusBadText : status === 'done' ? tokens.fg1 : tokens.fg2

  return (
    <View style={styles.status}>
      <Glyph accessible={false} color={statusColors.iconColor} size={20} strokeWidth={1.5} />
      <Text style={[styles.statusLabel, { color: labelColor }]}>{label}</Text>
    </View>
  )
}

function IrreversibleMark({ label, tokens }: Readonly<{ label: string; tokens: AppTokensV2 }>) {
  return (
    <View style={styles.irreversibleMark}>
      <ShieldAlert accessible={false} color={tokens.fg3} size={20} strokeWidth={1.5} />
      <Text style={[styles.irreversibleLabel, { color: tokens.fg3 }]}>{label}</Text>
    </View>
  )
}

function MetaLine({ meta, wrap, tokens }: Readonly<{ meta: string; wrap: boolean; tokens: AppTokensV2 }>) {
  return <Text numberOfLines={wrap ? undefined : 1} style={[styles.meta, { color: tokens.fg3 }, wrap && { lineHeight: 12 * 1.4 }]}>{meta}</Text>
}

function getRowStyle(wrapLabel: boolean | undefined, indented: boolean | undefined, settled: boolean) {
  return [styles.row, settled ? styles.settledRow : wrapLabel && { alignItems: 'flex-start' as const }, indented && { paddingStart: SPACING.s24 }]
}

function RowWords({ item, settled, irreversibleLabel, tokens }: Readonly<{
  item: BlockFrameItem
  settled: boolean
  irreversibleLabel?: string
  tokens: AppTokensV2
}>) {
  return (
    <View style={settled ? styles.settledWords : styles.rowWords}>
      {typeof item.label === 'string' || typeof item.label === 'number' ? (
        <Text numberOfLines={item.wrapLabel ? undefined : 1} style={[styles.rowLabel, { color: item.proposed ? tokens.fg3 : tokens.fg1 }]}>
          {item.label}
        </Text>
      ) : <View style={styles.rowLabelNode}>{item.label}</View>}
      {item.meta ? <MetaLine meta={item.meta} wrap={item.wrapMeta === true} tokens={tokens} /> : null}
      {item.irreversible && irreversibleLabel ? (
        <IrreversibleMark label={irreversibleLabel} tokens={tokens} />
      ) : null}
    </View>
  )
}

function FrameRowContent(props: FrameRowProps) {
  const { item, frameState, stackSettled, statusLabel, onEditItem, tokens } = props
  const status = frameState === 'acting' ? 'acting' : item.status
  const isEditable = status == null && frameState !== 'stale' && item.editable !== false
  const settled = stackSettled && status != null
  return (
    <View
      style={getRowStyle(item.wrapLabel, item.indented, settled)}
      testID={`block-frame-item-${item.id}-${status ?? 'pending'}${item.proposed ? '-proposed' : ''}`}
    >
      <RowWords item={item} settled={settled} irreversibleLabel={props.irreversibleLabel} tokens={tokens} />
      <View style={settled ? styles.settledTrailing : styles.trailing}>
        {item.control}
        {isEditable && onEditItem && props.editLabel ? (
          <MotionPressable
            static
            accessibilityLabel={props.editLabel}
            accessibilityRole="button"
            onPress={() => onEditItem(item.id)}
            style={({ pressed }) => [
              styles.iconButton,
              { backgroundColor: pressed ? tokens.bgHover : 'transparent' },
            ]}
          >
            <Pencil accessible={false} color={tokens.fg2} size={20} strokeWidth={1.5} />
          </MotionPressable>
        ) : null}
        {status && statusLabel ? <StatusView status={status} label={statusLabel} tokens={tokens} /> : null}
      </View>
    </View>
  )
}

function FrameRow(props: FrameRowProps) {
  return <Proposed appearance="plain" proposed={props.item.proposed === true} scope="row" label={props.proposedLabel ?? ''} keepMounted>
    <FrameRowContent {...props} />
    {props.item.body ? <View style={{ paddingHorizontal: SPACING.s12, paddingBottom: SPACING.s12 }}>{props.item.body}</View> : null}
  </Proposed>
}

function LoadingBody({ rows, hasActions }: Readonly<{
  rows: number
  hasActions: boolean
}>) {
  return (
    <>
      <View style={styles.loadingBody} testID="block-frame-loading-skeleton">
        {Array.from({ length: rows }, (_, index) => (
          <View key={index} style={styles.row}>
            <View style={styles.rowSkeleton}><Skeleton variant="fill" grouped /></View>
            <View style={styles.iconSkeleton}><Skeleton variant="fill" grouped /></View>
          </View>
        ))}
      </View>
      {hasActions ? <View style={styles.actionSkeleton}><Skeleton variant="fill" grouped /></View> : null}
    </>
  )
}

function FrameRows({ frameProps, tokens }: Readonly<{
  frameProps: Readonly<BlockFrameProps>
  tokens: AppTokensV2
}>) {
  const { t } = useTranslation()
  const labels: StatusLabels = {
    done: t('blockFrame.status.done'),
    acting: t('blockFrame.status.acting'),
    failed: t('blockFrame.status.failed'),
  }

  return resolveBlockFrameRows(frameProps, labels).map((rowProps) => (
    <Fragment key={rowProps.item.id}>
      {rowProps.item.groupHeading ? <Text accessibilityRole="header" style={[styles.groupHeading, { color: tokens.fg2 }]}>{rowProps.item.groupHeading}</Text> : null}
      <FrameRow
        editLabel={rowProps.editLabel}
        frameState={rowProps.frameState}
        irreversibleLabel={rowProps.irreversibleLabel}
        item={rowProps.item}
        onEditItem={rowProps.onEditItem}
        proposedLabel={rowProps.proposedLabel}
        stackSettled={rowProps.stackSettled}
        statusLabel={rowProps.statusLabel}
        tokens={tokens}
      />
    </Fragment>
  ))
}

function FrameFooter({ frameProps, canRenderActions, hasIrreversibleItem, tokens, actionRef }: Readonly<{
  frameProps: Readonly<BlockFrameProps>
  canRenderActions: boolean
  hasIrreversibleItem: boolean
  tokens: AppTokensV2
  actionRef: RefObject<View | null>
}>) {

  if (frameProps.state === 'stale') return <StaleFrameFooter frameProps={frameProps} />

  if (!hasIrreversibleItem && (!canRenderActions || frameProps.actions == null)) return null

  return (
    <View ref={actionRef} style={styles.actionRow} testID="block-frame-action-row">
      {hasIrreversibleItem && frameProps.confirmNote ? (
        <Text style={[styles.confirmNote, { color: tokens.fg2 }]}>{frameProps.confirmNote}</Text>
      ) : null}
      {canRenderActions && frameProps.actions != null ? (
        <View
          accessibilityState={{ disabled: frameProps.state === 'acting' }}
          importantForAccessibility={frameProps.state === 'acting' && frameProps.items.length > 0 ? 'no-hide-descendants' : 'auto'}
          pointerEvents={frameProps.state === 'acting' ? 'none' : 'auto'}
          style={styles.actionGuard}
        >
          <ActionRow>{frameProps.actions}</ActionRow>
        </View>
      ) : null}
    </View>
  )
}

function StaleFrameFooter({ frameProps }: Readonly<{ frameProps: BlockFrameProps }>) {
  const { t } = useTranslation()
    if (!frameProps.onRefresh && !frameProps.staleActions) return null
    return (
      <ActionRow>
        {frameProps.onRefresh ? <IconButton label={frameProps.refreshLabel ?? t('blockFrame.refresh')} onClick={frameProps.onRefresh}><RefreshCw size={20} strokeWidth={1.5} accessible={false} /></IconButton> : null}
        {frameProps.staleActions}
      </ActionRow>
    )
}

function FrameHeader({ props, tokens }: Readonly<{ props: Readonly<BlockFrameProps>; tokens: AppTokensV2 }>) {
  const [clamped, setClamped] = useState(false)
  const titleRef = useRef<Text>(null)
  const personalTitleRef = useRef<View>(null)
  const titleFocused = useRef(false)
  const focusTitle = () => {
    if (!props.focusTitleOnMount || titleFocused.current) return
    const tag = findNodeHandle(props.titleMode === 'typed' ? personalTitleRef.current : titleRef.current)
    if (tag == null) return
    AccessibilityInfo.setAccessibilityFocus(tag)
    titleFocused.current = true
  }
  return (
      <View style={[styles.header, props.titleMode === 'typed' && { flexDirection: 'column', alignItems: 'stretch' }]}>
        <OrbitMascot size={20} />
        {props.titleContent ? <View accessibilityRole="header" style={{ flex: 1, minWidth: 0 }}>{props.titleContent}</View> : props.titleMode === 'typed' ? <View onLayout={props.focusTitleOnMount ? focusTitle : undefined}><PersonalText onClampedChange={setClamped} accessibilityRef={personalTitleRef} accessibilityRole="header" size="base" weight={500} tone="fg1">{props.title}</PersonalText></View> : <Text ref={titleRef} onLayout={props.focusTitleOnMount ? focusTitle : undefined} numberOfLines={props.wrapTitle ? undefined : 1} style={[styles.title, { color: tokens.fg1 }]}>{props.title}</Text>}
        <FrameHeaderDetails props={props} tokens={tokens} clamped={clamped} />
      </View>
  )
}

function FrameHeaderDetails({ props, tokens, clamped }: Readonly<{ props: BlockFrameProps; tokens: AppTokensV2; clamped: boolean }>) {
  const { t } = useTranslation()
  return <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12 }}>
          {props.count !== null && (props.count !== undefined || props.items.length > 0) ? <Text style={[styles.count, { color: tokens.fg3 }]}>{props.count ?? props.items.length}</Text> : null}
          {props.titleMode === 'typed' ? <PersonalTextDetails iconOnly clamped={clamped}>{props.title}</PersonalTextDetails> : null}
          {props.onClose ? <IconButton label={t('chat.question.close')} disabled={props.closeDisabled} onClick={props.onClose}><X size={20} strokeWidth={1.5} color={tokens.fg2} accessible={false} /></IconButton> : null}
        </View>
}

export function BlockFrame(props: Readonly<BlockFrameProps>) {
  const layout = useConversationLayout()
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = createTokensV2(currentScheme, currentTheme)
  const { missingLabels, hasIrreversibleItem, canRenderActions } = resolveBlockFrameState(props)
  const actionRef = useRef<View>(null)
  if (__DEV__ && missingLabels.length > 0) {
    throw new Error(`Missing BlockFrame props: ${missingLabels.join(', ')}`)
  }


  return (
    <Animated.View layout={layout}
      style={[
        styles.frame,
        { backgroundColor: tokens.bgCard, outlineColor: tokens.hairline },
      ]}
      accessibilityState={props.state === 'acting' ? { busy: true } : undefined}
      testID={`block-frame-${props.state}`}
    >
      <FrameHeader props={props} tokens={tokens} />
      <ConversationChange changeKey={`${props.state}:${props.title}`} style={{ gap: 12, minHeight: 0, flexShrink: 1 }}>
      <Text accessibilityLiveRegion={props.items.length || props.state === 'stale' ? 'polite' : undefined} style={[styles.staleMessage, { color: tokens.fg2 }, props.state !== 'stale' && styles.hiddenMessage]}>
        {props.state === 'stale' ? props.staleMessage : ''}
      </Text>
      {props.state === 'loading' ? (
        <LoadingBody
          hasActions={canRenderActions && props.actions != null}
          rows={props.items.length}
        />
      ) : (
        <KeyboardRevealActionContext.Provider value={actionRef}>
          {props.body}
          {props.items.length > 0 ? <ScrollView
            accessibilityLiveRegion="polite"
            accessibilityState={props.state === 'acting' ? { busy: true } : undefined}
            contentContainerStyle={styles.rows}
            style={styles.body}
            testID="block-frame-body"
          >
            <FrameRows frameProps={props} tokens={tokens} />
          </ScrollView> : null}
          <FrameFooter
            canRenderActions={canRenderActions}
            frameProps={props}
            hasIrreversibleItem={hasIrreversibleItem}
            tokens={tokens}
            actionRef={actionRef}
          />
        </KeyboardRevealActionContext.Provider>
      )}
      </ConversationChange>
    </Animated.View>
  )
}

const styles = StyleSheet.create({
  frame: {
    maxHeight: '100%',
    minHeight: 0,
    gap: 12,
    borderRadius: PROPOSED_RADIUS.block,
    ...insetHairlineRing,
    padding: SPACING.s16,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, fontFamily: 'Geist_500Medium', fontSize: 16 },
  count: { fontFamily: 'Geist_400Regular', fontSize: 12, fontVariant: ['tabular-nums'] },
  body: { flexShrink: 1, minHeight: 0 },
  rows: { gap: 8 },
  groupHeading: { paddingHorizontal: SPACING.s12, paddingTop: SPACING.s16, fontFamily: 'Geist_500Medium', fontSize: 14 },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, padding: SPACING.s12 },
  rowWords: { flex: 1, minWidth: 0 },
  settledRow: { flexWrap: 'wrap' },
  settledWords: { minWidth: 0, maxWidth: '100%', flexGrow: 1, flexShrink: 0, flexBasis: 'auto' },
  settledTrailing: { marginLeft: 'auto', flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center', gap: 8 },
  rowLabel: { fontFamily: 'Geist_500Medium', fontSize: 14 },
  rowLabelNode: { minWidth: 0 },
  meta: { fontFamily: 'Geist_400Regular', fontSize: 12 },
  trailing: { flexDirection: 'row', flexShrink: 0, flexWrap: 'wrap', maxWidth: '60%', alignItems: 'center', gap: 8 },
  iconButton: { width: TOUCH_TARGET_MIN, height: TOUCH_TARGET_MIN, alignItems: 'center', justifyContent: 'center', borderRadius: 999, overflow: 'hidden' },
  status: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: '100%', alignItems: 'center', gap: 4 },
  statusLabel: { maxWidth: '100%', fontFamily: 'Geist_400Regular', fontSize: 12 },
  irreversibleMark: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  irreversibleLabel: { fontFamily: 'GeistMono_500Medium', fontSize: 12, textTransform: 'uppercase' },
  loadingBody: { flex: 1, minHeight: 0, gap: 8 },
  rowSkeleton: { height: 16, flex: 1 },
  iconSkeleton: { height: 20, width: 20 },
  actionSkeleton: { height: TOUCH_TARGET_MIN },
  hiddenMessage: { position: 'absolute', width: 1, height: 1, overflow: 'hidden' },
  staleMessage: { fontFamily: 'Geist_400Regular', fontSize: 14 },
  actionRow: { gap: 12, padding: actionHitPadding, margin: -actionHitPadding },
  actionGuard: { padding: actionHitPadding, margin: -actionHitPadding },
  confirmNote: { fontFamily: 'Geist_400Regular', fontSize: 14 },
})
