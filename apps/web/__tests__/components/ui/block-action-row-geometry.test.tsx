import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import pt from '@orbit/shared/i18n/pt-BR.json'
import { makeAgentOperationResult, makePendingAgentOperation, makeHeldHabitMessage } from '@orbit/shared/test-support/chat-fixtures'
import { TICKET_TASK_DESCRIPTION, TICKET_TASK_TITLE } from '@orbit/shared/test-support/pending-operation-preview-fixtures'
import { selectMessageOperationBlocks } from '@orbit/shared/chat'
import { daySummaryCardSchema } from '@orbit/shared/types/chat'
import { DaySummaryCard } from '@/components/chat/day-summary-card'
import { OperationOutcomes } from '@/components/chat/operation-outcomes'
import { PendingOperationCard } from '@/components/chat/pending-operation-card'
import { BlockFrame } from '@/components/ui/block-frame'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'
import { readControlHitArea } from '@/test-support/control-hit-area'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { timeZone: 'Pacific/Honolulu' } }) }))
vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (value: string) => value }) }))
vi.mock('@/hooks/use-habits', () => ({
  useHabits: () => ({ data: { habitsById: new Map() }, isPending: false, isError: false, isRefetchError: false }),
  useLogHabit: () => ({ mutate: vi.fn() }),
}))

vi.mock('@/hooks/use-habit-queries', () => {

return { useHabits: () => ({ data: { habitsById: new Map() }, isPending: false, isError: false, isRefetchError: false }) }
})

vi.mock('@/hooks/use-habit-logging', () => {

return { useLogHabit: () => ({ mutate: vi.fn() }) }
})

const summary = daySummaryCardSchema.parse({ date: '2026-09-29', due: 3, done: 2, completionRate: 67, overdueCount: 1, currentStreak: 4, surfaceId: 'today' })
const pending = makePendingAgentOperation({ capabilityId: 'habits.write', displayName: 'CreateHabit', riskClass: 'Low', confirmationRequirement: 'None', expiresAtUtc: '2099-01-01T00:00:00Z' })
const outcomes = selectMessageOperationBlocks(makeHeldHabitMessage({ pendingOperations: [], operations: [makeAgentOperationResult('UnsupportedByPolicy', 1)] })).outcomes

const cases = [412, 1280].flatMap(width => (['en', 'pt-BR'] as const).map(locale => ({ width, locale })))

describe('Block action row geometry in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(cases)('hugs lone actions and aligns preview pairs at $width in $locale', async ({ width, locale }) => {
    const messages = locale === 'en' ? en : pt
    const { container } = render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      <div style={{ width: Math.min(width, 600), padding: 16 }}>
        <OperationOutcomes outcomes={outcomes} />
        <DaySummaryCard daySummary={summary} />
        <PendingOperationCard pendingOperation={pending} onConfirmExecute={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} />
      </div>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      const rows = await page.locator('[data-action-row]').evaluateAll(footers => footers.map(footer => {
        const frame = footer.closest('section')!
        const frameStyle = getComputedStyle(frame)
        const contentEnd = frame.getBoundingClientRect().right - parseFloat(frameStyle.paddingRight) - parseFloat(frameStyle.borderRightWidth)
        const pills = [...footer.querySelectorAll<HTMLButtonElement>('.orbit-pill-action')].map(pill => {
          const bounds = pill.getBoundingClientRect()
          const style = getComputedStyle(pill)
          const children = [...pill.children].map(child => child.getBoundingClientRect().width)
          const intrinsicWidth = !pill.textContent.trim() ? 44 : Math.max(parseFloat(style.minWidth) || 0, children.reduce((sum, child) => sum + child, 0) + Math.max(0, children.length - 1) * parseFloat(style.columnGap) + parseFloat(style.paddingLeft) + parseFloat(style.paddingRight))
          return { width: bounds.width, intrinsicWidth, top: bounds.top, height: bounds.height, left: bounds.left, right: bounds.right, variant: pill.dataset.variant }
        })
        return { contentEnd, pills }
      }))
      expect(rows.map(row => row.pills.length)).toEqual([1, 0, 2])
      for (const control of await page.locator('[data-action-row] .orbit-pill-action').all()) {
        await control.evaluate(element => element.scrollIntoView({ block: 'center' }))
        const hit = await control.evaluate(readControlHitArea)
        expect(hit.width).toBeGreaterThanOrEqual(48)
        expect(hit.height).toBeGreaterThanOrEqual(48)
        expect(hit.checks).toEqual([true, true, true, true])
      }
      for (const row of rows.filter(row => row.pills.length)) {
        for (const pill of row.pills) {
          expect(Math.abs(pill.width - pill.intrinsicWidth)).toBeLessThanOrEqual(1)
          expect(pill.height).toBe(44)
        }
        expect(Math.abs(row.pills.at(-1)!.right - row.contentEnd)).toBeLessThanOrEqual(0.5)
      }
      const [reject, approve] = rows[2]!.pills
      expect(reject!.variant).toBe('ghost')
      expect(approve!.variant).not.toBe('ghost')
      expect(Math.abs(reject!.top - approve!.top)).toBeLessThanOrEqual(0.5)
      expect(approve!.left - reject!.right).toBeCloseTo(12, 1)
      expect(approve!.height).toBe(reject!.height)
    } finally { await page.close() }
  })

  it.each(cases)('keeps fitting acting rows on one line and wraps overflowing settled rows at $width in $locale', async ({ width, locale }) => {
    const messages = locale === 'en' ? en : pt
    const shortItems = [{ id: 'due', label: messages.chat.daySummary.overdue, control: <span>3</span> }]
    const settledItems = [
      ...shortItems,
      { id: 'long', wrapLabel: true, wrapMeta: true, label: TICKET_TASK_TITLE, meta: TICKET_TASK_DESCRIPTION, control: <span>{messages.chat.action.open}</span> },
    ]
    const { container } = render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      <div style={{ width: Math.min(width, 600), padding: 16 }}>
        <BlockFrame state="acting" title={messages.chat.daySummary.title} items={shortItems} />
        <BlockFrame state="acting" title={messages.chat.daySummary.title} items={settledItems} stackSettledRows />
      </div>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      const rows = await page.locator('[data-status="acting"]').evaluateAll(elements => elements.map(row => {
        const style = getComputedStyle(row)
        const bounds = row.getBoundingClientRect()
        const words = row.firstElementChild!.getBoundingClientRect()
        const trailing = row.lastElementChild!.getBoundingClientRect()
        return {
          wrap: style.flexWrap,
          rowInner: bounds.width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
          contentEnd: bounds.right - parseFloat(style.paddingRight),
          wordsWidth: words.width,
          wordsBottom: words.bottom,
          wordsCenter: words.top + words.height / 2,
          trailingTop: trailing.top,
          trailingRight: trailing.right,
          trailingCenter: trailing.top + trailing.height / 2,
        }
      }))
      expect(rows.map(row => row.wrap)).toEqual(['nowrap', 'wrap', 'wrap'])
      expect(Math.abs(rows[0]!.wordsCenter - rows[0]!.trailingCenter)).toBeLessThanOrEqual(1)
      expect(Math.abs(rows[1]!.wordsCenter - rows[1]!.trailingCenter)).toBeLessThanOrEqual(1)
      expect(rows[1]!.trailingRight).toBeCloseTo(rows[1]!.contentEnd, 1)
      expect(rows[2]!.wordsWidth).toBeCloseTo(rows[2]!.rowInner, 1)
      expect(rows[2]!.trailingTop).toBeGreaterThanOrEqual(rows[2]!.wordsBottom)
      expect(rows[2]!.trailingRight).toBeCloseTo(rows[2]!.contentEnd, 1)
    } finally { await page.close() }
  })

  it.each(cases)('keeps the security handoff on a full line at $width in $locale', async ({ width, locale }) => {
    const messages = locale === 'en' ? en : pt
    const { container } = render(<NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
      <div style={{ width, padding: 16 }}>
        <PendingOperationCard pendingOperation={{ ...pending, riskClass: 'High', confirmationRequirement: 'StepUp' }} onConfirmExecute={vi.fn()} onPrepareStepUp={vi.fn()} onVerifyStepUp={vi.fn()} />
      </div>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style><div class="dark">${container.innerHTML}</div>`)
      await loadAppFonts(page)
      const geometry = await page.locator('.orbit-step-up').evaluate(handoff => {
        const frame = handoff.parentElement!.closest('section')!
        const style = getComputedStyle(frame)
        const frameBounds = frame.getBoundingClientRect()
        const bounds = handoff.getBoundingClientRect()
        return { left: bounds.left, right: bounds.right, contentStart: frameBounds.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth), contentEnd: frameBounds.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth) }
      })
      expect(geometry.left).toBeCloseTo(geometry.contentStart, 1)
      expect(geometry.right).toBeCloseTo(geometry.contentEnd, 1)
    } finally { await page.close() }
  })
})
