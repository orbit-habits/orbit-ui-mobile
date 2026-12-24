import { makeRestartPlanPreview, makeTypedHabitsPreview, makeExistingHabitPreview, makeParentChoicePreview, makeCreateHabitsPreview, makeDeleteHabitsPreview, makeBulkCreateExecutionResponse, makeTicketTaskPreview, TICKET_TASK_DESCRIPTION } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { makeOfferedTaskPreview } from '@orbit/shared/test-support/astra-offer-fixtures'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pressable, StyleSheet, Text } from 'react-native'
import Yoga from 'yoga-layout'
import { Resvg } from '@resvg/resvg-js'
import { makeHeldHabitMessage, habitListCardFixture } from '@orbit/shared/test-support/chat-fixtures'
import { SCREEN_MARGIN } from '@orbit/shared/theme'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { HabitListCard } from '@/components/chat/habit-list-card'
import { Button } from '@/components/ui/pill-button'
import { i18n } from '@/lib/i18n'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { measureProfileRow } from '../../support/profile-row-geometry'
import { renderedText } from '../../support/react-test-renderer'
import { controlBoxes, controlProblems } from '../../support/control-geometry'

vi.unmock('react-i18next')

const TestRenderer = require('react-test-renderer')
vi.mock('expo-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-habits', () => ({ useHabits: () => ({ data: { habitsById: new Map() } }), useLogHabit: () => ({ mutate: vi.fn() }) }))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabits: () => ({ data: { habitsById: new Map() } }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn() }) }
})
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'Pacific/Honolulu' } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
vi.unmock('@/components/ui/sheet')
vi.mock('@lodev09/react-native-true-sheet', () => ({ TrueSheet: class extends React.Component<{ children?: React.ReactNode; header?: React.ReactNode; footer?: React.ReactNode }> {
  present = vi.fn().mockResolvedValue(undefined)
  dismiss = vi.fn().mockResolvedValue(undefined)
  render() { return <>{this.props.header}{this.props.children}{this.props.footer}</> }
} }))

const locales = ['en', 'pt-BR'] as const
const deletionSubjects = [
  { subject: 'habits', capabilityId: 'habits.bulk.delete', actionKey: 'deleteHabits',
    english: ['The habit and everything inside it leave your list.', '# habits and everything inside them leave your list.'],
    portuguese: ['O hábito e tudo o que há nele serão removidos da sua lista.', '# hábitos e tudo o que há neles serão removidos da sua lista.'] },
  { subject: 'goals', capabilityId: 'goals.delete', actionKey: 'deleteGoal',
    english: ['The goal leaves your list.', '# goals leave your list.'],
    portuguese: ['A meta será removida da sua lista.', '# metas serão removidas da sua lista.'] },
  { subject: 'tags', capabilityId: 'tags.delete', actionKey: 'deleteTag',
    english: ['The tag leaves your list.', '# tags leave your list.'],
    portuguese: ['A tag será removida da sua lista.', '# tags serão removidas da sua lista.'] },
  { subject: 'alerts', capabilityId: 'notifications.delete', actionKey: 'deleteNotifications',
    english: ['The alert leaves your list.', '# alerts leave your list.'],
    portuguese: ['O aviso será removido da sua lista.', '# avisos serão removidos da sua lista.'] },
  { subject: 'memories', capabilityId: 'user-facts.delete', actionKey: 'deleteUserFacts',
    english: ['The memory leaves your list.', '# memories leave your list.'],
    portuguese: ['A memória será removida da sua lista.', '# memórias serão removidas da sua lista.'] },
  { subject: 'templates', capabilityId: 'checklist-templates.write', actionKey: 'deleteChecklistTemplate',
    english: ['The template leaves your list.', '# templates leave your list.'],
    portuguese: ['O modelo será removido da sua lista.', '# modelos serão removidos da sua lista.'] },
]
const countedActions = ['createHabits', 'rescheduleHabits', 'updateHabitEmojis', 'setCalendarSync', 'dismissCalendarImport', 'markAllNotificationsRead']
const originalOperation = makeHeldHabitMessage().pendingOperations![0]!
const originalItem = originalOperation.items![0]!
const fields = [...originalItem.fields, { ...originalItem.fields[0]!, field: 'frequency_unit', newValue: 'Day' }, { ...originalItem.fields[0]!, field: 'frequency_quantity', newValue: '1', valueType: 'number' }]
const operation = { ...originalOperation, changes: fields, items: [{ ...originalItem, fields }] }
const handlers = { onRevise: vi.fn(), onRefresh: vi.fn(), onConfirmExecute: vi.fn(), onPrepareStepUp: vi.fn(), onVerifyStepUp: vi.fn() }

function render(element: React.ReactElement) {
  let tree: ReturnType<typeof TestRenderer.create>
  TestRenderer.act(() => { tree = TestRenderer.create(element) })
  return tree!
}

function textWidth(label: string, size: number): number {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"><text x="0" y="40" font-family="Geist" font-size="${size}">${label}</text></svg>`
  const bounds = new Resvg(svg, { font: { fontFiles: [require.resolve('@expo-google-fonts/geist/500Medium/Geist_500Medium.ttf')], loadSystemFonts: false } }).getBBox()
  if (!bounds) throw new Error(`No glyph bounds for ${label}`)
  return Math.ceil(bounds.x + bounds.width + 8)
}

function regularTextWidth(label: string, size: number): number {
  const escaped = label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="100"><text x="0" y="40" font-family="Geist" font-size="${size}">${escaped}</text></svg>`
  const bounds = new Resvg(svg, { font: { fontFiles: [require.resolve('@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf')], loadSystemFonts: false } }).getBBox()
  return bounds ? Math.ceil(bounds.x + bounds.width) : 0
}

function expectTrailingLines(bounds: ReturnType<ReturnType<typeof Yoga.Node.create>['getComputedLayout']>[], rowWidth: number) {
  for (const [index, bound] of bounds.entries()) {
    expect(bound.left + bound.width).toBeLessThanOrEqual(rowWidth)
    const next = bounds[index + 1]
    if (next?.top === bound.top) expect(next.left - bound.left - bound.width).toBeCloseTo(12, 1)
    else expect(bound.left + bound.width).toBeCloseTo(rowWidth, 1)
  }
}

afterEach(async () => { vi.useRealTimers(); __setWindowDimensions({ width: 412, height: 915, scale: 1, fontScale: 1 }); await i18n.changeLanguage('en'); vi.clearAllMocks() })

describe('Pending preview geometry on Android', () => {
  it.each([320, 412].flatMap(width => locales.flatMap(locale => [1, 2].map(scale => ({ width, locale, scale })))))('keeps the finished task words at their pending width and breaks its summary only between words at $width in $locale with text scale $scale', async ({ width, locale, scale }) => {
    __setWindowDimensions({ width, height: 1800, scale: 1, fontScale: scale })
    await i18n.changeLanguage(locale)
    const onConfirmExecute = vi.fn().mockResolvedValue({ ok: true, response: makeBulkCreateExecutionResponse(['Success']) })
    const tree = render(<PendingOperationCard pendingOperation={makeTicketTaskPreview()} {...handlers} onConfirmExecute={onConfirmExecute} onOpenTarget={vi.fn()} />)
    try {
      const summaryOf = () => measureProfileRow(tree.toJSON(), Math.min(width, 740) - 32, scale).texts.find(text => text.label.includes('19:30'))!
      const pending = summaryOf()
      expect(pending.label.replace(/\u00a0/g, ' ')).toContain(TICKET_TASK_DESCRIPTION)
      const approve = tree.root.findAllByType(Button).find((button: { props: { variant?: string } }) => button.props.variant === 'primary')
      await TestRenderer.act(async () => { approve.findByType(Pressable).props.onPress(); await Promise.resolve() })
      expect(onConfirmExecute).toHaveBeenCalledOnce()
      expect(tree.root.findAllByProps({ testID: 'block-frame-item-0-done' }).length).toBeGreaterThan(0)
      expect(renderedText(tree.toJSON())).toContain(i18n.t('blockFrame.status.done'))
      expect(renderedText(tree.toJSON())).toContain(i18n.t('chat.action.open'))
      const done = summaryOf()
      expect(done.width).toBeGreaterThanOrEqual(pending.width - 0.5)
      for (const word of done.label.split(' ').filter(Boolean)) {
        expect(regularTextWidth(word, 12 * scale), word).toBeLessThanOrEqual(done.width)
      }
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  const waitingCards = {
    'a suggested task': () => makeOfferedTaskPreview(),
    'typed groups': () => makeTypedHabitsPreview(),
    'a date change': () => makeExistingHabitPreview(),
    'a restart plan': () => makeRestartPlanPreview(),
    'a parent choice': () => makeParentChoicePreview(1),
    'several creates': () => makeCreateHabitsPreview(),
    'a habit change': () => operation,
  }
  const onPaper = (tree: { toJSON: () => unknown }) => ({ type: 'View', props: { style: { paddingHorizontal: SCREEN_MARGIN.phone } }, children: [tree.toJSON()] }) as unknown
  const views = [{ width: 360, height: 640 }, { width: 320, height: 640 }, { width: 1280, height: 800 }]

  it.each(Object.keys(waitingCards).flatMap(card => views.flatMap(view => locales.flatMap(locale => [1, 2].map(scale => ({ card, ...view, locale, scale }))))))(
    'keeps every control of $card visible, 44 points, inside the margin and apart at $width in $locale with text scale $scale', async ({ card, width, height, locale, scale }) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-10-29T06:00:00Z'))
      __setWindowDimensions({ width, height, scale: 1, fontScale: scale })
      await i18n.changeLanguage(locale)
      const tree = render(<PendingOperationCard pendingOperation={waitingCards[card as keyof typeof waitingCards]()} {...handlers} />)
      try {
        const screen = Math.min(width, 740)
        const boxes = controlBoxes(onPaper(tree) as never, screen, { fontScale: scale })
        expect(boxes.length).toBeGreaterThanOrEqual(2)
        const problems = controlProblems(boxes, { width: screen, top: 0, bottom: Number.MAX_SAFE_INTEGER })
        expect(problems.join('; ')).toBe('')
      } finally { TestRenderer.act(() => tree.unmount()) }
    })

  it.each(Object.keys(waitingCards).flatMap(card => views.flatMap(view => locales.flatMap(locale => [1, 2].map(scale => ({ card, ...view, locale, scale }))))))(
    'shows every word of $card whole and inside the margin at $width in $locale with text scale $scale', async ({ card, width, height, locale, scale }) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-10-29T06:00:00Z'))
      __setWindowDimensions({ width, height, scale: 1, fontScale: scale })
      await i18n.changeLanguage(locale)
      const tree = render(<PendingOperationCard pendingOperation={waitingCards[card as keyof typeof waitingCards]()} {...handlers} />)
      try {
        const screen = Math.min(width, 740)
        const measured = measureProfileRow(onPaper(tree) as never, screen, scale)
        expect(measured.texts.length).toBeGreaterThan(3)
        for (const text of measured.texts.filter(entry => entry.label.trim())) {
          const named = text.clipped ? tree.root.findAll((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === text.label.trim()).length > 0 : true
          expect(text.clipped ? named : true, text.label).toBe(true)
          expect(text.left, text.label).toBeGreaterThanOrEqual(22)
          expect(text.right, text.label).toBeLessThanOrEqual(screen - 22)
        }
      } finally { TestRenderer.act(() => tree.unmount()) }
    })

  it.each(locales)('shows the old and the new value of a date change as two whole lines in %s', async locale => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-29T06:00:00Z'))
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={makeExistingHabitPreview()} {...handlers} />)
    try {
      const [meta] = tree.root.findAllByProps({ testID: 'preview-item-meta' }).filter((node: { type: unknown }) => typeof node.type === 'string')
      const parts = meta!.findAllByType(Text).map((part: { props: { children: unknown } }) => renderedText(part.props.children))
      expect(parts).toHaveLength(2)
      expect(parts.every((part: string) => part.length > 0)).toBe(true)
      expect(StyleSheet.flatten(meta!.findAllByType(Text)[0]!.props.style).textDecorationLine).toBe('line-through')
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(locales.flatMap((locale) => deletionSubjects.flatMap((target) => [1, 12, 120].map((count) => ({ locale, ...target, count })))))('keeps the $subject deletion heading on one line for $count in $locale at 320', async ({ locale, capabilityId, actionKey, count, english, portuguese }) => {
    __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale: 1 })
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={{ ...makeDeleteHabitsPreview(count), capabilityId, actionKey }} {...handlers} />)
    try {
      await TestRenderer.act(async () => { const primary = tree.root.findAllByType(Button).find((button: { props: { variant?: string } }) => button.props.variant !== 'ghost' && button.props.variant !== 'secondary'); (primary.props.onPress ?? primary.props.onClick)(); await Promise.resolve() })
      const title = tree.root.findAllByType(Text).find((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'header')
      const titleStyle = StyleSheet.flatten(title.props.style)
      const headerStyle = StyleSheet.flatten(title.parent.props.style)
      const close = tree.root.findAllByType(Pressable).find((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === i18n.t('common.close'))
      const closeStyle = close ? StyleSheet.flatten(typeof close.props.style === 'function' ? close.props.style({ pressed: false }) : close.props.style) : null
      const available = 320 - (headerStyle.paddingLeft ?? headerStyle.paddingHorizontal ?? 0) - (headerStyle.paddingRight ?? headerStyle.paddingHorizontal ?? 0) - (closeStyle ? headerStyle.gap + closeStyle.width : 0)
      expect(available).toBeGreaterThan(0)
      expect(title.props.children).not.toMatch(/\d/)
      const consequence = (locale === 'en' ? english : portuguese)[count === 1 ? 0 : 1]!.replace('#', String(count))
      const expectedBody = `${consequence} ${capabilityId.startsWith('habits.') ? (locale === 'en' ? 'For 30 days, you can ask Orbit to bring them back.' : 'Por 30 dias, você pode pedir ao Orbit para trazer de volta.') : locale === 'en' ? 'There is no way to restore this here.' : 'Não há como restaurar por aqui.'}`
      expect(tree.root.findAllByType(Text).some((node: { props: { children?: unknown } }) => node.props.children === expectedBody)).toBe(true)
      expect(textWidth(title.props.children, Number(titleStyle.fontSize))).toBeLessThanOrEqual(available)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(locales.flatMap((locale) => [1, 3].map((count) => ({ locale, count }))))('collapses $count rejected items in $locale', async ({ locale, count }) => {
    await i18n.changeLanguage(locale)
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true } })
    const pendingOperation = { ...operation, changeTargetCount: count, items: Array.from({ length: count }, (_, index) => ({ ...originalItem, itemId: `item-${index}`, entityName: `Habit ${index}` })) }
    const tree = render(<PendingOperationCard pendingOperation={pendingOperation} {...handlers} onRevise={onRevise} />)
    const reject = tree.root.findAllByType(Button).find((button: { props: { label?: string; children?: unknown; importantForAccessibility?: string } }) => (button.props.label ?? button.props.children) === i18n.t('chat.operation.reject'))
    await TestRenderer.act(async () => { reject.props.onClick(); await Promise.resolve() })
    const expected = locale === 'en' ? count === 1 ? 'The change was rejected. Nothing was saved.' : 'The 3 changes were rejected. Nothing was saved.' : count === 1 ? 'A mudança foi rejeitada. Nada foi salvo.' : 'As 3 mudanças foram rejeitadas. Nada foi salvo.'
    expect(renderedText(tree.toJSON())).toContain(expected)
    expect(renderedText(tree.toJSON())).not.toContain('Habit 0')
    expect(tree.root.findAllByType(Button)).toHaveLength(0)
    expect(handlers.onConfirmExecute).not.toHaveBeenCalled()
    TestRenderer.act(() => tree.unmount())
  })

  it.each(locales)('shows a fitting habit list without a more footer in %s', async locale => {
    await i18n.changeLanguage(locale)
    const tree = render(<HabitListCard habitList={habitListCardFixture} />)
    expect(renderedText(tree.toJSON())).toContain(habitListCardFixture.items[3]!.title)
    expect(tree.root.findAllByType(Button)).toHaveLength(0)
    TestRenderer.act(() => tree.unmount())
  })
})
