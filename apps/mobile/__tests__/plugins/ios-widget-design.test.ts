import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildWidgetPreviewSvgs } from '../../scripts/generate-widget-preview'
import {
  type GeneratedIosWidgetTarget,
  androidWidgetDimension,
  generateIosWidgetTarget,
  parseSvgElements,
} from '../support/ios-widget-project'

describe('iOS widget in the Orbit design', () => {
  const dimension = androidWidgetDimension()
  let target: GeneratedIosWidgetTarget | undefined
  let swift: string
  let previewElements: { tag: string; attributes: Record<string, string> }[]

  beforeAll(async () => {
    const generated = await generateIosWidgetTarget()
    target = generated
    swift = readFileSync(join(generated.targetRoot, 'OrbitWidget.swift'), 'utf8')
    const previews = await buildWidgetPreviewSvgs()
    previewElements = parseSvgElements(previews[0]!.svg)
  })

  afterAll(() => {
    if (target) target.cleanup()
  })

  it('draws no SF Symbol and sets no system text style in the header, rows and badges', () => {
    expect(swift).not.toContain('systemName')
    expect(swift).not.toMatch(/\.font\(\s*\.(largeTitle|title|title2|title3|headline|subheadline|body|callout|footnote|caption|caption2)\b/)
    expect(swift).not.toMatch(/\.font\(\.system/)
  })

  it('sets every font in Space Grotesk or Geist, the families of the app', () => {
    expect(target!.postScriptFonts).toEqual(['SpaceGrotesk-SemiBold', 'Geist-Regular'])
    expect(swift).toContain('"SpaceGrotesk-SemiBold"')
    expect(swift).toContain('"Geist-Regular"')
    expect([...swift.matchAll(/\.font\(([^)]*)\)/g)].every((match) => /^OrbitFont\./.test(match[1]!))).toBe(true)
    expect(swift).toContain('.dynamicTypeSize(...DynamicTypeSize.xLarge)')
  })

  it('keeps the Android geometry: 48 header, 48 rows, 24 remainder, 12 inset, 32 child inset, 20 mark', () => {
    expect(previewElements.find((el) => el.tag === 'svg')?.attributes.viewBox).toBe('0 0 336 192')
    expect(previewElements.some((el) => el.tag === 'path' && el.attributes.d === `M0 ${dimension('widget_row_height') - 0.5}H336`)).toBe(true)
    expect(previewElements.filter((el) => el.attributes.id === 'widget_preview_habit')).toHaveLength(3)
    expect(swift).toContain(`private let headerHeight: CGFloat = ${dimension('widget_row_height')}`)
    expect(swift).toContain(`private let rowHeight: CGFloat = ${dimension('widget_row_height')}`)
    expect(swift).toContain(`private let remainderHeight: CGFloat = ${dimension('widget_remainder_height')}`)
    expect(swift).toContain(`.padding(.horizontal, ${dimension('widget_row_inset_inline')})`)
    expect(swift).toContain(`row.depth == 0 ? ${dimension('widget_row_inset_inline')} : ${dimension('widget_child_inset')}`)
    expect(swift).toContain(`.frame(width: ${dimension('widget_status_size')}, height: ${dimension('widget_status_size')})`)
    expect(swift).toContain(`HStack(spacing: ${dimension('widget_inline_gap')})`)
    expect(swift).toContain(`.frame(height: ${dimension('widget_badge_height')})`)
    expect(swift).toContain(`.padding(.horizontal, ${dimension('widget_badge_inset')})`)
    expect(swift).toContain(`RoundedRectangle(cornerRadius: ${dimension('widget_badge_inset')})`)
    expect(swift).toContain('StrokeStyle(lineWidth: 1.7 * size / 20')
  })

  it('draws the Android status marks from the points of the vector drawables', () => {
    const circles = previewElements.filter((el) => el.tag === 'circle')
    expect(circles.some((el) => el.attributes.cx === '22' && el.attributes.r === '10')).toBe(true)
    expect(swift).toContain('path.addEllipse(in: CGRect(x: 0, y: 0, width: 20 * scale, height: 20 * scale))')
    expect(swift).toContain(
      'path.addLines([point(4.2, 10.1), point(8.1, 14), point(15.8, 6.3), point(17.2, 7.7), point(8.1, 16.8), point(2.8, 11.5)])',
    )
    expect(swift).toContain('FillStyle(eoFill: true)')

    const overdueStrokes = previewElements.filter((el) => el.tag === 'path' && el.attributes['stroke-width'] === '1.7')
    expect(overdueStrokes).toHaveLength(2)
    expect(circles.some((el) => el.attributes.cx === '22' && el.attributes.r === '1')).toBe(true)
    expect(swift).toContain('CGPoint(x: 10 * scale, y: 2.2 * scale)')
    expect(swift).toContain('CGPoint(x: 18 * scale, y: 17 * scale)')
    expect(swift).toContain('CGPoint(x: 2 * scale, y: 17 * scale)')
    expect(swift).toContain('CGPoint(x: 10 * scale, y: 7 * scale)')
    expect(swift).toContain('CGPoint(x: 10 * scale, y: 11 * scale)')
    expect(swift).toContain('CGRect(x: 9 * scale, y: 12 * scale, width: 2 * scale, height: 2 * scale)')

    expect(circles.some((el) => el.attributes.r === '8.5' && el.attributes['stroke-width'] === '1.5')).toBe(true)
    expect(swift).toContain('Circle().stroke(color("statusEmpty"), lineWidth: 1.5).frame(width: 17, height: 17)')
  })

  it('names every state for VoiceOver and covers signed out, empty, loading and the remainder line', () => {
    for (const locale of ['en', 'pt-BR'] as const) {
      for (const key of ['done', 'overdue', 'pending', 'signIn', 'allClear', 'nothingScheduled', 'loading', 'more']) {
        expect(target!.strings[locale][key], `${locale}:${key}`).toBeTruthy()
      }
    }
    expect(swift).toContain('.accessibilityLabel(text(row.statusKey))')
    expect(swift).toContain('message(text("signIn"))')
    expect(swift).toContain('message(text(payload.emptyKey))')
    expect(swift).toContain('loadingSkeleton')
    expect(swift).toContain('text("more")')
    expect(swift).toContain('.contentMarginsDisabled()')
  })
})
