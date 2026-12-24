import { expect, type Locator } from '@playwright/test'

/** The margin that a page leaves at each side: 26, or 40 at 1024 and wider. */
export function screenMargin(width: number): number {
  return width >= 1024 ? 40 : 26
}

/** Reads how far an element stands from the left of the shell column and from the right edge of its readable area. */
export async function readColumnInsets(element: Locator): Promise<{ start: number; end: number; width: number }> {
  return element.evaluate((node) => {
    const column = node.closest('[data-shell-column]')!.getBoundingClientRect()
    const scroller = node.closest<HTMLElement>('[data-shell-scroller]')
    const gutter = scroller ? scroller.offsetWidth - scroller.clientWidth : 0
    const bounds = node.getBoundingClientRect()
    return { start: bounds.left - column.left, end: column.right - gutter - bounds.right, width: bounds.width }
  })
}

/** Keeps the promise of one margin: the first and the last element start at the margin and stay inside the other side of it.
 *  `bleed` is how far a surface may reach past the margin because its cells hold their text away from the edge. */
export async function expectScreenMargin(elements: Locator, width: number, bleed = 0): Promise<void> {
  await expect(elements.first()).toBeVisible()
  expect(await elements.count()).toBeGreaterThan(0)
  const margin = screenMargin(width) - bleed
  for (const element of [elements.first(), elements.last()]) {
    const insets = await readColumnInsets(element)
    expect(insets.start, `${String(elements)} starts at the margin`).toBeCloseTo(margin, 0)
    expect(insets.end, `${String(elements)} ends inside the margin`).toBeGreaterThanOrEqual(margin - 0.5)
  }
}

/** Keeps the promise of a surface that stands in a column of its own: it stays inside the margin of the screen at both sides. */
export async function expectInsideScreenMargin(elements: Locator, width: number): Promise<void> {
  await expect(elements.first()).toBeVisible()
  const margin = screenMargin(width)
  for (const element of [elements.first(), elements.last()]) {
    const insets = await readColumnInsets(element)
    expect(insets.start, `${String(elements)} starts inside the margin`).toBeGreaterThanOrEqual(margin - 0.5)
    expect(insets.end, `${String(elements)} ends inside the margin`).toBeGreaterThanOrEqual(margin - 0.5)
  }
}
