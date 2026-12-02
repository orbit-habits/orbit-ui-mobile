import type { ReactElement } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import type { Locator, Page } from '@playwright/test'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { NextIntlClientProvider } from 'next-intl'
import { Command } from 'cmdk'
import { enUS } from 'date-fns/locale'
import en from '@orbit/shared/i18n/en.json'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { pickListBlockFixture } from '@orbit/shared/test-support/chat-fixtures'
import { AnswerBlock } from '@/components/chat/answer-block'
import { SelectAllToggle } from '@/components/calendar-sync/select-all-toggle'
import { CalendarTimeGrid } from '@/components/calendar/calendar-time-grid'
import { CommandRow } from '@/components/command/command-row'
import { HabitRow } from '@/components/habits/habit-row'
import { CheckCircle } from '@/components/habits/habit-row-check-circle'
import { HabitRowTrailing } from '@/components/habits/habit-row-trailing'
import { SelectionTray } from '@/components/habits/selection-tray'
import { OnboardingCreateHabit, Stepper } from '@/components/onboarding/onboarding-create-habit'
import { AstraButton } from '@/components/shell/astra-button'
import { AppBar } from '@/components/ui/app-bar'
import { Chip } from '@/components/ui/chip'
import { ListRow } from '@/components/ui/list-row'
import { PillAnchor } from '@/components/ui/pill-anchor'
import { PillButton } from '@/components/ui/pill-button'
import { QuietLink } from '@/components/ui/quiet-link'
import { RadioGroup } from '@/components/ui/radio-group'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { RadioRow } from '@/components/ui/select-check'
import { PricingSection } from '@/components/upgrade/pricing-section'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}))

const schedule = { frequencyUnit: 'Week' as const, frequencyQuantity: 3, intervalWeeks: 2, days: [], isGeneral: false, isFlexible: true, dueTime: '' }

const parentRing = { hasChildren: true, childProgress: { done: 1, total: 3 }, state: 'empty', isDone: false, canLog: true, onMenuSelect: vi.fn(),
  actions: { onLog: vi.fn(), onUnlog: vi.fn() } as never, onToggleStatus: vi.fn(), completionReadOnly: false, completionStatusUnavailable: false } as const

const tray = { selectedCount: 1, allSelected: false, onSelectAll: vi.fn(), onDeselectAll: vi.fn(), onBulkLog: vi.fn(), onBulkSkip: vi.fn(),
  onBulkMove: vi.fn(), onBulkDelete: vi.fn(), onCancel: vi.fn() }

const gridColumn = { date: new Date(2025, 5, 16), dateStr: '2025-06-16', isToday: false, isFuture: false }

function timeGrid() {
  return <CalendarTimeGrid columns={[gridColumn]} dayMap={new Map([[gridColumn.dateStr, [{ habitId: '1', title: 'Meditate', status: 'upcoming', isBadHabit: false, dueTime: '08:00', isOneTime: false }]]])}
    onSelectDay={vi.fn()} displayTime={(time) => time} dateFnsLocale={enUS} allDayLabel="No set time" nowLabel="Now" isLoading={false} timeZone="UTC" />
}

function markupOf(node: ReactElement) {
  const { container, unmount } = render(<NextIntlClientProvider locale="en" messages={en} timeZone="UTC">{node}</NextIntlClientProvider>)
  const markup = container.innerHTML
  unmount()
  return markup
}

const controls: [string, () => ReactElement, (page: Page) => Locator][] = [
  ['the onboarding proposal card', () => <OnboardingCreateHabit title="Walk outside" emoji="🚶" schedule={schedule} proposed correcting={false} canSaveRepeatWeeks atLimit={false} allowance={5}
    onCorrect={vi.fn()} onToggleDay={vi.fn()} onTimeChange={vi.fn()} onModeChange={vi.fn()} onFrequencyUnitChange={vi.fn()} onQuantityChange={vi.fn()} onIntervalWeeksChange={vi.fn()} />,
  (page) => page.getByRole('button', { name: 'Correct schedule. Emoji proposed by Orbit', exact: true })],
  ['QuietLink', () => <QuietLink onClick={vi.fn()}>Back</QuietLink>, (page) => page.getByRole('button', { name: 'Back', exact: true })],
  ['the pricing stay-free link', () => <PricingSection profile={null} plans={null} isLoadingPlans isPlansError={false} isOnline trialDaysLeft={null}
    checkoutLoading={null} checkoutError="" discountedAmount={(amount) => amount} onCheckout={vi.fn()} onStayFree={vi.fn()} onRetryPlans={vi.fn()}
    t={((key: string) => key) as never} />, (page) => page.getByRole('link', { name: 'upgrade.convert.stayFree', exact: true })],
  ['the selection tray select-all', () => <SelectionTray {...tray} />, (page) => page.getByRole('button', { name: en.common.selectAll, exact: true })],
  ['a calendar timed block', timeGrid, (page) => page.getByTestId('time-grid-event')],
  ['a calendar week header', timeGrid, (page) => page.getByTestId('time-grid-col-header')],
  ['the command row', () => <Command><Command.List><CommandRow leading={<span />} label="Morning run" value="morning-run" onSelect={vi.fn()} /></Command.List></Command>,
    (page) => page.locator('[cmdk-item]')],
  ['a pill button', () => <PillButton size="md" onClick={vi.fn()}>Continue to checkout</PillButton>, (page) => page.getByRole('button', { name: 'Continue to checkout', exact: true })],
  ['a ghost pill button', () => <PillButton size="md" variant="ghost" onClick={vi.fn()}>Continue to checkout</PillButton>, (page) => page.getByRole('button', { name: 'Continue to checkout', exact: true })],
  ['a pill anchor', () => <PillAnchor href="https://example.com/billing">Open the billing portal in your browser</PillAnchor>,
    (page) => page.getByRole('link', { name: 'Open the billing portal in your browser', exact: true })],
  ['a resting chip', () => <Chip onClick={vi.fn()}>Morning routine</Chip>, (page) => page.getByRole('button', { name: 'Morning routine', exact: true })],
  ['a selected chip', () => <Chip active onClick={vi.fn()}>Morning routine</Chip>, (page) => page.getByRole('button', { name: 'Morning routine', exact: true })],
  ['the conversation entry', () => <AstraButton />, (page) => page.getByRole('button', { name: en.shell.astraButton.open, exact: true })],
  ['a personal radio row', () => <RadioGroup aria-label="Item"><RadioRow label="Read before bed" textMode="personal" onSelect={vi.fn()} /></RadioGroup>,
    (page) => page.getByRole('radio', { name: 'Read before bed', exact: true })],
  // WHY: these ten scale their whole 48px target. The scale removes 0.96px at each edge, which is under 1px, so a press at the exact edge keeps its click. Each case guards that band. https://github.com/thomasluizon/orbit-tickets/issues/2096
  ['an icon button', () => <SelectAllToggle allSelected={false} onToggle={vi.fn()} selectAllLabel="Select all" deselectAllLabel="Deselect all" />,
    (page) => page.getByRole('button', { name: 'Select all', exact: true })],
  ['the app bar back', () => <AppBar title="Chat" onBack={vi.fn()} backLabel="Back" />, (page) => page.getByRole('button', { name: 'Back', exact: true })],
  ['the answer block habit check', () => <AnswerBlock definition={{ kind: 'pickList', block: pickListBlockFixture }} />,
    (page) => page.locator('[data-habit-row-control="check"]').first()],
  ['the habit row disclosure', () => <HabitRow habit={createMockHabit({ title: 'Read' })} structuralColumn hasChildren actions={{ onDetail: vi.fn(), onToggleExpand: vi.fn() }} />,
    (page) => page.locator('[data-habit-row-control="disclosure"]')],
  ['the habit row selection', () => <HabitRow habit={createMockHabit({ title: 'Read' })} structuralColumn selectMode actions={{ onDetail: vi.fn(), onToggleSelection: vi.fn() }} />,
    (page) => page.locator('[data-habit-row-control="selection"]')],
  ['the habit row check', () => <CheckCircle state="empty" onToggle={vi.fn()} disabled={false} ariaLabel="Log" />, (page) => page.getByRole('button', { name: 'Log', exact: true })],
  ['the habit row parent ring', () => <HabitRowTrailing habit={createMockHabit({ title: 'Parent' })} menuItems={[]} {...parentRing} />,
    (page) => page.locator('[data-habit-row-control="check"]')],
  ['the habit row menu', () => <HabitRowTrailing habit={createMockHabit({ title: 'Parent' })} menuItems={[{ id: 'edit', label: 'Edit' }]} {...parentRing} />,
    (page) => page.locator('[data-habit-row-control="menu"]')],
  ['a selection tray action', () => <SelectionTray {...tray} />, (page) => page.getByRole('button', { name: en.habits.bulkBar.log, exact: true })],
]

describe('press hit target in Chromium', () => {
  let browserLaunch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each(controls)('keeps the click of a press that starts at the edge of %s', async (_name, control, locate) => {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion: 'no-preference' })
    try {
      await page.setContent(`<style>${stylesheet} body{padding:16px} *,*::before,*::after{transition:none !important}</style><main>${markupOf(control())}</main>`)
      // WHY: static markup never runs the tray's entrance animation, so the tray is set to its settled state. https://github.com/thomasluizon/orbit-tickets/issues/2096
      await page.evaluate(() => document.querySelectorAll<HTMLElement>('[data-testid="bulk-action-bar"]').forEach((bar) => { bar.style.transform = 'none'; bar.style.opacity = '1' }))
      const card = locate(page)
      await card.scrollIntoViewIfNeeded()
      await card.evaluate((element) => { element.addEventListener('click', (event) => { event.preventDefault(); element.dataset.clicks = String(Number(element.dataset.clicks ?? 0) + 1) }) })
      const box = (await card.boundingBox())!
      const edge = { x: box.x, y: box.y + box.height / 2 }
      expect(await card.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), edge), 'the press starts on the control').toBe(true)
      await page.mouse.move(edge.x, edge.y)
      await page.mouse.down()
      await page.evaluate(() => new Promise<void>((settle) => requestAnimationFrame(() => requestAnimationFrame(() => settle()))))
      const pressed = await card.evaluate((element, point) => ({
        scaled: [element, ...element.querySelectorAll('*')].some((node) => {
          const style = getComputedStyle(node)
          return style.scale === '0.96' || style.transform === 'matrix(0.96, 0, 0, 0.96, 0, 0)'
        }),
        underPointer: element.contains(document.elementFromPoint(point.x, point.y)),
      }), edge)
      await page.mouse.up()
      expect(pressed.scaled, 'the press scales the control').toBe(true)
      expect(pressed.underPointer, 'the press target stays under the pointer while the control is scaled').toBe(true)
      expect(await card.getAttribute('data-clicks'), 'the press keeps its click').toBe('1')
    } finally { await page.close() }
  })

  it('keeps one focus ring on a habit check while a key presses it: the inner check draws it and the hit layer draws none', async () => {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion: 'no-preference' })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', 'light')).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet} :root{${theme}} body{padding:16px} *,*::before,*::after{transition:none !important}</style><main>${markupOf(<CheckCircle state="empty" onToggle={vi.fn()} disabled={false} ariaLabel="Log" />)}</main>`)
      const check = page.getByRole('button', { name: 'Log', exact: true })
      await page.keyboard.press('Tab')
      expect(await check.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      await page.keyboard.down('Space')
      const rings = await check.evaluate((element) => ({
        scale: getComputedStyle(element).scale,
        control: getComputedStyle(element).outlineStyle,
        hitLayer: getComputedStyle(element, '::before').outlineStyle,
        check: getComputedStyle(element.querySelector('[data-habit-check]')!).outlineStyle,
      }))
      await page.keyboard.up('Space')
      expect(rings, 'the inner check draws its ring in --fg-1, so the page carries the theme tokens').toEqual({ scale: '0.96', control: 'none', hitLayer: 'none', check: 'solid' })
    } finally { await page.close() }
  })

  it.each([
    ['a pill button', () => <PillButton size="md" onClick={vi.fn()}>Continue to checkout</PillButton>],
    ['a selected chip', () => <Chip active onClick={vi.fn()}>Continue to checkout</Chip>],
    ['an icon button', () => <SelectAllToggle allSelected={false} onToggle={vi.fn()} selectAllLabel="Continue to checkout" deselectAllLabel="Deselect all" />],
  ] as const)('keeps the focus ring of %s whole on its unscaled hit layer while a key presses it', async (_name, control) => {
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion: 'no-preference' })
    try {
      await page.setContent(`<style>${stylesheet} body{padding:16px} *,*::before,*::after{transition:none !important}</style><main>${markupOf(control())}</main>`)
      const button = page.getByRole('button', { name: 'Continue to checkout', exact: true })
      await page.keyboard.press('Tab')
      expect(await button.evaluate((element) => element.matches(':focus-visible'))).toBe(true)
      await page.keyboard.down('Space')
      const pressed = await button.evaluate((element) => {
        const own = getComputedStyle(element)
        const layer = getComputedStyle(element, '::before')
        return { scale: own.scale === 'none' ? new DOMMatrix(own.transform).a : Number(own.scale), outline: own.outlineStyle, ring: layer.outlineStyle, ringWidth: layer.outlineWidth, layerScale: Number(layer.scale) }
      })
      await page.keyboard.up('Space')
      expect(pressed.scale, 'the key press scales the control').toBeCloseTo(0.96, 5)
      expect(pressed.outline, 'the scaled control draws no ring of its own').toBe('none')
      expect({ ring: pressed.ring, width: pressed.ringWidth }, 'the hit layer draws the focus ring').toEqual({ ring: 'solid', width: '2px' })
      expect(pressed.scale * pressed.layerScale, 'the hit layer and its ring keep the whole box').toBeCloseTo(1, 5)
    } finally { await page.close() }
  })

  it.each([
    ['.orbit-list-row', '0.38s', false, () => <button type="button" className="orbit-list-row min-h-[48px] w-[200px] border-0 bg-transparent">Morning run</button>, '.orbit-list-row'],
    ['.orbit-list-row-body', '0.38s', true, () => <ListRow title="Morning run" onClick={vi.fn()} />, '.orbit-list-row-body'],
    ['.orbit-list-row-action', '0.24s', false, () => <ListRow title="Morning run" onClick={vi.fn()} action={{ icon: 'trash', label: 'Remove row', onPress: vi.fn() }} />, '.orbit-list-row-action'],
    ['.habit-control-motion', '0.24s', false, () => <Stepper value={2} minimum={1} lessLabel="Less" moreLabel="More" description="times" onChange={vi.fn()} />, 'button[aria-label="More"]'],
    ['.orbit-selection-ring.habit-control-motion', '0.24s', false, () => <SegmentedControl label="Views" value="day" onChange={vi.fn()} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />, 'button[role="radio"]:not([data-selected])'],
    ['[data-habit-row-control="disclosure"]', '0.24s', false, () => <HabitRow habit={createMockHabit({ title: 'Read' })} structuralColumn hasChildren actions={{ onDetail: vi.fn(), onToggleExpand: vi.fn() }} />, '[data-habit-row-control="disclosure"]'],
    ['[data-habit-row-control="selection"]', '0.24s', false, () => <HabitRow habit={createMockHabit({ title: 'Read' })} structuralColumn selectMode actions={{ onDetail: vi.fn(), onToggleSelection: vi.fn() }} />, '[data-habit-row-control="selection"]'],
    ['[data-habit-row-control="menu"]', '0.24s', false, () => <HabitRowTrailing habit={createMockHabit({ title: 'Parent' })} menuItems={[{ id: 'edit', label: 'Edit' }]} {...parentRing} />, '[data-habit-row-control="menu"]'],
  ] as const)('paints the pressed fill of %s at 0s while keeping its %s resting fade and reduced-motion stillness', async (_label, restingDuration, pseudoFill, control, selector) => {
    const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion })
      try {
        await page.setContent(`<style>${stylesheet} :root{${theme}} body{padding:16px}</style><div id="hover-swatch" style="background:var(--bg-hover)"></div><main>${markupOf(control())}</main>`)
        const target = page.locator(selector)
        const readFill = (element: Element, pseudo: boolean) => {
          const durationOf = (style: CSSStyleDeclaration, property: string) => {
            const properties = style.transitionProperty.split(',').map((item) => item.trim())
            const durations = style.transitionDuration.split(',').map((item) => item.trim())
            let index = -1
            for (let i = 0; i < properties.length; i += 1) {
              if (properties[i] === property || properties[i] === 'all') index = i
            }
            return index < 0 ? '0s' : durations[index % durations.length]!
          }
          const own = getComputedStyle(element)
          const paint = pseudo ? getComputedStyle(element, '::before') : own
          return {
            ownDuration: durationOf(own, 'background-color'),
            paintDuration: durationOf(paint, 'background-color'),
            pressDuration: durationOf(own, 'scale'),
            fill: paint.backgroundColor,
            expectedFill: getComputedStyle(document.getElementById('hover-swatch')!).backgroundColor,
            scale: own.scale,
            transform: own.transform,
          }
        }
        const resting = await target.evaluate(readFill, pseudoFill)
        if (reducedMotion === 'no-preference') {
          expect(resting.ownDuration).toBe(restingDuration)
          expect(resting.paintDuration).toBe(restingDuration)
        }
        const box = (await target.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        const active = await target.evaluate(readFill, pseudoFill)
        await page.mouse.up()
        expect(active.ownDuration).toBe('0s')
        expect(active.paintDuration).toBe('0s')
        expect(active.fill).toBe(active.expectedFill)
        if (reducedMotion === 'no-preference') expect(active.pressDuration).toBe('0.15s')
        else expect({ scale: active.scale, transform: active.transform }).toEqual({ scale: 'none', transform: 'none' })
      } finally { await page.close() }
    }
  })

  it('paints no press fill or scale on a disabled .orbit-list-row or .habit-control-motion', async () => {
    const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, reducedMotion: 'no-preference' })
    try {
      await page.setContent(`<style>${stylesheet} :root{${theme}} body{padding:16px}</style><main><button id="disabled-row" type="button" disabled class="orbit-list-row min-h-[48px] w-[200px] border-0 bg-transparent">Row</button>${markupOf(<Stepper value={1} minimum={1} lessLabel="Less" moreLabel="More" description="times" onChange={vi.fn()} />)}</main>`)
      for (const selector of ['#disabled-row', 'button[aria-label="Less"]']) {
        const target = page.locator(selector)
        const before = await target.evaluate((element) => getComputedStyle(element).backgroundColor)
        const box = (await target.boundingBox())!
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await page.mouse.down()
        const during = await target.evaluate((element) => {
          const style = getComputedStyle(element)
          return { fill: style.backgroundColor, scale: style.scale, transform: style.transform }
        })
        await page.mouse.up()
        expect(during).toEqual({ fill: before, scale: 'none', transform: 'none' })
      }
    } finally { await page.close() }
  })

  it('eases the selection ring of .orbit-selection-ring.habit-control-motion in and out on a touch tap while :active lingers', async () => {
    const theme = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
    const page = await browser.newPage({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' })
    try {
      await page.setContent(`<style>${stylesheet} :root{${theme}} body{padding:16px}</style><main>${markupOf(<SegmentedControl label="Views" value="day" onChange={vi.fn()} options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]} />)}</main>`)
      const segment = page.getByRole('radio', { name: 'Week', exact: true })
      const box = (await segment.boundingBox())!
      for (const select of [true, false]) {
        await segment.evaluate((element, nextSelected) => {
          element.addEventListener('click', () => {
            if (nextSelected) { element.setAttribute('data-selected', ''); element.setAttribute('aria-checked', 'true') }
            else { element.removeAttribute('data-selected'); element.setAttribute('aria-checked', 'false') }
            const seen = new Set<string>()
            const deadline = performance.now() + 200
            ;(window as unknown as { __ringFrames: Promise<string[]> }).__ringFrames = new Promise((resolveFrames) => {
              const sample = () => {
                seen.add(getComputedStyle(element).boxShadow)
                if (performance.now() < deadline) requestAnimationFrame(sample)
                else resolveFrames([...seen])
              }
              requestAnimationFrame(sample)
            })
          }, { once: true })
        }, select)
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
        const frames = await page.evaluate(() => (window as unknown as { __ringFrames: Promise<string[]> }).__ringFrames)
        expect(frames.length, select ? 'selection ring eases in across frames' : 'selection ring eases out across frames').toBeGreaterThan(1)
      }
    } finally { await page.close() }
  })
})
