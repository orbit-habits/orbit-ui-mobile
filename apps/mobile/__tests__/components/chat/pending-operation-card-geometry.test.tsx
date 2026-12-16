import { makeRestartPlanPreview, makeTypedHabitsPreview, makeExistingHabitPreview, makeParentChoicePreview, makeCreateHabitsPreview, makeDeleteHabitsPreview, makeBulkCreateExecutionResponse, makeBulkUpdateExecutionResponse, makeTicketTaskPreview, TICKET_TASK_DESCRIPTION } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { makeOfferedTaskPreview } from '@orbit/shared/test-support/astra-offer-fixtures'
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle, type TextStyle } from 'react-native'
import Yoga from 'yoga-layout'
import { Resvg } from '@resvg/resvg-js'
import { makeHeldHabitMessage, habitListCardFixture } from '@orbit/shared/test-support/chat-fixtures'
import { formatPreviewMeta } from '@orbit/shared/chat'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { HabitListCard } from '@/components/chat/habit-list-card'
import { Button } from '@/components/ui/pill-button'
import { i18n } from '@/lib/i18n'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { measureProfileRow } from '../../support/profile-row-geometry'
import { renderedText } from '../../support/react-test-renderer'
import { pressableStyle } from '@/__tests__/support/press-feedback'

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
  it.each([320, 1280].flatMap(width => locales.flatMap(locale => [1, 2].map(scale => ({ width, locale, scale })))))('fits the suggested task once at $width in $locale with text scale $scale', async ({ width, locale, scale }) => {
    __setWindowDimensions({ width, height: 1800, scale: 1, fontScale: scale })
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={makeOfferedTaskPreview()} {...handlers} />)
    try {
      const summaries = tree.root.findAllByProps({ testID: 'preview-item-meta' }).filter((node: { type: unknown }) => typeof node.type === 'string')
      expect(summaries).toHaveLength(1)
      expect(renderedText(summaries[0]!.props.children).replace(/\u00a0/g, ' ')).toBe(locale === 'en'
        ? 'Dec 31, 2026 · at 20:30 · Remind me the same day at 19:30'
        : '31 de dez. de 2026 · às 20:30 · Lembrar no mesmo dia às 19:30')
      const measured = measureProfileRow(tree.toJSON(), Math.min(width, 740) - 32, scale)
      const summary = measured.texts.find(text => text.label.includes('19:30'))!
      expect(summary).toBeDefined()
      expect(summary.clipped).toBe(false)
      expect(summary.left).toBeGreaterThanOrEqual(16)
      expect(summary.right).toBeLessThanOrEqual(Math.min(width, 740) - 32 - 16)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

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

  it.each([320, 412, 1280].flatMap(width => locales.map(locale => ({ width, locale }))))('keeps a fitting settled row on one line without moving across states at $width in $locale', async ({ width, locale }) => {
    __setWindowDimensions({ width, height: 1800, scale: 1, fontScale: 1 })
    await i18n.changeLanguage(locale)
    const base = makeExistingHabitPreview('🪴', 'updateHabit')
    const item = base.items![0]!
    const field = { ...item.fields[0]!, entityName: 'Water the plants', oldValue: '2026-12-17', newValue: '2026-12-18', proposedValue: '2026-12-18' }
    const preview = { ...base, expiresAtUtc: '2099-01-01T00:00:00Z', changes: [field], items: [{ ...item, entityName: 'Water the plants', fields: [field] }] }
    let resolveConfirm!: (value: { ok: true; response: ReturnType<typeof makeBulkUpdateExecutionResponse> }) => void
    const onConfirmExecute = vi.fn(() => new Promise<{ ok: true; response: ReturnType<typeof makeBulkUpdateExecutionResponse> }>(resolve => { resolveConfirm = resolve }))
    const tree = render(<PendingOperationCard pendingOperation={preview} {...handlers} onConfirmExecute={onConfirmExecute} onOpenTarget={vi.fn()} />)
    try {
      const cardWidth = Math.min(width, 740) - 32
      const measureState = (status: 'pending' | 'acting' | 'done') => {
        const measured = measureProfileRow(tree.toJSON(), cardWidth, 1)
        const row = measured.boxes.find(box => box.testID.startsWith(`block-frame-item-${item.itemId}-${status}`))!
        const title = measured.controls.find(control => control.accessibilityLabel === 'Water the plants')!
        const summary = measured.texts.find(text => text.label.includes('→'))!
        const statusText = status === 'pending' ? undefined : measured.texts.find(text => text.label === i18n.t(`blockFrame.status.${status}`))!
        return { row, title, summary, statusText }
      }
      const pendingState = measureState('pending')
      expect(pendingState.summary.label.replace(/\u00a0/g, ' ')).toBe(locale === 'en' ? '12/17 → 12/18/26' : '17/12 → 18/12/26')
      const approve = tree.root.findAllByType(Button).find((button: { props: { variant?: string } }) => button.props.variant === 'primary')
      await TestRenderer.act(async () => { approve.findByType(Pressable).props.onPress(); await Promise.resolve() })
      const actingState = measureState('acting')
      await TestRenderer.act(async () => { resolveConfirm({ ok: true, response: makeBulkUpdateExecutionResponse(1, 1) }); await Promise.resolve() })
      expect(renderedText(tree.toJSON())).toContain(i18n.t('chat.action.open'))
      const doneState = measureState('done')
      for (const settled of [actingState, doneState]) {
        expect(settled.summary.clipped).toBe(false)
        if (settled.statusText!.top < settled.title.bottom - 0.5) {
          expect(settled.title.right).toBeLessThanOrEqual(settled.statusText!.left)
          expect(Math.abs(settled.title.top + settled.title.height / 2 - (settled.statusText!.top + settled.statusText!.height / 2))).toBeLessThanOrEqual(1)
          expect(Math.abs(settled.row.top - pendingState.row.top)).toBeLessThanOrEqual(1)
        } else {
          expect(settled.title.width).toBeCloseTo(settled.row.width - 24 + 16, 1)
        }
      }
      if ((width === 412 && locale === 'en') || width === 1280) {
        expect(actingState.statusText!.top).toBeLessThan(actingState.title.bottom - 0.5)
        expect(doneState.statusText!.top).toBeLessThan(doneState.title.bottom - 0.5)
      }
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each([320, 1352].flatMap(width => locales.flatMap(locale => [1, 2].map(scale => ({ width, locale, scale })))))('fits typed preview groups at $width in $locale with text scale $scale', async ({ width, locale, scale }) => {
    __setWindowDimensions({ width, height: 1800, scale: 1, fontScale: scale })
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={makeTypedHabitsPreview()} {...handlers} />)
    try {
      const measured = measureProfileRow(tree.toJSON(), Math.min(width, 740) - 32, scale)
      const labels = ['Task', 'Habit', 'General'].map(habitType => i18n.t(`chat.preview.itemGroup.${habitType}`))
      const headings = measured.texts.filter(text => labels.includes(text.label))
      expect(headings).toHaveLength(3)
      for (const heading of headings) {
        expect(heading.clipped).toBe(false)
        expect(heading.left).toBeGreaterThanOrEqual(16)
        expect(heading.right).toBeLessThanOrEqual(Math.min(width, 740) - 32 - 16)
      }
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each([320, 390, 412, 480, 840, 1280].flatMap(width => locales.flatMap(locale => [1, 2].flatMap(scale => [false, true].map(restart => ({ width, locale, scale, restart }))))))('fits date changes at $width in $locale with text scale $scale and restart=$restart', async ({ width, locale, scale, restart }) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-29T06:00:00Z'))
    __setWindowDimensions({ width, height: 1800, scale: 1, fontScale: scale })
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={restart ? makeRestartPlanPreview() : makeExistingHabitPreview()} {...handlers} />)
    try {
      const summaries = tree.root.findAllByProps({ testID: 'preview-item-meta' }).filter((node: { type: unknown }) => typeof node.type === 'string')
      expect(summaries).toHaveLength(restart ? 5 : 1)
      if (restart) expect(renderedText(summaries[0]!.props.children)).toBe(i18n.t('dates.today'))
      for (const meta of summaries) {
        expect(meta.props.numberOfLines).toBeUndefined()
        expect(meta.props.adjustsFontSizeToFit).not.toBe(true)
        expect(StyleSheet.flatten(meta.props.style).fontSize).toBe(12)
      }
      const measured = measureProfileRow(tree.toJSON(), Math.min(width, 740) - 32, scale)
      const dates = measured.texts.filter(text => text.label.includes('→'))
      expect(dates).toHaveLength(restart ? 3 : 1)
      for (const date of dates) {
        expect(date.clipped).toBe(false)
        if (scale === 1) expect(date.height).toBeLessThanOrEqual(12 * 1.4 + 1)
      }
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each([320, 412, 1352].flatMap(width => locales.flatMap(locale => [1, 2].map(scale => ({ width, locale, scale })))))('fits parent choices at $width in $locale with text scale $scale', async ({ width, locale, scale }) => {
    __setWindowDimensions({ width, height: 1800, scale: 1, fontScale: scale })
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={makeParentChoicePreview(1)} {...handlers} />)
    try {
      const measured = measureProfileRow(tree.toJSON(), Math.min(width, 740) - 32, scale)
      const options = measured.controls.filter(control => ['Post Lunch', i18n.t('habits.moveParent.toRoot')].includes(control.accessibilityLabel ?? ''))
      expect(options).toHaveLength(3)
      expect(measured.texts.find(text => text.label === i18n.t('habits.moveParent.toRoot'))?.clipped).toBe(false)
      options.forEach((control, index) => {
        expect(control.height).toBeGreaterThanOrEqual(48)
        expect(control.left).toBeGreaterThanOrEqual(24)
        expect(control.right).toBeLessThanOrEqual(Math.min(width, 740) - 32 - 24)
        if (index) expect(control.top).toBeGreaterThanOrEqual(options[index - 1]!.bottom)
      })
      expect(renderedText(tree.toJSON())).toContain(i18n.t('chat.operation.parentChoiceRequired'))
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each([1352, 1100, 412, 320].flatMap((width) => locales.flatMap((locale) => [undefined, ...countedActions].map((counted) => ({ width, locale, counted })))))('keeps controls readable at $width in $locale with counted action $counted', async ({ width, locale, counted }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 1 })
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={counted ? { ...makeCreateHabitsPreview(), actionKey: counted } : operation} {...handlers} />)
    const row = tree.root.find((node: { type: unknown; props: { testID?: string } }) => node.type === 'View' && node.props.testID === 'action-row')
    const buttons = row.findAllByType(Button)
    const labels = buttons.map((button: { props: { label?: string; children: string } }) => button.props.label ?? button.props.children)
    expect(labels).toEqual([i18n.t('chat.operation.reject'), i18n.t('chat.operation.edit'), counted === 'createHabits' ? i18n.t('chat.operation.create') : counted ? i18n.t(['createHabits', 'rescheduleHabits', 'updateHabitEmojis'].includes(counted) ? `chat.operation.approveCount.${counted}` : `chat.operation.approveAction.${counted}`, { count: 12 }) : i18n.t('chat.operation.approve')])
    expect(buttons[2].props.variant).toBe('primary')
    if (!counted) expect(renderedText(tree.toJSON())).toContain(formatPreviewMeta(i18n.t('habits.frequency.everyDay')))
    expect(renderedText(tree.toJSON())).not.toContain('frequency_unit')
    expect(tree.root.findAllByType(Text).filter((node: { props: { label?: string; children?: unknown; importantForAccessibility?: string } }) => node.props.children === (counted ? 'Habit 1' : 'Beber água') && node.props.importantForAccessibility !== 'no-hide-descendants')).toHaveLength(1)
    const rowStyle = StyleSheet.flatten(row.props.style)
    const frame = tree.root.findByProps({ testID: 'block-frame-resting' })
    const frameStyle = StyleSheet.flatten(frame.props.style)
    const panelWidth = width >= 1024 ? 380 : width
    const rowWidth = panelWidth - 32 - frameStyle.padding * 2
    const layout = Yoga.Node.create()
    try {
      layout.setFlexDirection(rowStyle.flexDirection === 'row' ? Yoga.FLEX_DIRECTION_ROW : Yoga.FLEX_DIRECTION_COLUMN)
      layout.setFlexWrap(rowStyle.flexWrap === 'wrap' ? Yoga.WRAP_WRAP : Yoga.WRAP_NO_WRAP)
      layout.setGap(Yoga.GUTTER_ALL, rowStyle.gap)
      layout.setJustifyContent(rowStyle.justifyContent === 'flex-end' ? Yoga.JUSTIFY_FLEX_END : Yoga.JUSTIFY_FLEX_START)
      buttons.forEach((button: { findByType: (type: unknown) => { props: { style: (state: { pressed: boolean }) => StyleProp<ViewStyle>; hitSlop: number } }; findAllByType: (type: unknown) => { props: { style: StyleProp<TextStyle>; children: string } }[] }) => {
        const pressable = button.findByType(Pressable)
        const style = pressableStyle(pressable, false)
        const label = button.findAllByType(Text)[0]
        const labelStyle = label ? StyleSheet.flatten(label.props.style) : undefined
        const action = Yoga.Node.create()
        action.setWidth(label ? textWidth(label.props.children, Number(labelStyle!.fontSize)) + Number(style.paddingHorizontal) * 2 : Number(style.width))
        if (!label) {
          expect(style.width).toBe(44)
          expect(style.height).toBe(44)
          expect(Number(style.width) + 2 * pressable.props.hitSlop).toBeGreaterThanOrEqual(48)
          expect(Number(style.height) + 2 * pressable.props.hitSlop).toBeGreaterThanOrEqual(48)
        }
        expect(Number(style.height ?? style.minHeight)).toBe(44)
        expect(Number(style.height ?? style.minHeight) + 2 * pressable.props.hitSlop).toBeGreaterThanOrEqual(48)
        action.setHeight(Number(style.height ?? style.minHeight))
        layout.insertChild(action, layout.getChildCount())
      })
      layout.calculateLayout(rowWidth, 'auto', Yoga.DIRECTION_LTR)
      const bounds = Array.from({ length: layout.getChildCount() }, (_, index) => layout.getChild(index).getComputedLayout())
      if (!counted && width >= 360) expect(new Set(bounds.map((bound) => bound.top)).size).toBe(1)
      expectTrailingLines(bounds, rowWidth)
    } finally { layout.freeRecursive(); TestRenderer.act(() => tree.unmount()) }
  })

  it.each(locales.flatMap((locale) => deletionSubjects.flatMap((target) => [1, 12, 120].map((count) => ({ locale, ...target, count })))))('keeps the $subject deletion heading on one line for $count in $locale at 320', async ({ locale, capabilityId, actionKey, count, english, portuguese }) => {
    __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale: 1 })
    await i18n.changeLanguage(locale)
    const tree = render(<PendingOperationCard pendingOperation={{ ...makeDeleteHabitsPreview(count), capabilityId, actionKey }} {...handlers} />)
    try {
      await TestRenderer.act(async () => { tree.root.findAllByType(Button).find((button: { props: { variant: string } }) => button.props.variant === 'primary').props.onClick(); await Promise.resolve() })
      const title = tree.root.findAllByType(Text).find((node: { props: { accessibilityRole?: string } }) => node.props.accessibilityRole === 'header')
      const titleStyle = StyleSheet.flatten(title.props.style)
      const headerStyle = StyleSheet.flatten(title.parent.props.style)
      const close = tree.root.findAllByType(Pressable).find((node: { props: { accessibilityLabel?: string } }) => node.props.accessibilityLabel === i18n.t('common.close'))
      const closeStyle = StyleSheet.flatten(typeof close.props.style === 'function' ? close.props.style({ pressed: false }) : close.props.style)
      const available = 320 - headerStyle.paddingHorizontal * 2 - headerStyle.gap - closeStyle.width
      expect(title.props.children).not.toMatch(/\d/)
      const consequence = (locale === 'en' ? english : portuguese)[count === 1 ? 0 : 1]!.replace('#', String(count))
      const expectedBody = `${consequence} ${locale === 'en' ? 'There is no way to restore this here.' : 'Não há como restaurar por aqui.'}`
      expect(tree.root.findAllByType(Text).some((node: { props: { children?: unknown } }) => node.props.children === expectedBody)).toBe(true)
      expect(textWidth(title.props.children, Number(titleStyle.fontSize))).toBeLessThanOrEqual(available)
    } finally { TestRenderer.act(() => tree.unmount()) }
  })

  it.each(locales.flatMap((locale) => [1, 3].map((count) => ({ locale, count }))))('collapses $count rejected items in $locale', async ({ locale, count }) => {
    await i18n.changeLanguage(locale)
    const onRevise = vi.fn().mockResolvedValue({ ok: true, result: { isSuccess: true, error: null, pendingOperationId: null, preview: null, cancelled: true } })
    const pendingOperation = { ...operation, changeTargetCount: count, items: Array.from({ length: count }, (_, index) => ({ ...originalItem, itemId: `item-${index}`, entityName: `Habit ${index}` })) }
    const tree = render(<PendingOperationCard pendingOperation={pendingOperation} {...handlers} onRevise={onRevise} />)
    const reject = tree.root.findAllByType(Button).find((button: { props: { label?: string; children?: unknown; importantForAccessibility?: string } }) => button.props.label === i18n.t('chat.operation.reject'))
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
