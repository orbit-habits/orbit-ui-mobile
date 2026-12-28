import type { Page } from '@playwright/test'

type Paint = {
  box: [number, number, number, number]
  fills: Array<{ fill: number[]; filled: boolean; texts: Array<{ color: number[]; large: boolean }> }>
}

const CONTROLS = 'a[href], button, summary, [role="button"], [role="link"], [role="tab"], [role="radio"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="option"]'

function markTargets(selector: string) {
  document.querySelectorAll('[data-hover-probe]').forEach((element) => element.removeAttribute('data-hover-probe'))
  const chosen = (element: Element) => element.getAttribute('aria-selected') === 'true' || element.getAttribute('aria-checked') === 'true'
    || (element.getAttribute('aria-pressed') === 'true' && [...element.parentElement!.children].some((other) => other !== element && other.hasAttribute('aria-pressed')))
    || element.getAttribute('aria-expanded') === 'true'
    || !['false', 'date', null].includes(element.getAttribute('aria-current'))
    || ['open', 'active', 'checked', 'on'].includes(element.getAttribute('data-state') ?? '')
  const marked: Array<{ index: number; name: string }> = []
  document.querySelectorAll(selector).forEach((element) => {
    if (element.matches(':disabled, [aria-disabled="true"], [inert] *, [aria-hidden="true"], [aria-hidden="true"] *') || chosen(element)) return
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return
    const box = element.getBoundingClientRect()
    if (box.width + box.height < 2 || box.right <= 0 || box.bottom <= 0 || box.left >= innerWidth || box.top >= innerHeight) return
    const x = box.left + box.width / 2
    const y = box.top + box.height / 2
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return
    if (document.elementFromPoint(x, y)?.closest(selector) !== element) return
    const index = marked.length
    element.setAttribute('data-hover-probe', String(index))
    const said = element.getAttribute('aria-label') ?? element.getAttribute('title') ?? element.textContent
    const kit = [...element.classList].filter((name) => name.startsWith('k-') || name.startsWith('orbit-')).map((name) => `.${name}`).join('')
    marked.push({ index, name: `${element.tagName.toLowerCase()}${kit} "${said.trim().replace(/\s+/g, ' ').slice(0, 60)}"` })
  })
  return marked
}

function middleOf([index, selector]: readonly [number, string]) {
  const element = document.querySelector(`[data-hover-probe="${index}"]`)
  if (!element) return null
  const box = element.getBoundingClientRect()
  const x = box.left + box.width / 2
  const y = box.top + box.height / 2
  if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return null
  if (document.elementFromPoint(x, y)?.closest(selector) !== element) return null
  return { x, y, box: [box.left, box.top, box.width, box.height] as [number, number, number, number] }
}

function restingPoint(selector: string) {
  for (let y = innerHeight - 4; y > 0; y -= 37) {
    for (let x = innerWidth - 4; x > 0; x -= 53) {
      const under = document.elementFromPoint(x, y)
      if (under && !under.closest(`${selector}, [data-habit-row-body], [data-slot="list-row"], input, textarea, [contenteditable="true"], canvas`)) return { x, y }
    }
  }
  return { x: 1, y: 1 }
}

function readPaint(index: number): Paint | null {
  const element = document.querySelector(`[data-hover-probe="${index}"]`)
  if (!element) return null
  const parse = (value: string) => {
    const numbers = value.match(/[\d.]+/g)?.map(Number) ?? []
    if (!value.startsWith('rgb') || numbers.length < 3) return [0, 0, 0, 0]
    return [numbers[0]!, numbers[1]!, numbers[2]!, numbers[3] ?? 1]
  }
  const over = (top: number[], below: number[]) => {
    const alpha = top[3]! + below[3]! * (1 - top[3]!)
    if (alpha === 0) return [0, 0, 0, 0]
    return [0, 1, 2].map((channel) => (top[channel]! * top[3]! + below[channel]! * below[3]! * (1 - top[3]!)) / alpha).concat(alpha)
  }
  const face = (node: Element, below: number[]) => {
    const style = getComputedStyle(node)
    let paint = over(parse(style.backgroundColor), below)
    const box = node.getBoundingClientRect()
    for (const shadow of style.boxShadow.split(/,(?![^(]*\))/)) {
      if (!shadow.includes('inset')) continue
      const lengths = shadow.replace(/rgba?\([^)]*\)/, '').match(/-?[\d.]+px/g)?.map(Number.parseFloat) ?? []
      if ((lengths[3] ?? 0) * 2 >= Math.min(box.width, box.height)) paint = over(parse(shadow.match(/rgba?\([^)]*\)/)?.[0] ?? ''), paint)
    }
    return paint
  }
  let below = [255, 255, 255, 1]
  const chain: Element[] = []
  for (let node = element.parentElement; node; node = node.parentElement) chain.unshift(node)
  for (const node of chain) below = face(node, below)
  const box = element.getBoundingClientRect()
  const fills: Paint['fills'] = []
  const walk = (node: Element, under: number[]) => {
    const paint = face(node, under)
    const area = node.getBoundingClientRect()
    if (area.width * area.height >= box.width * box.height * 0.15) {
      const filled = paint.join() !== under.join()
      const texts: Paint['fills'][number]['texts'] = []
      const read = (holder: Element) => {
        if ([...holder.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent!.trim()) && holder.checkVisibility({ opacityProperty: true })) {
          const style = getComputedStyle(holder)
          const size = Number.parseFloat(style.fontSize)
          texts.push({ color: over(parse(style.color), paint), large: size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) })
        }
        for (const child of holder.children) read(child)
      }
      if (filled) read(node)
      fills.push({ fill: paint, filled, texts })
    } else fills.push({ fill: paint, filled: false, texts: [] })
    for (const child of node.children) walk(child, paint)
  }
  walk(element, below)
  return { box: [box.left, box.top, box.width, box.height], fills }
}

const channel = (value: number) => {
  const unit = value / 255
  return unit <= 0.04045 ? unit / 12.92 : ((unit + 0.055) / 1.055) ** 2.4
}
const luminance = (color: number[]) => 0.2126 * channel(color[0]!) + 0.7152 * channel(color[1]!) + 0.0722 * channel(color[2]!)
/** The WCAG contrast of two opaque colors. https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio */
export const contrast = (one: number[], two: number[]) => {
  const [light, dark] = [luminance(one), luminance(two)].sort((a, b) => b - a)
  return (light! + 0.05) / (dark! + 0.05)
}

async function settle(page: Page) {
  // WHY: a hover takes at most 240 ms, and the ticket measured each control 450 ms after the pointer came on it. https://github.com/orbit-habits/orbit-tickets/issues/3171
  await page.waitForTimeout(450)
}

/**
 * Marks each control that a mouse can reach now: visible, enabled, not selected, in the window, and the first control under its middle. It reads the page and holds
 * no list of names, so a new control is in the sweep on the day it lands. A pressed control among pressable siblings is the chosen one of a set (a day, a ray), and a
 * pressed control alone is a toggle, such as a done check, with a hover. Then it puts the pointer on each control of the window, one by one, and gives the faults: a control whose picture under the pointer is the picture at rest,
 * a control that moves or changes size, a fill that changes by less than 1.2:1, and a text in a fill under the pointer under 4.5:1 (3:1 when large).
 * `primaries` are the rest colors of the orange fill, whose hover is its own token at a smaller step.
 */
export async function hoverFaults(page: Page, place: string, primaries: number[][] = []) {
  const faults: string[] = []
  // WHY: the drawing of Orbit moves by itself and lies over some controls, so it would hide a hover or fake one. The sweep looks at the controls only. https://developer.mozilla.org/en-US/docs/Web/CSS/visibility
  const still = await page.addStyleTag({ content: '[data-scene-layer] { visibility: hidden !important; }' })
  const targets = await page.evaluate(markTargets, CONTROLS)
  const rest = await page.evaluate(restingPoint, CONTROLS)
  for (const { index, name } of targets) {
    await page.mouse.move(rest.x, rest.y)
    await settle(page)
    const middle = await page.evaluate(middleOf, [index, CONTROLS] as const)
    if (!middle) continue
    const [left, top, width, height] = middle.box
    const viewport = page.viewportSize()!
    const x = Math.max(0, Math.floor(left - 12))
    const y = Math.max(0, Math.floor(top - 12))
    const clip = { x, y, width: Math.min(viewport.width, Math.ceil(left + width + 12)) - x, height: Math.min(viewport.height, Math.ceil(top + height + 12)) - y }
    const resting = await page.screenshot({ clip, caret: 'hide' })
    const before = await page.evaluate(readPaint, index)
    await page.mouse.move(middle.x, middle.y)
    await settle(page)
    const under = await page.screenshot({ clip, caret: 'hide' })
    const after = await page.evaluate(readPaint, index)
    const label = `${place}: ${name}`
    if (resting.equals(under)) faults.push(`${label} looks the same under the pointer`)
    if (!before || !after) continue
    if (before.box.some((value, at) => Math.abs(value - after.box[at]!) >= 1)) faults.push(`${label} moves or changes size under the pointer`)
    if (before.fills.length !== after.fills.length) continue
    after.fills.forEach(({ fill, filled, texts }, at) => {
      const was = before.fills[at]!.fill
      if ((filled || before.fills[at]!.filled) && was.join() !== fill.join()) {
        const step = contrast(was, fill)
        const orange = primaries.some((primary) => contrast(primary, was) < 1.01)
        if (!orange && step < 1.2) faults.push(`${label} changes its fill by ${step.toFixed(3)}:1, under 1.2:1`)
      }
      for (const text of texts) {
        const floor = text.large ? 3 : 4.5
        const ratio = contrast(text.color, fill)
        if (ratio < floor) faults.push(`${label} has a text of ${ratio.toFixed(2)}:1 under the pointer, under ${floor}:1`)
      }
    })
  }
  await page.mouse.move(rest.x, rest.y)
  await still.evaluate((element) => (element as Element).remove())
  return { faults, controls: targets.length }
}
