import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  type GeneratedIosWidgetTarget,
  androidWidgetDimension,
  generateIosWidgetTarget,
} from '../support/ios-widget-project'
import { WIDGET_STATUS_MARKS } from '../support/widget-status-marks'

describe('iOS widget in the Orbit design', () => {
  let dimension: (name: string) => number
  let target: GeneratedIosWidgetTarget | undefined
  let swift: string

  beforeAll(async () => {
    dimension = await androidWidgetDimension()
    target = await generateIosWidgetTarget()
    swift = readFileSync(join(target.targetRoot, 'OrbitWidget.swift'), 'utf8')
  })

  afterAll(() => target?.cleanup())

  it('draws no SF Symbol and sets no system text style in the front, rows, badges and footer', () => {
    expect(swift).not.toContain('systemName')
    expect(swift).not.toMatch(/\.font\(\s*\.(largeTitle|title|title2|title3|headline|subheadline|body|callout|footnote|caption|caption2)\b/)
    expect(swift).not.toMatch(/\.font\(\.system/)
  })

  it('sets every font in Space Grotesk or Geist, the families of the app', () => {
    expect(swift).toContain('"SpaceGrotesk-SemiBold"')
    expect(swift).toContain('"Geist-Regular"')
    expect([...swift.matchAll(/\.font\(([^)]*)\)/g)].every((match) => /^OrbitFont\./.test(match[1]!))).toBe(true)
    expect(swift).toContain('.dynamicTypeSize(...DynamicTypeSize.xLarge)')
  })

  it('keeps the Android geometry: 72 front, 50 rows, 12 inset, 32 child inset, 20 mark, and a 44 point footer for the refresh', () => {
    expect(swift).toContain(`private let frontHeight: CGFloat = ${dimension('widget_front_height')}`)
    expect(swift).toContain(`private let rowHeight: CGFloat = ${dimension('widget_row_height')}`)
    expect(swift).toContain(`private let orbitWidth: CGFloat = ${dimension('widget_orbit_width')}`)
    expect(swift).toContain(`private let orbitHeight: CGFloat = ${dimension('widget_orbit_height')}`)
    expect(swift).toContain(`private let checkSize: CGFloat = ${dimension('widget_front_check_size')}`)
    expect(swift).toContain('private let footerHeight: CGFloat = 44')
    expect(swift).toContain(`.padding(.horizontal, ${dimension('widget_row_inset_inline')})`)
    expect(swift).toContain(`row.depth == 0 ? ${dimension('widget_row_inset_inline')} : ${dimension('widget_child_inset')}`)
    expect(swift).toContain(`.frame(width: ${dimension('widget_status_size')}, height: ${dimension('widget_status_size')})`)
    expect(swift).toContain(`HStack(spacing: ${dimension('widget_inline_gap')})`)
    expect(swift).toContain(`.frame(height: ${dimension('widget_badge_height')})`)
    expect(swift).toContain(`.padding(.horizontal, ${dimension('widget_badge_inset')})`)
    expect(swift).toContain(`RoundedRectangle(cornerRadius: ${dimension('widget_badge_inset')})`)
  })

  it('draws the Android status marks from the points of the vector drawables', () => {
    const { check, triangle, stem, dot, overdueStrokeWidth, ringRadius, ringStrokeWidth } = WIDGET_STATUS_MARKS
    expect(swift).toContain('path.addEllipse(in: CGRect(x: 0, y: 0, width: 20 * scale, height: 20 * scale))')
    expect(swift).toContain(`path.addLines([${check.map(([x, y]) => `point(${x}, ${y})`).join(', ')}])`)
    expect(swift).toContain('FillStyle(eoFill: true)')
    for (const [x, y] of [...triangle, ...stem]) {
      expect(swift).toContain(`CGPoint(x: ${x} * scale, y: ${y} * scale)`)
    }
    const diameter = dot.radius * 2
    expect(swift).toContain(`CGRect(x: ${dot.x - dot.radius} * scale, y: ${dot.y - dot.radius} * scale, width: ${diameter} * scale, height: ${diameter} * scale)`)
    expect(swift).toContain(`StrokeStyle(lineWidth: ${overdueStrokeWidth} * size / 20`)
    expect(swift).toContain(`Circle().stroke(color("statusEmpty"), lineWidth: ${ringStrokeWidth}).frame(width: ${ringRadius * 2}, height: ${ringRadius * 2})`)
  })

  it('names every state for VoiceOver and covers signed out, empty, loading and the remainder line', () => {
    expect(swift).toContain('.accessibilityLabel(text(row.statusKey))')
    expect(swift).toContain('frontRow(title: text("signIn")')
    expect(swift).toContain('message(text(payload.emptyKey))')
    expect(swift).toContain('loadingSkeleton')
    expect(swift).toContain('text("more")')
    expect(swift).toContain('.contentMarginsDisabled()')
  })
})
