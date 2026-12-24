import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import { SIZES } from '@/components/kit/sizes'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import en from '@orbit/shared/i18n/en.json'
import { ListRow } from '@/components/ui/list-row'
import { Badge } from '@/components/ui/badge'
import { measureProfileRow, replayProfileTitleLayout as replayLabelLayout } from '../../support/profile-row-geometry'
import { __resetTestHostConfig, __setWindowDimensions } from '../../../test-mocks/react-native'

afterEach(() => {
  __resetTestHostConfig()
})

type Tree = ReactTestRenderer & { toJSON: () => Parameters<typeof measureProfileRow>[0] }
type HostRow = Parameters<typeof measureProfileRow>[0]

it('draws a row on the open paper: no fill, no side padding, a body of the whole width', async () => {
  let tree!: Tree
  await act(() => { tree = create(<ListRow textMode="label" title="Events" expanded={false} onClick={vi.fn()} />) })
  try {
    const geometry = measureProfileRow(tree.toJSON(), 320, 1)
    expect(geometry.parts.find((part) => part.slot === 'list-row-fill')).toBeUndefined()
    expect(geometry.controls[0]!.inlineClearance).toBe(0)
    expect(geometry.controls[0]!.height).toBeGreaterThanOrEqual(SIZES.cell.height)
  } finally { await act(() => tree.update(<></>)) }
})

function firstRowBody(host: HostRow | HostRow[]): HostRow | undefined {
  if (Array.isArray(host)) return host.map(firstRowBody).find(Boolean)
  if (host.props['data-slot'] === 'list-row-body') return host
  return (host.children ?? []).filter((child): child is HostRow => typeof child !== 'string').map(firstRowBody).find(Boolean)
}

describe('label switch row geometry', () => {
  it.each([320, 360, 384, 412].flatMap((width) => [en, ptBR].map((words) => ({ width, words }))))('reserves readable line boxes for paused labels at $width and font scale 2', async ({ width, words }) => {
    __setWindowDimensions({ width, height: 915, scale: 1, fontScale: 2 })
    const paused = words.trial.expired
    for (const title of [paused.astraCeiling, paused.calendarSync, paused.retrospective, paused.proactiveAstra]) {
      let tree!: Tree
      await act(() => { tree = create(<ListRow readOnly textMode="label" title={title} description={paused.paused} />) })
      try {
        const geometry = measureProfileRow(tree.toJSON(), width - 48, 2)
        expect(geometry.texts).toHaveLength(2)
        for (const text of geometry.texts) {
          expect(text.clipped, text.label).toBe(false)
          expect(text.lineHeightRatio, text.label).toBeGreaterThanOrEqual(1.4)
          expect(text.bottom).toBeLessThanOrEqual(geometry.height - SIZES.cell.block + 0.001)
        }
      } finally { await act(() => tree.update(<></>)) }
    }
  })

  for (const title of [ptBR.profile.proactiveAstra.title, ptBR.profile.aiSummary.title]) {
    it.each([1, 2])(`aligns ${title} at font scale %s`, async (fontScale) => {
      __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale })
      let tree!: ReactTestRenderer & { toJSON: () => Parameters<typeof measureProfileRow>[0] }
      await act(() => { tree = create(<ListRow title={title} compact textMode="label" toggle={{ checked: true, onChange: () => {} }} />) })
      try {
        const geometry = measureProfileRow(tree.toJSON(), 288, fontScale)
        const label = geometry.texts.find((text) => text.label === title)!
        const control = geometry.controls.find((control) => control.accessibilityLabel === title)!
        expect(control.height).toBeGreaterThanOrEqual(48)
        expect(label.clipped).toBe(false)
        if (label.lines === 1) {
          expect(Math.abs(label.top + label.height / 2 - control.top - control.height / 2)).toBeLessThanOrEqual(1)
          if (fontScale === 1) expect(geometry.height).toBe(SIZES.cell.height)
          else expect(geometry.height).toBeGreaterThan(SIZES.cell.height)
        } else {
          expect(fontScale).toBe(2)
          expect(Math.abs(label.top + label.height / 2 - control.top - control.height / 2)).toBeLessThanOrEqual(1)
          expect(geometry.height).toBeGreaterThan(SIZES.cell.height)
        }
      } finally { await act(() => tree.update(<></>)) }
    })
  }
})


describe('label control first-line alignment', () => {
  it.each([en, ptBR].flatMap((words) => [1, 2].map((fontScale) => ({ words, fontScale }))))('aligns the first line at font scale $fontScale', async ({ words, fontScale }) => {
    const title = words.profile.analytics.title
    __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale })
    let tree!: Tree
    await act(() => { tree = create(<ListRow title={title} icon="home" toggle={{ checked: true, onChange: vi.fn() }} />) })
    try {
      await replayLabelLayout(tree, 288, fontScale)
      const geometry = measureProfileRow(tree.toJSON(), 288, fontScale)
      const label = geometry.texts.find((text) => text.label === title)!
      const track = geometry.parts.find((part) => part.slot === 'switch-track')!
      const lineCentre = label.top + label.height / label.lines / 2
      expect(Math.abs(lineCentre - track.top - track.height / 2)).toBeLessThanOrEqual(1)
      expect(label.clipped).toBe(false)
      expect(label.bottom).toBeLessThanOrEqual(geometry.height - SIZES.cell.block + 1)
      if (fontScale === 1) expect(label.lines).toBe(1)
      else expect(label.lines).toBeGreaterThan(1)
      await act(() => tree.update(<ListRow title={words.profile.language.title} toggle={{ checked: true, onChange: vi.fn() }} />))
      await replayLabelLayout(tree, 288, fontScale)
      const resized = measureProfileRow(tree.toJSON(), 288, fontScale)
      const short = resized.texts[0]!
      const switchTrack = resized.parts.find((part) => part.slot === 'switch-track')!
      expect(short.lines).toBe(1)
      expect(Math.abs(short.top + short.height / 2 - switchTrack.top - switchTrack.height / 2)).toBeLessThanOrEqual(1)
    } finally { await act(() => tree.update(<></>)) }
  })
})


describe('label mode transitions', () => {
  it.each([en, ptBR])('clears label alignment when a wrapped toggle becomes a gated row', async (words) => {
    __setWindowDimensions({ width: 320, height: 915, scale: 1, fontScale: 2 })
    const title = words.habits.detail.slipAlert
    const description = words.habits.detail.slipAlertDescription
    const locked = <ListRow title={title} description={description} trailing={<Badge>{words.habits.detail.proGate}</Badge>} onClick={vi.fn()} />
    let changed!: Tree
    let fresh!: Tree
    await act(() => {
      changed = create(<ListRow title={title} description={description} toggle={{ checked: true, onChange: vi.fn() }} />)
      fresh = create(locked)
    })
    try {
      await replayLabelLayout(changed, 200, 2)
      expect(measureProfileRow(changed.toJSON(), 200, 2).texts[0]!.lines).toBeGreaterThan(1)
      await act(() => changed.update(locked))
      await replayLabelLayout(changed, 200, 2)
      await replayLabelLayout(fresh, 200, 2)
      const transitioned = measureProfileRow(changed.toJSON(), 200, 2)
      const original = measureProfileRow(fresh.toJSON(), 200, 2)
      const changedControl = transitioned.parts.find((part) => part.slot === 'list-row-trailing')!
      const freshControl = original.parts.find((part) => part.slot === 'list-row-trailing')!
      expect(changedControl.top).toBeCloseTo(freshControl.top, 4)
      expect(transitioned.height).toBeCloseTo(original.height, 4)
    } finally { await act(() => { changed.update(<></>); fresh.update(<></>) }) }
  })
})

describe('single-line label accessories', () => {
  it.each([en, ptBR].flatMap((words) => ['value', 'description'].map((kind) => ({ words, kind }))))('centres enlarged icons and chevrons beside a $kind', async ({ words, kind }) => {
    __setWindowDimensions({ width: 1352, height: 915, scale: 1, fontScale: 2 })
    const title = words.profile.language.title
    let tree!: Tree
    await act(() => { tree = create(<ListRow textMode="label" title={title} icon="home" value={kind === 'value' ? words.profile.language.title : undefined} description={kind === 'description' ? words.settings.homeScreen.showGeneral : undefined} expanded={false} onClick={vi.fn()} />) })
    try {
      await replayLabelLayout(tree, 740, 2)
      const geometry = measureProfileRow(tree.toJSON(), 740, 2)
      const label = geometry.texts.find((text) => text.label === title)!
      expect(label.lines).toBe(1)
      const accessories = geometry.parts.filter((part) => part.slot === 'list-row-icon' || part.slot === 'list-row-chevron')
      expect(accessories).toHaveLength(2)
      for (const accessory of accessories) expect(Math.abs(label.top + label.height / 2 - accessory.top - accessory.height / 2), accessory.slot).toBeLessThanOrEqual(1)
    } finally { await act(() => tree.update(<></>)) }
  })
})

function androidDoubleTextPixels(size: number) {
  const points = [[0, 0], [8, 16], [10, 20], [12, 24], [14, 26], [18, 30], [20, 34], [24, 36], [30, 38], [100, 100]] as const
  const upper = points.findIndex(([input]) => input >= size)
  const [start, startPixels] = points[upper - 1]!
  const [end, endPixels] = points[upper]!
  return startPixels + (size - start) / (end - start) * (endPixels - startPixels)
}

describe('native nonlinear first-line geometry', () => {
  it.each([en, ptBR].flatMap((words) => ['description', 'value', 'switch', 'badge'].map((kind) => ({ words, kind }))))('uses measured native lines beside a $kind', async ({ words, kind }) => {
    __setWindowDimensions({ width: 1352, height: 915, scale: 1, fontScale: 2 })
    const title = kind === 'switch' ? words.profile.analytics.title : words.profile.language.title
    const width = kind === 'switch' ? 200 : 740
    let tree!: Tree
    await act(() => { tree = create(<ListRow textMode="label" title={title} icon="home" description={kind === 'description' || kind === 'badge' ? words.settings.homeScreen.showGeneral : undefined} trailing={kind === 'badge' ? <Badge>{words.common.proBadge}</Badge> : undefined} value={kind === 'value' ? title : undefined} toggle={kind === 'switch' ? { checked: true, onChange: vi.fn() } : undefined} expanded={false} onClick={vi.fn()} />) })
    try {
      await replayLabelLayout(tree, width, 2, androidDoubleTextPixels)
      const geometry = measureProfileRow(tree.toJSON(), width, 2, androidDoubleTextPixels)
      const label = geometry.texts.find((text) => text.label === title)!
      const lineCentre = label.top + label.height / label.lines / 2
      const accessories = geometry.parts.filter((part) => ['list-row-icon', 'list-row-chevron', 'switch-track', ...(kind === 'badge' ? ['list-row-trailing'] : [])].includes(part.slot))
      expect(accessories).toHaveLength(kind === 'badge' ? 3 : 2)
      for (const accessory of accessories) expect(Math.abs(lineCentre - accessory.top - accessory.height / 2), accessory.slot).toBeLessThanOrEqual(1)
      if (kind === 'switch') expect(label.lines).toBeGreaterThan(1)
      const value = geometry.texts.find((text) => text !== label && text.label === title)
      if (value) expect(Math.abs(lineCentre - value.top - value.height / 2)).toBeLessThanOrEqual(1)
    } finally { await act(() => tree.update(<></>)) }
  })
})
