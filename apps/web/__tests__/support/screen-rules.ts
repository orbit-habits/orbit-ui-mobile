import { expect } from 'vitest'
import type { Page } from 'playwright-core'

export async function measureScreenRules(page: Page) {
  return page.evaluate(() => {
    const view = { width: document.documentElement.clientWidth, height: window.innerHeight }
    const screenBox = document.querySelector('[data-screen]') ?? document.body
    const controls = [...screenBox.querySelectorAll<HTMLElement>('button, [role="radio"], [role="button"], input, textarea, a[href]')].filter((control) => {
      const box = control.getBoundingClientRect()
      return box.width > 1 && box.height > 1 && getComputedStyle(control).visibility !== 'hidden'
    })
    const boxes = controls.map((control) => {
      const box = control.getBoundingClientRect()
      const tops = new Set<number>()
      const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const rect of range.getClientRects()) tops.add(Math.round(rect.top / 4))
      }
      const lines = tops.size
      return { name: control.getAttribute('aria-label') ?? (control.textContent.trim() || control.tagName), left: box.left, right: box.right, top: box.top, bottom: box.bottom, width: box.width, height: box.height, lines, inline: control.tagName === 'A' && control.closest('p') !== null }
    })
    const overlaps = boxes.filter((box) => !box.inline).flatMap((first, index, own) => own.slice(index + 1).filter((second) => first.left < second.right - 1 && second.left < first.right - 1 && first.top < second.bottom - 1 && second.top < first.bottom - 1).map((second) => `${first.name} / ${second.name}`))
    const cut = [...screenBox.querySelectorAll<HTMLElement>('h1, button, p, label')].filter((node) => node.clientWidth > 1 && node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible').map((node) => node.textContent.trim().slice(0, 40))
    return { view, boxes, overlaps, cut, pageOverflowX: document.documentElement.scrollWidth - view.width }
  })
}

/** The rules of the look for one screen: each control is visible, 44 px high, inside the window and off the others, and no text is cut. */
export function expectScreenRules(name: string, result: Awaited<ReturnType<typeof measureScreenRules>>) {
  expect(result.boxes.length, `${name} has a control`).toBeGreaterThan(0)
  expect(result.overlaps, `${name} controls overlap`).toEqual([])
  expect(result.cut, `${name} cut text`).toEqual([])
  expect(result.pageOverflowX, `${name} scrolls sideways`).toBeLessThanOrEqual(0)
  for (const box of result.boxes.filter((candidate) => !candidate.inline)) {
    expect(box.height, `${name}: ${box.name} height`).toBeGreaterThanOrEqual(44)
    expect(box.left, `${name}: ${box.name} left`).toBeGreaterThanOrEqual(0)
    expect(box.right, `${name}: ${box.name} right`).toBeLessThanOrEqual(result.view.width)
  }
}
