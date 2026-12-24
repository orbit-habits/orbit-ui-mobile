import React from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { Resvg } from '@resvg/resvg-js'
import Yoga from 'yoga-layout'
import { act, create } from 'react-test-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { measureSafeArea, type GeometryHost, type GeometryTree } from '@/__tests__/support/safe-area-geometry'
import { __setWindowDimensions } from '@/test-mocks/react-native'
import { testI18n } from '@/__tests__/support/i18n'
import { Desk } from '@/components/kit/desk'
import { SentenceScreen } from '@/components/kit/screens'
import { FrameWays } from '@/components/habits/guided/habit-sentence-frame'
import { controlBoxes, controlProblems } from '@/__tests__/support/control-geometry'
import { useChecklistStepView } from '@/components/habits/flow-steps/checklist-step'
import { useGoalLinkStepView } from '@/components/habits/flow-steps/goal-link-step'

const mocks = vi.hoisted(() => ({ language: 'pt-BR' }))
vi.mock('@/lib/use-app-theme', () => ({ useAppTheme: () => ({ currentScheme: 'orange', currentTheme: 'dark' }) }))
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: testI18n.getFixedT(mocks.language), i18n: { language: mocks.language } }),
}))
vi.mock('@/lib/posthog', async (importOriginal) => ({ ...await importOriginal<typeof import('@/lib/posthog')>(), captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/hooks/use-checklist-templates', () => ({
  useChecklistTemplates: () => ({ data: [], isLoading: false }),
  useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/components/habits/use-linkable-goals', () => ({ useLinkableGoals: () => ({ data: [createMockGoal({ id: 'g1', title: 'Ler 12 livros' }), createMockGoal({ id: 'g2', title: 'Correr 100 km' })] }) }))
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))

const HEIGHT = 780
const noop = () => {}
let tree: GeometryTree | null = null
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = null })

function OnDesk({ view }: Readonly<{ view: FlowStepView }>) {
  return <SentenceScreen title="Ler" sentence={<Text>Quero ler.</Text>}
    desk={<Desk note={view.line ?? undefined} ways={<FrameWays view={view} />}>{view.options}{view.free}</Desk>} />
}

function ChecklistOnDesk({ items = [] }: Readonly<{ items?: ChecklistItem[] }>) {
  return <OnDesk view={useChecklistStepView({ items, onItemsChange: noop, onContinue: noop })} />
}

function GoalsOnDesk() {
  return <OnDesk view={useGoalLinkStepView({ habitTitle: 'Ler', selectedGoalIds: [], atGoalLimit: false, onToggleGoal: noop, onContinue: noop })} />
}

const steps: Record<string, { View: (props: { items?: ChecklistItem[] }) => React.ReactElement }> = {
  checklist: { View: ChecklistOnDesk },
  goals: { View: GoalsOnDesk },
}

describe.each(['pt-BR', 'en'])('checklist and goal steps in %s', (language) => {
  describe.each([320, 360, 384, 412])('at %i px', (width) => {
    it.each(Object.keys(steps))('puts every control of the %s step on the desk, in view, 44 points or more, and none over another', async (name) => {
      mocks.language = language
      const { View: StepView } = steps[name]!
      __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
      await act(() => { tree = create(<View style={{ width, height: HEIGHT }}><StepView /></View>) })
      const boxes = measureSafeArea(tree!.toJSON(), (host) => host.props.testID === 'desk' ? 'desk' : undefined, { width, height: HEIGHT })
      const desk = boxes.get('desk')!
      expect(desk.bottom, 'the desk stands on the bottom edge').toBe(HEIGHT)
      expect(desk.top, 'the sentence keeps room above the desk').toBeGreaterThan(HEIGHT * 0.3)
      const found = controlProblems(controlBoxes(tree!.toJSON(), width, { endScrolls: true }), { width, top: 0, bottom: HEIGHT })
      expect(found, found.join(' | ')).toEqual([])
    })
  })

  it('keeps 0dp vertical overlap between clear and add row at 320 wide with 12 items scrolled to the end, and wraps at 200% text', async () => {
    mocks.language = language
    const t = testI18n.getFixedT(language)
    const clearLabel = t('habits.form.clearChecklist')
    const twelveItems = Array.from({ length: 12 }, (_, index) => ({ text: `Step ${index + 1}`, isChecked: false }))
    __setWindowDimensions({ width: 320, height: HEIGHT, scale: 2.625, fontScale: 1 })
    await act(() => { tree = create(<View style={{ width: 320, height: HEIGHT }}><ChecklistOnDesk items={twelveItems} /></View>) })
    let seenInput = false
    let scrollers = 0
    const boxes = measureSafeArea(tree!.toJSON(), (host: GeometryHost) => {
      if (host.type === 'ScrollView') { scrollers += 1; return scrollers === 2 ? 'free-area' : undefined }
      if (host.props.testID === 'checklist-header') return 'header'
      if (host.props.testID === 'checklist-add-row') return 'add-row'
      if (host.props.testID === 'input-control' && !seenInput) { seenInput = true; return 'add-field' }
      if (host.type === 'Pressable' && host.props.accessibilityLabel === clearLabel) return 'clear'
      return undefined
    }, { width: 320, height: HEIGHT })
    const free = boxes.get('free-area')!
    const header = boxes.get('header')!
    const clear = boxes.get('clear')!
    const addRow = boxes.get('add-row')!
    const addField = boxes.get('add-field')!
    const contentHeight = addRow.bottom - free.top
    const maxScroll = contentHeight - (free.bottom - free.top)
    expect(maxScroll, 'twelve items overflow the answers of the desk').toBeGreaterThan(0)
    const overlapAt = (scrollTop: number) => {
      const clearTop = clear.top - 2 - scrollTop
      const clearBottom = clear.bottom + 2 - scrollTop
      const rowTop = addRow.top - scrollTop
      const rowBottom = addRow.bottom - scrollTop
      return Math.max(0, Math.min(clearBottom, rowBottom) - Math.max(clearTop, rowTop))
    }
    expect(overlapAt(0)).toBe(0)
    expect(overlapAt(maxScroll)).toBe(0)
    expect(addRow.bottom - maxScroll).toBeLessThanOrEqual(free.bottom)
    expect(header.left).toBe(addField.left)
    expect(clear.left + clear.width).toBe(addRow.left + addRow.width)

    const countFont = require.resolve('@expo-google-fonts/geist/400Regular/Geist_400Regular.ttf')
    const textWidthOf = (label: string, size: number) => {
      const escaped = label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      const bounds = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="100"><text y="60" font-family="Geist" font-size="${size}">${escaped}</text></svg>`, { font: { fontFiles: [countFont], loadSystemFonts: false } }).getBBox()
      return bounds ? Math.ceil(bounds.x + bounds.width) : 0
    }
    type SubtreeNode = { type: unknown; props: Record<string, unknown>; findAll: (predicate: (node: SubtreeNode) => boolean) => SubtreeNode[] }
    const headerHost = (tree!.root as unknown as SubtreeNode).findAll((node) => node.props.testID === 'checklist-header')[0]!
    const countStyle = StyleSheet.flatten(headerHost.findAll((node) => node.type === 'Text')[0]!.props.style as never) as Record<string, unknown>
    const measureHeaderAtScale = (label: string, fontScale: number) => {
      const config = Yoga.Config.create()
      config.setPointScaleFactor(0)
      const row = Yoga.Node.create(config)
      row.setFlexDirection(Yoga.FLEX_DIRECTION_ROW)
      row.setAlignItems(Yoga.ALIGN_CENTER)
      row.setJustifyContent(Yoga.JUSTIFY_SPACE_BETWEEN)
      row.setGap(Yoga.GUTTER_ALL, 8)
      row.setMinHeight(48)
      const countNode = Yoga.Node.create(config)
      countNode.setFlexShrink(Number(countStyle.flexShrink ?? 0))
      if (typeof countStyle.minWidth === 'number') countNode.setMinWidth(countStyle.minWidth)
      const size = Number(countStyle.fontSize) * fontScale
      countNode.setMeasureFunc((available, mode) => {
        const natural = textWidthOf(label, size)
        const width = mode === Yoga.MEASURE_MODE_UNDEFINED ? natural : Math.min(natural, available)
        const lines = natural <= width ? 1 : Math.ceil(natural / Math.max(1, width))
        return { width, height: lines * size * 1.4 }
      })
      const trashNode = Yoga.Node.create(config)
      trashNode.setWidth(44)
      trashNode.setHeight(44)
      row.insertChild(countNode, 0)
      row.insertChild(trashNode, 1)
      try {
        row.calculateLayout(header.width, 'auto', Yoga.DIRECTION_LTR)
        const natural = textWidthOf(label, size)
        const countWidth = countNode.getComputedWidth()
        return {
          lines: natural <= countWidth ? 1 : Math.ceil(natural / countWidth),
          trashRight: trashNode.getComputedLeft() + trashNode.getComputedWidth(),
          gap: trashNode.getComputedLeft() - countWidth,
        }
      } finally { row.freeRecursive(); config.free() }
    }
    const countLabel = t('habits.form.templateItemCount', { count: 12 })
    expect(measureHeaderAtScale(countLabel, 2)).toEqual({ lines: 1, trashRight: header.width, gap: expect.any(Number) })
    const wrapped = measureHeaderAtScale(`${countLabel} (${countLabel} / ${countLabel})`, 2)
    expect(wrapped.lines).toBeGreaterThanOrEqual(2)
    expect(wrapped.trashRight).toBe(header.width)
    expect(wrapped.gap).toBeGreaterThanOrEqual(8)
  })
})
