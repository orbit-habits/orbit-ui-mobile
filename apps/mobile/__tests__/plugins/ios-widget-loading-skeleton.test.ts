import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadPreviewInputs } from '../../scripts/generate-widget-preview'
import {
  type GeneratedIosWidgetTarget,
  androidWidgetDimension,
  generateIosWidgetTarget,
} from '../support/ios-widget-project'

describe('iOS widget loading state', () => {
  let dimension: (name: string) => number
  let target: GeneratedIosWidgetTarget | undefined
  let swift: string
  let swiftFallbacks: string

  beforeAll(async () => {
    dimension = await androidWidgetDimension()
    target = await generateIosWidgetTarget()
    swift = readFileSync(join(target.targetRoot, 'OrbitWidget.swift'), 'utf8')
    swiftFallbacks = readFileSync(join(target.targetRoot, 'WidgetColors.generated.swift'), 'utf8')
  })

  afterAll(() => target?.cleanup())

  it('draws the Android skeleton rows, never a visible Loading word', () => {
    expect(swift).not.toMatch(/Text\(text\("loading"\)\)/)
    const skeleton = swift.slice(swift.indexOf('private var loadingSkeleton'))
    expect(skeleton).toContain('.accessibilityLabel(text("loading"))')
    expect(skeleton).toContain(`Circle().fill(color("surface")).frame(width: ${dimension('widget_status_size')}, height: ${dimension('widget_status_size')})`)
    expect(skeleton).toContain(`RoundedRectangle(cornerRadius: 6).fill(color("surface"))`)
    const barHeight = dimension('widget_skeleton_height')
    expect(skeleton).toContain(`.frame(maxWidth: widths[index], minHeight: ${barHeight}, maxHeight: ${barHeight})`)
    const widths = [1, 2, 3, 4, 5].map((index) => dimension(`widget_skeleton_width_${index}`))
    expect(skeleton).toContain(`let widths: [CGFloat] = [${widths.join(', ')}]`)
    expect(skeleton).toContain(`HStack(spacing: ${dimension('widget_inline_gap')})`)
  })

  it('paints the skeleton in the colour Android calls widget_well, so no new colour enters the widget', async () => {
    for (const mode of ['light', 'dark'] as const) {
      const well = (await loadPreviewInputs('en', mode)).colors.get('widget_well')
      expect(well).toBeDefined()
      expect(swiftFallbacks).toContain(`"${mode}_surface": "${well!.toUpperCase()}"`)
    }
  })
})
