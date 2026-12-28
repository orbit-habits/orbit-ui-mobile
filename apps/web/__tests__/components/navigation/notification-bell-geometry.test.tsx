import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { NotificationBell, NotificationBellDisplay } from '@/components/navigation/notification-bell'
import { renderToString } from 'react-dom/server'
import { QueryClientProvider } from '@tanstack/react-query'
import { createQueryClient } from '@/lib/query-client'
import { NotificationsPreload } from '@/lib/notifications-preload'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/' }))
vi.mock('@/lib/api-fetch', () => ({ fetchJson: () => new Promise(() => {}) }))

const cases = [320, 600, 840].flatMap((width) => [5, 12].flatMap((count) => [1, 2].flatMap((textScale) =>
  (['dark', 'light'] as const).flatMap((mode) => (['en', 'pt-BR'] as const).map((locale) => ({ width, count, textScale, mode, locale }))),
)))

describe('root bell dot geometry in Chromium', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  registerChromeLaunchHook(beforeAll, async (next) => { launch = next; browser = await next })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    const font = readFileSync(require.resolve('@expo-google-fonts/geist-mono/400Regular/GeistMono_400Regular.ttf')).toString('base64')
    stylesheet += `@font-face { font-family: TestMono; src: url(data:font/ttf;base64,${font}); } :root { --font-geist-mono: TestMono; --font-mono: TestMono; }`
  })
  afterEach(cleanup)
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  it('renders the unread dot in server markup before a browser request can move the sibling', async () => {
    const markup = renderToString(<NextIntlClientProvider locale="pt-BR" messages={ptBR}>
      <NotificationsPreload initialNotifications={{ notifications: { items: [], unreadCount: 15 }, updatedAt: Date.now() }}>
        <QueryClientProvider client={createQueryClient()}>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button data-sibling="" style={{ width: 48 }}>Opções</button>
            <NotificationBell />
          </div>
        </QueryClientProvider>
      </NotificationsPreload>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width: 600, height: 915 } })
    try {
      await page.setContent(`<style>${stylesheet}</style>${markup}`)
      const bell = page.getByRole('button', { name: 'Avisos não lidos: 15', exact: true })
      await expect.poll(() => bell.locator('[data-notification-dot]').count()).toBe(1)
      const bounds = await bell.boundingBox()
      expect(bounds!.width).toBe(44)
      const sibling = await page.locator('[data-sibling]').boundingBox()
      expect(sibling!.x + sibling!.width).toBeCloseTo(bounds!.x, 1)
    } finally { await page.close() }
  })

  it.each(cases)('draws the dot of $count unread at $width with $textScale text scale in $mode and $locale', async ({ width, count, textScale, mode, locale }) => {
    const { container } = render(<NextIntlClientProvider locale={locale} messages={locale === 'en' ? en : ptBR}>
      <div data-row="" style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', minHeight: 48, paddingInline: 16 }}>
        <NotificationBellDisplay count={count} onClick={vi.fn()} />
      </div>
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width, height: 915 }, reducedMotion: 'reduce' })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', mode)).map(([name, value]) => `${name}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet}:root{${theme};font-size:${16 * textScale}px}</style><div class="${mode}">${container.innerHTML}</div>`)
      await page.evaluate(() => document.fonts.ready)
      const geometry = await page.evaluate(() => {
        const box = (element: Element) => {
          const bounds = element.getBoundingClientRect()
          return { left: bounds.left, right: bounds.right, top: bounds.top, bottom: bounds.bottom, width: bounds.width, height: bounds.height, centerY: bounds.top + bounds.height / 2 }
        }
        const button = document.querySelector('button')!
        const dot = button.querySelector('[data-notification-dot]')!
        return { control: box(button), icon: box(button.querySelector('svg')!), dot: box(dot), row: box(document.querySelector('[data-row]')!), text: dot.textContent, radius: getComputedStyle(dot).borderRadius, label: button.getAttribute('aria-label') }
      })
      expect(Math.abs(geometry.icon.left + geometry.icon.width / 2 - geometry.control.left - geometry.control.width / 2)).toBeLessThanOrEqual(0.5)
      expect(Math.abs(geometry.icon.centerY - geometry.control.centerY)).toBeLessThanOrEqual(0.5)
      expect(geometry.dot.right).toBeCloseTo(geometry.icon.right + 1, 0)
      expect(geometry.dot.top).toBeCloseTo(geometry.icon.top - 1, 0)
      expect(geometry.control.right).toBe(width - 16)
      expect(geometry.control.width).toBe(44)
      expect(geometry.control.height).toBe(44)
      expect(geometry.text).toBe('')
      expect(geometry.label).toContain(String(count))
      expect(geometry.dot.width).toBe(8)
      expect(geometry.dot.height).toBe(8)
      expect(parseFloat(geometry.radius)).toBeGreaterThanOrEqual(4)
      for (const content of [geometry.icon, geometry.dot]) {
        expect(content.left).toBeGreaterThanOrEqual(geometry.control.left)
        expect(content.right).toBeLessThanOrEqual(geometry.control.right)
        expect(content.top).toBeGreaterThanOrEqual(geometry.control.top)
        expect(content.bottom).toBeLessThanOrEqual(geometry.control.bottom)
      }
      const button = page.getByRole('button')
      for (const state of ['hover', 'press'] as const) {
        if (state === 'hover') await button.hover()
        if (state === 'press') await page.mouse.down()
        if (state === 'hover') await expect.poll(() => button.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(await button.evaluate((element) => {
          const probe = document.createElement('span')
          probe.style.backgroundColor = 'var(--bg-hover)'
          element.append(probe)
          const color = getComputedStyle(probe).backgroundColor
          probe.remove()
          return color
        }))
        if (state === 'press') await expect.poll(() => button.evaluate((element) => getComputedStyle(element).opacity)).toBe('0.6')
        expect(await button.boundingBox()).toMatchObject({ width: geometry.control.width, height: geometry.control.height })
      }
    } finally { await page.close() }
  })

  it.each((['corner', 'inline'] as const).flatMap(countPlacement =>
    (['dark', 'light'] as const).flatMap(mode =>
      (['reduce', 'no-preference'] as const).map(reducedMotion => ({ countPlacement, mode, reducedMotion })),
    ),
  ))('draws only the keyboard focus ring for $countPlacement in $mode with motion=$reducedMotion', async ({ countPlacement, mode, reducedMotion }) => {
    const { container } = render(<NextIntlClientProvider locale="en" messages={en}>
      <NotificationBellDisplay count={12} countPlacement={countPlacement} onClick={vi.fn()} />
    </NextIntlClientProvider>)
    const page = await browser.newPage({ viewport: { width: 600, height: 915 }, reducedMotion })
    try {
      const theme = Object.entries(resolveWebThemeVariables('orange', mode)).map(([name, value]) => `${name}:${value}`).join(';')
      await page.setContent(`<style>${stylesheet}:root{${theme}}</style><div class="${mode}"><div class="k-top">${container.innerHTML}</div></div>`)
      const button = page.getByRole('button')
      const restingBackground = await button.evaluate(element => getComputedStyle(element).backgroundColor)
      await page.keyboard.press('Tab')
      expect(await button.evaluate(element => element.matches(':focus-visible'))).toBe(true)
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      await expect.poll(() => button.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(restingBackground)
      const focus = await button.evaluate(element => {
        const style = getComputedStyle(element)
        return { outlineStyle: style.outlineStyle, outlineWidth: style.outlineWidth, outlineColor: style.outlineColor, outlineOffset: style.outlineOffset, boxShadow: style.boxShadow, borderRadius: style.borderRadius, height: element.getBoundingClientRect().height }
      })
      expect(focus).toMatchObject({ outlineStyle: 'solid', outlineWidth: '2px', outlineOffset: '-2px', boxShadow: 'none' })
      expect(focus.outlineColor).not.toBe('rgba(0, 0, 0, 0)')
      expect(parseFloat(focus.borderRadius)).toBeGreaterThanOrEqual(focus.height / 2)
    } finally { await page.close() }
  })
})
