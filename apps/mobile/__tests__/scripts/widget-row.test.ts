import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const sourceRoot = resolve(
  process.cwd(),
  'modules/orbit-widget/android/src/main/java/org/useorbit/app/widget',
)
const source = (name: string) => readFileSync(resolve(sourceRoot, name), 'utf8')

const ROW_EXTRAS = ['item_children_badge', 'item_checklist_badge', 'item_deeper_count']

function showGuard(service: string, viewId: string) {
  const show = service.search(
    new RegExp(`setViewVisibility\\(R\\.id\\.${viewId}, android\\.view\\.View\\.VISIBLE\\)`),
  )
  if (show < 0) throw new Error(`Missing VISIBLE call: ${viewId}`)
  return service.slice(service.lastIndexOf('if (', show), show).split('\n')[0]
}

function rowShowsExtras(widthDp: number, fontScale: number) {
  const rule = source('WidgetGeometry.kt').match(
    /widgetRowShowsExtras\(rowWidthDp: Float, fontScale: Float\): Boolean =\s*rowWidthDp >= ([\d.]+)f \+ ([\d.]+)f \* maxOf\(1f, fontScale\)/,
  )
  if (!rule) throw new Error('Missing Kotlin width rule: widgetRowShowsExtras')
  return widthDp >= Number(rule[1]) + Number(rule[2]) * Math.max(1, fontScale)
}

describe('Android widget row at a narrow width', () => {
  it.each(ROW_EXTRAS)('shows %s only when the row is wide enough', viewId => {
    const service = source('OrbitWidgetService.kt')

    expect(showGuard(service, viewId)).toContain('showsExtras &&')
    expect(service).toContain(
      'val showsExtras = widgetRowShowsExtras(rowWidthDp, context.resources.configuration.fontScale)',
    )
  })

  it.each([160, 172, 200, 250])('gives the name the whole row at %idp', widthDp => {
    expect(rowShowsExtras(widthDp, 1)).toBe(false)
  })

  it('keeps the badges of a wide widget', () => {
    expect(rowShowsExtras(360, 1)).toBe(true)
    expect(rowShowsExtras(360, 1.3)).toBe(true)
  })

  it('asks for more width when the text is larger', () => {
    expect(rowShowsExtras(360, 2)).toBe(false)
  })

  it('gives the rows the host width, not the lower bound of a wide size key', () => {
    const provider = source('OrbitWidgetProvider.kt')

    expect(provider).toContain('putExtra(EXTRA_ROW_WIDTH_DP, rowWidthDp)')
    expect(provider).toMatch(/val rowWidthDp = hostWidthDp \?:[^\n]*bgWidth \/ density/)
    expect(source('OrbitWidgetService.kt')).toContain(
      'intent.getFloatExtra(OrbitWidgetProvider.EXTRA_ROW_WIDTH_DP, widthDp)',
    )
  })
})
