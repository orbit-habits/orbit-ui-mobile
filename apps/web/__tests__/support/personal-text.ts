import { vi } from 'vitest'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from './app-fonts'
import type { Browser } from './chromium'

export function personalText(text: string | RegExp) {
  const matches = (value: string) => typeof text === 'string' ? value.replace(/\s+/gu, ' ').trim() === text.replace(/\s+/gu, ' ').trim() : text.test(value)
  return (content: string, element: Element | null) => {
    if (element?.hasAttribute('data-personal-text')) return matches(element.textContent)
    return !element?.closest('[data-personal-text]') && matches(content)
  }
}

export function measureClampedPersonalText() {
  const scrollHeight = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-personal-text') ? 60 : 0
  })
  const clientHeight = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.hasAttribute('data-personal-text') ? 40 : 0
  })
  return () => { scrollHeight.mockRestore(); clientHeight.mockRestore() }
}

export interface PersonalTextFit {
  fit: string | null
  lines: number
  left: number
  right: number
  columnLeft: number
  columnRight: number
}

export async function measurePersonalTextFit(browser: Browser, stylesheet: string, width: number, markup: string): Promise<PersonalTextFit[]> {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: 915 } })
  try {
    const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0"><div data-fit-column="" class="flex flex-col px-4">${markup}</div></body></html>`)
    await loadAppFonts(page)
    return await page.evaluate(() => {
      const column = document.querySelector('[data-fit-column]')!.getBoundingClientRect()
      return [...document.querySelectorAll('[data-personal-text]')].map((text) => {
        const rect = text.getBoundingClientRect()
        const lineHeight = parseFloat(getComputedStyle(text).lineHeight)
        return { fit: text.getAttribute('data-fit'), lines: Math.round(rect.height / lineHeight), left: rect.left, right: rect.right, columnLeft: column.left + 16, columnRight: column.right - 16 }
      })
    })
  } finally { await page.close() }
}
