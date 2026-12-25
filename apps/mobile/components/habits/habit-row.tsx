import { SPACING, resolveMotionPreset } from '@orbit/shared/theme'
import { InsetFocusPressable as Pressable, type InsetFocusPressableProps } from '@/components/ui/inset-focus-pressable'
import { memo, useCallback, useMemo, useState, type ReactNode } from 'react'
import { StyleSheet, View, useWindowDimensions, type StyleProp, type ViewStyle, type LayoutChangeEvent } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, type AnimatedStyle } from 'react-native-reanimated'
import { useTranslation } from 'react-i18next'
import {
  agreeHourArticle,
  buildHabitRowDateModel,
  computeHabitCardStatus,
  formatAPIDate,
  isHabitDoneForRange,
  isLoggedParentHabitRow,
  getHabitInlineDepthLimit,
  getHabitRowSelectionSpacerWidth,
  HABIT_ROW_MIN_HEIGHT,
  habitRowMetaNeedsSupportingLine,
  stripInlineMarkdown,
  visibleHabitRowMetaTokens,
} from '@orbit/shared/utils'
import type { NormalizedHabit } from '@orbit/shared/types/habit'
import type { HabitRowBase } from '@orbit/shared/contracts/lists'
import type { MenuItem } from '@orbit/shared/contracts/overlay'
import { useTimeFormat } from '@/hooks/use-time-format'
import { toCssTransition, usePrefersReducedMotion } from '@/lib/motion'
import { createTokensV2 } from '@/lib/theme'
import { useAppTheme } from '@/lib/use-app-theme'
import * as Menu from '@/components/ui/dropdown-menu'
import { ChevronDown } from '@/components/ui/icons'
import { Checkbox } from '@/components/ui/checkbox'
import { habitRowMetaPartKey, HabitRowContent, HabitRowMetaStrip, type HabitRowMetaFeedback, type HabitRowMetaPart } from './habit-row-content'
import { HabitMark } from '@/components/kit/habit-mark'
import { HabitRowTrailing } from './habit-row-trailing'
import {
  buildHabitRowAccessibilityLabel,
  buildHabitRowMetaParts,
  resolveHabitRowDotState,
  resolveHabitRowSpokenStatus,
} from './habit-row-model'
import { styles } from './habit-row-styles'
import { useHabitRowActivation } from './use-habit-row-activation'
import { useCheckPress, useSkipPress } from './use-check-press'
import { MotionPressable } from '@/components/ui/motion-pressable'

/**
 * Action callbacks consumed by HabitRow.
 */
export interface HabitRowActions {
  onLog?: () => unknown
  onUnlog?: () => unknown
  onSkip?: () => unknown
  onReschedule?: () => void
  onDelete?: () => void
  onDuplicate?: () => void
  onEdit?: () => void
  onMoveParent?: () => void
  onDetail?: () => void
  onDrillInto?: () => void
  onToggleSelection?: () => void
  onAddSubHabit?: () => void
  onToggleExpand?: () => void
  onEnterSelectMode?: () => void
  onLongPressCard?: () => void
}

const AnimatedView = Animated.createAnimatedComponent(View)

const EMPTY_HABIT_ROW_ACTIONS: HabitRowActions = {}
function buildMenuItems(
  actions: HabitRowActions,
  completionReadOnly: boolean,
  isGeneral: boolean,
  isDone: boolean,
  hasSubHabits: boolean,
  t: (key: string) => string,
): MenuItem[] {
  const items: MenuItem[] = []
  if (actions.onEdit) items.push({ id: 'edit', label: t('common.edit'), icon: 'pencil' })
  if (actions.onSkip && !completionReadOnly && !isGeneral) items.push({ id: 'skip', label: t('habits.actions.skip'), icon: 'player-skip-forward' })
  if (actions.onReschedule && !isDone && !completionReadOnly) items.push({ id: 'reschedule', label: t('habits.actions.rescheduleAstra'), icon: 'calendar-event' })
  if (actions.onAddSubHabit) items.push({ id: 'add', label: t('habits.actions.addSubHabit'), icon: 'subtask' })
  if (actions.onMoveParent) items.push({ id: 'move', label: t('habits.actions.moveUnder'), icon: 'arrows-move' })
  if (actions.onDuplicate) items.push({ id: 'duplicate', label: t('habits.actions.duplicate'), icon: 'copy' })
  if (actions.onEnterSelectMode) items.push({ id: 'select', label: t('common.select'), icon: 'checkbox' })
  if (actions.onDrillInto && hasSubHabits) items.push({ id: 'drill', label: t('habits.actions.openSubHabits'), icon: 'list-tree' })
  if (actions.onDelete) items.push({ id: 'delete', label: t('habits.actions.delete'), icon: 'trash', destructive: true })
  return items
}

function SelectionSpacer({ width }: Readonly<{ width: number }>) {
  if (width <= 0) return null
  return <View testID="habit-row-trailing-slot" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    pointerEvents="none" style={[styles.trailingSlot, { width }]} />
}

function runMenuAction(actions: HabitRowActions, id: string): void {
  const handlers: Record<string, (() => unknown) | undefined> = {
    add: actions.onAddSubHabit,
    move: actions.onMoveParent,
    skip: actions.onSkip,
    reschedule: actions.onReschedule,
    edit: actions.onEdit,
    duplicate: actions.onDuplicate,
    select: actions.onEnterSelectMode,
    drill: actions.onDrillInto,
    delete: actions.onDelete,
  }
  handlers[id]?.()
}

export interface HabitRowProps {
  habit: NormalizedHabit
  selectedDate?: Date
  today?: string
  /** Visible depth relative to the current list context; each ancestor adds one spacing step. */
  depth?: HabitRowBase['depth']
  drillInsteadOfExpand?: boolean
  structuralColumn?: boolean
  isSelectMode?: boolean
  isSelected?: boolean
  hasChildren?: boolean
  isExpanded?: boolean
  completionReadOnly?: boolean
  completionReason?: string
  completionStatusUnavailable?: boolean
  /** Set it when a press on the check always writes, with no confirmation first. */
  fillsCheckAtPress?: boolean
  /** Set it when Skip in the menu always writes, so the row starts to leave at the press. */
  leavesAtSkip?: boolean
  childrenDone?: number
  childrenTotal?: number
  actions?: HabitRowActions
  style?: StyleProp<ViewStyle>
  panelEnd?: boolean
}

function HabitRowStructuralColumn({
  hasChildren,
  drillInsteadOfExpand,
  expanded,
  actions,
  tokens,
  collapseLabel,
  expandLabel,
  drillLabel,
}: Readonly<{
  hasChildren: boolean
  drillInsteadOfExpand: boolean
  expanded: boolean
  actions: HabitRowActions
  tokens: ReturnType<typeof createTokensV2>
  collapseLabel: string
  expandLabel: string
  drillLabel: string
}>) {
  const [hovered, setHovered] = useState(false)
  if (!hasChildren) return null
  return (
    <MotionPressable focusInset
      onPress={actions.onToggleExpand}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityRole="button"
      accessibilityLabel={drillInsteadOfExpand ? drillLabel : expanded ? collapseLabel : expandLabel}
      accessibilityState={drillInsteadOfExpand ? undefined : { expanded }}
      style={({ pressed }) => [
        styles.structuralColumn,
        hovered ? { backgroundColor: tokens.bgHover } : null,
        pressed ? { backgroundColor: tokens.bgHover } : null,
      ]}
    >
      <View style={{ transform: [{ rotate: expanded ? '0deg' : '-90deg' }] }}>
        <ChevronDown size={20} color={tokens.fg3} strokeWidth={2} />
      </View>
    </MotionPressable>
  )
}

function HabitRowSelection({ title, selected, onToggleSelection, tokens }: Readonly<{
  title: string
  selected: boolean
  onToggleSelection?: () => void
  tokens: ReturnType<typeof createTokensV2>
}>) {
  const [hovered, setHovered] = useState(false)
  return (
    <MotionPressable focusInset onPress={onToggleSelection}
      onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      accessibilityRole="checkbox" accessibilityLabel={title} accessibilityState={{ checked: selected }}
      style={({ pressed }) => [styles.structuralColumn, styles.selection,
        hovered || pressed ? { backgroundColor: tokens.bgHover } : null]}>
      <Checkbox checked={selected} onChange={() => onToggleSelection?.()} as="span" />
    </MotionPressable>
  )
}

const ROW_MENU_ACTION = 'habitMenu'

function menuActionProps(menuByLongPress: boolean, openMenu: () => void, label: string): Pick<InsetFocusPressableProps, 'accessibilityActions' | 'onAccessibilityAction'> {
  if (!menuByLongPress) return {}
  return {
    accessibilityActions: [{ name: ROW_MENU_ACTION, label }],
    onAccessibilityAction: (event) => { if (event.nativeEvent.actionName === ROW_MENU_ACTION) openMenu() },
  }
}

function renderHabitRowPrimaryButton({ supportingMeta, bodyLayout, children, ...props }: Readonly<InsetFocusPressableProps & {
  supportingMeta: boolean
  bodyLayout: ViewStyle
}>) {
  return (
    <Pressable {...props} style={[
      styles.bodyButton,
      bodyLayout,
      supportingMeta ? StyleSheet.absoluteFill : null,
    ]}>
      {supportingMeta ? null : children}
    </Pressable>
  )
}

function resolveTitleTone(child: boolean, quiet: boolean): 'fg1' | 'fg2' | 'fg3' {
  if (quiet) return 'fg3'
  return child ? 'fg2' : 'fg1'
}

function resolveBodyPressAction(
  selectMode: boolean,
  actions: HabitRowActions,
): (() => void) | undefined {
  return selectMode ? actions.onToggleSelection : actions.onDetail
}

const ROW_FILL_ROOM: ViewStyle = { marginHorizontal: -SPACING.s12, paddingHorizontal: SPACING.s12 }

function buildRowStyle(child: boolean, selectMode: boolean): ViewStyle {
  return { minHeight: selectMode || child ? HABIT_ROW_MIN_HEIGHT : 56, borderRadius: 20, ...ROW_FILL_ROOM }
}

function useBodyPressFeedback(tokens: ReturnType<typeof createTokensV2>) {
  const pressed = useSharedValue(false)
  const [hovered, setHovered] = useState(false)
  const { bgHover, fg2, fg3, hairline, hairlineStrong } = tokens
  const fillStyle = useAnimatedStyle(() => ({ backgroundColor: pressed.value || hovered ? bgHover : 'transparent' }))
  const outlineStyle = useAnimatedStyle(() => ({ borderColor: pressed.value || hovered ? hairlineStrong : hairline, borderWidth: 0 }))
  const textStyle = useAnimatedStyle(() => ({ color: pressed.value || hovered ? fg2 : fg3 }))
  const metaFeedback: HabitRowMetaFeedback = { pressed, hovered, textStyle }
  return {
    fillStyle,
    outlineStyle,
    metaFeedback,
    onPressIn: () => { pressed.value = true },
    onPressOut: () => { pressed.value = false },
    onHoverIn: () => setHovered(true),
    onHoverOut: () => setHovered(false),
  }
}

function habitRowSpacing(depth: number, panelEnd: boolean): ViewStyle {
  return { paddingLeft: depth * SPACING.s16, paddingBottom: panelEnd ? SPACING.s4 : SPACING.s0 }
}

function useHabitRowMetadataFit(visibleMetaParts: HabitRowMetaPart[], hasDescription: boolean) {
  const [measurements, setMeasurements] = useState<{ contentWidth: number; widths: Record<string, number> }>({ contentWidth: Infinity, widths: {} })
  const keys = visibleMetaParts.map((part, index) => habitRowMetaPartKey(part, index))
  const onContentWidth = (contentWidth: number) => setMeasurements((previous) => previous.contentWidth === contentWidth ? previous : { ...previous, contentWidth })
  const onTokenWidth = (key: string, width: number) => setMeasurements((previous) => previous.widths[key] === width ? previous : {
    ...previous,
    widths: Object.fromEntries(keys.map((current) => [current, current === key ? width : previous.widths[current] ?? 0])),
  })
  const widths = keys.map((key) => measurements.widths[key] ?? 0)
  return { onContentWidth, onTokenWidth, narrow: habitRowMetaNeedsSupportingLine(widths, measurements.contentWidth, hasDescription) }
}

function useHabitRowDates(selectedDate: Date | undefined, today: string | undefined) {
  const todayStr = today ?? formatAPIDate(new Date())
  const scopedDate = selectedDate ? formatAPIDate(selectedDate) : undefined
  return {
    todayStr,
    selectedDateStr: scopedDate ?? todayStr,
    scopedDate,
  }
}

type HabitRowModelInput = Readonly<{
  habit: NormalizedHabit
  selectedDate: Date | undefined
  today: string | undefined
  hasChildren: boolean
  childrenDone: number
  childrenTotal: number
  forceSupporting: boolean
  completionReadOnlyOverride: boolean | undefined
  completionReasonOverride: string | undefined
  completionStatusUnavailableOverride: boolean
}>

function useHabitRowModel({ habit, selectedDate, today, hasChildren, childrenDone, childrenTotal, forceSupporting, completionReadOnlyOverride, completionReasonOverride, completionStatusUnavailableOverride }: HabitRowModelInput) {
  const { displayTime, displayReminderClock: displayClock } = useTimeFormat()
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const { todayStr, selectedDateStr, scopedDate } = useHabitRowDates(selectedDate, today)

  const isDoneForRange = isHabitDoneForRange(habit)
  const dateModel = buildHabitRowDateModel(habit, scopedDate, todayStr)
  const { canLog, dateStatusKey } = dateModel
  const completionStatusUnavailable = completionStatusUnavailableOverride || dateModel.completionStatusUnavailable
  const completionReadOnly = dateModel.completionStatusUnavailable || (completionReadOnlyOverride ?? dateModel.completionReadOnly)
  const completionReason = completionReasonOverride ?? translateCompletionReason(dateModel.completionReasonKey, t)

  const metaParts = buildHabitRowMetaParts({
    habit,
    hasChildren,
    childProgress: { done: childrenDone, total: childrenTotal },
    isOverdue: habit.isOverdue,
    selectedDateStr,
    todayStr,
    displayTime,
    t,
    locale,
  })
  if (dateStatusKey) metaParts.push({ kind: 'date-status', label: t(dateStatusKey) })
  if (habit.nextReminderAtUtc) metaParts.push({ kind: 'next', label: agreeHourArticle(t('habits.nextReminder', { time: displayClock(habit.nextReminderAtUtc) })) })
  const loggedParent = isLoggedParentHabitRow(habit, hasChildren)
  const visibleMetaParts = visibleHabitRowMetaTokens(metaParts, loggedParent).filter((part) => typeof part === 'string' || part.kind !== 'type')
  const description = stripInlineMarkdown(habit.description ?? '')
  const { onContentWidth, onTokenWidth, narrow } = useHabitRowMetadataFit(visibleMetaParts, description !== '')
  const supportingMeta = forceSupporting || narrow

  const futureHint = metaParts.find((part): part is { kind: 'future'; label: string } => typeof part !== 'string' && part.kind === 'future')

  const status = useMemo(
    () => computeHabitCardStatus(habit, selectedDate, todayStr),
    [habit, selectedDate, todayStr],
  )

  const isOverdue = status === 'overdue'
  const dotState = resolveHabitRowDotState(isDoneForRange, habit.isBadHabit, isOverdue)
  return {
    isDoneForRange, canLog, completionStatusUnavailable, completionReadOnly, completionReason, metaParts, loggedParent, visibleMetaParts,
    onContentWidth, onTokenWidth, supportingMeta: supportingMeta, description, futureHint, isOverdue, dotState,
  }
}

function useHabitRowMenu({ habit, actions, completionReadOnly, isSelectMode, leavesAtSkip, handlePress }: Readonly<{
  habit: NormalizedHabit
  actions: HabitRowActions
  completionReadOnly: boolean
  isSelectMode: boolean
  leavesAtSkip: boolean
  handlePress: (() => void) | undefined
}>) {
  const { t } = useTranslation()
  const [menuVisible, setMenuVisible] = useState(false)
  const menuItems = buildMenuItems(actions, completionReadOnly, habit.isGeneral, isHabitDoneForRange(habit), habit.hasSubHabits, t)
  const hasMenuActions = menuItems.length > 0

  const activation = useHabitRowActivation(handlePress, isSelectMode ? undefined : actions.onLongPressCard ?? (hasMenuActions ? () => setMenuVisible(true) : undefined))
  const skipPress = useSkipPress(habit)
  const exitStyle = useRowExitStyle(skipPress.leaving)
  const handleMenuPress = (id: string) => {
    if (id === 'skip' && leavesAtSkip) skipPress.show()
  }
  const handleMenuOpenChange = (open: boolean) => {
    setMenuVisible(open)
    if (!open && menuVisible) skipPress.release()
  }
  const handleMenuSelect = (id: string) => {
    const { onSkip } = actions
    if (id === 'skip' && leavesAtSkip && onSkip) skipPress.write(onSkip)
    else runMenuAction(actions, id)
  }

  const menuByLongPress = !isSelectMode && hasMenuActions && !actions.onLongPressCard
  return { menuVisible, menuItems, hasMenuActions, menuByLongPress, openMenu: () => setMenuVisible(true), activation, skipPress, exitStyle, handleMenuPress, handleMenuOpenChange, handleMenuSelect }
}

// react-doctor-disable-next-line no-many-boolean-props -- private row-internal component; the flags are independent render inputs from the parent list, not a combinatorial public API https://github.com/thomasluizon/orbit-ui-mobile/issues/243
export const HabitRow = memo(function HabitRow({
  habit,
  selectedDate,
  today,
  depth = 0,
  drillInsteadOfExpand = false,
  structuralColumn = false,
  isSelectMode = false,
  isSelected = false,
  hasChildren = false,
  isExpanded = false,
  completionReadOnly: completionReadOnlyOverride,
  completionReason: completionReasonOverride,
  completionStatusUnavailable: completionStatusUnavailableOverride = false,
  fillsCheckAtPress = false,
  leavesAtSkip = false,
  childrenDone = 0,
  childrenTotal = 0,
  actions = EMPTY_HABIT_ROW_ACTIONS,
  style,
  panelEnd = true,
}: Readonly<HabitRowProps>) {
  const { t } = useTranslation()
  const { width, fontScale } = useWindowDimensions()
  const largeText = fontScale > 1.3
  const [contentWidth, setContentWidth] = useState<number>()
  const measureRow = useCallback((event: LayoutChangeEvent) => setContentWidth(event.nativeEvent.layout.width), [])
  const depthBoundary = depth > 0 && depth >= getHabitInlineDepthLimit(width, fontScale, contentWidth)
  const { currentScheme, currentTheme } = useAppTheme()
  const tokens = useMemo(
    () => createTokensV2(currentScheme, currentTheme),
    [currentScheme, currentTheme],
  )

  const isChild = depth > 0
  const { isDoneForRange, canLog, completionStatusUnavailable, completionReadOnly, completionReason, metaParts, loggedParent, visibleMetaParts, onContentWidth, onTokenWidth, supportingMeta, description, futureHint, isOverdue, dotState } = useHabitRowModel({
    habit, selectedDate, today, hasChildren, childrenDone, childrenTotal, forceSupporting: largeText || depthBoundary,
    completionReadOnlyOverride, completionReasonOverride, completionStatusUnavailableOverride,
  })

  const handlePress = resolveBodyPressAction(isSelectMode, actions)
  const { menuVisible, menuItems, hasMenuActions, menuByLongPress, openMenu, activation, skipPress, exitStyle, handleMenuPress, handleMenuOpenChange, handleMenuSelect } = useHabitRowMenu({ habit, actions, completionReadOnly, isSelectMode, leavesAtSkip, handlePress })
  const bodyPressFeedback = useBodyPressFeedback(tokens)
  const check = useCheckPress(habit, isDoneForRange)
  const handleToggleStatus = () => {
    if (!completionReadOnly) check.toggle(actions, fillsCheckAtPress)
  }
  const bodyLayout = habitRowBodyLayout(depth, supportingMeta)
  const titleSize = isChild ? 'sm' : 'md'

  const struck = check.done && !habit.isBadHabit
  const quiet = struck || (loggedParent && habit.isBadHabit)
  const titleTone = resolveTitleTone(isChild, quiet)
  const rowStyle = buildRowStyle(isChild, isSelectMode)

  const knownRowAccessibilityLabel = buildHabitRowAccessibilityLabel({
    title: habit.title,
    dotState: resolveHabitRowSpokenStatus(dotState, habit.isBadHabit, isDoneForRange, completionStatusUnavailable),
    metaParts,
    t,
  })
  const selectionLabel = [habit.title, ...metaParts.flatMap((part) => typeof part !== 'string' && (part.kind === 'type' || part.kind === 'checklist') ? [part.label] : [])].join(', ')

  const primaryContent = (
    <>
      <HabitMark emoji={habit.emoji} title={habit.title} size={isChild ? 'small' : 'row'} />

      <HabitRowContent expanded={isSelectMode && isSelected}
        fullTitle={structuralColumn && hasChildren && !largeText}
        onContentWidth={onContentWidth} onTokenWidth={onTokenWidth}
        largeText={largeText}
        habit={habit}
        titleSize={titleSize}
        titleTone={titleTone}
        tintTitle={quiet}
        struck={struck}
        description={description}
        metaFeedback={bodyPressFeedback.metaFeedback}
        visibleMetaParts={visibleMetaParts}
        metaOnSupportingLine={supportingMeta}
        tokens={tokens}
      />
    </>
  )
  const primaryButton = renderHabitRowPrimaryButton({
    onPress: activation.onPress,
    onPressIn: () => { activation.onPressIn(); bodyPressFeedback.onPressIn() },
    onPressOut: bodyPressFeedback.onPressOut,
    onHoverIn: bodyPressFeedback.onHoverIn,
    onHoverOut: bodyPressFeedback.onHoverOut,
    onLongPress: activation.onLongPress,
    delayLongPress: 500,
    accessibilityRole: 'button',
    accessibilityLabel: knownRowAccessibilityLabel,
    accessibilityHint: [description, futureHint?.label].filter(Boolean).join(' ') || undefined,
    ...menuActionProps(menuByLongPress, openMenu, t('habits.actions.more')),
    supportingMeta,
    bodyLayout,
    children: primaryContent,
  })
  const leadControl = structuralColumn && isSelectMode ? (
    <HabitRowSelection title={selectionLabel} selected={isSelected}
      onToggleSelection={actions.onToggleSelection} tokens={tokens} />
  ) : null
  const rowContents = (
    <>
        {structuralColumn ? (
          <HabitRowStructuralColumn
            hasChildren={hasChildren}
            drillInsteadOfExpand={drillInsteadOfExpand}
            drillLabel={t('habits.actions.openSubHabits')}
            expanded={isExpanded}
            actions={actions}
            tokens={tokens}
            collapseLabel={t('common.collapse')}
            expandLabel={t('common.expand')}
          />
        ) : null}

        {isSelectMode ? <SelectionSpacer width={getHabitRowSelectionSpacerWidth(hasMenuActions, structuralColumn)} /> : (
          <HabitRowTrailing
            habit={habit}
            hasChildren={hasChildren}
            childrenDone={childrenDone}
            childrenTotal={childrenTotal}
            isDoneForRange={check.done}
            canLog={canLog}
            dotState={resolveHabitRowDotState(check.done, habit.isBadHabit, isOverdue)}
            hasMenuActions={hasMenuActions}
            actions={actions}
            tokens={tokens}
            onToggleStatus={handleToggleStatus}
            completionReadOnly={completionReadOnly}
            completionReason={completionReason}
            completionStatusUnavailable={completionStatusUnavailable}
          />
        )}
    </>
  )

  return (
    <Menu.Root open={menuVisible} onOpenChange={handleMenuOpenChange}><View onLayout={measureRow} style={habitRowSpacing(depth, panelEnd)}>
      <Animated.View testID="habit-row-exit" pointerEvents={skipPress.leaving ? 'none' : 'auto'} style={exitStyle}><HabitRowLayout compact={isSelectMode} habitTitle={habit.title} depth={depth} description={description} isChild={isChild} supportingMeta={supportingMeta}
        rowStyle={[rowStyle, bodyPressFeedback.fillStyle, style]} outlineStyle={bodyPressFeedback.outlineStyle} primaryButton={primaryButton} leadControl={leadControl} primaryContent={primaryContent} visibleMetaParts={visibleMetaParts}
        metaFeedback={bodyPressFeedback.metaFeedback} largeText={largeText} onTokenWidth={onTokenWidth} tokens={tokens}>
        {rowContents}
      </HabitRowLayout></Animated.View>

      {hasMenuActions && !isSelectMode ? (
        <Menu.Content
          title={habit.title || t('habits.actions.menuTitle')}
          titleMode={rowMenuTitleMode(habit.title)}
          items={menuItems}
          onItemPress={handleMenuPress}
          onSelect={handleMenuSelect}
        />
      ) : null}
    </View></Menu.Root>
  )
})

function useRowExitStyle(leaving: boolean) {
  const reduced = usePrefersReducedMotion()
  if (!leaving) return undefined
  const exit = resolveMotionPreset('list-exit', reduced)
  return { opacity: 0, transform: [{ translateY: exit.shift }], transition: toCssTransition(['opacity', 'transform'], exit.exitDuration, exit.exitEasing) }
}

function rowMenuTitleMode(title: string | null | undefined) {
  return title ? 'typed' : 'label'
}

function HabitRowLayout({ compact, habitTitle, depth, description, isChild, supportingMeta, rowStyle, outlineStyle, primaryButton, leadControl, primaryContent, visibleMetaParts, metaFeedback, largeText, onTokenWidth, tokens, children }: Readonly<{
  habitTitle: string
  depth: number
  description: string
  compact: boolean
  isChild: boolean
  supportingMeta: boolean
  rowStyle: StyleProp<AnimatedStyle<ViewStyle>>
  outlineStyle: AnimatedStyle<ViewStyle>
  primaryButton: ReactNode
  leadControl: ReactNode
  primaryContent: ReactNode
  visibleMetaParts: HabitRowMetaPart[]
  metaFeedback: HabitRowMetaFeedback
  largeText: boolean
  onTokenWidth: (key: string, width: number) => void
  tokens: ReturnType<typeof createTokensV2>
  children: ReactNode
}>) {
  return (
    <AnimatedView testID="habit-row" role="group" accessibilityLabel={habitTitle} style={[supportingMeta ? null : [styles.row, { gap: SPACING.s0 }], rowStyle]}>
      {supportingMeta ? primaryButton : null}
      {supportingMeta ? (
        <View pointerEvents="box-none" style={[styles.row, { minHeight: compact || isChild ? HABIT_ROW_MIN_HEIGHT : 56, alignItems: 'flex-start', paddingTop: isChild ? SPACING.s0 : SPACING.s4 }]}>
          {leadControl}
          <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
            style={[styles.bodyButton, habitRowBodyLayout(depth, supportingMeta)]}>
            {primaryContent}
          </View>
          {children}
        </View>
      ) : <>{leadControl}{primaryButton}<View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0, gap: SPACING.s4 }}>{children}</View></>}
      {supportingMeta ? (
        <View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
          style={{ flexDirection: 'row', gap: 12, paddingRight: SPACING.s8, paddingTop: SPACING.s4, paddingBottom: SPACING.s8 }}>
          <View style={{ width: 24, flexShrink: 0 }} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <HabitRowMetaStrip supportingLine visibleMetaParts={visibleMetaParts} description={description} metaFeedback={metaFeedback} tokens={tokens} largeText={largeText} onTokenWidth={onTokenWidth} />
          </View>
        </View>
      ) : null}
      <AnimatedView testID="habit-row-outline" pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants"
        style={[{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderWidth: 0, borderRadius: 20 }, outlineStyle]} />
    </AnimatedView>
  )
}

function habitRowBodyLayout(depth: number, supportingMeta: boolean): ViewStyle {
  const defaultPaddingVertical = depth > 0 ? SPACING.s0 : SPACING.s4
  return {
    paddingVertical: supportingMeta ? SPACING.s0 : defaultPaddingVertical,
    paddingLeft: SPACING.s0,
    paddingRight: supportingMeta ? SPACING.s0 : SPACING.s4,
    alignItems: supportingMeta ? 'flex-start' : 'center',
  }
}

function translateCompletionReason(key: ReturnType<typeof buildHabitRowDateModel>['completionReasonKey'], t: ReturnType<typeof useTranslation>['t']): string | undefined {
  return key ? t(key) : undefined
}
