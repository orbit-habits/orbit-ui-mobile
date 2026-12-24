import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { ListRow } from '@/components/ui/list-row'
import { Badge } from '@/components/ui/badge'
import { BarChart3, Lock } from '@/components/ui/icons'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

describe('settings switch centres in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it('keeps locked Astra labels in their existing text block', async () => {
    const title = ptBR.profile.proactiveAstra.title
    const { container } = render(<div style={{ width: 364 }}>
      <ListRow title={title} icon={<Lock size={24} strokeWidth={2} />} compact textMode="label" chevron={false} onClick={() => {}}
        trailing={<Badge>Pro</Badge>} />
    </div>)
    const page = await browser.newPage()
    try {
      await page.setContent(`<style>${stylesheet}</style>${container.innerHTML}`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const textBlock = document.querySelector('[data-slot="list-row-title"]')!.parentElement!.getBoundingClientRect()
        const icon = document.querySelector('svg')!.getBoundingClientRect()
        return { height: textBlock.height, iconOffset: icon.top - textBlock.top }
      })
      expect(geometry.height).toBeLessThanOrEqual(32)
      expect(Math.abs(geometry.iconOffset)).toBeLessThanOrEqual(1)
    } finally { await page.close() }
  })

  for (const width of [412, 1280]) {
    it.each([ptBR.profile.analytics.title, ptBR.profile.proactiveAstra.title, ptBR.profile.aiSummary.title].flatMap((label) => [{ scale: 1, narrow: false }, { scale: 2, narrow: true }, { scale: 2, narrow: false }].map((scenario) => ({ label, ...scenario }))))(`aligns $label at ${width}px and text scale $scale with narrow=$narrow`, async ({ label, scale, narrow }) => {
      const title = ptBR.profile.analytics.title
      const { container } = render(<div style={{ width: narrow ? 288 : width - 48 }}>
        <ListRow textMode="label" title={title} icon={<BarChart3 size={24} />} toggle={{ checked: true, onChange: () => {} }} />
        {[ptBR.profile.proactiveAstra.title, ptBR.profile.aiSummary.title].map((label) => (
          <ListRow key={label} title={label} compact textMode="label" toggle={{ checked: true, onChange: () => {} }} />
        ))}
      </div>)
      const page = await browser.newPage()
      try {
        await page.setViewportSize({ width, height: 915 })
        await page.setContent(`<style>${stylesheet}html{font-size:${16 * scale}px}</style>${container.innerHTML}`)
        await loadAppFonts(page)
        const rows = await page.evaluate(() => Array.from(document.querySelectorAll('[role="switch"]')).map((control) => {
          const row = control.closest('[data-slot="list-row"]') ?? control.parentElement!.parentElement!
          const label = row.querySelector('[data-slot="list-row-title"], [data-slot="settings-row-label"]')!
          const labelBounds = label.getBoundingClientRect()
          const switchBounds = control.querySelector('[data-slot="switch-track"]')!.getBoundingClientRect()
          return { label: label.textContent, height: row.getBoundingClientRect().height, labelHeight: labelBounds.height,
            lineHeight: parseFloat(getComputedStyle(label).lineHeight), fontSize: parseFloat(getComputedStyle(label).fontSize),
            offset: labelBounds.top + labelBounds.height / 2 - switchBounds.top - switchBounds.height / 2,
            firstLineOffset: labelBounds.top + parseFloat(getComputedStyle(label).lineHeight) / 2 - switchBounds.top - switchBounds.height / 2,
            topOffset: labelBounds.top - switchBounds.top, switchHeight: switchBounds.height }
        }))
        expect(rows).toHaveLength(3)
        const matches = rows.filter((row) => row.label === label)
        expect(matches).toHaveLength(1)
        for (const row of matches) {
          expect(row.fontSize).toBe(17 * scale)
          expect(row.switchHeight).toBe(28)
          if (row.labelHeight <= row.lineHeight + 1) {
            expect.soft(Math.abs(row.offset), row.label).toBeLessThanOrEqual(1)
            if (scale === 1) expect.soft(row.height).toBe(52)
            else expect(row.height).toBeGreaterThanOrEqual(row.switchHeight)
          } else {
            expect(scale).toBe(2)
            expect(Math.abs(row.firstLineOffset), row.label).toBeLessThanOrEqual(1)
            expect(row.height).toBeGreaterThan(52)
          }
        }
      } finally { await page.close() }
    })
  }
})
