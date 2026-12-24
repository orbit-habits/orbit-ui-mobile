import { compileHabitRowStylesheet } from '@/__tests__/support/habit-row-standard-geometry'
import { render } from '@testing-library/react'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { afterAll, beforeAll, describe, it, vi } from 'vitest'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const rows = {
  'a habit with no time': { habit: createMockHabit({ id: 'plain', title: 'Read' }), meta: [] as string[], depth: 0 as const },
  'a habit with a time': { habit: createMockHabit({ id: 'timed', title: 'Read', dueTime: '09:00:00' }), meta: ['09:00'] as string[], depth: 0 as const },
  'a step': { habit: createMockHabit({ id: 'step', title: 'Read a page', parentId: 'plain' }), meta: [] as string[], depth: 1 as const },
} as const

describe('the rows of a selection in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => { stylesheet = await compileHabitRowStylesheet() })
  afterAll(async () => { vi.unstubAllGlobals(); await closeChrome(browserLaunch) }, 30_000)

  it.for(Object.keys(rows) as (keyof typeof rows)[])('puts the title of %s and its round check on one middle', async (name, { expect }) => {
    const { habit, meta, depth } = rows[name]
    const mounted = render(<div className="habit-panel">
      <HabitRow habit={habit} meta={[...meta]} depth={depth} child={depth > 0} structuralColumn selectMode
        actions={{ onEdit: vi.fn(), onLog: vi.fn(), onToggleSelection: vi.fn(), onEnterSelectMode: vi.fn() }} />
    </div>)
    const markup = mounted.container.innerHTML
    mounted.unmount()
    const page = await browser.newPage({ viewport: { width: 360, height: 640 } })
    try {
      const tokens = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!doctype html><style>${stylesheet}:root{${tokens}}body{margin:0;padding:16px}</style>${markup}`)
      const middles = await page.evaluate(() => {
        const middleOf = (element: Element) => { const box = element.getBoundingClientRect(); return box.top + box.height / 2 }
        const check = document.querySelector('[data-habit-row-control="selection"]')!
        const block = document.querySelector('[data-habit-row-title-block]')!
        const row = document.querySelector('[data-testid="habit-row"]') ?? check.parentElement!
        const title = block.firstElementChild!
        return { check: middleOf(check), block: middleOf(block), title: middleOf(title), row: middleOf(row), hasTitle: title.getBoundingClientRect().height > 0 }
      })
      expect(middles.hasTitle).toBe(true)
      expect(Math.abs(middles.block - middles.check), JSON.stringify(middles)).toBeLessThanOrEqual(2)
      if (meta.length === 0) expect(Math.abs(middles.title - middles.check), JSON.stringify(middles)).toBeLessThanOrEqual(2)
    } finally { await page.close() }
  })
})
