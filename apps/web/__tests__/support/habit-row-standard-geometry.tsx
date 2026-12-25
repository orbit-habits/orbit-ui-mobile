import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import type { Browser } from '@/__tests__/support/chromium'
import type { Locator, Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, render } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { expect, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { HABIT_CHECK_SIZE } from '@orbit/shared/utils/habit-row-status'

const geometryLocale = vi.hoisted(() => ({ value: 'en' as 'en' | 'pt-BR' }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => {
  const messages = geometryLocale.value === 'en' ? en : ptBR
  return key === 'habits.rowTypeTask' ? messages.habits.rowTypeTask : key === 'habits.form.typeTask' ? messages.habits.form.typeTask : key === 'habits.form.typeHabit' ? messages.habits.form.typeHabit : key
} }))

export { geometryLocale }

export async function compileHabitRowStylesheet() {
  const source = resolve('app/globals.css')
  return (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
}

export async function assertHabitRowPreviewGeometry(browser: Browser, stylesheet: string, { mode, width, scale, locale }: {
  mode: 'light' | 'dark'; width: number; scale: number; locale: 'en' | 'pt-BR'
}) {
  geometryLocale.value = locale
  const observations = new Map<Element, { callback: ResizeObserverCallback; observer: ResizeObserver }>()
  vi.stubGlobal('ResizeObserver', class implements ResizeObserver {
    constructor(private callback: ResizeObserverCallback) {}
    observe(target: Element) { observations.set(target, { callback: this.callback, observer: this }) }
    unobserve(target: Element) { observations.delete(target) }
    disconnect() {
      for (const [target, observation] of observations) if (observation.observer === this) observations.delete(target)
    }
  })
  vi.stubGlobal('innerWidth', width)
  document.documentElement.style.fontSize = `${16 * scale}px`
  const description = 'Read two pages before breakfast. '.repeat(12)
  const mounted = render(<div>
    {[0, 1, 2].flatMap((depth) => [false, true].flatMap((parent) => [false, true].flatMap((described) => [undefined, false, true].map((selected) =>
      <HabitRow key={`${depth}-${parent}-${described}-${selected}`} depth={depth}
        selectMode={selected !== undefined} selected={selected}
        habit={createMockHabit({ title: 'Read ten minutes every morning', description: described ? description : parent ? ' \n ' : null, frequencyUnit: selected === false ? null : 'Day' })}
        meta={['08:00']} hasChildren={parent} structuralColumn
        childProgress={parent ? { done: 1, total: 3 } : undefined}
        actions={{ onDetail: vi.fn(), onEdit: vi.fn(), onToggleExpand: vi.fn(), onToggleSelection: vi.fn() }} />,
    ))))}
  </div>)
  const page = await browser.newPage({ viewport: { width, height: 6000 } })
  try {
    const tokens = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
    const styles = `<!doctype html><style>${stylesheet}:root{${tokens};font-size:${16 * scale}px}body{margin:0;padding:16px;background:var(--bg)}*{transition:none!important;animation:none!important}</style>`
    await page.setContent(`${styles}${mounted.container.innerHTML}`)
    const observed = await page.getByTestId('habit-row').evaluateAll((elements) => Promise.all(elements.map((target) => new Promise<{
      contentRect: DOMRectInit; borderBoxSize: ResizeObserverSize[]; contentBoxSize: ResizeObserverSize[]; devicePixelContentBoxSize: ResizeObserverSize[]
    }>((resolve) => {
      const observer = new ResizeObserver(([entry]) => {
        const sizes = (boxes: readonly ResizeObserverSize[]) => boxes.map(({ inlineSize, blockSize }) => ({ inlineSize, blockSize }))
        resolve({ contentRect: entry!.contentRect.toJSON(), borderBoxSize: sizes(entry!.borderBoxSize), contentBoxSize: sizes(entry!.contentBoxSize), devicePixelContentBoxSize: sizes(entry!.devicePixelContentBoxSize) })
        observer.disconnect()
      })
      observer.observe(target.parentElement!)
    }))))
    act(() => mounted.container.querySelectorAll('[data-testid="habit-row"]').forEach((row, index) => {
      const target = row.parentElement!
      const observation = observations.get(target)!
      const entry = observed[index]!
      observation.callback([{ ...entry, contentRect: DOMRectReadOnly.fromRect(entry.contentRect), target }], observation.observer)
    }))
    await page.setContent(`${styles}${mounted.container.innerHTML}`)
    await loadAppFonts(page)
    page.setDefaultTimeout(3000)
    const rows = page.locator('[data-testid="habit-row"]')
    const rowCount = await rows.count()
    expect(rowCount).toBe(36)
    for (let index = 0; index < rowCount; index++) {
      const row = rows.nth(index)
      const described = Math.floor(index / 3) % 2 === 1
      await assertPreviewRow(row, page, scale, described, index % 3 !== 0)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  } finally {
    mounted.unmount()
    document.documentElement.style.removeProperty('font-size')
    vi.unstubAllGlobals()
    await page.close()
  }
}

export async function assertHydratedMetadataRow(row: Locator, { width, scale, locale, index, selecting }: { width: number; scale: number; locale: 'en' | 'pt-BR'; index: number; selecting: boolean }) {
  const measured = await measurePreviewRow(row)
  const mustSupport = !selecting && scale > 1.3
  if (mustSupport) expect(measured.supporting, 'at a large text size the metadata moves under the title').toBe(true)
  if (selecting) expect(measured.supporting, 'a selection row stays compact').toBe(false)
  const supporting = measured.supporting
  expect(measured.typeCount, 'the type word is read in the name and is not drawn').toBe(0)
  const checklist = row.locator('[data-habit-row-checklist]')
  expect(await checklist.textContent()).toBe('50/50')
  expect(await checklist.locator('svg').getAttribute('width')).toBe(scale > 1.3 ? '24' : '16')
  const bounds = await checklist.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const text = document.createRange(); text.selectNodeContents(element.querySelector('span')!)
    const count = text.getBoundingClientRect()
    const strip = element.closest('[data-habit-row-meta]')!.getBoundingClientRect()
    return { left: box.left, right: box.right, stripLeft: strip.left, stripRight: strip.right, countHeight: count.height }
  })
  expect(bounds.left).toBeGreaterThanOrEqual(bounds.stripLeft)
  expect(bounds.right).toBeLessThanOrEqual(bounds.stripRight + 1)
  expect(bounds.countHeight).toBeLessThanOrEqual(16.8 * scale + 1)
  expect(measured.check === null, 'select mode renders no log control').toBe(selecting)
  if (measured.check) {
    expect(Math.abs(measured.check.x - measured.target.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(measured.check.y - measured.target.y)).toBeLessThanOrEqual(1)
    expect(measured.check, 'the circle is 24 at each text size; the target around it is 48').toMatchObject({ width: HABIT_CHECK_SIZE, height: HABIT_CHECK_SIZE })
  }
  if (supporting) expect(measured.target.top).toBeCloseTo(measured.title.top, 1)
  else expect(Math.abs(measured.target.y - measured.row.y)).toBeLessThanOrEqual(1)
  expect(measured.target.width).toBe(48)
  expect(measured.target.height).toBeGreaterThanOrEqual(48)
  const name = await row.locator('[data-habit-row-body]').getAttribute('aria-label')
  expect(name!.split(locale === 'en' ? 'Checklist, 50 of 50' : 'Checklist, 50 de 50')).toHaveLength(2)
  expect(await row.locator('[data-habit-row-control="selection"]').count()).toBe(selecting ? 1 : 0)
}

/** The light that the body of a row draws behind the whole row. */
export async function rowLight(row: Locator) {
  return row.locator('[data-habit-row-body]').evaluate((element) => {
    const light = getComputedStyle(element, '::before')
    return { fill: light.backgroundColor, opacity: light.opacity, width: Number.parseFloat(light.width) }
  })
}

async function measurePreviewRow(row: Locator) {
  return row.evaluate((element) => {
    const box = (node: Element | Range) => { const b = node.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height, x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 } }
    const title = element.querySelector('[data-personal-text]')!
    const preview = element.querySelector('[data-habit-row-description]')
    const paintedControls = Array.from(element.querySelectorAll('[data-habit-row-control]')).flatMap((control) => {
      const style = getComputedStyle(control)
      const painted = style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent' || style.boxShadow !== 'none'
      return (painted ? [control] : Array.from(control.querySelectorAll('[data-habit-check], svg'))).filter((node) => {
        for (let owner: Element | null = node; owner; owner = owner.parentElement) {
          const paint = getComputedStyle(owner)
          if (paint.display === 'none' || paint.visibility === 'hidden' || Number(paint.opacity) === 0) return false
        }
        return node.getBoundingClientRect().width > 0
      }).map(box)
    })
    const heading = element.querySelector('[data-habit-row-heading]')
    const meta = element.querySelector('[data-habit-row-meta]')!
    const check = element.querySelector('[data-habit-check]')
    let target = check ? check.parentElement! : element.querySelector('[data-habit-row-control="selection"]')!
    if (check) while (target !== element && target.getBoundingClientRect().width !== 48) target = target.parentElement!
    const reference = document.createElement('span')
    element.append(reference)
    const tokenPaint = (property: 'color' | 'background', token: string) => {
      reference.style[property] = `var(${token})`
      return getComputedStyle(reference)[property === 'background' ? 'backgroundColor' : 'color']
    }
    const expectedFill = tokenPaint('background', '--bg-hover')
    const descriptionRest = tokenPaint('color', '--fg-3')
    const descriptionHover = tokenPaint('color', '--fg-2')
    reference.remove()
    const bodyPaint = getComputedStyle(element.querySelector('[data-habit-row-body]')!)
    return { rowFill: getComputedStyle(element).backgroundColor, bodyFill: bodyPaint.backgroundColor, radius: getComputedStyle(element).borderRadius,
      expectedFill, descriptionRest, descriptionHover, descriptionColour: preview && getComputedStyle(preview).color,
      controlFills: Array.from(element.querySelectorAll('[data-habit-row-control]'), control => {
        const fill = control.querySelector('[data-habit-row-check-fill]') ?? control.querySelector('[data-habit-check-feedback]') ?? control.querySelector('[data-habit-check]') ?? control
        return getComputedStyle(fill).backgroundColor
      }),
      row: box(element), title: box(title), titleSize: getComputedStyle(title).fontSize,
      body: box(element.querySelector('[data-habit-row-body]')!), paintedControls,
      content: box(title.parentElement!), footerContent: heading ? box(meta.parentElement!) : null,
      typeCount: element.querySelectorAll('[data-habit-row-type]').length,
      preview: preview && { ...box(preview), size: getComputedStyle(preview).fontSize, weight: getComputedStyle(preview).fontWeight, family: getComputedStyle(preview).fontFamily, lineHeight: getComputedStyle(preview).lineHeight, clamp: getComputedStyle(preview).webkitLineClamp, ellipsis: getComputedStyle(preview).textOverflow, whiteSpace: getComputedStyle(preview).whiteSpace },
      meta: box(meta), check: check ? box(check) : null, glyph: check?.querySelector('svg') ? box(check.querySelector('svg')!) : null, target: box(target),
      heading: heading && box(heading), supporting: Boolean(heading), depth: Number(element.getAttribute('data-depth')) }
  })
}

function assertContentStack(measured: Awaited<ReturnType<typeof measurePreviewRow>>, scale: number, described: boolean) {
  const stack = [measured.title, ...(!measured.supporting ? [measured.meta] : [])]
  for (const [index, node] of stack.entries()) {
    expect(node.left - measured.title.left).toBeCloseTo(0, 1)
    if (index) expect(node.top - stack[index - 1]!.bottom).toBeCloseTo(4, 1)
  }
  expect(measured.typeCount, 'the type word is read in the name and is not drawn').toBe(0)
  expect(measured.content.top).toBeCloseTo(measured.title.top, 1)
  expect(measured.content.bottom).toBeCloseTo(stack.at(-1)!.bottom, 1)
  expect(measured.content.height).toBeCloseTo(stack.reduce((height, node) => height + node.height, 0) + (stack.length - 1) * 4, 1)
  assertRowContentHeight(measured, scale, described)
}

function assertRowContentHeight(measured: Awaited<ReturnType<typeof measurePreviewRow>>, scale: number, described: boolean) {
  const row = measured.row
  expect(row.height, 'the row holds its content and its 48 touch target').toBeGreaterThanOrEqual(Math.max(measured.content.height + 8, measured.target.height))
  expect(row.height).toBeGreaterThanOrEqual(44)
  expect(measured.content.top - row.top, 'room above the content').toBeGreaterThanOrEqual(4)
  expect(row.bottom - measured.content.bottom, 'room under the content').toBeGreaterThanOrEqual(4)
  if (!measured.heading) {
    expect(Math.abs((measured.content.top + measured.content.bottom) / 2 - (row.top + row.bottom) / 2), `the content stands in the middle (${scale}, ${described})`).toBeLessThanOrEqual(1.5)
  }
}

async function assertPreviewRow(row: Locator, page: Page, scale: number, described: boolean, selecting: boolean) {
  const measured = await measurePreviewRow(row)
  expect(measured.check === null, 'select mode renders no log control').toBe(selecting)
  if (described) expect(measured.descriptionColour).toBe(measured.descriptionRest)
  assertContentStack(measured, scale, described)
  expect(measured.titleSize).toBe(`${(measured.depth ? 14 : 17) * scale}px`)
  expect(measured.title.width).toBeGreaterThanOrEqual(Number.parseFloat(measured.titleSize))
  expect(measured.preview !== null).toBe(described)
  if (measured.preview) {
    expect(measured.preview.size).toBe(`${13 * scale}px`)
    expect(measured.preview.weight).toBe('400')
    expect(measured.preview.family).toContain('Geist')
    expect(Number.parseFloat(measured.preview.lineHeight)).toBeCloseTo(18.2 * scale, 1)
    expect(measured.row.bottom - measured.meta.bottom).toBeGreaterThanOrEqual(4)
    expect(measured.preview.top, 'the description stands in the line of facts').toBeGreaterThanOrEqual(measured.meta.top - 0.5)
    expect(measured.preview.bottom).toBeLessThanOrEqual(measured.meta.bottom + 0.5)
    expect(measured.preview.right).toBeLessThanOrEqual(measured.meta.right + 0.5)
    expect(measured.preview.height, 'the description is one line at each text size').toBeCloseTo(18.2 * scale, 0)
    expect(measured.preview).toMatchObject({ ellipsis: 'ellipsis', whiteSpace: 'nowrap' })
  }
  assertControlGeometry()
  function assertControlGeometry() {
    if (measured.check) {
      expect(Math.abs(measured.check.x - measured.target.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(measured.check.y - measured.target.y)).toBeLessThanOrEqual(1)
    }
    if (!measured.supporting) expect(Math.abs(measured.target.y - measured.row.y)).toBeLessThanOrEqual(1)
    else expect(measured.target.top - measured.row.top).toBe(measured.depth ? 4 : 8)
    expect(measured.meta.left - measured.title.left).toBeCloseTo(0, 1)
    expect(measured.supporting, 'the metadata moves under the title at 2x and in a narrow deep row; a selection row stays compact').toBe(!selecting && (scale === 2 || measured.depth === 2 && page.viewportSize()!.width === 320))
    if (measured.supporting) expect(Math.abs(measured.target.top - measured.title.top), 'the touch target and the first title line start on one line').toBeLessThanOrEqual(2.5)
    if (measured.glyph && measured.check) {
      expect(Math.abs(measured.glyph.x - measured.check.x)).toBeLessThanOrEqual(1)
      expect(Math.abs(measured.glyph.y - measured.check.y)).toBeLessThanOrEqual(1)
    }
    expect(measured.target.width).toBe(48)
    expect(measured.target.height).toBeGreaterThanOrEqual(48)
  }
  const stable = (state: Awaited<ReturnType<typeof measurePreviewRow>>, tolerance: number) => {
    expect(Math.abs(state.row.height - measured.row.height)).toBeLessThanOrEqual(tolerance)
    expect(Math.abs(state.title.left - measured.title.left)).toBeLessThanOrEqual(tolerance)
    expect(Math.abs((state.title.top - state.row.top) - (measured.title.top - measured.row.top)), 'the title keeps its place in the row').toBeLessThanOrEqual(tolerance)
  }
  const pastTheMark = 60
  await hoverStaticTarget(row.locator('[data-habit-row-body]'), { x: selecting ? pastTheMark : 12, y: 12 })
  stable(await measurePreviewRow(row), 0.5)
  await page.mouse.down()
  stable(await measurePreviewRow(row), 3)
  await page.mouse.up()
  for (const control of await row.locator('[data-habit-row-control]').all()) {
    const drawn = await control.boundingBox()
    if (!drawn || drawn.width < 8) continue
    await hoverStaticTarget(control)
    stable(await measurePreviewRow(row), 0.5)
    await page.mouse.down()
    stable(await measurePreviewRow(row), 3)
    await page.mouse.up()
  }
  await page.mouse.move(0, 0)
  const resting = await measurePreviewRow(row)
  if (described) expect(resting.descriptionColour).toBe(resting.descriptionRest)
  await assertPrimaryFocus(row)
}

async function assertPrimaryFocus(row: Locator) {
  const body = row.locator('[data-habit-row-body]')
  await row.page().keyboard.press('Tab')
  await body.focus()
  const focus = await body.evaluate((element) => {
    const ring = getComputedStyle(element, '::before')
    return { active: element === document.activeElement, visible: element.matches(':focus-visible'), own: getComputedStyle(element).outlineStyle,
      outline: ring.outlineStyle, width: ring.outlineWidth, offset: ring.outlineOffset, radius: ring.borderRadius, ringWidth: Number.parseFloat(ring.width) }
  })
  expect(focus).toMatchObject({ active: true, visible: true, own: 'none', outline: 'solid', width: '2px', offset: '-2px', radius: '20px' })
  const measured = await measurePreviewRow(row)
  if (measured.check) expect(focus.ringWidth, 'the ring goes around the whole row').toBeCloseTo(measured.row.width, 0)
  else expect(focus.ringWidth, 'the ring of a selecting row goes around its text').toBeCloseTo(measured.body.width, 0)
  await body.evaluate((element) => (element as HTMLElement).blur())
}

export async function completionPaint(control: Locator) {
  return control.evaluate((element) => {
    const fill = element.querySelector('[data-habit-row-check-fill]') ?? element.querySelector('[data-habit-check-feedback]') ?? element.querySelector('[data-habit-check]') ?? element
    return getComputedStyle(fill).backgroundColor
  })
}

export async function assertCompletionFill(control: Locator, scale: number, pressScale = 1, testExpect = expect, circleScale = pressScale) {
  const measured = await control.evaluate((element) => {
    const glyph = element.querySelector('[data-habit-check]')!
    const fill = element.querySelector('[data-habit-row-check-fill]') ?? element.querySelector('[data-habit-check-feedback]') ?? glyph
    const row = element.closest('[data-testid="habit-row"]')!
    const box = (part: Element) => {
      const bounds = part.getBoundingClientRect()
      return { left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom, width: bounds.width, height: bounds.height,
        x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    }
    const neighbor = row.querySelector('[data-habit-row-control="menu"]')!
    const title = row.querySelector('[data-personal-text]')!
    return { keepsFill: element.classList.contains('k-on'), fill: box(fill), glyph: box(glyph), target: box(element), row: box(row), neighbor: box(neighbor), title: box(title),
      radius: getComputedStyle(fill).borderTopLeftRadius, paint: getComputedStyle(fill).backgroundColor,
      targetPaint: getComputedStyle(element).backgroundColor,
      painted: [element, ...element.querySelectorAll('*')].filter((part) => getComputedStyle(part).backgroundColor !== 'rgba(0, 0, 0, 0)').map(box) }
  })
  testExpect(measured.fill.width).toBeCloseTo(HABIT_CHECK_SIZE * circleScale, 1)
  testExpect(measured.fill.height).toBeCloseTo(HABIT_CHECK_SIZE * circleScale, 1)
  testExpect(Number.parseFloat(measured.radius), 'the check is a circle').toBeGreaterThanOrEqual(HABIT_CHECK_SIZE / 2)
  testExpect(measured.glyph.width).toBeCloseTo(HABIT_CHECK_SIZE * circleScale, 1)
  for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
    testExpect(Math.abs(measured.fill[edge] - measured.glyph[edge])).toBeLessThanOrEqual(1)
  }
  testExpect(measured.target.width).toBeCloseTo(48 * pressScale, 1)
  testExpect(measured.target.height).toBeGreaterThanOrEqual(48 * pressScale - 0.1)
  const expected = await control.evaluate((element) => {
    const reference = document.createElement('span')
    reference.style.background = element.querySelector('[data-habit-check-feedback]') ? 'var(--bg-hover-opaque)' : 'var(--bg-hover)'
    element.append(reference)
    const paint = getComputedStyle(reference).backgroundColor
    reference.remove()
    return paint
  })
  if (measured.keepsFill) await testExpect.poll(() => completionPaint(control), { message: 'a done circle keeps its fill' }).not.toBe('rgba(0, 0, 0, 0)')
  else await testExpect.poll(() => completionPaint(control)).toBe(expected)
  testExpect(measured.targetPaint).toBe('rgba(0, 0, 0, 0)')
  for (const painted of measured.painted) {
    testExpect(painted.left).toBeGreaterThanOrEqual(measured.glyph.left - 1)
    testExpect(painted.top).toBeGreaterThanOrEqual(measured.glyph.top - 1)
    testExpect(painted.right).toBeLessThanOrEqual(measured.glyph.right + 1)
    testExpect(painted.bottom).toBeLessThanOrEqual(measured.glyph.bottom + 1)
  }
  for (const axis of ['x', 'y'] as const) {
    testExpect(Math.abs(measured.fill[axis] - measured.glyph[axis])).toBeLessThanOrEqual(1)
    testExpect(Math.abs(measured.fill[axis] - measured.target[axis])).toBeLessThanOrEqual(1)
  }
  if (scale === 1) testExpect(Math.abs(measured.fill.y - measured.row.y)).toBeLessThanOrEqual(1)
  testExpect(measured.fill.left - measured.title.right).toBeGreaterThanOrEqual(4)
  if (measured.neighbor.width > 1) testExpect(measured.neighbor.left - measured.fill.right).toBeGreaterThanOrEqual(4)
  testExpect(measured.row.right - measured.fill.right).toBeGreaterThanOrEqual(4)
  testExpect(measured.fill.top - measured.row.top).toBeGreaterThanOrEqual(4)
  testExpect(measured.row.bottom - measured.fill.bottom).toBeGreaterThanOrEqual(4)
}

// WHY: These fixtures disable transitions and animations; repeated locator stability waits add two frames per target. https://github.com/thomasluizon/orbit-tickets/issues/1693
async function hoverStaticTarget(target: Locator, offset?: { x: number; y: number }) {
  const point = await target.evaluate((element, offset) => {
    element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const bounds = element.getBoundingClientRect()
    const x = bounds.left + (offset.x ?? bounds.width / 2)
    const y = bounds.top + (offset.y ?? bounds.height / 2)
    const hit = document.elementFromPoint(x, y)
    return { x, y, cover: element.contains(hit) ? null : hit?.outerHTML.slice(0, 200) ?? 'no element' }
  }, offset ?? { x: null, y: null })
  expect(point.cover, 'the element that covers the target').toBeNull()
  await target.page().mouse.move(point.x, point.y)
  expect(await target.evaluate(element => element.matches(':hover'))).toBe(true)
}
