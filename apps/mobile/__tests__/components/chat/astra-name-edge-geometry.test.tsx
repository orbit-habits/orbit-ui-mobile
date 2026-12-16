import { PersonalTextDetails } from '@/components/ui/personal-text-details'
import { measureClampedPersonalText } from '@/__tests__/support/personal-text'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StyleSheet, type ViewStyle } from 'react-native'
import { selectMessageOperationBlocks } from '@orbit/shared/chat'
import { breakdownSubHabits, goalListCardFixture, makeActionResult, makeAgentOperationResult, makeBulkCreateResponse, makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { makeBulkCreateExecutionResponse, makeCreateHabitsPreview } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { BreakdownSuggestion } from '@/components/chat/breakdown-suggestion'
import { OperationOutcomes } from '@/components/chat/operation-outcomes'
import { GoalListCard } from '@/components/chat/goal-list-card'
import { ActionChips } from '@/components/chat/action-chips'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { Button } from '@/components/ui/pill-button'
import { i18n } from '@/lib/i18n'
import { __focusHost, __getFocusedNativeTag, __resetTestHostConfig, __setTouchMode, __setWindowDimensions } from '@/test-mocks/react-native'
import { measureProfileRow } from '../../support/profile-row-geometry'

vi.unmock('react-i18next')
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
const bulkCreate = vi.fn()
vi.mock('@/hooks/use-habits', () => ({
  useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }), useBulkCreateHabits: () => ({ mutateAsync: bulkCreate, isPending: false }) }))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabitMetrics: () => ({ isPending: false, isError: false, isRefetchError: false }) }
})

vi.mock('@/hooks/use-bulk-create-habits', () => {

return { useBulkCreateHabits: () => ({ mutateAsync: bulkCreate, isPending: false }) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'Pacific/Honolulu' } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
afterEach(__resetTestHostConfig)

type Host = Parameters<typeof measureProfileRow>[0]

function itemHitPadding(host: Host): number {
  const children = (host.children ?? []).filter(child => typeof child !== 'string')
  const { hitSlop } = host.props
  return Math.max(typeof hitSlop === 'number' ? hitSlop : 0, ...children.map(itemHitPadding))
}

function itemRows(host: Host | Host[]): Host[] {
  if (Array.isArray(host)) return host.flatMap(itemRows)
  if (host.props.testID?.startsWith('block-frame-item-')) return [host]
  return (host.children ?? []).flatMap(child => typeof child === 'string' ? [] : itemRows(child))
}

type Tree = ReactTestRenderer & { toJSON: () => Host | Host[] }

function stateContent(state: string) {
  if (state === 'actions') return <ActionChips actions={[makeActionResult()]} onChipClick={vi.fn()} />
  if (state.startsWith('goal')) return <GoalListCard goalList={goalListCardFixture} onOpenGoal={state === 'goal' ? vi.fn() : undefined} />
  if (state.startsWith('breakdown')) return <BreakdownSuggestion parentName="House routine" subHabits={breakdownSubHabits} onConfirmed={vi.fn()} onCancelled={vi.fn()} />
  if (state === 'outcome') {
    const outcomes = selectMessageOperationBlocks(makeHeldHabitMessage({ pendingOperations: [], operations: [makeAgentOperationResult('Failed', 1)] })).outcomes
    return <OperationOutcomes outcomes={outcomes} />
  }
  return <PendingOperationCard pendingOperation={makeCreateHabitsPreview(2)} onConfirmExecute={vi.fn().mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(state === 'failed' ? ['Failed', 'Failed'] : ['Success', 'Success']) })} onRevise={vi.fn()} onOpenTarget={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} />
}

type MeasuredControl = ReturnType<typeof measureProfileRow>['controls'][number]

function expectNeighborClearance(control: MeasuredControl, neighbor: MeasuredControl | undefined, hitPadding: number, rowWidth: number) {
  const neighborIsBelow = neighbor !== undefined && control.bottom <= neighbor.top - hitPadding
  if (!neighborIsBelow) expect(control.right).toBeLessThanOrEqual(neighbor ? neighbor.left - hitPadding : rowWidth)
}

function expectEdges(tree: Tree, width: number, hasWell: boolean) {
  const rows = itemRows(tree.toJSON())
  expect(rows.length).toBeGreaterThan(0)
  for (const row of rows) {
    const geometry = measureProfileRow(row, Math.min(width - 32, 740) - 50, 1)
    const control = geometry.controls.find(control => control.accessibilityLabel && geometry.texts.some(text => text.label && control.accessibilityLabel!.startsWith(text.label)))!
    expect(control).toBeDefined()
    const name = geometry.texts.filter(text => text.label && control.accessibilityLabel!.startsWith(text.label)).sort((left, right) => right.label.length - left.label.length)[0]!
    const words = row.children![0] as Host
    const meta = words.children?.find(child => typeof child !== 'string' && child.type === 'Text') as Host | undefined
    const metadata = meta ? geometry.texts.find(text => text.label === meta.children?.filter(child => typeof child === 'string').join('')) : undefined
    const rowPadding = Number(StyleSheet.flatten(typeof row.props.style === 'function' ? row.props.style({ pressed: false }) : row.props.style).padding)
    if (metadata) expect(name.left).toBeCloseTo(metadata.left, 1)
    else expect(name.left).toBeGreaterThanOrEqual(rowPadding)
    expect(name.left - control.left).toBe(hasWell ? 64 : 8)
    expect(control.height).toBeGreaterThanOrEqual(48)
    expect(control.left).toBeGreaterThanOrEqual(0)
    const neighbor = geometry.controls.find(candidate => candidate !== control)
    const hitPadding = itemHitPadding(row)
    expectNeighborClearance(control, neighbor, hitPadding, Math.min(width - 32, 740) - 50)
  }
}

describe('Astra name and metadata start edges on Android', () => {
  it.each([412, 1352].flatMap(width => ['en', 'pt-BR'].flatMap(locale => ['preview', 'done', 'failed', 'outcome', 'breakdown', 'breakdown-failed', 'goal', 'goal-disclosure', 'actions'].map(state => ({ width, locale, state })))))('aligns $state at $width in $locale', async ({ width, locale, state }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    await i18n.changeLanguage(locale)
    bulkCreate.mockResolvedValue(makeBulkCreateResponse(['Success', 'Failed']))
    let tree!: Tree
    await act(() => { tree = create(stateContent(state)) as Tree })
    try {
      if (state === 'done' || state === 'failed' || state === 'breakdown-failed') {
        await act(async () => { (tree.root.findAll(node => node.type === Button).find(button => button.props.variant !== 'ghost')!.props.onClick as () => void)(); await Promise.resolve() })
        if (state === 'breakdown-failed') await act(async () => { (tree.root.findAll(node => node.type === ConfirmSheet)[0]!.props.onConfirm as () => void)(); await Promise.resolve() })
      }
      const names = tree.root.findAll(node => node.type === PersonalTextDetails).map(node => node.props.children as string)
      for (const name of names) await measureClampedPersonalText(tree.root, name)
      expectEdges(tree, width, ['preview', 'done', 'failed'].includes(state))
      const control = tree.root.findAll(node => String(node.type) === 'Pressable' && (state === 'goal' ? node.props.accessibilityLabel === goalListCardFixture.items[0]!.title : state === 'preview' ? node.props.accessibilityLabel === 'Habit 1' : typeof node.props.accessibilityState === 'object' && node.props.accessibilityState !== null && 'expanded' in node.props.accessibilityState))[0]!
      const style = () => StyleSheet.flatten((control.props.style as (state: { pressed: boolean }) => ViewStyle)({ pressed: false }))
      for (const handler of ['onHoverIn', 'onPressIn'] as const) {
        await act(() => { (control.props[handler] as () => void)() })
        expectEdges(tree, width, ['preview', 'done', 'failed'].includes(state))
        expect(StyleSheet.flatten((control.props.style as (state: { pressed: boolean }) => ViewStyle)({ pressed: handler === 'onPressIn' })).backgroundColor).not.toBe('transparent')
        await act(() => { (control.props[handler === 'onHoverIn' ? 'onHoverOut' : 'onPressOut'] as () => void)() })
      }
      __setTouchMode(false)
      await act(() => { __focusHost(control.props.__nativeTag as number) })
      expect(__getFocusedNativeTag()).toBe(control.props.__nativeTag)
      expect(style().backgroundColor).not.toBe('transparent')
      expectEdges(tree, width, ['preview', 'done', 'failed'].includes(state))
    } finally { await act(() => tree.update(<></>)) }
  })
})

vi.mock('@/hooks/use-goals', () => ({ useGoals: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-recap', () => ({ useProgressRecap: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
vi.mock('@/hooks/use-gamification', () => ({ useStreakFreeze: () => ({ streakInfo: null, streakQuery: { isPending: false, isError: false, isRefetchError: false } }) }))
vi.mock('@/hooks/use-calendars', () => ({ useCalendars: () => ({ data: [] }) }))
vi.mock('@/hooks/use-calendar-events', () => ({ useCalendarEvents: () => ({ isPending: false, isError: false, isRefetchError: false }) }))
