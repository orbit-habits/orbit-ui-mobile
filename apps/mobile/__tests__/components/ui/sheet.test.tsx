import { sheetHeaderView } from '../../support/sheet-header'
import { PersonalText } from '@/components/ui/personal-text'
import { expectPressFill } from '../../support/press-feedback'
import { deliverTitleLines } from '../../support/sheet-title-layout'
import { createTokensV2 } from '@/lib/theme'
import React, { createRef } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text } from 'react-native'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TrueSheet } from '@lodev09/react-native-true-sheet'
import {
  __setWindowDimensions,
  __resetTestHostConfig,
  __setScrollToImpl,
} from '../../../test-mocks/react-native'
import { Sheet, useSheetHost, type SheetHandle } from '@/components/ui/sheet'
import { NotificationDetailModal } from '@/components/navigation/notification-detail-modal'
import { useUIStore } from '@/stores/ui-store'
import { useAppToastStore } from '@/stores/app-toast-store'
import { Toast } from '@/components/ui/app-toast'
import { ErrorState } from '@/components/ui/error-state'
import { habitFormSchema } from '@orbit/shared/validation'
import { CreateHabitModal } from '@/components/habits/create-habit-modal'
import { PillButton } from '@/components/ui/pill-button'
import { HabitRow } from '@/components/habits/habit-row'
import { createMockHabit, createMockNotification, createMockProfile } from '@orbit/shared/__tests__/factories'
import { apiKeySchema } from '@orbit/shared/types/api-key'
import { ProfileApiKeys } from '@/components/profile/profile-api-keys'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { measureProfileRow } from '../../support/profile-row-geometry'
import { ConfirmSheet } from '@/components/ui/confirm-sheet'
import { DescriptionViewer } from '@/components/habits/description-viewer'
import { OverlayHost } from '@/components/ui/overlay-host'
import { focusHost, withFocusProvenance } from '@/__tests__/support/focus-provenance'
import type { HabitFormHelpers, HabitFormOptions } from '@/hooks/use-habit-form'

vi.unmock('@/components/ui/sheet')
vi.mock('expo-clipboard', () => ({ setStringAsync: vi.fn().mockResolvedValue(true) }))
vi.mock('@/components/ui/markdown', () => ({ Markdown: ({ children }: { children: React.ReactNode }) => <Text>{children}</Text> }))

const safeArea = vi.hoisted(() => ({ bottom: 24, left: 0, right: 0 }))
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, ...safeArea }),
}))

const habitMocks = vi.hoisted(() => ({ validateAll: vi.fn(), createHabit: vi.fn() }))

vi.mock('expo-router', () => ({ useIsFocused: () => true, useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-habits', () => ({
  useCreateHabit: () => ({ mutateAsync: habitMocks.createHabit, isPending: false }),
  useCreateSubHabit: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/use-create-habit', () => {

return { useCreateHabit: () => ({ mutateAsync: habitMocks.createHabit, isPending: false }) }
})

vi.mock('@/hooks/use-create-sub-habit', () => {

return { useCreateSubHabit: () => ({ mutateAsync: vi.fn(), isPending: false }) }
})
vi.mock('@/hooks/use-habit-form', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/use-habit-form')>()
  return { ...actual, useHabitForm: (options: HabitFormOptions) => ({ ...actual.useHabitForm(options), validateAll: habitMocks.validateAll }) }
})
vi.mock('@/hooks/use-tag-selection', () => ({ useTagSelection: () => ({ selectedTagIds: [], resetTags: vi.fn() }) }))
vi.mock('@/hooks/use-habit-suggestion', () => ({ useHabitSuggestion: () => ({ mutateAsync: vi.fn(), isPending: false }) }))
vi.mock('@/hooks/use-config', () => ({ useConfig: () => ({ config: { features: { 'sub_habits': { enabled: true, planRequirement: 'Pro' } } } }) }))
vi.mock('@/hooks/use-profile', () => ({ useHasProAccess: () => true, useProfile: () => ({ profile: null }) }))
vi.mock('@/hooks/use-offline', () => ({ useOffline: () => ({ isOnline: true }) }))
vi.mock('@/hooks/use-dismiss-guard', () => ({ useDismissGuard: () => ({ canDismiss: true, requestDismiss: vi.fn(), showDiscardDialog: false }) }))
vi.mock('@/components/ui/discard-changes-sheet', () => ({ DiscardChangesSheet: () => null }))
vi.mock('@/components/habits/guided/guided-habit-flow', () => ({ GuidedHabitFlow: () => null }))
vi.mock('@/components/habits/habit-form-fields', () => ({ HabitFormFields: ({ formHelpers }: { formHelpers: HabitFormHelpers }) => <>
  <Pressable accessibilityRole="radio" accessibilityLabel="habits.form.typeTask" accessibilityState={{ checked: formHelpers.form.watch('itemType') === 'task' }} onPress={() => formHelpers.chooseItemType('task')}><Text>habits.form.typeTask</Text></Pressable>
  <Text>Habit fields</Text>
</> }))
vi.mock('@/components/habits/create-habit-modal/sub-habit-editor', () => ({ SubHabitEditor: () => null }))

const { present, dismiss, didDismiss } = vi.hoisted(() => {
  const handlers: { current: (() => void) | null } = { current: null }
  const dismissal: { current: (() => void) | null } = { current: null }
  const waitForDismissal = () => new Promise<void>(resolve => { dismissal.current = resolve })
  return {
    present: vi.fn(() => Promise.resolve()),
    dismiss: vi.fn(waitForDismissal),
    didDismiss: {
      wait: waitForDismissal,
      register(handler: (() => void) | undefined) {
        handlers.current = handler ?? null
      },
      complete() {
        handlers.current?.()
        dismissal.current?.()
        dismissal.current = null
      },
      reset() {
        handlers.current = null
        dismissal.current = null
      },
    },
  }
})

vi.mock('@lodev09/react-native-true-sheet', () => ({
  TrueSheet: class TrueSheet extends React.Component<{
    children?: React.ReactNode
    footer?: React.ReactNode
    onDidDismiss?: () => void
  }> {
    present = present
    dismiss = dismiss
    componentDidMount() {
      didDismiss.register(this.props.onDidDismiss)
    }
    render() {
      return <>{this.props.children}{this.props.footer}</>
    }
  },
}))

const TestRenderer = require('react-test-renderer')

const settle = (step: () => void) => TestRenderer.act(async () => { step(); await Promise.resolve() })
const reportMount = (tree: any) => settle(() => tree.root.findByType(TrueSheet).props.onMount())
const reportFooterHeight = (tree: any, height: number) => settle(() =>
  tree.root.findByType(TrueSheet).props.footer.props.onLayout({ nativeEvent: { layout: { height } } }))
const reportFooterSpaceHeight = (tree: any, height: number) => settle(() =>
  tree.root.findByProps({ testID: 'sheet-footer-space' }).props.onLayout({ nativeEvent: { layout: { height } } }))
async function openSheetWithActions(tree: any) {
  await reportMount(tree)
  await reportFooterHeight(tree, 76)
  await reportFooterSpaceHeight(tree, 76)
}

const namedKey = apiKeySchema.parse({
  id: 'long-key', name: 'Personal integration '.repeat(10).slice(0, 200), keyPrefix: 'orbit_sk_prefix',
  scopes: [], isReadOnly: false, expiresAtUtc: null, createdAtUtc: '2026-10-01T00:00:00Z',
  lastUsedAtUtc: null, isRevoked: false,
})
const keyActions = vi.hoisted(() => ({ revoke: vi.fn() }))
vi.mock('@/app/advanced-api-keys', () => ({
  useApiKeyManagement: () => {
    const [revokingKeyId, setRevokingKeyId] = React.useState<string | null>(null)
    return {
      apiKeysQuery: { isLoading: false, error: null, refetch: vi.fn() }, apiKeys: [namedKey],
      canCreateKey: true, createGrantAvailable: true, createKeyError: null,
      clearCreateKeyError: vi.fn(), clearRevokeKeyError: vi.fn(), revokingKeyId, setRevokingKeyId,
      revokeKeyMutation: { mutate: keyActions.revoke, isPending: false }, handleCreateKey: vi.fn(),
    }
  },
}))

function typedTitleControl(tree: ReturnType<typeof TestRenderer.create>) {
  return sheetHeaderView(tree.root.findByType(TrueSheet).props.header).props.children[0].props.children
}

describe('Sheet (mobile)', () => {
  it('renders a fitting notification title as a heading without a press target or expand hint', async () => {
    const title = '1 novo evento do calendário'
    let tree!: ReturnType<typeof TestRenderer.create>
    let header!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<QueryClientProvider client={new QueryClient()}><NotificationDetailModal open
        notification={createMockNotification({ title })}
        onClose={vi.fn()} onMarkAsRead={vi.fn()} onDelete={vi.fn()} /></QueryClientProvider>)
    })
    try {
      await TestRenderer.act(() => { header = TestRenderer.create(tree.root.findByType(TrueSheet).props.header) })
      await TestRenderer.act(() => deliverTitleLines(header, [title]))
      await TestRenderer.act(() => header.update(tree.root.findByType(TrueSheet).props.header))
      const targets = header.root.findAllByType('Pressable').filter((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === title)
      expect(targets).toHaveLength(0)
      const heading = header.root.findByType(PersonalText)
      expect(heading.props.accessibilityRole).toBe('header')
      expect(heading.props.accessibilityHint).toBeUndefined()
      expect(tree.root.findAllByType(PersonalText)).toHaveLength(0)
    } finally { await TestRenderer.act(() => { header?.unmount(); tree.unmount() }) }
  })

  it.each([false, true])('measures native title lines, discloses overflow and removes it after reflow or a title change (single token: %s)', async (singleToken) => {
    const lines = singleToken ? ['VeryLong', 'Notification', 'Title'] : ['Read a chapter ', 'before bed ', 'and take notes']
    const title = lines.join('')
    let tree!: ReturnType<typeof TestRenderer.create>
    let header!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = TestRenderer.create(<Sheet title={title} titleMode="typed" onClose={vi.fn()} />) })
    const refreshHeader = () => header.update(tree.root.findByType(TrueSheet).props.header)
    try {
      await TestRenderer.act(() => { header = TestRenderer.create(tree.root.findByType(TrueSheet).props.header) })
      await TestRenderer.act(() => deliverTitleLines(header, singleToken ? [title] : [lines[0]!, lines.slice(1).join('')]))
      await TestRenderer.act(refreshHeader)
      expect(header.root.findAllByType('Pressable').filter((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === title)).toHaveLength(0)
      await TestRenderer.act(() => deliverTitleLines(header, lines))
      await TestRenderer.act(refreshHeader)
      const control = typedTitleControl(tree)
      expect(control.props.accessibilityRole).toBe('button')
      expect(control.props.accessibilityLabel).toBe(title)
      expect(control.props.accessibilityState).toEqual({ expanded: false })
      for (const pressed of [false, true]) {
        expect(StyleSheet.flatten(control.props.style({ pressed }))).toMatchObject({ maxWidth: '100%', paddingHorizontal: 8, paddingVertical: 8, borderRadius: 12 })
        expect(StyleSheet.flatten(control.props.style({ pressed }))).not.toHaveProperty('flex')
      }
      await TestRenderer.act(() => control.props.onFocus())
      expect(StyleSheet.flatten(typedTitleControl(tree).props.style({ pressed: false })).backgroundColor).toBe(
        StyleSheet.flatten(control.props.style({ pressed: true })).backgroundColor,
      )
      await TestRenderer.act(() => typedTitleControl(tree).props.onBlur())
      await TestRenderer.act(() => control.props.onPress())
      await TestRenderer.act(refreshHeader)
      expect(typedTitleControl(tree).props.accessibilityState).toEqual({ expanded: true })
      expect(tree.root.findByType(PersonalText).props.expanded).toBe(true)
      await TestRenderer.act(() => typedTitleControl(tree).props.onPress())
      await TestRenderer.act(refreshHeader)
      expect(typedTitleControl(tree).props.accessibilityState).toEqual({ expanded: false })
      await TestRenderer.act(() => typedTitleControl(tree).props.onPress())
      await TestRenderer.act(refreshHeader)
      await TestRenderer.act(() => deliverTitleLines(header, [title]))
      await TestRenderer.act(refreshHeader)
      expect(typedTitleControl(tree).props.accessibilityRole).toBeUndefined()
      expect(tree.root.findAllByType(PersonalText)).toHaveLength(0)
      await TestRenderer.act(() => deliverTitleLines(header, lines))
      await TestRenderer.act(refreshHeader)
      await TestRenderer.act(() => typedTitleControl(tree).props.onPress())
      await TestRenderer.act(() => tree.update(<Sheet title="Leitura" titleMode="typed" onClose={vi.fn()} />))
      await TestRenderer.act(refreshHeader)
      expect(header.root.findByType(PersonalText).props.accessibilityRole).toBe('header')
      expect(tree.root.findAllByType(PersonalText)).toHaveLength(0)
    } finally { await TestRenderer.act(() => { header?.unmount(); tree.unmount() }) }
  })

  it('renders a typed sheet title without a text decoration', async () => {
    let tree!: ReturnType<typeof TestRenderer.create>
    let header!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<Sheet title="Ler um capítulo inteiro" titleMode="typed" onClose={vi.fn()} />)
    })
    try {
      await TestRenderer.act(() => {
        header = TestRenderer.create(tree.root.findByType(TrueSheet).props.header)
      })
      const titleTexts = header.root.findByType(PersonalText).findAllByType(Text)
      expect(titleTexts.length).toBeGreaterThan(0)
      for (const titleText of titleTexts) {
        expect(StyleSheet.flatten(titleText.props.style)).not.toHaveProperty('textDecorationLine')
      }
    } finally {
      await TestRenderer.act(() => { header?.unmount(); tree.unmount() })
    }
  })

  it('routes hardware Back while a controlled sheet is closing without completing its exit', async () => {
    const onClose = vi.fn()
    const onBackPress = vi.fn()
    const sheetRef = React.createRef<SheetHandle>()
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<Sheet ref={sheetRef} title="Discard changes" onClose={onClose} onBackPress={onBackPress} />)
    })
    await TestRenderer.act(async () => { sheetRef.current!.requestClose(); await Promise.resolve() })
    expect(dismiss).toHaveBeenCalledOnce()
    const nativeSheet = tree.root.findByType(TrueSheet)
    expect(nativeSheet.props.dismissible).toBe(false)
    TestRenderer.act(() => { nativeSheet.props.onDismissAttempt({ nativeEvent: null }); expect(nativeSheet.props.onDismissAttempt).toBeTypeOf('function') })
    expect(onBackPress).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
    TestRenderer.act(() => didDismiss.complete())
    expect(onClose).toHaveBeenCalledOnce()
    TestRenderer.act(() => tree.unmount())
  })

  it.each([1, 2])('pads the typed title press fill at font scale %i', async (fontScale) => {
    __setWindowDimensions({ width: 320, height: 900, scale: 1, fontScale })
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<Sheet title="Leitura" titleMode="typed" onClose={vi.fn()} />)
    })
    await TestRenderer.act(() => typedTitleControl(tree).props.children.props.onClampedChange(true))
    const heading = typedTitleControl(tree)
    for (const pressed of [false, true]) {
      const style = StyleSheet.flatten(heading.props.style({ pressed }))
      expect(style.paddingVertical).toBeGreaterThanOrEqual(8)
      expect(style.paddingHorizontal).toBeGreaterThanOrEqual(8)
      expect(style.minHeight).toBe(48)
    }
    expect(heading.props.children.type.name).toBe('PersonalText')
    await TestRenderer.act(() => tree.unmount())
  })

  it.each(['typed', 'label'] as const)('wraps label titles and opens limited %s text with one press', async (titleMode) => {
    __setWindowDimensions({ width: 320, height: 900, scale: 1, fontScale: 2 })
    const title = 'Ler um capítulo inteiro do livro de história antes de dormir e anotar as ideias para conversar com meus amigos amanhã cedo.'
    function Draft() {
      const [value, setValue] = React.useState('Keep this')
      return <Text onPress={() => setValue('Edited draft')}>{value}</Text>
    }
    const onClose = vi.fn()
    const scrollTo = vi.fn()
    __setScrollToImpl(scrollTo)
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<Sheet title={title} titleMode={titleMode} onClose={onClose}><Draft /></Sheet>)
    })
    await TestRenderer.act(() => tree.root.findByType(Draft).findByType(Text).props.onPress())
    if (titleMode === 'typed') await TestRenderer.act(() => typedTitleControl(tree).props.children.props.onClampedChange(true))
    const header = sheetHeaderView(tree.root.findByType(TrueSheet).props.header)
    const heading = titleMode === 'typed' ? typedTitleControl(tree) : header.props.children[0]
    const titleText = heading.type === Text ? heading : heading.props.children
    expect(titleText.props.numberOfLines).toBeUndefined()
    if (titleMode === 'label') {
      expect(heading.props.accessibilityRole).toBe('header')
      expect(StyleSheet.flatten(heading.props.style)).toMatchObject({ minHeight: 48, textAlignVertical: 'center' })
      expect(StyleSheet.flatten(header.props.style).alignItems).toBe('flex-start')
    }
    if (titleMode === 'typed') {
      expect(titleText.type.name).toBe('PersonalText')
      expect(StyleSheet.flatten(heading.props.style({ pressed: false })).minHeight).toBe(48)
      expect(heading.props.accessibilityRole).toBe('button')
      const scroller = tree.root.findAllByProps({ testID: 'sheet-body-scroll' }).find((node: { type: unknown }) => String(node.type) === 'ScrollView')
      await TestRenderer.act(() => scroller.props.onScroll({ nativeEvent: { contentOffset: { y: 120 } } }))
      await TestRenderer.act(() => heading.props.onPress())
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 0, animated: false })
      const sheets = tree.root.findAllByType(TrueSheet)
      expect(sheets).toHaveLength(1)
      const fullTitle = sheets[0].findAllByType(Text).find((node: { props: { children?: string; importantForAccessibility?: string } }) => node.props.children === title && node.props.importantForAccessibility !== 'no-hide-descendants')
      expect(fullTitle.props.numberOfLines).toBe(1)
      expect(sheets[0].findAllByType(PersonalText).some((node: { props: { expanded?: boolean } }) => node.props.expanded)).toBe(true)
      expect(fullTitle.props.selectable).toBe(true)
      expect(typedTitleControl(tree).props.accessibilityState.expanded).toBe(true)
      await TestRenderer.act(() => typedTitleControl(tree).props.onPress())
      expect(tree.root.findAllByType(Text).filter((node: { props: { children?: string } }) => node.props.children === title)).toHaveLength(0)
      expect(scrollTo).toHaveBeenLastCalledWith({ y: 120, animated: false })
      expect(tree.root.findByType(Draft).findByType(Text).props.children).toBe('Edited draft')
      expect(onClose).not.toHaveBeenCalled()
    }
    await TestRenderer.act(() => tree.unmount())
  })

  it('discloses a long personal API key name in the real revoke confirmation', async () => {
    keyActions.revoke.mockClear()
    const queryClient = new QueryClient()
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => { tree = TestRenderer.create(<QueryClientProvider client={queryClient}><ProfileApiKeys profile={createMockProfile({ hasProAccess: true })} unlocked /></QueryClientProvider>) })
    try {
      const revoke = tree.root.findAllByType('Pressable').find(
        (node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel?.startsWith('profile.apiKeys.revokeNamed'),
      )
      await TestRenderer.act(() => revoke.props.onPress())
      await openSheetWithActions(tree)
      const title = tree.root.findByType(ConfirmSheet).props.title
      expect(title).toContain(namedKey.name)
      const heading = typedTitleControl(tree)
      await TestRenderer.act(() => heading.props.children.props.onClampedChange(true))
      const control = typedTitleControl(tree)
      expect(control.props.accessibilityRole).toBe('button')
      expect(control.props.children.type.name).toBe('PersonalText')
      await TestRenderer.act(() => control.props.onPress())
      expect(tree.root.findAllByType('Text').some(
        (node: { props: { children?: string; selectable?: boolean } }) => node.props.selectable && node.props.children === title,
      )).toBe(true)
      const confirm = tree.root.findAllByType(PillButton).find(
        (node: { props: { children?: string } }) => node.props.children === 'orbitMcp.revoke',
      )
      await TestRenderer.act(() => confirm.props.onClick())
      expect(keyActions.revoke).not.toHaveBeenCalled()
      await TestRenderer.act(() => didDismiss.complete())
      expect(keyActions.revoke).toHaveBeenCalledExactlyOnceWith(namedKey.id)
    } finally { await TestRenderer.act(() => tree.unmount()); queryClient.clear() }
  })

  it('keeps every long habit menu action reachable at 320 by 915 and 200% text', async () => {
    __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale: 2 })
    const title = 'Read a chapter before bed '.repeat(8).slice(0, 200)
    expect(title).toHaveLength(200)
    const actions = { onAddSubHabit: vi.fn(), onMoveParent: vi.fn(), onSkip: vi.fn(),
      onReschedule: vi.fn(), onEdit: vi.fn(), onDuplicate: vi.fn(),
      onEnterSelectMode: vi.fn(), onDrillInto: vi.fn(), onDelete: vi.fn() }
    const labels = ['habits.actions.addSubHabit', 'habits.actions.moveUnder', 'habits.actions.skip',
      'habits.actions.rescheduleAstra', 'common.edit', 'habits.actions.duplicate',
      'common.select', 'habits.actions.openSubHabits', 'habits.actions.delete']
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(() => {
      tree = TestRenderer.create(<HabitRow habit={createMockHabit({ title, isOverdue: true, hasSubHabits: true })}
        hasChildren actions={actions} />)
    })
    try {
      for (const [index, label] of labels.entries()) {
        await TestRenderer.act(() => tree.root.findAllByType('Pressable').find(
          (node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === 'habits.actions.more',
        ).props.onPress())
        const nativeSheet = tree.root.findByType(TrueSheet)
        const header = sheetHeaderView(nativeSheet.props.header)
        let headerTree!: ReturnType<typeof TestRenderer.create>
        await TestRenderer.act(() => { headerTree = TestRenderer.create(header) })
        const measured = measureProfileRow(headerTree.toJSON(), 320, 2)
        const headerStyle = StyleSheet.flatten(header.props.style)
        await TestRenderer.act(() => {
          header.props.onLayout({ nativeEvent: { layout: {
            height: measured.height + headerStyle.paddingTop + headerStyle.paddingBottom,
          } } })
          headerTree.unmount()
        })
        const body = tree.root.findAllByType('ScrollView').find(
          (node: { props: { testID?: string } }) => node.props.testID === 'sheet-body-scroll',
        )
        expect(StyleSheet.flatten(body.props.style).maxHeight).toBeGreaterThan(0)
        const heading = typedTitleControl(tree)
        expect(heading.props.children.type.name).toBe('PersonalText')
        expect(heading.props.children.type.name).toBe('PersonalText')
        const items = body.findAllByType('Pressable').filter(
          (node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'menuitem',
        )
        expect(items.map((item: { props: { accessibilityLabel?: string }; findAllByType: (type: string) => { props: { children?: string } }[] }) =>
          item.props.accessibilityLabel ?? item.findAllByType('Text')[0]!.props.children)).toEqual(labels)
        expect(items[3].findAllByType('Text').map((node: { props: { children?: string } }) => node.props.children)).toEqual(['habits.actions.rescheduleAstra'])
        expect(items.every((item: { props: { disabled?: boolean } }) => !item.props.disabled)).toBe(true)
        await TestRenderer.act(() => items[index].props.onPress())
        expect(Object.values(actions)[index]).not.toHaveBeenCalled()
        await TestRenderer.act(() => didDismiss.complete())
        expect(Object.values(actions)[index], label).toHaveBeenCalledOnce()
      }
    } finally {
      await TestRenderer.act(() => tree.unmount())
    }
  })

  it.each([412, 840])('aligns the native sheet to the phone column at %ipx', async (width) => {
    __setWindowDimensions({ width, height: 900, scale: 1, fontScale: 1 })
    let tree!: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Sheet open title="Title" onClose={vi.fn()}><Text>Content</Text></Sheet>)
      await Promise.resolve()
    })
    expect(tree.root.findByType(TrueSheet).props).toMatchObject({ maxContentWidth: 740, placement: 'center' })
    await TestRenderer.act(() => tree.unmount())
  })

  it('gives a short description one body inset without a second caller inset', async () => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<DescriptionViewer open title="Description" description="One short line." onClose={vi.fn()} />)
      await Promise.resolve()
    })
    const scroller = tree!.root.findByProps({ testID: 'sheet-body-scroll' })
    const content = scroller.props.children[1]
    const callerStyle = StyleSheet.flatten(content.props.style) ?? {}
    expect(callerStyle.paddingBottom ?? callerStyle.paddingVertical ?? callerStyle.padding ?? 0).toBe(0)
    expect(callerStyle.paddingHorizontal ?? callerStyle.padding ?? 0).toBe(0)
    expect(StyleSheet.flatten(scroller.props.contentContainerStyle)).toMatchObject({ paddingHorizontal: 24, paddingBottom: 24 })
    TestRenderer.act(() => tree!.unmount())
  })
  it('labels an untitled header for accessibility', async () => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Sheet open accessibleTitle="Reschedule with AI" />)
      await Promise.resolve()
    })
    const header = sheetHeaderView(tree!.root.findByType(TrueSheet).props.header)
    expect(header.props.accessibilityLabel).toBe('Reschedule with AI')
    expect(header.props.children[0].props.accessible).toBe(true)
    expect(header.props.children[0].props.accessibilityLabel).toBe('Reschedule with AI')
  })
  beforeEach(() => {
    safeArea.bottom = 24
    useUIStore.setState({ openOverlayIds: [] })
    useAppToastStore.setState({ currentToast: null, queue: [] })
    present.mockReset()
    present.mockResolvedValue(undefined)
    dismiss.mockReset()
    dismiss.mockImplementation(didDismiss.wait)
    didDismiss.reset()
    __resetTestHostConfig()
  })

  it('registers its overlay slot until native dismissal completes', async () => {
    let tree: ReturnType<typeof TestRenderer.create>
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Sheet open><Text>Body</Text></Sheet>)
      await Promise.resolve()
    })
    expect(useUIStore.getState().openOverlayIds).toHaveLength(1)
    TestRenderer.act(() => didDismiss.complete())
    expect(useUIStore.getState().openOverlayIds).toHaveLength(0)
    TestRenderer.act(() => tree!.unmount())
  })

  it('keeps create-habit validation feedback in its real native sheet', async () => {
    const invalidTitle = habitFormSchema.safeParse({ title: '' })
    if (invalidTitle.success) throw new Error('Expected an invalid habit title')
    const issue = invalidTitle.error.issues[0]
    if (!issue) throw new Error('Expected a title validation issue')
    habitMocks.validateAll.mockReturnValue(issue.message)
    const onClose = vi.fn()
    let tree: ReturnType<typeof TestRenderer.create>

    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<CreateHabitModal open initialTitle="Test Habit" onClose={onClose} />)
      await Promise.resolve()
    })

    await TestRenderer.act(() => tree!.root.findAllByType('Pressable').find((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === 'habits.form.typeTask')!.props.onPress())
    const createButton = tree!.root.findAllByType(PillButton).at(-1)
    if (!createButton) throw new Error('Expected the create action')
    await TestRenderer.act(async () => {
      createButton.props.onClick()
      await Promise.resolve()
    })

    expect(habitMocks.validateAll).toHaveBeenCalledOnce()
    expect(useAppToastStore.getState().currentToast?.toast.message).toBe(issue.message)
    expect(tree!.root.findByType(TrueSheet).props.footer).toBeDefined()
    expect(tree!.root.findAllByType(Toast)).toHaveLength(0)
    expect(tree!.root.findAllByType(ErrorState)).toHaveLength(1)
    expect(habitMocks.createHabit).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    TestRenderer.act(() => tree!.unmount())
  })

  afterEach(() => {
    __resetTestHostConfig()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('presents on mount and gives the body exactly one scroll container', async () => {
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Sheet open><Text>Body</Text></Sheet>)
      await Promise.resolve()
    })

    expect(present).toHaveBeenCalledTimes(1)
    expect(tree.root.findAllByType('ScrollView')).toHaveLength(1)
    const bodyScroller = tree.root
      .findAllByProps({ testID: 'sheet-body-scroll' })
      .find((node: { props: { nestedScrollEnabled?: boolean } }) => node.props.nestedScrollEnabled)
    expect(bodyScroller).toBeDefined()
    const nativeSheet = tree.root.findByType(TrueSheet)
    expect(nativeSheet.props).not.toHaveProperty('scrollable')
    expect(nativeSheet.props.scrollableRef).toBeUndefined()
    expect(nativeSheet.props.footerOptions).toEqual({ position: 'absolute' })
    expect(nativeSheet.props.maxContentHeight).toBeCloseTo(892 * 0.85 - 24)
    expect(nativeSheet.props.maxContentWidth).toBe(740)
    expect(nativeSheet.props.insetAdjustment).toBe('automatic')
  })

  it('opens a sheet with actions once, after it is mounted and the height of its actions is laid out in the content', async () => {
    let tree: any
    const sheet = (label: string) => <Sheet open actions={<PillButton onClick={vi.fn()}>{label}</PillButton>}><Text>Body</Text></Sheet>
    await settle(() => { tree = TestRenderer.create(sheet('Delete')) })
    expect(tree.root.findByType(TrueSheet).props.lazy).toBe(false)
    await reportMount(tree)
    expect(present).not.toHaveBeenCalled()
    await reportFooterHeight(tree, 84)
    expect(tree.root.findByProps({ testID: 'sheet-footer-space' }).props.style.height).toBe(84)
    expect(present).not.toHaveBeenCalled()
    await reportFooterSpaceHeight(tree, 84)
    expect(present).toHaveBeenCalledTimes(1)
    await reportFooterHeight(tree, 112)
    await reportFooterSpaceHeight(tree, 112)
    await settle(() => tree.update(sheet('Remove')))
    expect(present).toHaveBeenCalledTimes(1)
  })

  it('keeps a sheet with actions closed while a slow phone lays out its footer, and opens it once the footer and its space agree', async () => {
    vi.useFakeTimers()
    let tree: any
    try {
      await settle(() => { tree = TestRenderer.create(<Sheet open actions={<PillButton onClick={vi.fn()}>Import calendar</PillButton>}><Text>Body</Text></Sheet>) })
      await reportMount(tree)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      expect(present).not.toHaveBeenCalled()
      await reportFooterHeight(tree, 76)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      expect(present).not.toHaveBeenCalled()
      await reportFooterSpaceHeight(tree, 76)
      expect(present).toHaveBeenCalledTimes(1)
    } finally {
      await TestRenderer.act(() => { tree.unmount() })
      vi.useRealTimers()
    }
  })

  it('opens a sheet with actions whose footer never reports a layout', async () => {
    vi.useFakeTimers()
    let tree: any
    try {
      await settle(() => { tree = TestRenderer.create(<Sheet open actions={<PillButton onClick={vi.fn()}>Delete</PillButton>}><Text>Body</Text></Sheet>) })
      await reportMount(tree)
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(4000) })
      expect(present).not.toHaveBeenCalled()
      await TestRenderer.act(async () => { await vi.advanceTimersByTimeAsync(1500) })
      expect(present).toHaveBeenCalledTimes(1)
    } finally {
      await TestRenderer.act(() => { tree.unmount() })
      vi.useRealTimers()
    }
  })

  it('closes a sheet with actions that has not opened yet, and never opens it', async () => {
    const onClose = vi.fn()
    const sheet = createRef<SheetHandle>()
    let tree: any
    await settle(() => { tree = TestRenderer.create(<Sheet ref={sheet} open onClose={onClose} actions={<PillButton onClick={vi.fn()}>Delete</PillButton>}><Text>Body</Text></Sheet>) })
    await settle(() => sheet.current!.requestClose())
    expect(onClose).toHaveBeenCalledTimes(1)
    await openSheetWithActions(tree)
    expect(present).not.toHaveBeenCalled()
  })

  it('lets a virtualized child own the body scroll container', async () => {
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(<Sheet open virtualizedBody><Text>Virtual list</Text></Sheet>)
      await Promise.resolve()
    })

    expect(tree.root.findAllByType('ScrollView')).toHaveLength(0)
    expect(tree.root.findByProps({ testID: 'sheet-virtualized-body' })).toBeDefined()
    expect(tree.root.findByType(TrueSheet).props.scrollableRef).toBeUndefined()
  })

  it('routes a dirty Back attempt to its guard and consumes the navigation event', async () => {
    const onAttemptDismiss = vi.fn()
    let tree: ReturnType<typeof TestRenderer.create>

    await TestRenderer.act(async () => {
      tree = TestRenderer.create(
        <Sheet open onAttemptDismiss={onAttemptDismiss}>
          <Text>Dirty form</Text>
        </Sheet>,
      )
      await Promise.resolve()
    })

    const nativeSheet = tree!.root.findByType(TrueSheet)
    expect(nativeSheet.props.dismissible).toBe(false)
    expect(nativeSheet.props.onDismissAttempt).toBeTypeOf('function')
    TestRenderer.act(() => nativeSheet.props.onDismissAttempt({ nativeEvent: null }))
    expect(onAttemptDismiss).toHaveBeenCalledTimes(1)
    expect(nativeSheet.props.header).toBeDefined()
    const close = sheetHeaderView(nativeSheet.props.header).props.children.flat().find((child: { props?: { accessibilityLabel?: string } } | null) => child?.props?.accessibilityLabel === 'common.close')
    expect(close).toBeDefined()
    TestRenderer.act(() => close.props.onPress())
    expect(onAttemptDismiss).toHaveBeenCalledTimes(2)
    expect(dismiss).not.toHaveBeenCalled()
  })

  it.each(['pending operation', 'one-time key reveal'])(
    'consumes Back during a blocked %s without closing or reaching navigation',
    async (body) => {
      let tree: ReturnType<typeof TestRenderer.create>

      await TestRenderer.act(async () => {
        tree = TestRenderer.create(
          <Sheet open>
            <Text>{body}</Text>
          </Sheet>,
        )
        await Promise.resolve()
      })

      const nativeSheet = tree!.root.findByType(TrueSheet)
      expect(nativeSheet.props.onDismissAttempt).toBeTypeOf('function')
      expect(dismiss).not.toHaveBeenCalled()
    },
  )

  it('completes the host close path when native presentation rejects', async () => {
    present.mockRejectedValueOnce(new Error('present failed'))
    const onClose = vi.fn()

    await TestRenderer.act(async () => {
      TestRenderer.create(
        <Sheet open onClose={onClose}>
          <Text>Body</Text>
        </Sheet>,
      )
      await Promise.resolve()
    })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('keeps a short sheet at its content height with no stretched body', async () => {
    let tree: any
    await TestRenderer.act(async () => {
      tree = TestRenderer.create(
        <Sheet open title="Update title" actions={<Text>Open the store</Text>}>
          <Text>Two short lines of update copy.</Text>
        </Sheet>,
      )
      await Promise.resolve()
    })

    const bodyScroller = tree.root.findAllByType('ScrollView')[0]
    const bodyStyle = (StyleSheet.flatten(bodyScroller.props.style) ?? {}) as { flex?: number; flexGrow?: number; height?: number }
    const contentStyle = StyleSheet.flatten(bodyScroller.props.contentContainerStyle) as { flex?: number; flexGrow?: number; height?: number }
    expect(bodyStyle.flex).toBeUndefined()
    expect(bodyStyle.flexGrow).toBeUndefined()
    expect(bodyStyle.height).toBeUndefined()
    expect(contentStyle.flex).toBeUndefined()
    expect(contentStyle.flexGrow).toBeUndefined()
    expect(contentStyle.height).toBeUndefined()
    expect(tree.root.findByProps({ testID: 'sheet-footer-space' }).props.style.height).toBe(0)
    expect(tree.root.findByType(TrueSheet).props.detents).toEqual(['auto'])
  })
})

describe('Sheet close path (mobile)', () => {
  beforeEach(() => {
    present.mockReset()
    present.mockResolvedValue(undefined)
    dismiss.mockReset()
    dismiss.mockImplementation(didDismiss.wait)
    didDismiss.reset()
  })

  it.each([false, true])('restores trigger focus after native dismissal unless replaced=%s', async (replaced) => {
    vi.useFakeTimers()
    const restoreFocus = vi.spyOn(AccessibilityInfo, 'setAccessibilityFocus')
    let tree: any
    function Host() {
      const [open, setOpen] = React.useState(false)
      const { sheetRef, closeSheet } = useSheetHost()
      return <OverlayHost>
        <Pressable accessibilityLabel="Open" onPress={() => setOpen(true)}><Text>Open</Text></Pressable>
        {open ? <Sheet ref={sheetRef} open onClose={() => setOpen(false)}>
          <Pressable accessibilityLabel="Close" onPress={() => closeSheet()}><Text>Close</Text></Pressable>
        </Sheet> : null}
      </OverlayHost>
    }
    await TestRenderer.act(() => { tree = TestRenderer.create(withFocusProvenance(<Host />)) })
    try {
      const trigger = tree.root.findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Open')[0]
      await TestRenderer.act(() => { focusHost(tree, trigger); trigger.props.onPress() })
      const close = tree.root.findAll((node: any) => node.type === 'Pressable' && node.props.accessibilityLabel === 'Close')[0]
      await TestRenderer.act(() => {
        if (replaced) useUIStore.getState().registerOpenOverlay('menu:replacement')
        close.props.onPress()
      })
      expect(restoreFocus).not.toHaveBeenCalled()
      await TestRenderer.act(() => { didDismiss.complete() })
      await TestRenderer.act(() => { vi.advanceTimersByTime(50) })
      if (replaced) expect(restoreFocus).not.toHaveBeenCalled()
      else expect(restoreFocus).toHaveBeenCalledWith(trigger.props.__nativeTag)
    } finally {
      await TestRenderer.act(() => { tree.unmount(); useUIStore.getState().unregisterOpenOverlay('menu:replacement') })
      restoreFocus.mockRestore()
      vi.useRealTimers()
    }
  })

  it.each([false, true])('reports close only once native dismissal completes with presentation pending=%s', async presentationPending => {
    const onClose = vi.fn()
    let handle: Pick<SheetHandle, 'requestClose'> | null = null
    let completePresentation: (() => void) | undefined
    if (presentationPending) present.mockReturnValueOnce(new Promise<void>(resolve => { completePresentation = resolve }))

    function Host() {
      const { sheetRef, closeSheet } = useSheetHost()
      handle = { requestClose: closeSheet }
      return (
        <Sheet ref={sheetRef} open onClose={onClose}>
          <Text>Body</Text>
        </Sheet>
      )
    }

    await TestRenderer.act(async () => {
      TestRenderer.create(<Host />)
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      handle!.requestClose()
      await Promise.resolve()
    })

    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()

    await TestRenderer.act(async () => {
      completePresentation?.()
      didDismiss.complete()
      await Promise.resolve()
    })

    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('runs a scheduled exit action after the dismissal, in place of onClose', async () => {
    const onClose = vi.fn()
    const navigate = vi.fn()
    let handle: Pick<SheetHandle, 'requestClose'> | null = null

    function Host() {
      const { sheetRef, closeSheet } = useSheetHost()
      handle = { requestClose: closeSheet }
      return (
        <Sheet ref={sheetRef} open onClose={onClose}>
          <Text>Body</Text>
        </Sheet>
      )
    }

    await TestRenderer.act(async () => {
      TestRenderer.create(<Host />)
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      handle!.requestClose(navigate)
      await Promise.resolve()
    })

    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()

    await TestRenderer.act(async () => {
      didDismiss.complete()
      await Promise.resolve()
    })

    expect(navigate).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('runs the rejection handler instead of the exit action when dismissal rejects', async () => {
    dismiss.mockRejectedValueOnce(new Error('VIEW_NOT_FOUND'))
    const navigate = vi.fn()
    const onRejected = vi.fn()
    let closeSheet: ((exitAction?: () => void, onRejected?: () => void) => void) | null = null

    function Host() {
      const host = useSheetHost()
      closeSheet = host.closeSheet
      return (
        <Sheet ref={host.sheetRef} open onClose={vi.fn()}>
          <Text>Body</Text>
        </Sheet>
      )
    }

    await TestRenderer.act(async () => {
      TestRenderer.create(<Host />)
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      closeSheet!(navigate, onRejected)
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onRejected).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('keeps the host mounted and clears a pending exit action when dismissal rejects', async () => {
    dismiss.mockRejectedValueOnce(new Error('dismiss failed'))
    const onClose = vi.fn()
    const navigate = vi.fn()
    let handle: Pick<SheetHandle, 'requestClose'> | null = null

    function Host() {
      const { sheetRef, closeSheet } = useSheetHost()
      handle = { requestClose: closeSheet }
      return (
        <Sheet ref={sheetRef} open onClose={onClose}>
          <Text>Body</Text>
        </Sheet>
      )
    }

    await TestRenderer.act(async () => {
      TestRenderer.create(<Host />)
      await Promise.resolve()
    })

    await TestRenderer.act(async () => {
      handle!.requestClose(navigate)
      await Promise.resolve()
    })

    expect(onClose).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()

    await TestRenderer.act(async () => {
      handle!.requestClose()
      await Promise.resolve()
      didDismiss.complete()
    })

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(navigate).not.toHaveBeenCalled()
  })

  it('dismisses natively when the close control is pressed, never straight to onClose', async () => {
    const onClose = vi.fn()
    let tree: any

    await TestRenderer.act(async () => {
      tree = TestRenderer.create(
        <Sheet open onClose={onClose}>
          <Text>Body</Text>
        </Sheet>,
      )
      await Promise.resolve()
    })

    const nativeSheet = tree.root.findByType(TrueSheet)
    const closeControl = sheetHeaderView(nativeSheet.props.header).props.children.at(-1)

    await TestRenderer.act(async () => {
      closeControl.props.onPress()
      await Promise.resolve()
    })

    expect(dismiss).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })
})

it('fills the real sheet header close target with the neutral interaction token', async () => {
  let tree: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => { tree = TestRenderer.create(<Sheet open title="Options" onClose={vi.fn()} />); await Promise.resolve() })
  let headerTree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { headerTree = TestRenderer.create(tree!.root.findByType(TrueSheet).props.header) })
  expectPressFill(headerTree, 'common.close', createTokensV2().bgHover, 999)
  const close = sheetHeaderView(tree!.root.findByType(TrueSheet).props.header).props.children.at(-1)
  for (const pressed of [false, true]) {
    const shape = StyleSheet.flatten(close.props.style({ pressed }))
    expect(shape.width).toBeGreaterThanOrEqual(48)
    expect(shape.minHeight).toBeGreaterThanOrEqual(48)
    expect(shape.transform).toBeUndefined()
  }
})

it('keeps the sheet dismiss target at least 48 dp', async () => {
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(async () => {
    tree = TestRenderer.create(<Sheet open title="Options" onClose={vi.fn()}><Text>Content</Text></Sheet>)
    await Promise.resolve()
  })
  let headerTree!: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { headerTree = TestRenderer.create(tree.root.findByType(TrueSheet).props.header) })
  const close = headerTree.root.findAll((node: { type: unknown; props: Record<string, unknown> }) => typeof node.type === 'string' && node.props.accessibilityLabel === 'common.close')[0]
  const bounds = StyleSheet.flatten(typeof close.props.style === 'function' ? close.props.style({ pressed: false }) : close.props.style)
  expect(bounds.width).toBeGreaterThanOrEqual(48)
  expect(bounds.minHeight ?? bounds.height).toBeGreaterThanOrEqual(48)
  TestRenderer.act(() => { headerTree.unmount(); tree.unmount() })
})

it.each([false, true])('adds side insets to every sheet slot with virtualizedBody=%s', async (virtualizedBody) => {
  safeArea.left = 28
  safeArea.right = 64
  __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(<Sheet title="Settings" actions={<Text>Save</Text>} onClose={vi.fn()} virtualizedBody={virtualizedBody}><Text>Content</Text></Sheet>) })
  try {
    const sheet = tree.root.findByType(TrueSheet)
    expect(sheet.props.insetAdjustment).toBe('automatic')
    const body = tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => node.props.testID === (virtualizedBody ? 'sheet-virtualized-body' : 'sheet-body-scroll'))[0]!
    const footer = StyleSheet.flatten(sheet.props.footer.props.style)
    expect(footer.paddingLeft ?? 0).toBe(0)
    expect(footer.paddingRight ?? 0).toBe(0)
    const styles = [sheetHeaderView(sheet.props.header).props.style, sheet.props.footer.props.children[1].props.style, virtualizedBody ? body.props.style : body.props.contentContainerStyle]
    for (const declared of styles) {
      const style = StyleSheet.flatten(declared)
      expect(style.paddingLeft).toBe((style.paddingHorizontal ?? 0) + 28)
      expect(style.paddingRight).toBe((style.paddingHorizontal ?? 0) + 64)
    }
  } finally {
    safeArea.left = 0
    safeArea.right = 0
    await TestRenderer.act(() => tree.unmount())
  }
})

it.each([false, true])('sizes date-grid gutters inside both safe insets with virtualizedBody=%s', async (virtualizedBody) => {
  safeArea.left = 28
  safeArea.right = 64
  __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 })
  let tree!: ReturnType<typeof TestRenderer.create>
  await TestRenderer.act(() => { tree = TestRenderer.create(<Sheet title="Date" minimumBodyWidth={308} virtualizedBody={virtualizedBody}><Text>Calendar</Text></Sheet>) })
  try {
    const body = tree.root.findAll((node: import('react-test-renderer').ReactTestInstance) => node.props.testID === (virtualizedBody ? 'sheet-virtualized-body' : 'sheet-body-scroll'))[0]!
    const style = StyleSheet.flatten(virtualizedBody ? body.props.style : body.props.contentContainerStyle)
    expect(style.paddingHorizontal).toBe(4)
    expect(style.paddingLeft).toBe(32)
    expect(style.paddingRight).toBe(68)
    expect(412 - style.paddingLeft - style.paddingRight).toBeGreaterThanOrEqual(308)
  } finally {
    safeArea.left = 0
    safeArea.right = 0
    await TestRenderer.act(() => tree.unmount())
  }
})
