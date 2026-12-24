import type { Page } from 'playwright-core'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from './app-fonts'
import type { Browser } from './chromium'

export const RULE_WIDTHS = [320, 360, 412] as const
export const RULE_LOCALES = ['en', 'pt-BR'] as const
export const RULE_HEIGHT = 640

export interface ControlRuleOptions {
  /** The smallest distance between a control and the side of the window. */
  margin?: number
  height?: number
  mode?: 'light' | 'dark'
}

function documentOf(stylesheet: string, markup: string, mode: 'light' | 'dark') {
  const theme = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
  return `<!DOCTYPE html><html class="${mode === 'dark' ? 'dark' : ''}" style="${theme}"><style>${stylesheet}</style><body style="margin:0"><div class="flex h-dvh flex-col">${markup}</div></body></html>`
}

/**
 * Lays the markup out in Chromium and returns each place where a rule of the controls breaks: a control below 44 by 44
 * (a word of a sentence needs only the height of its own line), outside the margin, under another control (the words of one sentence share lines, so their boxes are not compared), or a word that a box cuts.
 */
export async function controlRuleProblems(browser: Browser, stylesheet: string, width: number, markup: string, options: ControlRuleOptions = {}): Promise<string[]> {
  const page = await openRulePage(browser, stylesheet, width, markup, options)
  try { return await readControlProblems(page, options.margin ?? 8) } finally { await page.close() }
}

/** The page in Chromium with its fonts and theme, for a test that needs more than one read. */
export async function openRulePage(browser: Browser, stylesheet: string, width: number, markup: string, options: ControlRuleOptions = {}): Promise<Page> {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: options.height ?? RULE_HEIGHT } })
  await page.setContent(documentOf(stylesheet, markup, options.mode ?? 'dark'))
  await loadAppFonts(page)
  return page
}

export function readControlProblems(page: Page, margin: number): Promise<string[]> {
  return page.evaluate((side) => {
    const TARGET = 43.5
    const selector = 'button, a[href], input, textarea, select, [role="button"], [role="radio"], [role="switch"], [role="checkbox"], [role="tab"], [role="menuitem"], [role="link"]'
    const viewWidth = document.documentElement.clientWidth
    const seen = (element: Element) => {
      const style = getComputedStyle(element)
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false
      if (element.closest('[aria-hidden="true"], [inert]')) return false
      const rect = element.getBoundingClientRect()
      return rect.width > 1 && rect.height > 1
    }
    const nameOf = (element: Element) => (element.getAttribute('aria-label') || element.textContent.trim() || element.tagName).slice(0, 40)
    const isControl = (element: HTMLElement) => {
      if (!seen(element)) return false
      const outer = element.parentElement?.closest(selector)
      return !outer || !seen(outer) || element.matches('input, textarea')
    }
    const boxes = [...document.querySelectorAll<HTMLElement>(selector)].filter(isControl).flatMap((element) => {
      const name = nameOf(element)
      if (!element.hasAttribute('data-sentence-word')) return [{ element, name, rect: element.getBoundingClientRect(), word: false, line: 0, text: [] as DOMRect[] }]
      const lineHeight = Number.parseFloat(getComputedStyle(element).lineHeight) || TARGET
      const range = document.createRange()
      range.selectNodeContents(element)
      const text = [...range.getClientRects()].filter((rect) => rect.width > 0)
      return [...element.getClientRects()].filter((rect) => rect.width > 1).map((rect) => ({ element, name, rect, word: true, line: lineHeight, text }))
    })
    const marginOf = (element: HTMLElement) => {
      if (element.closest('[data-slot="top-bar"], [data-top-bar], header')) return 0
      return element.matches('input, textarea, select, button[data-variant]') ? side * 2 : side / 2
    }
    const edgeProblems = () => boxes.flatMap(({ element, name, rect, word, line, text }) => {
      const least = marginOf(element)
      const found: string[] = []
      const sides = word ? text : [rect]
      for (const box of sides) if (box.left < least - 0.5 || box.right > viewWidth - least + 0.5) found.push(`${name}: outside the margin (${Math.round(box.left)} to ${Math.round(box.right)} of ${viewWidth})`)
      if (word ? rect.height < line - 1.5 : rect.width < TARGET || rect.height < TARGET) found.push(`${name}: target ${Math.round(rect.width)} by ${Math.round(rect.height)}`)
      return found
    })
    const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
    const coverProblems = () => boxes.flatMap((a, index) => boxes.slice(index + 1)
      .filter((b) => !(a.word && b.word) && a.element !== b.element && !a.element.contains(b.element) && !b.element.contains(a.element) && overlap(a.rect, b.rect))
      .map((b) => `${a.name} covers ${b.name}`))
    const hasText = (element: Element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
    const cutProblems = (element: HTMLElement) => {
      const style = getComputedStyle(element)
      const own = nameOf(element)
      const found: string[] = []
      if (style.overflowX !== 'visible' && element.scrollWidth > element.clientWidth + 1) found.push(`${own}: a word is cut at the side (${element.scrollWidth} in ${element.clientWidth})`)
      if (style.overflowY !== 'visible' && element.scrollHeight > element.clientHeight + 1 && style.webkitLineClamp !== 'none') found.push(`${own}: a line is cut (${element.scrollHeight} in ${element.clientHeight})`)
      const range = document.createRange()
      range.selectNodeContents(element)
      for (const line of range.getClientRects()) if (line.width > 0 && (line.left < -0.5 || line.right > viewWidth + 0.5)) found.push(`${own}: a word leaves the window (${Math.round(line.left)} to ${Math.round(line.right)} of ${viewWidth})`)
      return found
    }
    const textProblems = () => [...document.querySelectorAll<HTMLElement>('body *')].filter((element) => seen(element) && hasText(element)).flatMap(cutProblems)
    return [...new Set([...edgeProblems(), ...coverProblems(), ...textProblems()])]
  }, margin)
}
