import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, within } from '@testing-library/react'
import { NextIntlClientProvider } from 'next-intl'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Page } from '@playwright/test'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { DESTINATION_ICONS, SHELL_DESTINATION_IDS } from '@orbit/shared/utils'
import { INTERACTION_FILL_CLEARANCE } from '@orbit/shared/theme'
import { ThemeToggle } from '@/components/ui/theme-toggle'
import { ShellWide } from '@/components/shell/shell-wide'
import { NotificationBellDisplay } from '@/components/navigation/notification-bell'
import { useShellStore } from '@/stores/shell-store'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { inspectInteractionSurface } from '@/__tests__/support/interaction-surface-geometry'
import { settleAnimations } from '@/e2e/layout/settle-animations'
import { closeChrome, type registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

vi.mock('@/hooks/use-color-scheme', () => ({ useColorScheme: () => ({ currentTheme: 'dark', toggleTheme: vi.fn() }) }))
vi.mock('@/hooks/use-notification-inbox', () => ({ useVisibleUnreadCount: () => 0 }))
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/hooks/use-is-desktop', () => ({ useIsWideDesktop: () => true }))

const cases = [1024, 1280, 1352, 1920].flatMap(width => (['en', 'pt-BR'] as const).flatMap(locale =>
  [false, true].flatMap(collapsed => (['dark', 'light'] as const).map(mode => ({ width, locale, collapsed, mode, forcedColors: 'none' as const }))),
))
  .flatMap(scenario => scenario.width === 1024 && scenario.locale === 'en' ? [scenario, { ...scenario, forcedColors: 'active' as const }] : [scenario])
const email = 'a.very.long.account.address@example.test'
const longName = 'Alexandra Beatriz Carolina Daniela Emilia Fernanda Gabriela'

function sidebarFixture(locale: 'en' | 'pt-BR', account?: string, interactiveBell = true) {
  const messages = locale === 'en' ? en : ptBR
  return <NextIntlClientProvider locale={locale} messages={messages}>
    <ShellWide items={SHELL_DESTINATION_IDS.map(id => ({ id, href: '/', label: messages.nav[DESTINATION_ICONS[id].labelKey.split('.')[1] as keyof typeof messages.nav], icon: id }))}
      activeId="hoje" navLabel={messages.nav.mainNavigation} conversationEntryRow={{ label: messages.chat.title, onOpen: vi.fn() }}
      paletteLabel={messages.nav.search} paletteHint="Ctrl K" onPalette={vi.fn()}
      onCreate={vi.fn()} createLabel={messages.nav.createHabit} account={account} accountEmail={email}
      themeAction={<ThemeToggle />}
      notifications={<NotificationBellDisplay count={12} countPlacement="corner" onClick={interactiveBell ? vi.fn() : undefined} />} />
  </NextIntlClientProvider>
}

export function sidebarBrandAccountGeometry(collapsed: boolean, registerLaunch: typeof registerChromeLaunchHook, compactWidths: readonly number[] = []) {
  describe('sidebar brand and account geometry in Chromium', () => {
    let browserLaunch: BrowserLaunch | undefined
    let browser: Browser
    let stylesheet: string
    registerLaunch(beforeAll, async launch => { browserLaunch = launch; browser = await launch })
    beforeAll(async () => {
      const source = resolve('app/globals.css')
      stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
      for (const [weight, directory] of [[400, '400Regular'], [500, '500Medium']] as const) {
        const font = readFileSync(require.resolve(`@expo-google-fonts/geist/${directory}/Geist_${directory}.ttf`)).toString('base64')
        stylesheet += `\n@font-face { font-family: 'Geist'; font-weight: ${weight}; src: url(data:font/ttf;base64,${font}); }`
      }
      stylesheet += '\n:root { --font-geist: Geist; }'
    })
    beforeEach(() => {
      localStorage.clear()
      useShellStore.setState(useShellStore.getInitialState())
    })
    afterAll(async () => { await closeChrome(browserLaunch) }, 30_000)

    it.each(compactWidths)('keeps the compact theme action before the bell in the top bar with clear fills at %s', async (width) => {
      const view = render(<NextIntlClientProvider locale="en" messages={en}>
        <div className="k-top"><div className="flex items-center"><ThemeToggle /><NotificationBellDisplay count={12} onClick={vi.fn()} /></div></div>
      </NextIntlClientProvider>)
      const page = await browser.newPage({ viewport: { width, height: 900 } })
      try {
        const variables = Object.entries(resolveWebThemeVariables('orange', 'dark')).map(([key, value]) => `${key}:${value}`).join(';')
        await page.setContent(`<html lang="en" class="dark" style="${variables}"><head><style>${stylesheet}</style></head><body>${view.container.innerHTML}</body></html>`)
        const actions = page.locator('.k-top .flex')
        const theme = actions.locator('button:has(.tabler-icon-sun)')
        const bell = actions.locator('button:has(.tabler-icon-bell)')
        const placement = await actions.evaluate(element => {
          const buttons = [...element.querySelectorAll('button')].map(button => button.getBoundingClientRect())
          return { gap: buttons[1]!.left - buttons[0]!.right, right: buttons[1]!.right, width: buttons.map(box => box.width), height: buttons.map(box => box.height) }
        })
        expect(placement.gap).toBeGreaterThanOrEqual(0)
        expect(placement.right).toBeLessThanOrEqual(width)
        expect(placement.width).toEqual([44, 44])
        expect(placement.height).toEqual([44, 44])
        for (const control of [theme, bell]) {
          await control.hover()
          await control.evaluate(settleAnimations)
          const fill = await control.evaluate(inspectInteractionSurface, INTERACTION_FILL_CLEARANCE)
          expect(fill.violations).toEqual([])
          if (fill.centering) {
            expect(fill.centering.inline).toBeLessThanOrEqual(0.5)
            expect(fill.centering.block).toBeLessThanOrEqual(0.5)
          }
        }
      } finally { await page.close() }
    })

    it.each([collapsed])('retains corner bell and navigation placement on the inbox, collapsed=%s', async (collapsed) => {
      useShellStore.setState({ sidebarCollapsed: collapsed })
      const view = render(sidebarFixture('en', 'Alex Lin'))
      const page = await browser.newPage({ viewport: { width: 1352, height: 900 } })
      const snapshots = []
      try {
        for (const interactive of [true, false]) {
          view.rerender(sidebarFixture('en', 'Alex Lin', interactive))
          await page.setContent(`<style>${stylesheet}</style>${view.container.innerHTML}`)
          snapshots.push(await page.locator('[data-shell-sidebar]').evaluate(sidebar => {
            const bell = sidebar.querySelector('.tabler-icon-bell')!.closest('button, [role="img"]')!
            const elements = [bell, bell.querySelector('svg')!, bell.querySelector('[data-notification-dot]')!, sidebar.querySelector('[data-shell-sidebar-toggle]')!, sidebar.querySelector('[data-shell-search]')!, sidebar.querySelector('nav')!]
            return elements.map(element => {
              const bounds = element.getBoundingClientRect()
              return { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height }
            })
          }))
          expect(await page.locator('[data-shell-sidebar] [role="img"]:has(.tabler-icon-bell)').count()).toBe(interactive ? 0 : 1)
        }
        expect(snapshots[1]).toEqual(snapshots[0])
      } finally { await page.close() }
    })

    it.each(cases.filter(scenario => scenario.collapsed === collapsed))('groups the brand controls and account at $width in $locale, collapsed=$collapsed, $mode with forced colors $forcedColors', async ({ width, locale, collapsed, mode, forcedColors }) => {
      useShellStore.setState({ sidebarCollapsed: collapsed })
      const view = render(sidebarFixture(locale, 'Alex Lin'))
      const page = await browser.newPage({ viewport: { width, height: 900 }, forcedColors })
      try {
        const variables = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
        await page.setContent(`<html lang="${locale}" class="${mode}" style="${variables}"><head><style>${stylesheet}</style></head><body>${view.container.innerHTML}</body></html>`)
        await page.evaluate(() => document.fonts.ready)
        const header = await page.evaluate(() => {
          const sidebar = document.querySelector<HTMLElement>('[data-shell-sidebar]')!
          const bounds = (element: Element) => {
            const rect = element.getBoundingClientRect()
            return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height, centerX: rect.left + rect.width / 2, centerY: rect.top + rect.height / 2 }
          }
          const controls = [...sidebar.querySelectorAll<HTMLElement>('button, a[href]')]
          const navigationEnd = sidebar.querySelector('nav')!.lastElementChild as HTMLElement
          const create = sidebar.querySelector<HTMLElement>('.k-make')!
          const tools = ['[data-shell-search]', 'button:has(.tabler-icon-bell)', 'button:has(.tabler-icon-sun)', '[data-shell-sidebar-toggle]'].map(selector => sidebar.querySelector<HTMLElement>(selector)!)
          return {
            sidebar: bounds(sidebar), brand: bounds(sidebar.querySelector('[data-shell-conversation-entry]')!),
            brandText: sidebar.querySelector('[data-shell-conversation-entry] b')?.textContent ?? null,
            firstControlIsBrand: controls[0]?.hasAttribute('data-shell-conversation-entry') === true,
            afterNavigation: controls.slice(controls.indexOf(navigationEnd) + 1).map(element => element === create ? 'create' : element.hasAttribute('data-shell-account') ? 'account' : tools.indexOf(element) >= 0 ? ['search', 'bell', 'theme', 'toggle'][tools.indexOf(element)]! : 'unexpected'),
            tools: tools.map(element => {
              const icon = element.querySelector('svg')!
              return { ...bounds(element), icon: { ...bounds(icon), strokeWidth: getComputedStyle(icon).strokeWidth } }
            }),
            overflow: sidebar.scrollWidth > sidebar.clientWidth,
          }
        })
        expect(header.sidebar.width).toBe(collapsed ? 84 : 204)
        expect(header.overflow).toBe(false)
        expect(header.firstControlIsBrand).toBe(true)
        expect(header.brandText).toBe(collapsed ? null : 'Orbit')
        expect(header.afterNavigation).toEqual(['create', 'account', 'search', 'bell', 'theme', 'toggle'])
        expectToolGeometry(header, collapsed)
        await assertBrandFills(page)
        const shortAccount = await measureAccount(page)
        if (collapsed) {
          expect(shortAccount.avatar!.centerX).toBeCloseTo(header.tools[0]!.centerX, 0)
          expect(shortAccount.textHidden).toBe(true)
          expect(view.container.querySelector('[data-shell-account]')).toHaveAttribute('title', `Alex Lin, ${email}`)
        } else {
          expect(shortAccount.gap).toBeGreaterThanOrEqual(0)
          expect(shortAccount.gap).toBeLessThanOrEqual(2)
          expect(shortAccount.avatar).toBeNull()
          expect(shortAccount.name.fontSize).toBe('14px')
          expect(shortAccount.name.weight).toBe('500')
          expect(shortAccount.email.fontSize).toBe('12px')
          expect(shortAccount.email.whiteSpace).toBe('nowrap')
          expect(shortAccount.email.ellipsis).toBe('ellipsis')
          expect(shortAccount.email.overflows).toBe(true)
        }
        view.rerender(sidebarFixture(locale))
        await page.evaluate(markup => { document.body.innerHTML = markup }, view.container.innerHTML)
        const loadingHeight = await page.locator('[data-shell-account]').evaluate(element => element.getBoundingClientRect().height)
        expect(Math.abs(loadingHeight - shortAccount.rowHeight)).toBeLessThanOrEqual(0.1)
        for (const name of [longName, 'Alexandrasupercalifragilisticexpialidocious']) {
          view.rerender(sidebarFixture(locale, name))
          expect(within(view.container).getByRole('button', { name: `${name}, ${email}` })).toHaveAttribute('aria-haspopup', 'menu')
          await page.evaluate(markup => { document.body.innerHTML = markup }, view.container.innerHTML)
          const account = await measureAccount(page)
          if (collapsed) {
            expect(account.textHidden).toBe(true)
            expect(account.avatar!.centerX).toBeCloseTo(header.tools[0]!.centerX, 0)
          } else {
            expectNameTruncation(account, name)
          }
        }
      } finally { await page.close() }
    })
  })
}

// WHY: locator.hover() waits for a stable box over several frames before each move, and the hover and press transitions run their full time, which spent about 11 of the 15 s case budget on 11 sidebar controls in three states and timed out on a busy machine. The controls do not move, so the real mouse goes to the centre of each box and presses where it hovers, finite transitions jump to their end, and the case asserts that the pointer, the press or the keyboard focus reached the control. https://github.com/orbit-habits/orbit-tickets/issues/3141
async function assertBrandFills(page: Page) {
  for (const control of await page.locator('[data-shell-sidebar] button, [data-shell-sidebar] a[href]').all()) {
    const box = (await control.boundingBox())!
    for (const state of ['hover', 'press', 'focus'] as const) {
      if (state === 'hover') await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      else if (state === 'press') await page.mouse.down()
      else {
        await page.mouse.move(0, 0)
        await page.mouse.up()
        await page.keyboard.press('Shift')
        await control.focus()
      }
      const reached = await control.evaluate(reachRestingState, state)
      const fill = await control.evaluate(inspectInteractionSurface, INTERACTION_FILL_CLEARANCE)
      expect(reached, `${fill.control} ${state} reached`).toBe(true)
      if (fill.centering) { expect(fill.centering.inline, `${fill.control} ${state}`).toBeLessThanOrEqual(0.5); expect(fill.centering.block, `${fill.control} ${state}`).toBeLessThanOrEqual(0.5) }
      expect(fill.violations, `${fill.control} ${state}`).toEqual([])
    }
    await control.blur()
  }
}

// WHY: it runs inside the page, so it holds no outside name. finish() gives the end style that settleAnimations waits for, and it throws on a loop, so loops, paused and scroll animations stay as they are. https://developer.mozilla.org/docs/Web/API/Animation/finish
function reachRestingState(element: Element, state: 'hover' | 'press' | 'focus') {
  return new Promise<boolean>(resolve => requestAnimationFrame(() => {
    for (let round = 0; round < 4; round++) {
      const running = document.getAnimations().filter(animation => animation.playState !== 'paused' && animation.playState !== 'finished'
        && animation.timeline instanceof DocumentTimeline && animation.effect?.getComputedTiming().iterations !== Infinity)
      if (running.length === 0) break
      for (const animation of running) animation.finish()
    }
    // WHY: the page has no doctype, and in quirks mode a :hover or :active selector with no tag matches no button. https://quirks.spec.whatwg.org/#the-active-and-hover-quirk
    const tag = element.localName
    resolve(element.matches(state === 'focus' ? ':focus-visible' : state === 'press' ? `${tag}:hover:active` : `${tag}:hover`))
  }))
}

async function measureAccount(page: Awaited<ReturnType<Browser['newPage']>>) {
  return page.evaluate(() => {
    const row = document.querySelector<HTMLElement>('[data-shell-account]')!
    const avatar = row.querySelector<HTMLElement>('[aria-hidden="true"]')
    const name = row.querySelector<HTMLElement>('[data-shell-account-name]')!
    const email = row.querySelector<HTMLElement>('[data-shell-account-email]')!
    const stack = name.parentElement!
    const bounds = (element: Element) => {
      const rect = element.getBoundingClientRect()
      return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, height: rect.height, centerY: rect.top + rect.height / 2, centerX: rect.left + rect.width / 2 }
    }
    const text = (element: HTMLElement) => {
      const style = getComputedStyle(element)
      return { ...bounds(element), lineHeight: parseFloat(style.lineHeight), fontSize: style.fontSize, weight: style.fontWeight,
        whiteSpace: style.whiteSpace, ellipsis: style.textOverflow, overflow: style.overflow, clamp: style.webkitLineClamp,
        overflows: element.scrollWidth > element.clientWidth || element.scrollHeight > element.clientHeight }
    }
    return { rowHeight: row.getBoundingClientRect().height, rowRight: row.getBoundingClientRect().right,
      avatar: avatar ? bounds(avatar) : null, stack: bounds(stack), name: text(name), email: text(email),
      gap: bounds(email).top - bounds(name).bottom,
      textHidden: stack.getBoundingClientRect().width <= 1 && getComputedStyle(stack).overflow === 'hidden' }
  })
}

function expectNameTruncation(account: Awaited<ReturnType<typeof measureAccount>>, name: string) {
  expect(account.name.height).toBeLessThanOrEqual(account.name.lineHeight * 2 + 0.5)
  expect(account.email.height).toBeCloseTo(account.email.lineHeight, 0)
  expect(account.name.left).toBe(account.email.left)
  expect(account.name.right).toBe(account.email.right)
  expect(account.name.right).toBeLessThanOrEqual(account.rowRight)
  expect(account.email.right).toBeLessThanOrEqual(account.rowRight)
  expect(account.name.whiteSpace).toBe(name === longName ? 'normal' : 'nowrap')
  expect(account.name.overflow).toBe('hidden')
  if (name === longName) {
    expect(account.name.height).toBeCloseTo(account.name.lineHeight * 2, 0)
    expect(account.name.clamp).toBe('2')
    expect(account.name.overflows).toBe(true)
  } else {
    expect(account.name.ellipsis).toBe('ellipsis')
    expect(account.name.overflows).toBe(true)
  }
}

type RailHeader = { sidebar: { left: number; right: number }; tools: Array<{ width: number; height: number; left: number; right: number; top: number; bottom: number; centerX: number; centerY: number; icon: { width: number; height: number; centerX: number; centerY: number; strokeWidth: string } }> }

function expectToolGeometry(header: RailHeader, collapsed: boolean) {
  for (const control of header.tools) {
    expect(control.width).toBe(44)
    expect(control.height).toBe(44)
    expect(control.left).toBeGreaterThanOrEqual(header.sidebar.left)
    expect(control.right).toBeLessThanOrEqual(header.sidebar.right)
    expect([control.icon.width, control.icon.height]).toEqual([20, 20])
    expect(control.icon.strokeWidth).toBe('2px')
    expect(Math.abs(control.icon.centerX - control.centerX), 'glyph inline centre').toBeLessThanOrEqual(0.5)
    expect(Math.abs(control.icon.centerY - control.centerY), 'glyph block centre').toBeLessThanOrEqual(0.5)
  }
  for (const [index, control] of header.tools.entries()) {
    if (index === 0) continue
    const previous = header.tools[index - 1]!
    if (collapsed) {
      expect(control.top).toBeGreaterThanOrEqual(previous.bottom)
      expect(control.centerX).toBe(header.tools[0]!.centerX)
    } else {
      expect(control.left).toBeGreaterThanOrEqual(previous.right)
      expect(control.centerY).toBe(header.tools[0]!.centerY)
    }
  }
}
