import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { toWidgetThemePreferences } from '@/lib/orbit-widget'
import { generatedXml } from '../../scripts/generate-widget-colors'
import {
  type GeneratedIosWidgetTarget,
  androidWidgetDimension,
  generateIosWidgetTarget,
  parseXmlColors,
} from '../support/ios-widget-project'

describe('iOS widget loading state', () => {
  const dimension = androidWidgetDimension()
  let target: GeneratedIosWidgetTarget | undefined
  let swift: string
  let swiftFallbacks: string

  beforeAll(async () => {
    const generated = await generateIosWidgetTarget()
    target = generated
    swift = readFileSync(join(generated.targetRoot, 'OrbitWidget.swift'), 'utf8')
    swiftFallbacks = readFileSync(join(generated.targetRoot, 'WidgetColors.generated.swift'), 'utf8')
  })

  afterAll(() => {
    if (target) target.cleanup()
  })

  it('draws the Android skeleton rows, never a visible Loading word', () => {
    expect(target!.strings.en.loading).toBe('Loading')
    expect(target!.strings['pt-BR'].loading).toBe('Carregando')
    expect(swift).not.toMatch(/Text\(text\("loading"\)\)/)
    const skeleton = swift.slice(swift.indexOf('private var loadingSkeleton'))
    expect(skeleton).toContain('.accessibilityLabel(text("loading"))')
    expect(skeleton).toContain(`Circle().fill(color("surface")).frame(width: ${dimension('widget_status_size')}, height: ${dimension('widget_status_size')})`)
    expect(skeleton).toContain('RoundedRectangle(cornerRadius: 6).fill(color("surface"))')
    const barHeight = dimension('widget_skeleton_height')
    expect(skeleton).toContain(`.frame(maxWidth: widths[index], minHeight: ${barHeight}, maxHeight: ${barHeight})`)
    const widths = [1, 2, 3, 4, 5].map((index) => dimension(`widget_skeleton_width_${index}`))
    expect(skeleton).toContain(`let widths: [CGFloat] = [${widths.join(', ')}]`)
    expect(skeleton).toContain(`HStack(spacing: ${dimension('widget_inline_gap')})`)
  })

  it('paints the skeleton in the colour Android calls widget_well, so no new colour enters the widget', () => {
    const preferences = toWidgetThemePreferences('purple')
    for (const mode of ['light', 'dark'] as const) {
      const well = parseXmlColors(generatedXml(mode)).get('widget_well')
      expect(well).toBeDefined()
      const expected = well!.toUpperCase()
      expect(preferences[`${mode}_surface`].toUpperCase()).toBe(expected)
      expect(swiftFallbacks).toContain(`"${mode}_surface": "${expected}"`)
    }
  })
})
