import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { render, fireEvent } from '@testing-library/react'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createMockHabit } from '@orbit/shared/__tests__/factories'
import { HabitRow } from '@/components/habits/habit-row'
import { neutralColors } from '@orbit/shared/theme'
import { contrastOnSurface, controlContrast } from '@orbit/shared/__tests__/contrast'
import { ShellWide } from '@/components/shell/shell-wide'
import { DateField } from '@/components/ui/date-field'
import { DayCell } from '@/components/dates/day-cell'
import { CheckRow } from '@/components/ui/check-row'
import { ListRow } from '@/components/ui/list-row'
import { SettingsGroup } from '@/components/ui/settings-group'
import * as Menu from '@/components/ui/dropdown-menu'
import { BottomTabBar } from '@/components/navigation/bottom-tab-bar'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { waitForLazyContent } from './lazy-content'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from './chromium'
import { readControlPaint } from '@/e2e/layout/control-paint'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key, useLocale: () => 'en' }))
vi.mock('@/hooks/use-profile', () => ({ useProfile: () => ({ profile: { weekStartDay: 0 } }) }))

const cases = [
  { name: 'colored row', element: <ListRow title="Delete" danger onClick={() => {}} trailing={<><span style={{ color: 'var(--primary-text)' }}>Accent</span><span style={{ color: 'var(--status-overdue-text)' }}>Overdue</span></>} /> },
  { name: 'destructive menu', element: <Menu.Root open={true}><Menu.Trigger asChild><button type="button" aria-label="Menu trigger" /></Menu.Trigger><Menu.Content presentation="sheet" items={[{ id: 'delete', label: 'Delete', destructive: true }]}  /></Menu.Root>, selector: '[role="menuitem"]' },
  { name: 'checked row', element: <CheckRow label="Checked" checked description="Description" value="Value" onChange={() => {}} /> },
  { name: 'row error', element: <CheckRow label="Checked" checked error="Error" onChange={() => {}} /> },
  { name: 'personal row error', element: <CheckRow label="Personal" textMode="personal" onOpenLabel={() => {}} checked error="Error" value="Value" onChange={() => {}} /> },
  { name: 'list row', element: <ListRow title="Delete" danger description="Description" value="Value" onClick={() => {}} /> },
  { name: 'settings row', element: <ListRow textMode="label" title="Delete" danger description="Description" value="Value" onClick={() => {}} /> },
  { name: 'settings group row', element: <ListRow textMode="label" title="Preferences" description="Value" onClick={() => {}} /> },
  { name: 'settings group value', element: <SettingsGroup>{[{ label: 'Preferences', value: 'Value', onClick: () => {} }].map((item: { label: string; value?: string; trailing?: React.ReactNode; onClick?: () => void }, index) => <ListRow key={index} title={item.label} value={item.value} trailing={item.trailing} readOnly={!item.onClick} onClick={item.onClick} />)}</SettingsGroup> },
]

function readTextColors(button: Element) {
  const content = button.parentElement?.hasAttribute('data-personal-text-action')
    ? button.parentElement.querySelector('[data-personal-text-content]')!
    : button
  return [...content.querySelectorAll<HTMLElement>('*'), content]
    .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
    .map((element) => getComputedStyle(element).color)
}

function rgb(hex: string) {
  return `rgb(${[1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16)).join(', ')})`
}

describe('rendered light hover contrast', () => {
  let browser: Browser
  let browserLaunch: BrowserLaunch | undefined
  let stylesheet: string

  registerChromeLaunchHook(beforeAll, async (launch) => { browserLaunch = launch; browser = await launch })
  beforeAll(async () => {
    const source = resolve(process.cwd(), 'app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
  })
  afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

  it.each((['light', 'dark'] as const).flatMap((mode) => ([undefined, 'column'] as const).map((placement) => ({ mode, placement }))))('keeps disabled ListRow chevrons visible in $mode with $placement placement', async ({ mode, placement }) => {
    const { container, unmount } = render(<ListRow title="Preferences" placement={placement} disabled onClick={vi.fn()} />)
    const page = await browser.newPage()
    try {
      const tokens = resolveWebThemeVariables('orange', mode)
      const variables = Object.entries(tokens).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<html class="${mode}" style="${variables}"><style>${stylesheet}</style><body>${container.innerHTML}</body></html>`)
      const control = page.getByRole('button', { name: 'Preferences' })
      expect(await control.isDisabled()).toBe(true)
      const painted = await control.locator('[data-slot="list-row-chevron"] svg').evaluate((icon) => {
        let opacity = 1
        for (let node: Element | null = icon; node; node = node.parentElement) opacity *= Number(getComputedStyle(node).opacity)
        return { color: getComputedStyle(icon).stroke, opacity, hidden: icon.getAttribute('aria-hidden') }
      })
      expect(painted.hidden).toBe('true')
      for (const surface of ['--bg', '--bg-elev', '--bg-card', '--bg-well'] as const) {
        expect(controlContrast(painted.color, 'rgba(0,0,0,0)', [tokens['--bg']!, tokens[surface]!], painted.opacity).graphic, surface).toBeGreaterThanOrEqual(3)
      }
    } finally { await page.close(); unmount() }
  })

  it.each(['light', 'dark'].flatMap((mode) => [600, 1352].flatMap((width) => [true, false].map((active) => ({ mode: mode as 'light' | 'dark', width, active })))))('keeps the icon of a tab readable and the tab with no fill on hover and press in $mode at $width with active=$active', async ({ mode, width, active }) => {
    const items = ['today', 'calendar', 'progress', 'profile'].map((id) => ({ id, href: `/${id}`, label: id, icon: () => <svg aria-hidden="true" width="24" height="24" /> }))
    const { container, unmount } = render(<BottomTabBar label="Navigation" activeId={active ? "today" : "calendar"} items={items} onSelect={() => {}} createLabel="Create" onCreate={() => {}} />)
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<!doctype html><html class="${mode}" style="${variables}"><style>${stylesheet}</style><body style="background:var(--bg)">${container.innerHTML}</body></html>`)
      const tab = page.getByRole('link', { name: 'today', exact: true })
      const measure = () => tab.evaluate((button) => {
        const backgrounds: string[] = []
        for (let node: Element | null = button; node; node = node.parentElement) backgrounds.unshift(getComputedStyle(node).backgroundColor)
        return {
          color: getComputedStyle(button).color, backgrounds,
          restingToken: getComputedStyle(button).getPropertyValue(button.hasAttribute('aria-current') ? '--fg-1' : '--fg-3').trim(),
          hover: button.matches(':hover'), active: button.matches(':active'),
          current: button.getAttribute('aria-current'),
          fill: getComputedStyle(button).backgroundColor,
        }
      })
      const resting = await measure()
      expect(resting.color).toBe(rgb(resting.restingToken))
      expect(contrastOnSurface(resting.color, resting.backgrounds)).toBeGreaterThanOrEqual(3)
      const bounds = await tab.boundingBox()
      expect(bounds!.width).toBeGreaterThanOrEqual(48)
      expect(bounds!.height).toBeGreaterThanOrEqual(48)
      await page.bringToFront()
      await tab.hover()
      await page.waitForTimeout(300)
      const hovered = await measure()
      expect(hovered).toMatchObject({ hover: true, active: false, current: active ? 'page' : null, fill: 'rgba(0, 0, 0, 0)' })
      expect(hovered.color).toBe(rgb(await tab.evaluate((button) => getComputedStyle(button).getPropertyValue('--fg-1').trim())))
      expect(contrastOnSurface(hovered.color, hovered.backgrounds)).toBeGreaterThanOrEqual(3)
      await page.mouse.down()
      expect(await measure()).toMatchObject({ hover: true, active: true, current: active ? 'page' : null, fill: 'rgba(0, 0, 0, 0)' })
      expect(await tab.boundingBox()).toEqual(bounds)
      await page.mouse.up()
      await page.waitForTimeout(300)
      expect(await measure()).toMatchObject({ active: false, hover: true, current: active ? 'page' : null })
    } finally { await page.close(); unmount() }
  })

  it.each((['light', 'dark'] as const).flatMap((mode) =>
    ['hover', 'press'].flatMap((phase) => [600, 1352].flatMap((width) =>
      ([0, 1] as const).map((depth) => ({ mode, phase, width, depth })))),
  ))('keeps the habit monogram readable in $mode on $phase at $width, depth=$depth', async ({ mode, phase, width, depth }) => {
    const { container, unmount } = render(<HabitRow habit={createMockHabit({ title: 'Walking', emoji: '' })} depth={depth} meta={['Daily']} />)
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce', hasTouch: phase === 'press' })
    try {
      const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
      await page.setContent(`<html class="${mode}" style="${variables}"><style>${stylesheet}</style><body style="background:var(--bg)"><div>${container.innerHTML}</div></body></html>`)
      const body = page.locator('[data-habit-row-body]')
      const measure = () => body.evaluate((control) => {
        const row = control.closest('[data-testid="habit-row"]')!
        const well = [...control.querySelectorAll('span')].find((node) => node.childElementCount === 0 && node.textContent === 'W')!
        return {
          color: getComputedStyle(well).color,
          well: getComputedStyle(well).backgroundColor,
          fill: getComputedStyle(row).backgroundColor,
          body: getComputedStyle(control).backgroundColor,
          card: getComputedStyle(row.parentElement!).backgroundColor,
          canvas: getComputedStyle(document.body).backgroundColor,
          meta: getComputedStyle(control.querySelector('.habit-row-meta')!).color,
        }
      })
      const resting = await measure()
      expect(resting.color).toBe(rgb(neutralColors[mode].fg3))
      expect(resting.body).toBe('rgba(0, 0, 0, 0)')
      expect(resting.card).toBe('rgba(0, 0, 0, 0)')
      expect(resting.fill).not.toBe('rgba(0, 0, 0, 0)')
      expect(contrastOnSurface(resting.color, [resting.canvas, resting.card, resting.fill, resting.well])).toBeGreaterThanOrEqual(4.5)
      await body.hover()
      if (phase === 'press') await page.mouse.down()
      await page.waitForTimeout(300)
      const painted = await measure()
      expect(contrastOnSurface(painted.color, [painted.canvas, painted.card, painted.fill, painted.well])).toBeGreaterThanOrEqual(4.5)
      expect(painted.color).toBe(rgb(neutralColors[mode].fg2))
      expect(painted.color).toBe(painted.meta)
      expect(painted.body).toBe(resting.body)
      expect(painted.fill.replaceAll(' ', '')).toBe(neutralColors[mode].bgHover.replaceAll(' ', ''))
      expect(painted.fill).not.toBe(resting.fill)
      await page.mouse.move(0, 0)
      await page.mouse.up()
      await page.waitForTimeout(300)
      expect(await measure()).toEqual(resting)
    } finally { await page.close(); unmount() }
  })

})
