import { settleAnimations } from '@/e2e/layout/settle-animations'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { closeChrome, registerChromeLaunchHook, type Browser, type BrowserLaunch } from '@/__tests__/support/chromium'

const branchTitle = 'Branch child with a long title about preparing the room and collecting every book and notebook for the next reading session'

describe('mounted headless menu lifecycle in Chromium', () => {
  let launch: BrowserLaunch | undefined
  let browser: Browser
  let stylesheet: string
  let script: string
  registerChromeLaunchHook(beforeAll, async (next) => { launch = next; browser = await next })
  beforeAll(async () => {
    const source = resolve('app/globals.css')
    stylesheet = (await postcss([tailwind()]).process(readFileSync(source, 'utf8'), { from: source })).css
    script = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { build } from 'esbuild';
      const options = JSON.parse(process.argv[1]);
      const result = await build({ ...options, alias: { '@sentry/nextjs': '@sentry/browser' }, plugins: [{
        name: 'notification-boundaries', setup(build) {
          build.onResolve({ filter: /^next\\/navigation$|^@\\/hooks\\/use-notification-inbox$|^@\\/hooks\\/use-color-scheme$/ }, ({ path }) => ({ path, namespace: 'notifications' }));
          build.onLoad({ filter: /.*/, namespace: 'notifications' }, ({ path }) => ({ contents: path === 'next/navigation'
            ? 'export const useRouter = () => ({ push() {} }); export const usePathname = () => "/today"; export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export const unstable_isUnrecognizedActionError = () => false;'
            : path === '@/hooks/use-color-scheme'
              ? 'export const useColorScheme = () => ({ currentTheme: document.documentElement.classList.contains("light") ? "light" : "dark", toggleTheme() {} });'
              : 'export const useNotificationInbox = () => ({ visibleUnreadCount: 0 });' }));
        }
      }] });
      process.stdout.write(result.outputFiles[0].text);
    `, JSON.stringify({
      entryPoints: ['__tests__/support/menu-lifecycle.tsx'], bundle: true, write: false,
      format: 'iife', platform: 'browser', jsx: 'automatic',
      define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    })], { maxBuffer: 10 * 1024 * 1024 }).toString()
  })
  afterAll(async () => { await closeChrome(launch) }, 30_000)

  async function mount(surface: 'habit' | 'composer' | 'frequency' | 'account' | 'calendar', locale: 'en' | 'pt-BR', width: number, height: number, mode: 'light' | 'dark' = 'dark', reducedMotion: 'reduce' | 'no-preference' = 'reduce', hasTouch = false) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion, hasTouch })
    onTestFinished(async () => { await page.close() })
    const theme = Object.entries(resolveWebThemeVariables('orange', mode)).map(([key, value]) => `${key}:${value}`).join(';')
    await page.setContent(`<html class="${mode}" style="${theme}"><style>${stylesheet}</style><div id="root"></div><script id="configuration" type="application/json">${JSON.stringify({ surface, locale })}</script></html>`)
    await loadAppFonts(page)
    const pageError = new Promise<never>((_, reject) => page.once('pageerror', reject))
    await page.addScriptTag({ content: script })
    await Promise.race([page.locator('#root > *').first().waitFor({ state: 'attached' }), pageError])
    return page
  }

  it('lets the first outside pointer press dismiss the account menu and activate its destination', async () => {
    const page = await mount('account', 'en', 1024, 900)
    await page.getByRole('button', { name: 'Person, person@example.com', exact: true }).click()
    await page.getByRole('menu').waitFor({ state: 'visible' })
    const outside = page.getByRole('button', { name: 'After menu' })
    const bounds = (await outside.boundingBox())!
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await expect.poll(() => page.getByLabel('Outside clicks').textContent()).toBe('1')
    await expect.poll(() => page.getByRole('menu').count()).toBe(0)
  })

  it.each([
    { surface: 'account', width: 1024, trigger: 'Person, person@example.com' },
    { surface: 'habit', width: 1280, trigger: '' },
    { surface: 'composer', width: 412, trigger: en.shell.composer.actions },
    { surface: 'frequency', width: 412, trigger: en.habits.listOptions },
    { surface: 'calendar', width: 412, trigger: en.calendar.options },
  ] as const)('releases $surface pointer input after Escape and outside dismissal', async ({ surface, width, trigger: label }) => {
    const page = await mount(surface, 'en', width, 915)
    const trigger = surface === 'habit' ? page.locator('[data-habit-row-control="menu"]') : page.getByRole('button', { name: label, exact: true, includeHidden: true })
    const overlays = page.getByRole('menu').or(page.getByRole('dialog'))
    const outside = page.getByRole('button', { name: 'After menu' })
    for (const dismissal of ['Escape', 'outside'] as const) {
      await trigger.hover()
      await page.mouse.down()
      await expect.poll(() => overlays.count()).toBeGreaterThan(0)
      await page.mouse.move(0, 0)
      await page.mouse.up()
      await expect.poll(() => overlays.count()).toBeGreaterThan(0)
      if (dismissal === 'Escape') await page.keyboard.press('Escape')
      else {
        const backdrop = page.locator('.orbit-sheet-backdrop')
        if (await backdrop.count()) await page.mouse.click(4, 4)
        else {
          const bounds = (await outside.boundingBox())!
          await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
        }
      }
      await expect.poll(() => overlays.count()).toBe(0)
      await expect.poll(() => trigger.evaluate((element) => element === document.activeElement)).toBe(true)
      const previous = Number(await page.getByLabel('Outside clicks').textContent())
      await outside.click()
      expect(await page.getByLabel('Outside clicks').textContent()).toBe(String(previous + 1))
    }
  })

  it('drills through consecutive row menus at 320px with doubled text', async () => {
    const page = await mount('habit', 'en', 320, 915)

    try {
      await page.locator('html').evaluate((root) => { root.style.fontSize = '32px' })
      for (const title of ['Parent', branchTitle]) {
        await page.locator('[data-habit-row-control="menu"]').click()
        const menu = page.getByRole('menu', { name: title, exact: true })
        await expect.poll(() => menu.isVisible()).toBe(true)
        await menu.getByRole('menuitem', { name: en.habits.actions.openSubHabits, exact: true }).click()
        await expect.poll(() => menu.count()).toBe(0)
      }
      expect(await page.getByText('Deepest child', { exact: true }).isVisible()).toBe(true)
    } finally { await page.close() }
  })

  it('keeps keyboard submission focus in the composer while send becomes a disabled microphone', async () => {
    const page = await mount('composer', 'en', 412, 915)
    const input = page.getByRole('textbox')
    await input.fill('Next message')
    const send = page.getByRole('button', { name: en.shell.composer.send, exact: true })
    await send.focus()
    await page.keyboard.press('Enter')
    await expect.poll(() => input.inputValue()).toBe('')
    await expect.poll(() => page.locator('[data-composer-root]').evaluate(root => root.contains(document.activeElement))).toBe(true)
    await expect.poll(() => input.evaluate(element => element === document.activeElement)).toBe(true)
    expect(await page.getByRole('button', { name: en.shell.composer.voice.start, exact: true }).isDisabled()).toBe(true)
  })

  it('keeps the opening release from selecting a sheet item beneath its trigger', async () => {
    const page = await mount('composer', 'en', 412, 915)
    const trigger = page.getByRole('button', { name: en.shell.composer.actions, exact: true, includeHidden: true })
    const bounds = (await trigger.boundingBox())!
    const point = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }
    await page.mouse.move(point.x, point.y)
    await page.mouse.down()
    const menu = page.getByRole('menu', { name: en.shell.composer.actions, exact: true })
    await menu.waitFor({ state: 'visible' })
    await page.getByRole('dialog').evaluate(settleAnimations)
    await expect.poll(() => page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[role="menuitem"]') != null, point)).toBe(true)
    await page.mouse.up()
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    expect(await page.getByRole('dialog').getAttribute('data-open')).not.toBeNull()
    await expect.poll(() => trigger.getAttribute('aria-expanded')).toBe('true')
    expect(await page.getByLabel('Composer selections').textContent()).toBe('0')
    await menu.getByRole('menuitem', { name: en.shell.composer.attach.image, exact: true }).click()
    await expect.poll(() => page.getByLabel('Composer selections').textContent()).toBe('1')
    await expect.poll(() => menu.count()).toBe(0)
  })

  it('preserves the scrolled frequency choice when the focused sheet body resizes', async () => {
    const page = await mount('frequency', 'en', 844, 390, 'dark', 'no-preference')
    await page.getByRole('button', { name: en.habits.listOptions }).click()
    await page.getByRole('menuitem', { name: en.habits.frequencyFilter }).click()
    const choices = page.getByRole('menuitemcheckbox')
    await expect.poll(() => choices.count()).toBe(6)
    await page.getByRole('dialog', { name: en.habits.frequencyFilter }).evaluate(settleAnimations)
    await choices.first().focus()
    await expect.poll(() => choices.first().evaluate((element) => element === document.activeElement)).toBe(true)
    const last = choices.last()
    await last.scrollIntoViewIfNeeded()
    const before = await last.evaluate((element) => {
      const body = element.closest<HTMLElement>('[data-slot="sheet-body"]')!
      return { scrollTop: body.scrollTop, clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, bottom: element.getBoundingClientRect().bottom }
    })
    await choices.first().evaluate((element) => {
      const body = element.closest<HTMLElement>('[data-slot="sheet-body"]')!
      body.style.width = `${body.clientWidth - 1}px`
    })
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    const bounds = (await last.boundingBox())!
    const after = await last.evaluate((element) => {
      const body = element.closest<HTMLElement>('[data-slot="sheet-body"]')!
      return { scrollTop: body.scrollTop, clientHeight: body.clientHeight, scrollHeight: body.scrollHeight, active: document.activeElement?.textContent }
    })
    expect(bounds.y).toBeGreaterThanOrEqual(0)
    expect(bounds.y + bounds.height, JSON.stringify({ before, after })).toBeLessThanOrEqual(390)
  })
})
