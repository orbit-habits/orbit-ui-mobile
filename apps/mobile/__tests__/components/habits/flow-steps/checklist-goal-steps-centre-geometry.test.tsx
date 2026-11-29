import React from 'react'
import { StyleSheet, View } from 'react-native'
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
import { QuestionFlow } from '@/components/ui/question-flow'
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
vi.mock('@/components/habits/goal-linking-field', () => ({ useLinkableGoals: () => ({ data: [createMockGoal({ id: 'g1', title: 'Ler 12 livros' }), createMockGoal({ id: 'g2', title: 'Correr 100 km' })] }) }))
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))

const HEIGHT = 780
const noop = () => {}
let tree: GeometryTree | null = null
afterEach(async () => { if (tree) await act(() => tree!.unmount()); tree = null })

function StepFlow({ view, stepKey }: Readonly<{ view: FlowStepView; stepKey: string }>) {
  return <QuestionFlow flow="habit_create" stepKey={stepKey} question={view.question} line={view.line} options={view.options}
    primary={view.primary} position={5} total={5} progressLabel="Passo 5 de 5" backLabel="Voltar" closeLabel="Fechar" direction={1}
    onBack={noop} onClose={noop}>{view.free}</QuestionFlow>
}

function ChecklistStep({ items = [] }: Readonly<{ items?: ChecklistItem[] }>) {
  return <StepFlow stepKey="checklist" view={useChecklistStepView({ items, onItemsChange: noop, onContinue: noop })} />
}

function GoalStep() {
  return <StepFlow stepKey="goals" view={useGoalLinkStepView({ habitTitle: 'Ler', selectedGoalIds: [], atGoalLimit: false, onToggleGoal: noop, onContinue: noop })} />
}

const steps: Record<string, { stepKey: string; Step: () => React.ReactElement }> = {
  checklist: { stepKey: 'checklist', Step: () => <ChecklistStep /> },
  goals: { stepKey: 'goals', Step: GoalStep },
}

describe.each(['pt-BR', 'en'])('checklist and goal steps in %s', (language) => {
  describe.each([320, 360, 384, 412])('at %i px', (width) => {
    it.each(Object.keys(steps))('centres the %s block in the space between the header and the primary action', async (name) => {
      mocks.language = language
      const { stepKey, Step } = steps[name]!
      __setWindowDimensions({ width, height: HEIGHT, scale: 1, fontScale: 1 })
      await act(() => { tree = create(<View style={{ width, height: HEIGHT }}><Step /></View>) as GeometryTree })
      const boxes = measureSafeArea(tree!.toJSON(), (host) => host.type === 'ScrollView' ? 'free-area' : host.props.testID === `question-flow-step-${stepKey}` ? 'block' : undefined, { width, height: HEIGHT })
      const free = boxes.get('free-area')!
      const block = boxes.get('block')!
      expect(free.bottom - free.top).toBeGreaterThan(block.bottom - block.top)
      expect(Math.abs((block.top + block.bottom) / 2 - (free.top + free.bottom) / 2)).toBeLessThanOrEqual(1)
    })
  })

  it('keeps 0dp vertical overlap between clear and add row at 320 wide with 12 items scrolled to the end, and wraps at 200% text', async () => {
    mocks.language = language
    const t = testI18n.getFixedT(language)
    const clearLabel = t('habits.form.clearChecklist')
    const twelveItems = Array.from({ length: 12 }, (_, index) => ({ text: `Step ${index + 1}`, isChecked: false }))
    __setWindowDimensions({ width: 320, height: HEIGHT, scale: 2.625, fontScale: 1 })
    await act(() => { tree = create(<View style={{ width: 320, height: HEIGHT }}><ChecklistStep items={twelveItems} /></View>) as GeometryTree })
    let seenInput = false
    const boxes = measureSafeArea(tree!.toJSON(), (host: GeometryHost) => {
      if (host.type === 'ScrollView') return 'free-area'
      if (host.props.testID === 'question-flow-step-checklist') return 'block'
      if (host.props.testID === 'checklist-header') return 'header'
      if (host.props.testID === 'checklist-add-row') return 'add-row'
      if (host.props.testID === 'input-control' && !seenInput) { seenInput = true; return 'add-field' }
      if (host.type === 'Pressable' && host.props.accessibilityLabel === clearLabel) return 'clear'
      return undefined
    }, { width: 320, height: HEIGHT })
    const free = boxes.get('free-area')!
    const block = boxes.get('block')!
    const header = boxes.get('header')!
    const clear = boxes.get('clear')!
    const addRow = boxes.get('add-row')!
    const addField = boxes.get('add-field')!
    const contentHeight = (block.bottom - free.top) + (block.top - free.top)
    const maxScroll = contentHeight - (free.bottom - free.top)
    expect(maxScroll).toBeGreaterThan(0)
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

    const monoFont = require.resolve('@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf')
    const monoWidth = (label: string, size: number) => {
      const escaped = label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      const bounds = new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="4000" height="100"><text y="60" font-family="Geist Mono" font-size="${size}">${escaped}</text></svg>`, { font: { fontFiles: [monoFont], loadSystemFonts: false } }).getBBox()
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
        const natural = monoWidth(label, size)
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
        row.calculateLayout(288, 'auto', Yoga.DIRECTION_LTR)
        const natural = monoWidth(label, size)
        const countWidth = countNode.getComputedWidth()
        return {
          lines: natural <= countWidth ? 1 : Math.ceil(natural / countWidth),
          trashRight: trashNode.getComputedLeft() + trashNode.getComputedWidth(),
          gap: trashNode.getComputedLeft() - countWidth,
        }
      } finally { row.freeRecursive(); config.free() }
    }
    const countLabel = t('habits.form.templateItemCount', { count: 12 })
    expect(measureHeaderAtScale(countLabel, 2)).toEqual({ lines: 1, trashRight: 288, gap: expect.any(Number) })
    const wrapped = measureHeaderAtScale(`${countLabel} (${countLabel} / ${countLabel})`, 2)
    expect(wrapped.lines).toBeGreaterThanOrEqual(2)
    expect(wrapped.trashRight).toBe(288)
    expect(wrapped.gap).toBeGreaterThanOrEqual(8)
  })
})
