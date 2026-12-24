import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { vi } from 'vitest'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from './app-fonts'
import type { Browser } from './chromium'

export const FLOW_WIDTHS = [320, 360, 384, 412] as const
export const FLOW_LOCALES = ['pt-BR', 'en'] as const
export const FLOW_HEIGHT = 915

/** The app stylesheet, compiled once for a suite. */
export async function compileAppStylesheet(): Promise<string> {
  const source = resolve('app/globals.css')
  return (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
}

/** The viewport queries of a still render at one width: reduced motion on, and each `min-width` query answered by the width. */
export function stubViewportMedia(width: number): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('prefers-reduced-motion') || width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Number.POSITIVE_INFINITY),
    media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(),
  }))
}

export interface FlowAction {
  label: string
  variant: string | null
  width: number
  /** How far the action runs past the box that holds it: the desk, or the row of ways when there is no desk. Zero when it sits inside. */
  outside: number
  /** The distance between the centre line of the action and the centre line of the first action of its row of ways. */
  lineOffset: number
}

/**
 * Lays the markup out in Chromium at one width and reads every pill action of the sentence screen: its width, its place inside the desk and its line.
 * At 1024 and above an action hugs its label, at most 360 wide, inside its desk, on the line of its neighbors.
 */
export async function measureFlowActions(browser: Browser, stylesheet: string, width: number, markup: string, height = FLOW_HEIGHT): Promise<FlowAction[]> {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height } })
  try {
    const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><body style="margin:0"><div class="flex h-dvh flex-col">${markup}</div></body></html>`)
    await loadAppFonts(page)
    return await page.evaluate(() => {
      const centreY = (rect: DOMRect) => (rect.top + rect.bottom) / 2
      return [...document.querySelectorAll<HTMLElement>('[data-screen="sentence"] button[data-variant]')].filter((button) => button.textContent.trim()).map((button) => {
        const rect = button.getBoundingClientRect()
        const row = button.closest('[data-scene="ways"]')
        const box = (button.closest('[data-scene="desk"]') ?? row ?? button).getBoundingClientRect()
        const first = row?.querySelector<HTMLElement>('button[data-variant]') ?? button
        return {
          label: button.textContent.trim(), variant: button.getAttribute('data-variant'), width: rect.width,
          outside: Math.max(0, box.left - rect.left, rect.right - box.right, box.top - rect.top, rect.bottom - box.bottom),
          lineOffset: Math.abs(centreY(rect) - centreY(first.getBoundingClientRect())),
        }
      })
    })
  } finally { await page.close() }
}
