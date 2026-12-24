import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { createMockGoal } from '@orbit/shared/__tests__/factories'
import type { FlowStepView } from '@orbit/shared/contracts/flow'
import type { ChecklistTemplate } from '@orbit/shared/types/checklist-template'
import type { Goal } from '@orbit/shared/types/goal'
import type { ChecklistItem } from '@orbit/shared/types/habit'
import { DeskStep } from '@/__tests__/support/desk-step-frame'
import { useChecklistStepView } from '@/components/habits/flow-steps/checklist-step'
import { useGoalLinkStepView } from '@/components/habits/flow-steps/goal-link-step'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { readExpandedControlGeometry } from '@/e2e/layout/expanded-control-geometry'

const state = vi.hoisted(() => ({ locale: 'pt-BR' as 'en' | 'pt-BR', templates: [] as ChecklistTemplate[], goals: [] as Goal[] }))

vi.mock('next-intl', async (importOriginal) => {
  const actual = await importOriginal<typeof import('next-intl')>()
  return { ...actual, useLocale: () => state.locale, useTranslations: () => actual.createTranslator({ locale: state.locale, messages: state.locale === 'en' ? en : ptBR }) }
})
vi.mock('@/lib/posthog', () => ({ captureGuidedFlowEvent: vi.fn() }))
vi.mock('@/hooks/use-checklist-templates', () => ({
  useChecklistTemplates: () => ({ data: state.templates, isLoading: false }),
  useCreateChecklistTemplate: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteChecklistTemplate: () => ({ mutate: vi.fn() }),
}))
vi.mock('@/components/habits/use-linkable-goals', () => ({ useLinkableGoals: () => ({ data: state.goals }) }))
vi.mock('@/components/goals/create-goal-sheet', () => ({ CreateGoalSheet: () => null }))

const HEIGHT = 780
const noop = () => {}

function StepFlow({ view }: Readonly<{ view: FlowStepView }>) {
  return <div style={{ height: HEIGHT, display: 'flex', flexDirection: 'column' }}><DeskStep view={view} /></div>
}

function ChecklistStep({ items = [] }: Readonly<{ items?: ChecklistItem[] }>) {
  return <StepFlow view={useChecklistStepView({ items, onItemsChange: noop, onContinue: noop })} />
}

function GoalStep() {
  return <StepFlow view={useGoalLinkStepView({ habitTitle: 'Ler', selectedGoalIds: [], atGoalLimit: false, onToggleGoal: noop, onContinue: noop })} />
}

const steps = { checklist: ChecklistStep, goals: GoalStep }
const cases = (['pt-BR', 'en'] as const).flatMap((locale) => [320, 360, 384, 412].flatMap((width) =>
  (Object.keys(steps) as (keyof typeof steps)[]).map((step) => ({ locale, width, step }))))

describe('checklist and goal steps desk in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('holds the $step desk flush at the bottom, across the window, with every control inside it at $width px in $locale', async ({ locale, width, step }) => {
    state.locale = locale
    state.templates = []
    state.goals = [createMockGoal({ id: 'g1', title: 'Ler 12 livros' }), createMockGoal({ id: 'g2', title: 'Correr 100 km' })]
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || width >= Number(query.match(/min-width: (\d+)px/)?.[1]), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const Step = steps[step]
    const view = render(<Step />)
    const page = await browser.newPage({ reducedMotion: 'reduce', viewport: { width, height: HEIGHT } })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><style>*{animation:none!important;transition:none!important}</style><body style="margin:0">${view.container.innerHTML}</body></html>`)
      await loadAppFonts(page)
      const geometry = await page.evaluate(() => {
        const desk = document.querySelector('[data-scene="desk"]')!.getBoundingClientRect()
        const controls = [...document.querySelectorAll('[data-scene="desk"] :is(button, input)')].map((node) => node.getBoundingClientRect()).filter((box) => box.width > 0)
        return { desk: { left: desk.left, right: desk.right, top: desk.top, bottom: desk.bottom }, outside: controls.filter((box) => box.left < 0 || box.right > innerWidth).length, controls: controls.length, sideways: document.documentElement.scrollWidth - innerWidth, height: innerHeight }
      })
      expect(Math.abs(geometry.desk.left), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
      expect(Math.abs(geometry.desk.right - width), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
      expect(Math.abs(geometry.desk.bottom - geometry.height), JSON.stringify(geometry)).toBeLessThanOrEqual(1)
      expect(geometry.desk.top, 'the sentence keeps its room above the desk').toBeGreaterThan(geometry.height * 0.2)
      expect(geometry.controls, JSON.stringify(geometry)).toBeGreaterThan(2)
      expect(geometry.outside, JSON.stringify(geometry)).toBe(0)
      expect(geometry.sideways, JSON.stringify(geometry)).toBeLessThanOrEqual(0)
    } finally { await page.close(); view.unmount(); vi.unstubAllGlobals() }
  })

  const twelveItems = Array.from({ length: 12 }, (_, index) => ({ text: `Step ${index + 1}`, isChecked: false }))

  it('keeps 0px vertical overlap between clear and add row with 12 items scrolled to the end at 320, 412 and 1440 in pt-BR and en, and wraps at 320 and 200% text', async () => {
    const page = await browser.newPage({ reducedMotion: 'reduce' })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
      for (const locale of ['pt-BR', 'en'] as const) {
        state.locale = locale
        for (const width of [320, 412, 1440] as const) {
          const height = width >= 1024 ? 900 : HEIGHT
          vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') || width >= Number(query.match(/min-width: (\d+)px/)?.[1]), addEventListener: vi.fn(), removeEventListener: vi.fn() }))
          const view = render(<div style={{ height, display: 'flex', flexDirection: 'column' }}>
            <ChecklistStep items={twelveItems} />
          </div>)
          await page.setViewportSize({ width, height })
          await page.setContent(`<!DOCTYPE html><html class="dark" style="${theme}"><style>${stylesheet}</style><style>*{animation:none!important;transition:none!important}</style><body style="margin:0">${view.container.innerHTML}</body></html>`)
          view.unmount()
          vi.unstubAllGlobals()
          await loadAppFonts(page)
          const clearButton = page.locator('[data-checklist-header] button')
          const addRowLocator = page.locator('[data-checklist-add-row]')
          const topClear = await clearButton.evaluate(readExpandedControlGeometry)
          const topAdd = await addRowLocator.evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom } })
          const topOverlap = Math.max(0, Math.min(topClear.bottom, topAdd.bottom) - Math.max(topClear.top, topAdd.top))
          const scrollMetrics = await page.evaluate(() => {
            const scroll = document.querySelector<HTMLElement>('[data-scene="desk"]')!
            const overflows = scroll.scrollHeight > scroll.clientHeight
            scroll.scrollTop = scroll.scrollHeight
            return { overflows, scrollTop: scroll.scrollTop, scrollBottom: scroll.getBoundingClientRect().bottom }
          })
          const endClear = await clearButton.evaluate(readExpandedControlGeometry)
          const endLayout = await page.evaluate(() => {
            const header = document.querySelector<HTMLElement>('[data-checklist-header]')!
            const count = header.querySelector<HTMLElement>('span')!
            const clear = header.querySelector<HTMLButtonElement>('button')!
            const addRow = document.querySelector<HTMLElement>('[data-checklist-add-row]')!
            const addField = addRow.querySelector<HTMLElement>('[data-focus-perimeter]')!
            const headerBox = header.getBoundingClientRect()
            const clearBox = clear.getBoundingClientRect()
            const rowBox = addRow.getBoundingClientRect()
            return {
              rowTop: rowBox.top,
              rowBottom: rowBox.bottom,
              startDelta: Math.abs(count.getBoundingClientRect().left - addField.getBoundingClientRect().left),
              endDelta: Math.abs(clearBox.right - rowBox.right),
              centreDelta: Math.abs((clearBox.top + clearBox.bottom) / 2 - (headerBox.top + headerBox.bottom) / 2),
              fontSize: Number.parseFloat(getComputedStyle(count).fontSize),
            }
          })
          const endOverlap = Math.max(0, Math.min(endClear.bottom, endLayout.rowBottom) - Math.max(endClear.top, endLayout.rowTop))
          const where = `${locale} ${width}px`
          expect(topOverlap, where).toBe(0)
          expect(endOverlap, where).toBe(0)
          expect(scrollMetrics.overflows, where).toBe(true)
          expect(scrollMetrics.scrollTop, where).toBeGreaterThan(0)
          expect(endLayout.rowBottom, where).toBeLessThanOrEqual(scrollMetrics.scrollBottom + 1)
          expect(endLayout.startDelta, where).toBe(0)
          expect(endLayout.endDelta, where).toBe(0)
          expect(endLayout.centreDelta, where).toBeLessThanOrEqual(0.5)
          expect(endLayout.fontSize, where).toBe(12)
          if (width === 320) {
            await page.evaluate(async () => {
              document.documentElement.style.fontSize = '32px'
              await Promise.all(document.getAnimations().map((animation) => animation.finished))
              await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
            })
            const zoomed = await page.evaluate(() => {
              const root = Number.parseFloat(getComputedStyle(document.documentElement).fontSize)
              const header = document.querySelector<HTMLElement>('[data-checklist-header]')!
              const count = header.querySelector<HTMLElement>('span')!
              const clear = header.querySelector<HTMLButtonElement>('button')!
              const linesOf = () => {
                const range = document.createRange()
                range.selectNodeContents(count)
                return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
              }
              const fit = {
                fontSize: Number.parseFloat(getComputedStyle(count).fontSize),
                lines: linesOf(),
                endDelta: Math.abs(clear.getBoundingClientRect().right - header.getBoundingClientRect().right),
              }
              count.textContent = `${count.textContent} (${count.textContent} / ${count.textContent})`
              const wrapped = {
                lines: linesOf(),
                endDelta: Math.abs(clear.getBoundingClientRect().right - header.getBoundingClientRect().right),
                gap: clear.getBoundingClientRect().left - count.getBoundingClientRect().right,
              }
              return { root, fit, wrapped }
            })
            expect(zoomed.root, where).toBe(32)
            expect(zoomed.fit, where).toEqual({ fontSize: 24, lines: 1, endDelta: 0 })
            expect(zoomed.wrapped.lines, where).toBeGreaterThanOrEqual(2)
            expect(zoomed.wrapped.endDelta, where).toBe(0)
            expect(zoomed.wrapped.gap, where).toBeGreaterThanOrEqual(8)
          }
        }
      }
    } finally { await page.close(); vi.unstubAllGlobals() }
  })
})
