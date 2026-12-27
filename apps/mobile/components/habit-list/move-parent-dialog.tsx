import { useSheetTokens } from '@/components/kit/paper'
import { INTERACTION_FILL_CLEARANCE, SPACING } from '@orbit/shared/theme'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { Home, Search } from '@/components/ui/icons'
import { plural } from '@orbit/shared/utils/plural'
import { getMoveParentRowAvailability, getMoveParentPickerRows, getMoveParentScrollOffset, type MoveParentOption, type MoveParentPickerProps, type MoveParentRowProps } from '@orbit/shared/utils/move-parent'
import { FlowScreen } from '@/components/ui/flow-screen'
import { MomentScreen } from '@/components/kit/screens'
import { HabitMark } from '@/components/kit/habit-mark'
import { TopBar } from '@/components/kit/top-bar'
import { ErrorState } from '@/components/ui/error-state'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { PillButton } from '@/components/ui/pill-button'
import { RadioGroup } from '@/components/ui/radio-group'
import { RadioRow } from '@/components/ui/select-check'
import { type AppTokensV2 } from '@/lib/theme'
import { RetryWay } from '@/components/kit/ways'

export type { MoveParentOption } from '@orbit/shared/utils/move-parent'

interface MoveParentDialogProps extends MoveParentPickerProps {
  t: (key: string, params?: Record<string, unknown>) => string
  visible: boolean
  isPending: boolean
}

type Styles = ReturnType<typeof createStyles>

function useMoveParentHeading(t: MoveParentDialogProps['t'], selectionOnly: boolean, selectionTitle: string | undefined, movingHabitCount?: number) {
  const question = t('habits.moveParent.destinations', { count: movingHabitCount ?? 1 })
  const moveSubject = movingHabitCount === undefined ? t('habits.moveParent.title') : plural(t('habits.moveParent.titleMany', { count: movingHabitCount }), movingHabitCount)
  const subject = selectionOnly ? selectionTitle ?? t('habits.form.parentHabit') : moveSubject
  return { question, subject }
}

const PAGE = 20
const NEAR_END_SCREENS = 3

const MOVE_SCENE = { act: 'guide', options: { target: 'sky', name: 'shoe' } } as const

function MoveTargetRow({
  option,
  selected,
  isCurrentParent,
  currentLabel,
  tokens,
  onSelect,
}: Readonly<MoveParentRowProps & {
  tokens: AppTokensV2
}>) {
  const availability = getMoveParentRowAvailability(option, currentLabel)
  const saysCurrent = availability.disabled && availability.reason === currentLabel

  return (
    <RadioRow
      label={option.label}
      textMode={option.id === null ? undefined : 'personal'}
      selected={saysCurrent || (!option.disabled && selected)}
      {...availability}
      depth={option.depth}
      meta={option.childCount > 0 ? String(option.childCount) : undefined}
      tag={isCurrentParent && !saysCurrent ? currentLabel : undefined}
      leading={option.id === null
        ? <Home size={20} strokeWidth={1.5} color={tokens.fg2} />
        : <HabitMark emoji={option.emoji} title={option.label} />}
      onSelect={() => onSelect(option.id)}
    />
  )
}

function MoveInventoryStatus({ state, onRetry, t, selectionOnly }: Readonly<{
  selectionOnly: boolean; state: MoveParentPickerProps['inventoryState']; onRetry: MoveParentPickerProps['onRetryInventory']; t: MoveParentDialogProps['t']
}>) {
  if (state === 'loading' && selectionOnly) return <View accessibilityLiveRegion="polite"><Skeleton variant="settings" rows={3} label={t('common.loading')} /></View>
  if (state === 'loading') return <Skeleton variant="habit-row" label={t('common.loading')} />
  return <>
    {state ? <ErrorState message={t(selectionOnly ? 'habits.loadError' : 'errors.fetchHabits')}
      action={<RetryWay label={t('common.retry')} onRetry={onRetry} />} /> : null}
  </>
}

/** Move-parent picker sheet (mobile). Presentational: the parent HabitList
 *  owns the move state and supplies the validated option list plus handlers. */
export function MoveParentDialog({
  selectionOnly = false,
  selectionTitle,
  t,
  visible,
  isPending,
  movingHabitParentId,
  movingHabitCount,
  error,
  options,
  inventoryState,
  onRetryInventory,
  selectedMoveParentId,
  canSubmit,
  onClose,
  onConfirm,
  onSelectOption,
}: Readonly<MoveParentDialogProps>) {
  const { height } = useWindowDimensions()
  const tokens = useSheetTokens()
  const styles = createStyles(tokens)

  const scrollRef = useRef<ScrollView>(null)
  const viewportLaidOutRef = useRef(false)
  const contentLaidOutRef = useRef(false)
  const rowLayouts = useRef(new Map<string, { y: number; height: number }>())
  const positionOptions = () => {
    if (hasPositionedRef.current || !scrollRef.current || !viewportLaidOutRef.current || !contentLaidOutRef.current) return
    const current = movingHabitParentId ? rowLayouts.current.get(movingHabitParentId) : null
    if (movingHabitParentId && !current) return
    const previous = Array.from(rowLayouts.current.values()).find((row) => current && row.y + row.height <= current.y && row.y + row.height >= current.y - 4)
    scrollRef.current.scrollTo({ y: getMoveParentScrollOffset(current ?? null, previous?.height), animated: false })
    hasPositionedRef.current = true
    setPlaced(true)
  }
  const [placed, setPlaced] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [grown, setGrown] = useState(0)
  const hasPositionedRef = useRef(false)
  useEffect(() => {
    if (!visible || inventoryState) {
      hasPositionedRef.current = false
      rowLayouts.current.clear()
      viewportLaidOutRef.current = false
      contentLaidOutRef.current = false
    }
  }, [visible, inventoryState])
  const { question, subject } = useMoveParentHeading(t, selectionOnly, selectionTitle, movingHabitCount)
  async function confirmMove() {
    if (await onConfirm() === true) {
      hideDialog()
    }
  }

  const { rootOption, showSearch, treeRows, isSearchEmpty } = useMemo(
    () => getMoveParentPickerRows(options, searchQuery), [options, searchQuery],
  )

  const currentPlace = useMemo(() => treeRows.findIndex((option) => option.id === movingHabitParentId), [treeRows, movingHabitParentId])
  // WHY: the place of the current parent is known only after the native layout, so the list shows once it stands there and never jumps. https://reactnative.dev/docs/view#onlayout
  const waitsForPlace = currentPlace >= 0 && !placed
  const drawn = Math.max(0, currentPlace) + PAGE + grown
  const growNearEnd = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (drawn < treeRows.length && contentSize.height - contentOffset.y < layoutMeasurement.height * NEAR_END_SCREENS) setGrown(grown + PAGE)
  }

  const hideDialog = () => {
    setSearchQuery('')
    setGrown(0)
    setPlaced(false)
    onClose()
  }

  if (!visible) return null
  const leave = () => { if (!isPending) hideDialog() }

  return (
    <FlowScreen label={subject} onDismiss={leave}>
      <MomentScreen
        top={<TopBar onBack={leave} backLabel={t('common.back')} />}
        scene={MOVE_SCENE}
        title={question}
        ways={selectionOnly ? undefined : <PillButton disabled={!canSubmit} loading={isPending} onClick={() => void confirmMove()}>{t('habits.moveParent.confirm')}</PillButton>}
      >
        <View testID="move-parent-questions" style={{ flexShrink: 1, gap: 16 }}>
          <MoveInventoryStatus selectionOnly={selectionOnly} state={inventoryState} onRetry={onRetryInventory} t={t} />
          {inventoryState !== 'loading' && inventoryState !== 'error' ? <>
            {showSearch ? (
              <View style={styles.searchWrap}>
                <Input
                  label={t('habits.moveParent.searchQuestion')}
                  value={searchQuery}
                  onChange={(query) => {
                    setSearchQuery(query)
                    setGrown(0)
                    hasPositionedRef.current = true
                    setPlaced(true)
                    scrollRef.current?.scrollTo({ y: 0, animated: false })
                  }}
                  placeholder={t('habits.moveParent.searchPlaceholder')}
                  trailing={<Search size={20} strokeWidth={1.5} color={tokens.fg3} />}
                />
              </View>
            ) : null}
            <View testID="move-parent-destinations" style={styles.destinations}>
              <RadioGroup accessibilityLabel={question} style={{ flexShrink: 1 }}>
                {rootOption ? (
                  <MoveTargetRow option={rootOption} selected={rootOption.id === selectedMoveParentId} isCurrentParent={rootOption.id === movingHabitParentId}
                    currentLabel={t('habits.moveParent.currentParent')} tokens={tokens} onSelect={onSelectOption} />
                ) : null}
                <ScrollView ref={scrollRef} testID="move-destinations-scroll" style={{ maxHeight: height * 0.42, opacity: waitsForPlace ? 0 : 1 }} nestedScrollEnabled keyboardShouldPersistTaps="handled" scrollEventThrottle={100} onScroll={growNearEnd}
                  onLayout={() => { viewportLaidOutRef.current = true; positionOptions() }}
                  onContentSizeChange={() => { contentLaidOutRef.current = true; positionOptions() }}
                  contentContainerStyle={styles.moveOptionsContent}>
                  {treeRows.slice(0, drawn).map((option) => (
                    <View key={option.id} testID={`move-target-${option.id}`} onLayout={({ nativeEvent }) => {
                      rowLayouts.current.set(option.id!, nativeEvent.layout)
                      positionOptions()
                    }}>
                      <MoveTargetRow option={option} selected={option.id === selectedMoveParentId} isCurrentParent={option.id === movingHabitParentId}
                        currentLabel={t('habits.moveParent.currentParent')} tokens={tokens} onSelect={onSelectOption} />
                    </View>
                  ))}
                </ScrollView>
              </RadioGroup>
            </View>
            <Text accessibilityLiveRegion="polite" style={[styles.moveDialogError, !error && styles.emptyError]}>{error}</Text>
            <MoveEmptyState t={t} options={options} isSearchEmpty={isSearchEmpty} styles={styles} />
          </> : null}
        </View>
      </MomentScreen>
    </FlowScreen>
  )
}

function createStyles(tokens: AppTokensV2) {
  return StyleSheet.create({
    searchWrap: {
      position: 'relative',
      justifyContent: 'center',
    },
    destinations: {
      flexShrink: 1,
      gap: 8,
    },
    moveOptionsContent: {
      gap: INTERACTION_FILL_CLEARANCE,
      paddingTop: SPACING.s4,
    },
    moveDialogError: {
      fontFamily: 'Geist_400Regular',
      fontSize: 14,
      color: tokens.fg2,
    },
    emptyError: {
      position: 'absolute',
    },
    moveDialogEmpty: {
      fontFamily: 'Geist_400Regular',
      fontSize: 14,
      color: tokens.fg3,
      textAlign: 'center',
      paddingVertical: SPACING.s16,
    },
  })
}

function hasNoDestinations(options: MoveParentOption[]) {
  return options.length > 0 && options.every((option) => option.disabled)
}

function MoveEmptyState({ t, options, isSearchEmpty, styles }: Readonly<{
  t: MoveParentDialogProps['t']; options: MoveParentOption[]; isSearchEmpty: boolean; styles: Styles
}>) {
  return <>
    {hasNoDestinations(options) ? <Text style={styles.moveDialogEmpty}>{t('habits.moveParent.noDestinations')}</Text> : null}
    {isSearchEmpty ? <Text style={styles.moveDialogEmpty}>{t('habits.moveParent.noSearchResults')}</Text> : null}
  </>
}
