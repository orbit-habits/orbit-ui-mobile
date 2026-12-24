import React, { Profiler, type ReactElement, type ReactNode } from 'react'
import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { describe, expect, it, vi } from 'vitest'
import { PortalHost } from '@rn-primitives/portal'
import { TrueSheet } from '@lodev09/react-native-true-sheet'
import { SelectionTray } from '@/components/habits/selection-tray'
import { SelectTop } from '@/components/today/select-top'
import { BarChart } from '@/components/ui/bar-chart'
import { BlockFrame } from '@/components/chat/block-frame'
import { CheckRow } from '@/components/ui/check-row'
import * as Menu from '@/components/ui/dropdown-menu'
import { Sheet } from '@/components/ui/sheet'

vi.unmock('@/components/ui/sheet')
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('@lodev09/react-native-true-sheet', async () => {
  const { Component, Fragment, createElement } = await import('react')
  class TrueSheet extends Component<{ children?: ReactNode; footer?: ReactNode }> {
    present = () => Promise.resolve()
    dismiss = () => Promise.resolve()
    render() { return createElement(Fragment, null, this.props.children, this.props.footer) }
  }
  return { TrueSheet }
})

const trayProps = {
  count: 2, allSelected: false, onSelectAll: vi.fn(), onDeselectAll: vi.fn(), onLog: vi.fn(), onSkip: vi.fn(), onMove: vi.fn(),
  onDelete: vi.fn(), onClose: vi.fn(), countSuffixLabel: 'selected', selectAllLabel: 'Select all', deselectAllLabel: 'Deselect all',
  logLabel: 'Log selected', skipLabel: 'Skip selected', moveLabel: 'Move selected', deleteLabel: 'Delete selected', closeLabel: 'Cancel',
}

async function renderCounted(element: ReactElement) {
  let renders = 0
  let tree!: ReactTestRenderer
  await act(async () => {
    tree = create(<Profiler id="press" onRender={() => { renders += 1 }}>{element}</Profiler>)
    await Promise.resolve()
  })
  return { tree, renders: () => renders }
}

async function expectPressWithoutRender({ tree, renders }: Awaited<ReturnType<typeof renderCounted>>, match: (props: Record<string, unknown>) => boolean) {
  const target = tree.root.findAll((node) => ['Pressable', 'Touchable'].includes(String(node.type)) && match(node.props))[0]!
  const look = () => JSON.stringify((tree as unknown as { toJSON: () => unknown }).toJSON(), (key, value: unknown) => (key === '_owner' || key === 'gesture' ? undefined : value))
  const rest = look()
  const before = renders()
  await act(() => { (target.props.onPressIn as () => void)() })
  const held = look()
  await act(() => { (target.props.onPressOut as () => void)() })
  expect(renders() - before, 'renders for one press in and press out').toBe(0)
  expect(held, 'the press paints the control').not.toBe(rest)
  expect(look(), 'the release restores the rest look').toBe(rest)
}

describe('a press renders nothing', () => {
  it.each([
    ['log', 'Log selected'],
  ])('on the %s control of the selection tray', async (_name, label) => {
    await expectPressWithoutRender(await renderCounted(<SelectionTray {...trayProps} />), (props) => props.accessibilityLabel === label)
  })

  it('on the cancel control of the top of select mode', async () => {
    await expectPressWithoutRender(await renderCounted(<SelectTop count={2} allSelected={false} onClose={vi.fn()} onSelectAll={vi.fn()} onDeselectAll={vi.fn()} />),
      (props) => props.accessibilityLabel === 'common.cancel')
  })

  it('on the select all control of the top of select mode', async () => {
    await expectPressWithoutRender(await renderCounted(<SelectTop count={2} allSelected={false} onClose={vi.fn()} onSelectAll={vi.fn()} onDeselectAll={vi.fn()} />),
      (props) => props.accessibilityRole === 'button' && props.accessibilityLabel === undefined)
  })

  it('on a personal control of a check row', async () => {
    const counted = await renderCounted(<CheckRow placement="column" label="Water" checked={false} onChange={vi.fn()} />)
    await expectPressWithoutRender(counted, (props) => props.accessibilityRole === 'checkbox')
  })

  it('on a bar of a chart', async () => {
    const day = { scheduled: 2, completed: 1, rate: 50, dateLabel: 'Sep 1', readoutDateLabel: 'Tue, Sep 1' }
    const points = [{ ...day, startDate: '2026-09-01', endDate: '2026-09-01' }, { ...day, startDate: '2026-09-02', endDate: '2026-09-02' }]
    const counted = await renderCounted(<BarChart points={points} label="Completion" />)
    const plot = counted.tree.root.findAll((node) => String(node.type) === 'View' && node.props.testID === 'bar-chart-control')[0]!
    await act(() => { (plot.props.onLayout as (event: unknown) => void)({ nativeEvent: { layout: { width: 288, height: 96, x: 0, y: 0 } } }) })
    await expectPressWithoutRender(counted, (props) => (props.accessibilityState as { checked?: boolean } | undefined)?.checked === false)
  })

  it('on the edit control of a block frame', async () => {
    const counted = await renderCounted(<BlockFrame state="resting" title="Plan" items={[{ id: '1', label: 'Water' }]} editLabel="Edit" onEditItem={vi.fn()} />)
    await expectPressWithoutRender(counted, (props) => props.accessibilityLabel === 'Edit')
  })

  it('on an item of a menu', async () => {
    const counted = await renderCounted(<><PortalHost /><Menu.Root open><Menu.Trigger accessibilityLabel="Menu trigger" />
      <Menu.Content presentation="anchored" title="Actions" items={[{ id: 'edit', label: 'Edit' }]} />
    </Menu.Root></>)
    await expectPressWithoutRender(counted, (props) => props.accessibilityRole === 'menuitem')
  })

  it('on the close control of a sheet', async () => {
    const sheet = await renderCounted(<Sheet open title="Options" onClose={vi.fn()} />)
    const header = sheet.tree.root.findAll((node) => node.type === TrueSheet)[0]!.props.header as ReactElement
    await expectPressWithoutRender(await renderCounted(header), (props) => props.accessibilityLabel === 'common.close')
  })
})
