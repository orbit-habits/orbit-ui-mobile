import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import type { Page } from '@playwright/test'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { CalendarSyncEvent } from '@orbit/shared'
import { makePickListLayoutBlock } from '@orbit/shared/test-support/choice-layout-fixtures'
import en from '@orbit/shared/i18n/en.json'
import { ListRow } from '@/components/ui/list-row'
import { CalendarSyncEventRow } from '@/components/calendar-sync/calendar-sync-event-row'
import { PickListBlock } from '@/components/chat/pick-list-block'
import { HabitBlockRow } from '@/components/chat/habit-block-row'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('@/hooks/use-time-format', () => ({ useTimeFormat: () => ({ displayTime: (time: string) => time }) }))

const event: CalendarSyncEvent = {
  id: 'event', title: 'Weekly planning', calendarName: 'Work calendar', description: 'Review every step.',
  startDate: '2026-07-01', startTime: '09:00', endTime: '10:00', isRecurring: false, recurrenceRule: null, reminders: [],
}

function ImportEventRow() {
  const t = useTranslations()
  return <CalendarSyncEventRow event={event} weekStartDay={1} selected={false} isReviewMode suggestionId="suggestion" dismissPending={false}
    onToggle={vi.fn()} onDismiss={vi.fn()} t={t} />
}

interface Surface {
  name: string
  element: () => ReactElement
  parent: string
  body: string
  nested: string
  title: string
  paint?: string
}

const surfaces: Surface[] = [
  {
    name: 'list row with a trailing action',
    element: () => <ListRow title="Morning run" description="Every weekday" onClick={vi.fn()} action={{ icon: 'trash', label: 'Remove row', onPress: vi.fn() }} />,
    parent: '[data-slot="list-row"]',
    body: '[data-slot="list-row-body"]',
    nested: 'button:not([data-slot="list-row-body"])',
    title: '[data-slot="list-row-title"]',
  },
  {
    name: 'calendar import event row',
    element: () => <ImportEventRow />,
    parent: '[data-calendar-event-row]',
    body: '.k-open',
    nested: '.k-ib',
    title: 'b',
  },
  {
    name: 'Astra habit block row with a nested check',
    element: () => <PickListBlock block={makePickListLayoutBlock('en')} />,
    parent: '[data-habit-block-row]',
    body: '[data-slot="list-row-body"]',
    nested: '[data-habit-row-control="check"]',
    title: '.cv-row-label',
    paint: '[data-habit-check]',
  },
]

function readRow(selectors: { parent: string; title: string; nested?: string; paint?: string }) {
  const parent = document.querySelector(selectors.parent)!
  const transparent = (color: string) => /^(transparent|rgba\([^)]*,\s*0\))$/.test(color)
  const paints = [null, '::before', '::after'].filter((pseudo) => {
    const style = getComputedStyle(parent, pseudo)
    return (!pseudo || !['none', 'normal'].includes(style.content)) && (!transparent(style.backgroundColor) || style.backgroundImage !== 'none' || style.boxShadow !== 'none')
  })
  const title = parent.querySelector(selectors.title) ?? parent
  const hovered = selectors.nested ? parent.querySelector(`${selectors.nested}:hover`) : null
  const face = hovered && selectors.paint ? hovered.querySelector(selectors.paint) ?? hovered : hovered
  const scale = (element: Element) => { const matrix = getComputedStyle(element).transform; return matrix === 'none' ? 1 : Number.parseFloat(matrix.slice(7)) }
  return {
    paints, underlined: getComputedStyle(title).textDecorationLine.includes('underline'),
    plate: face ? [getComputedStyle(face).backgroundColor, getComputedStyle(face, '::before').backgroundColor].find((color) => !transparent(color)) ?? null : null,
    rowOpacity: Number.parseFloat(getComputedStyle(parent).opacity),
    nestedFeedback: face ? Math.min(Number.parseFloat(getComputedStyle(face).opacity), scale(face)) : null,
  }
}

function readText(parentSelector: string) {
  const parent = document.querySelector(parentSelector)!
  const probe = (color: string) => {
    const span = document.createElement('span')
    span.style.color = color
    parent.append(span)
    const value = getComputedStyle(span).color
    span.remove()
    return value
  }
  return { secondary: probe('var(--fg-3)'), tertiary: probe('var(--fg-3)') }
}

async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))
}

describe('one active fill for a nested control in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    const chat = resolve('components/chat/chat.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
      + (await postcss([tailwind()]).process(readFileSync(chat, 'utf8'), { from: chat })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  async function openSurface(element: ReactElement, mode: 'dark' | 'light') {
    const markup = renderToStaticMarkup(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC"><main style={{ padding: 24, maxWidth: 412 }}>{element}</main></NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion: 'reduce' })
    const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<html class="${mode}" style="${variables}"><style>${stylesheet} *, *::before, *::after { transition: none !important }</style>${markup}</html>`)
    await page.mouse.move(0, 0)
    await settle(page)
    return page
  }

  it.each((['dark', 'light'] as const).flatMap((mode) => surfaces.map((surface) => ({ ...surface, mode }))))('keeps the $name at rest under a nested control in $mode', async ({ element, parent, body, nested, title, paint, mode }) => {
    const page = await openSurface(element(), mode)
    try {
      const resting = await page.evaluate(readRow, { parent, title })
      expect(resting.paints, 'a row at rest paints no fill').toEqual([])
      const controls = page.locator(parent).first().locator(nested)
      expect(await controls.count()).toBeGreaterThan(0)
      for (const control of await controls.all()) {
        await control.hover()
        await settle(page)
        const hovered = await page.evaluate(readRow, { parent, title, nested, paint })
        expect(hovered.paints, 'the row paints no fill while a nested control is hovered').toEqual([])
        expect(hovered.underlined, 'the row name stays plain while a nested control is hovered').toBe(false)
        expect(hovered.plate, 'a nested control has no hover plate').toBeNull()
        await page.mouse.down()
        await settle(page)
        const pressed = await page.evaluate(readRow, { parent, title, nested, paint })
        expect(pressed.paints, 'the row paints no fill while a nested control is pressed').toEqual([])
        expect(pressed.rowOpacity, 'the row stays whole while a nested control is pressed').toBe(1)
        expect(pressed.nestedFeedback, 'the pressed nested control shows its own press').toBeLessThan(1)
        await page.mouse.move(0, 0)
        await page.mouse.up()
      }
      await controls.first().hover()
      await page.locator(parent).first().locator(body).hover()
      await settle(page)
      const returned = await page.evaluate(readRow, { parent, title })
      expect(returned.paints, 'the row paints no fill after the pointer moves from the nested control to the body').toEqual([])
    } finally { await page.close() }
  })

  it.each((['dark', 'light'] as const).flatMap((mode) => surfaces.map((surface) => ({ ...surface, mode }))))('keeps the $name and its text at rest when a nested control is hovered over the keyboard-focused body in $mode', async ({ element, parent, body, nested, title, paint, mode }) => {
    const page = await openSurface(element(), mode)
    try {
      const resting = { row: await page.evaluate(readRow, { parent, title }), text: await page.evaluate(readText, parent) }
      for (let step = 0; step < 10 && !(await page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, `${parent} ${body}`)); step += 1) await page.keyboard.press('Tab')
      await settle(page)
      expect(await page.evaluate((selector) => document.activeElement?.matches(`${selector}:focus-visible`) ?? false, `${parent} ${body}`), 'the row body holds keyboard focus').toBe(true)
      expect((await page.evaluate(readRow, { parent, title })).paints, 'the keyboard-focused body paints no fill on its row').toEqual([])
      const controls = page.locator(parent).first().locator(nested)
      expect(await controls.count()).toBeGreaterThan(0)
      for (const control of await controls.all()) {
        await control.hover()
        await settle(page)
        const hovered = await page.evaluate(readRow, { parent, title, nested, paint })
        expect(hovered.paints, 'the row paints no fill while a nested control is hovered over the focused body').toEqual([])
        expect(hovered.plate, 'a nested control has no hover plate').toBeNull()
        expect(await page.evaluate(readText, parent), 'row text colours while the nested control is hovered over the focused body').toEqual(resting.text)
      }
    } finally { await page.close() }
  })

  it.each(['dark', 'light'] as const)('rests the proposed habit block title when a nested control is hovered over the keyboard-focused body in %s', async (mode) => {
    const page = await openSurface(<HabitBlockRow proposed title="Walk after breakfast" control={<button type="button" aria-label="Choose walk" data-habit-row-control="check">+</button>} />, mode)
    try {
      const colours = () => page.evaluate(() => {
        const parent = document.querySelector('[data-habit-block-row]')!
        const probe = document.createElement('span')
        probe.style.color = 'var(--fg-3)'
        parent.append(probe)
        const rest = getComputedStyle(probe).color
        probe.remove()
        return { title: getComputedStyle(parent.querySelector('[data-personal-text]')!).color, rest }
      })
      const resting = await colours()
      expect(resting.title, 'the proposed title rests at the tertiary colour').toBe(resting.rest)
      for (let step = 0; step < 10 && !(await page.evaluate(() => document.activeElement?.matches('[data-habit-block-row] button') ?? false)); step += 1) await page.keyboard.press('Tab')
      await settle(page)
      expect((await colours()).title, 'the keyboard-focused body keeps the proposed title at rest').toBe(resting.rest)
      await page.getByRole('button', { name: 'Choose walk' }).hover()
      await settle(page)
      expect((await colours()).title, 'the proposed title stays at rest while the nested control is hovered').toBe(resting.rest)
    } finally { await page.close() }
  })
})
