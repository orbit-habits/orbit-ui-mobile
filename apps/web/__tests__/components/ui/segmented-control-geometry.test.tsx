import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { INTERACTION_FILL_CLEARANCE } from '@orbit/shared/theme'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { measureSplitSegmentWords, mountMeasuredSegmentedControls } from '@/__tests__/support/segmented-control-geometry'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

let launch: BrowserLaunch | undefined
let browser: Browser
let stylesheet: string
registerChromeLaunchHook(beforeAll, async (pending) => { launch = pending; browser = await pending })
beforeAll(async () => {
  const source = resolve(process.cwd(), 'app/globals.css')
  stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
})
afterAll(async () => { await closeChrome(launch) }, 30_000)

it.each(['en', 'pt-BR'])('settles at the fractional fit boundary after shrinking accessibility text in %s', async (locale) => {
  const messages = locale === 'en' ? en : ptBR
  const options = [
    { value: 'today', label: messages.habits.viewToday },
    { value: 'all', label: messages.habits.viewAll },
    { value: 'general', label: messages.habits.viewGeneral },
  ] as const
  const { container } = render(<div data-segment-slot="" style={{ width: 380 }}><SegmentedControl label="Views" options={options} value="today" onChange={vi.fn()} /></div>)
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
  try {
    await page.setContent(`<style>${stylesheet} :root { font-size:32px; --orbit-space-4:0.25rem; --orbit-space-8:0.5rem; } body { margin:0; padding:16px; }</style>${container.innerHTML}`)
    await loadAppFonts(page)
    await mountMeasuredSegmentedControls(page)
    const geometry = await page.evaluate(async () => {
      document.documentElement.style.fontSize = '16.01px'
      const control = document.querySelector('[data-segmented-control]')!
      const widthOf = (line: Element) => line.lastElementChild!.getBoundingClientRect().right - line.firstElementChild!.getBoundingClientRect().left
      const wordsWidth = (line: Element) => {
        const range = document.createRange()
        range.setStartBefore(line.firstElementChild!.firstChild!)
        range.setEndAfter(line.lastElementChild!.lastChild!)
        return range.getBoundingClientRect().width
      }
      const required = widthOf(control.querySelector('[data-view-measure]')!)
      const available = Math.ceil(required)
      document.querySelector<HTMLElement>('[data-segment-slot]')!.style.width = `${available}px`
      const samples = []
      for (let frame = 0; frame < 30; frame++) {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        const group = control.querySelector('[role="radiogroup"]')
        samples.push({ folded: !group, smaller: group?.classList.contains('k-less') ?? false, width: control.getBoundingClientRect().width, trackWidth: group ? wordsWidth(group) : undefined })
      }
      return { samples, required, available }
    })
    const transitions = geometry.samples.filter((sample, index) => index > 0 && sample.folded !== geometry.samples[index - 1]!.folded)
    expect(transitions.length, JSON.stringify(geometry)).toBeLessThanOrEqual(1)
    for (const sample of geometry.samples.slice(3)) {
      expect(sample.folded).toBe(false)
      expect(sample.smaller, 'the large words keep their size when they fit').toBe(false)
      expect(sample.width).toBe(geometry.available)
      expect(sample.trackWidth).toBeCloseTo(geometry.required, 1)
      expect(sample.trackWidth).toBeLessThan(geometry.available)
    }
    expect(await page.evaluate(measureSplitSegmentWords)).toEqual([])
  } finally { cleanup(); await page.close() }
})
