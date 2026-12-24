import { expect, type Page } from '@playwright/test'

const MIN_TARGET_HEIGHT = 44

export async function expectSentenceFits(page: Page, minWords: number) {
  await page.evaluate(() => document.fonts.ready)
  const words = page.locator('[data-screen="sentence"] [data-sentence-word]')
  await expect(words.first()).toBeVisible()
  expect(await words.count(), 'the sentence holds its words').toBeGreaterThanOrEqual(minWords)
  const measured = await words.evaluateAll((elements) => elements.map((word) => {
    const label = word.textContent.trim()
    const textRects: DOMRect[] = []
    const walker = document.createTreeWalker(word, NodeFilter.SHOW_TEXT)
    while (walker.nextNode()) {
      const range = document.createRange()
      range.selectNodeContents(walker.currentNode)
      textRects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0))
    }
    const boxes = [...word.getClientRects()].filter((rect) => rect.width > 0)
    const clips: DOMRect[] = []
    for (let ancestor = word.parentElement; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor)
      if (['hidden', 'clip'].includes(style.overflowX) || ['hidden', 'clip'].includes(style.overflowY)) clips.push(ancestor.getBoundingClientRect())
    }
    const viewport = { width: document.documentElement.clientWidth }
    return {
      label,
      shown: textRects.length > 0 && textRects.every((rect) => clips.every((clip) =>
        rect.left >= clip.left - 1 && rect.right <= clip.right + 1 && rect.top >= clip.top - 1 && rect.bottom <= clip.bottom + 1)),
      inside: boxes.length > 0 && boxes.every((rect) => rect.left >= -1 && rect.right <= viewport.width + 1),
      lowest: Math.min(...boxes.map((rect) => rect.height)),
    }
  }))
  expect(measured.filter((word) => !word.label), 'each word has a label').toEqual([])
  expect(measured.filter((word) => !word.shown).map((word) => word.label), 'each word shows its whole label').toEqual([])
  expect(measured.filter((word) => !word.inside).map((word) => word.label), 'each word stands inside the window').toEqual([])
  expect(measured.filter((word) => word.lowest < MIN_TARGET_HEIGHT - 0.5).map((word) => `${word.label}: ${word.lowest}`), 'each word is 44 or more high').toEqual([])
  const side = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(side, 'the page has no side scroll').toBeLessThanOrEqual(0)
}
