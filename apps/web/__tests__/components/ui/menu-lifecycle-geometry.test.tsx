import { settleAnimations } from '@/e2e/layout/settle-animations'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { resolveWebThemeVariables } from '@/lib/theme-dom'
import { loadAppFonts } from '@/__tests__/support/app-fonts'
import { expectInteractionFill } from '@/e2e/layout/label-interaction-fill'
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

  it.each(['no-preference', 'reduce'] as const)('samples compact entrance transition frames with %s motion', async (reducedMotion) => {
    const page = await mount('habit', 'en', 390, 844, 'dark', reducedMotion)
    const trigger = page.locator('[data-habit-row-control="menu"]')
    await trigger.waitFor({ state: 'visible' })
    const [frames] = await Promise.all([
      page.evaluate((travels) => new Promise<{ y: number; top: number; opacity: number; backdrop: number }[]>((resolve, reject) => {
        const frames: { y: number; top: number; opacity: number; backdrop: number }[] = []
        const entrance = new Set(['panel opacity', 'backdrop opacity', ...travels ? ['panel transform'] : []])
        const expectedRuns = [...entrance]
        const runs = new Map<string, number>()
        let settledFrames = 0
        const transitionOwner = (event: TransitionEvent) => {
          const target = event.target as Element
          const owner = target.matches('.orbit-sheet-panel') ? 'panel' : target.matches('.orbit-sheet-backdrop') ? 'backdrop' : null
          return owner ? `${owner} ${event.propertyName}` : ''
        }
        const ran = (event: TransitionEvent) => {
          const transition = transitionOwner(event)
          runs.set(transition, (runs.get(transition) ?? 0) + 1)
        }
        const ended = (event: TransitionEvent) => {
          if (!entrance.delete(transitionOwner(event))) return
          const missing = [...entrance].find(transition => !runs.has(transition))
          if (missing) reject(new Error(`The ${missing} entrance transition never ran`))
        }
        const cancelled = (event: TransitionEvent) => {
          const transition = transitionOwner(event)
          if (entrance.has(transition)) reject(new Error(`The ${transition} entrance transition was cancelled`))
        }
        const listeners = [['transitionrun', ran], ['transitionend', ended], ['transitioncancel', cancelled]] as const
        for (const [type, listener] of listeners) document.addEventListener(type, listener)
        function sample() {
          const panel = document.querySelector('.orbit-sheet-panel')
          const backdrop = document.querySelector('.orbit-sheet-backdrop')
          if (panel && backdrop) {
            const style = getComputedStyle(panel)
            frames.push({ y: new DOMMatrixReadOnly(style.transform).m42, top: panel.getBoundingClientRect().top,
              opacity: Number(style.opacity), backdrop: Number(getComputedStyle(backdrop).opacity) })
            const runningTransitions = panel.getAnimations().length + backdrop.getAnimations().length
            settledFrames = entrance.size === 0 && runningTransitions === 0 ? settledFrames + 1 : 0
          }
          if (settledFrames < 3) requestAnimationFrame(sample)
          else {
            for (const [type, listener] of listeners) document.removeEventListener(type, listener)
            const repeated = expectedRuns.find(transition => runs.get(transition) !== 1)
            if (repeated) reject(new Error(`The ${repeated} entrance transition ran ${runs.get(repeated) ?? 0} times in one open`))
            else resolve(frames)
          }
        }
        requestAnimationFrame(sample)
      }), reducedMotion === 'no-preference'),
      trigger.click(),
    ])
    expect(frames.length).toBeGreaterThan(2)
    if (reducedMotion === 'no-preference') {
      expect(Math.max(...frames.map(frame => frame.y))).toBeGreaterThan(1)
      expect(frames.some(frame => frame.opacity > 0 && frame.opacity < 1)).toBe(true)
      expect(frames.some(frame => frame.backdrop > 0 && frame.backdrop < 1)).toBe(true)
      expect(Math.max(...frames.map(frame => frame.top)) - frames.at(-1)!.top).toBeGreaterThan(1)
    } else expect(frames.every(frame => frame.y === 0)).toBe(true)
    expect(frames.at(-1)).toMatchObject({ y: 0, opacity: 1, backdrop: 1 })
    expect(frames.slice(-3).every(frame => frame.y === 0 && frame.opacity === 1 && frame.backdrop === 1), JSON.stringify(frames)).toBe(true)
  })

  it('samples reduced anchored exit transition frames without scale or travel', async () => {
    const page = await mount('habit', 'en', 1280, 900)
    await page.locator('[data-habit-row-control="menu"]').click()
    await page.getByRole('menu').waitFor({ state: 'visible' })
    const [frames] = await Promise.all([
      page.evaluate(() => new Promise<{ scaleX: number; scaleY: number; x: number; y: number; opacity: number }[]>((resolve, reject) => {
        const frames: { scaleX: number; scaleY: number; x: number; y: number; opacity: number }[] = []
        let exit: 'pending' | 'running' | 'ended' = 'pending'
        let failure: Error | undefined
        const isExit = (event: AnimationEvent) => (event.target as Element).matches('.orbit-menu-panel') && event.animationName === 'orbit-menu-fade-out'
        const started = (event: AnimationEvent) => { if (isExit(event)) exit = 'running' }
        const ended = (event: AnimationEvent) => {
          if (!isExit(event)) return
          if (exit === 'pending') failure = new Error('The orbit-menu-fade-out exit animation ended before it started')
          exit = 'ended'
        }
        const cancelled = (event: AnimationEvent) => {
          if (isExit(event)) failure = new Error('The orbit-menu-fade-out exit animation was cancelled')
        }
        const listeners = [['animationstart', started], ['animationend', ended], ['animationcancel', cancelled]] as const
        for (const [type, listener] of listeners) document.addEventListener(type, listener)
        function finish(outcome: () => void) {
          for (const [type, listener] of listeners) document.removeEventListener(type, listener)
          outcome()
        }
        function sample() {
          const panel = document.querySelector('.orbit-menu-panel[data-state="closed"]')
          if (panel) {
            const style = getComputedStyle(panel)
            const matrix = new DOMMatrixReadOnly(style.transform)
            frames.push({ scaleX: matrix.m11, scaleY: matrix.m22, x: matrix.m41, y: matrix.m42, opacity: Number(style.opacity) })
          }
          const error = failure
          if (error) finish(() => reject(error))
          else if (exit === 'ended') finish(() => resolve(frames))
          else if (!document.querySelector('.orbit-menu-panel')) finish(() => reject(new Error('The menu left before its orbit-menu-fade-out exit animation ended')))
          else requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })),
      page.keyboard.press('Escape'),
    ])
    expect(frames.length).toBeGreaterThan(0)
    expect(frames.every(frame => frame.scaleX === 1 && frame.scaleY === 1 && frame.x === 0 && frame.y === 0), JSON.stringify(frames)).toBe(true)
    expect(frames.some(frame => frame.opacity < 1)).toBe(true)
    expect(await page.getByRole('menu').count()).toBe(0)
  })

  it.each([320, 360, 384, 412].flatMap(width => (['en', 'pt-BR'] as const).flatMap(locale =>
    (['dark', 'light'] as const).map(mode => ({ width, locale, mode })))))
    ('reopens the Today menu with a real pointer and checks its fill at $width pixels in $locale, $mode', async ({ width, locale, mode }) => {
      const page = await mount('frequency', locale, width, 915, mode)
      const words = locale === 'en' ? en : ptBR
      const trigger = page.getByRole('button', { name: words.habits.listOptions, exact: true })
      await trigger.click()
      await page.getByRole('menu', { name: words.habits.listOptions, exact: true }).waitFor({ state: 'visible' })
      expect(await trigger.count()).toBe(0)
      await page.keyboard.press('Escape')
      await expect.poll(() => page.getByRole('menu').count()).toBe(0)
      await expect.poll(() => trigger.evaluate(element => element === document.activeElement)).toBe(true)
      await expectInteractionFill(trigger)
      expect(await page.getByRole('menu').count()).toBe(0)
    })

  it('rejects a menu trigger with no opening press fill', async () => {
    const page = await mount('frequency', 'en', 320, 915)
    await page.addStyleTag({ content: '[data-menu-trigger][data-state="open"] { background-color: transparent !important; }' })
    const trigger = page.getByRole('button', { name: en.habits.listOptions, exact: true, includeHidden: true })
    await expect(expectInteractionFill(trigger)).rejects.toThrow('press: the fill paints a visible surface')
    expect(await page.getByRole('menu').count()).toBe(0)
  })

  it.each([320, 360, 384, 412].flatMap(width => (['en', 'pt-BR'] as const).flatMap(locale =>
    (['dark', 'light'] as const).map(mode => ({ width, locale, mode })))))
    ('paints the Today trigger throughout an opening press at $width pixels in $locale, $mode', async ({ width, locale, mode }) => {
      const page = await mount('frequency', locale, width, 915, mode, 'reduce', true)
      const words = locale === 'en' ? en : ptBR
      const trigger = page.getByRole('button', { name: words.habits.listOptions, exact: true, includeHidden: true })
      await trigger.waitFor({ state: 'visible' })
      const radius = await trigger.evaluate(element => getComputedStyle(element).borderRadius)
      const bounds = (await trigger.boundingBox())!
      const touch = await page.context().newCDPSession(page)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 }] })
      await page.getByRole('menu').waitFor({ state: 'visible' })
      const expectedFill = mode === 'dark' ? 'rgba(250, 250, 250, 0.13)' : 'rgba(9, 9, 11, 0.11)'
      await expect.poll(() => trigger.evaluate(element => getComputedStyle(element).backgroundColor)).toBe(expectedFill)
      const pressed = await trigger.evaluate(element => ({
        nativeActive: element.matches(':active'),
        fill: getComputedStyle(element).backgroundColor,
        radius: getComputedStyle(element).borderRadius,
        width: element.getBoundingClientRect().width,
        height: element.getBoundingClientRect().height,
      }))
      expect(pressed.fill, JSON.stringify(pressed)).toBe(expectedFill)
      expect(pressed.radius).toBe(radius)
      expect(pressed.width).toBe(48)
      expect(pressed.height).toBe(48)
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await page.keyboard.press('Escape')
      await expect.poll(() => trigger.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
    })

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
      await trigger.evaluate(settleAnimations)
      expect(await trigger.evaluate(element => getComputedStyle(element).backgroundColor)).toBe('rgba(250, 250, 250, 0.13)')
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

  it.each((['en', 'pt-BR'] as const).flatMap((locale) => (['light', 'dark'] as const).map((mode) => ({ locale, mode }))))('drills through consecutive row menus at 320px with doubled $locale text in $mode', async ({ locale, mode }) => {
    const page = await mount('habit', locale, 320, 915, mode)
    const words = locale === 'en' ? en : ptBR
    try {
      await page.locator('html').evaluate((root) => { root.style.fontSize = '32px' })
      for (const title of ['Parent', branchTitle]) {
        await page.locator('[data-habit-row-control="menu"]').click()
        const menu = page.getByRole('menu', { name: title, exact: true })
        await expect.poll(() => menu.isVisible()).toBe(true)
        await menu.getByRole('menuitem', { name: words.habits.actions.openSubHabits, exact: true }).click()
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

  it.each([0, 44])('keeps every frequency choice within landscape safe bounds with %ipx inline insets after scrolling', async (inlineInset) => {
    const page = await mount('frequency', 'en', 844, 390, 'dark', 'no-preference')
    try {
      const bottomInset = inlineInset === 0 ? 0 : 21
      await page.locator('html').evaluate((root, insets) => {
        root.style.setProperty('--safe-left', `${insets.inline}px`)
        root.style.setProperty('--safe-right', `${insets.inline}px`)
        root.style.setProperty('--safe-bottom', `${insets.bottom}px`)
      }, { inline: inlineInset, bottom: bottomInset })
      await page.getByRole('button', { name: en.habits.listOptions }).click()
      const options = page.getByRole('dialog', { name: en.habits.listOptions, exact: true }).getByRole('menuitem')
      await page.getByRole('dialog', { name: en.habits.listOptions, exact: true }).evaluate(settleAnimations)
      expect(await options.count()).toBe(5)
      for (const option of await options.all()) await option.scrollIntoViewIfNeeded()
      await page.getByRole('menuitem', { name: en.habits.frequencyFilter }).click()
      const frequency = page.getByRole('dialog', { name: en.habits.frequencyFilter })
      await frequency.waitFor({ state: 'visible' })
      await frequency.evaluate(settleAnimations)
      expect(await frequency.evaluate((element) => new DOMMatrixReadOnly(getComputedStyle(element).transform).m42)).toBe(0)
      const panel = (await frequency.boundingBox())!
      expect(panel.height).toBeLessThanOrEqual(390 * 0.85)
      expect(panel.y).toBeGreaterThanOrEqual(24)
      const choices = frequency.getByRole('menuitemcheckbox')
      expect(await choices.count()).toBe(6)
      for (const choice of await choices.all()) {
        await choice.scrollIntoViewIfNeeded()
        const bounds = (await choice.boundingBox())!
        expect(bounds.x).toBeGreaterThanOrEqual(inlineInset)
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(844 - inlineInset)
        expect(bounds.y).toBeGreaterThanOrEqual(0)
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(390 - bottomInset)
      }
    } finally { await page.close() }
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

  it.each([160.125, 160.5, 160.59375, 160.875])('keeps an overflowing anchored menu and its focused actions within the 8px viewport inset under an anchor bottom at %spx', async (anchorBottom) => {
    const page = await mount('frequency', 'en', 915, 412)
    await page.locator('html').evaluate((root) => { root.style.fontSize = '200%' })
    const trigger = page.getByRole('button', { name: en.habits.listOptions, exact: true })
    await trigger.waitFor({ state: 'visible' })
    await trigger.evaluate((button, bottom) => {
      button.style.marginTop = `${bottom - button.getBoundingClientRect().bottom}px`
    }, anchorBottom)
    expect(await trigger.evaluate((button) => button.getBoundingClientRect().bottom)).toBe(anchorBottom)
    await trigger.click()
    const menu = page.getByRole('menu', { name: en.habits.listOptions, exact: true })
    await menu.waitFor({ state: 'visible' })
    await menu.evaluate(settleAnimations)
    const bounds = (await menu.boundingBox())!
    expect(bounds.y).toBeGreaterThanOrEqual(8)
    expect(bounds.y + bounds.height).toBeLessThanOrEqual(404)
    expect(await menu.evaluate((panel) => panel.scrollHeight > panel.clientHeight)).toBe(true)
    const items = await menu.getByRole('menuitem').all()
    expect(items.length).toBe(5)
    for (const [index, item] of items.entries()) {
      await page.keyboard.press(index === 0 ? 'Home' : 'ArrowDown')
      await expect.poll(() => item.evaluate((element) => element === document.activeElement)).toBe(true)
      const rectangle = (await item.boundingBox())!
      expect(rectangle.y).toBeGreaterThanOrEqual(8)
      expect(rectangle.y + rectangle.height).toBeLessThanOrEqual(404)
    }
  })

  it.each((['en', 'pt-BR'] as const).flatMap((locale) =>
    [160.125, 160.5, 160.59375, 160.875].map((anchorBottom) => ({ locale, anchorBottom }))))
    ('scrolls every short-landscape $locale habit menu action into pointer and keyboard reach at $anchorBottom px', async ({ locale, anchorBottom }) => {
      const page = await mount('habit', locale, 915, 412)
      const words = locale === 'en' ? en : ptBR
      await page.locator('html').evaluate((root) => { root.style.fontSize = '200%' })
      const trigger = page.locator('[data-habit-row-control="menu"]')
      await trigger.waitFor({ state: 'visible' })
      await expect.poll(() => trigger.evaluate(async (button, bottom) => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
        const main = button.closest('main')!
        const currentTop = Number.parseFloat(main.style.top || '0')
        const delta = bottom - button.getBoundingClientRect().bottom
        if (delta !== 0) {
          main.style.position = 'relative'
          main.style.top = `${currentTop + delta}px`
          await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        }
        return button.getBoundingClientRect().bottom
      }, anchorBottom)).toBe(anchorBottom)
      await trigger.click()
      const menu = page.getByRole('menu', { name: 'Parent', exact: true })
      await menu.waitFor({ state: 'visible' })
      await menu.evaluate(settleAnimations)
      const measured = await menu.evaluate(async (panel) => {
        const first = panel.getBoundingClientRect()
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        const second = panel.getBoundingClientRect()
        return {
          settled: first.x === second.x && first.y === second.y && first.width === second.width && first.height === second.height,
          y: second.y,
          bottom: second.y + second.height,
          scrollable: panel.scrollHeight > panel.clientHeight,
        }
      })
      expect(measured.settled).toBe(true)
      expect(measured.y).toBeGreaterThanOrEqual(8)
      expect(measured.bottom).toBeLessThanOrEqual(404)
      expect(measured.scrollable).toBe(true)
      const items = menu.getByRole('menuitem')
      expect(await items.allTextContents()).toEqual([
        words.habits.actions.addSubHabit, words.habits.actions.moveUnder, words.habits.actions.skip,
        words.common.edit, words.habits.actions.duplicate, words.common.select,
        words.habits.actions.openSubHabits, words.habits.actions.delete,
      ])
      for (const item of await items.all()) {
        await item.scrollIntoViewIfNeeded()
        await item.hover()
        const reachable = await item.evaluate((element) => {
          const rectangle = element.getBoundingClientRect()
          const hit = document.elementFromPoint(rectangle.x + rectangle.width / 2, rectangle.y + rectangle.height / 2)
          return rectangle.top >= 8 && rectangle.bottom <= innerHeight - 8 && (hit === element || element.contains(hit))
        })
        expect(reachable).toBe(true)
      }
      await page.mouse.move(0, 0)
      for (const [index, item] of (await items.all()).entries()) {
        await page.keyboard.press(index === 0 ? 'Home' : 'ArrowDown')
        await expect.poll(() => item.evaluate((element) => element === document.activeElement)).toBe(true)
        const rectangle = (await item.boundingBox())!
        expect(rectangle.y).toBeGreaterThanOrEqual(8)
        expect(rectangle.y + rectangle.height).toBeLessThanOrEqual(404)
      }
    })
})
