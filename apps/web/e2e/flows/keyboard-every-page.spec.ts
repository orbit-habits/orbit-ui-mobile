import type { Locator, Page } from '@playwright/test'
import type { AxeResults } from 'axe-core'
import { WIDE_DESKTOP_BREAKPOINT } from '@orbit/shared/theme'
import { expect, test, WORDS } from './support'

// WHY: concurrent scans of the whole app can stall navigation on a shared machine. https://playwright.dev/docs/test-parallel#parallelize-tests-in-a-single-file
test.describe.configure({ mode: 'default' })

// WHY: a fresh context per section releases the previous pages and keeps a slow route from hiding failures elsewhere. https://playwright.dev/docs/browser-contexts
const PAGE_GROUPS = {
  habits: ['/', '/habits/new', 'habit'],
  progress: ['/progress', '/progress/streak', '/progress/achievements'],
  goals: ['/progress/goals', 'goal', '/wrapped'],
  tools: ['/calendar', '/search', '/chat'],
  profile: ['/profile', '/profile/account', '/profile/preferences'],
  notifications: ['/profile/notifications', '/notifications', '/profile/ai'],
  help: ['/about', '/support', '/upgrade'],
  privacy: ['/privacy', '/terms', '/delete-account'],
}
const HABITS = ['Correr', 'Ler', 'Caminhar', 'Alongar']
const GOAL = 'Correr 10 km'
const TAB_TIME = 260
const FOCUS_STOPS = 'a[href], button, input, select, textarea, [tabindex]'
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']

async function ready(page: Page, path: string) {
  const visit = () => page.goto(path, { timeout: 120_000, waitUntil: 'domcontentloaded' })
  try {
    await visit()
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('net::ERR_ABORTED')) throw error
    await visit()
  }
  await expect(page.locator('[data-screen="loading"], [data-route-loading]').filter({ visible: true })).toHaveCount(0, { timeout: 120_000 })
  await expect(page.locator('h1, h2, [data-screen]').filter({ visible: true }).first()).toBeVisible({ timeout: 60_000 })
}

async function seed(page: Page) {
  expect((await page.request.put('/api/calendar/dismiss')).ok()).toBe(true)
  const habits = []
  for (const title of HABITS) {
    const response = await page.request.post('/api/habits', { data: { title, frequencyUnit: 'Day', frequencyQuantity: 1, dueTime: '18:00:00' } })
    expect(response.ok()).toBe(true)
    habits.push((await response.json() as { id: string }).id)
  }
  const response = await page.request.post('/api/goals', { data: { title: GOAL, targetValue: 10, unit: 'km' } })
  expect(response.ok()).toBe(true)
  return { habit: `/habits/${habits[0]}`, goal: `/progress/goals/${(await response.json() as { id: string }).id}` }
}

async function tab(page: Page) {
  await page.keyboard.press('Tab')
  await page.waitForTimeout(TAB_TIME)
}

async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible({ timeout: 60_000 })
  for (let index = 0; index < 90; index += 1) {
    if (await target.evaluate((element) => document.activeElement === element)) return
    await tab(page)
  }
  await expect(target).toBeFocused()
}

async function scanAxe(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') })
  return page.evaluate(async (tags) => {
    await document.fonts.ready
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    const transitions = document.getAnimations().filter((animation) =>
      animation.playState === 'running' && Number.isFinite(animation.effect?.getComputedTiming().endTime))
    await Promise.allSettled(transitions.map((animation) => animation.finished))
    const { axe } = window as unknown as { axe: { run: (options: object) => Promise<AxeResults>; getRules: (tags: string[]) => { ruleId: string }[] } }
    const rules = axe.getRules(tags).map(({ ruleId }) => ruleId)
    const { violations } = await axe.run({ runOnly: { type: 'rule', values: [...rules, 'page-has-heading-one'] } })
    return violations
      .filter(({ id, tags: ruleTags }) => id === 'page-has-heading-one' || tags.some((tag) => ruleTags.includes(tag)))
      .map(({ id, nodes }) => ({ id, nodes: nodes.map(({ target, html, failureSummary }) => ({ target, html, failureSummary })) }))
  }, AXE_TAGS)
}

async function ensureDocument(page: Page, documentId: number) {
  if (await page.evaluate(() => performance.timeOrigin) !== documentId) throw new Error('Document changed during keyboard scan')
}

async function onStableDocument(page: Page, path: string, check: (documentId: number) => Promise<void>) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await ready(page, path)
    const documentId = await page.evaluate(() => performance.timeOrigin)
    try {
      await check(documentId)
      return
    } catch (error) {
      const navigated = await page.evaluate(() => performance.timeOrigin).catch(() => null) !== documentId
      if (!navigated || attempt === 2) throw error
    }
  }
}

async function walkPage(page: Page, path: string, documentId: number) {
  const dialogs = page.getByRole('dialog')
  const initialDialogs = await dialogs.count()
  const seen = new Set<number>()
  const faults: string[] = []
  let previous = 'the page entry'
  for (let count = 0; count < 120; count += 1) {
    await tab(page)
    if (await dialogs.count() > initialDialogs) {
      faults.push('Tab opened a dialog')
      break
    }
    const focus = await page.evaluate((selector) => {
      const active = document.activeElement
      const inDocument = document.hasFocus()
      const modal = active?.closest('[aria-modal="true"]')
      const stops = [...(modal ?? document).querySelectorAll<HTMLElement>(selector)].filter((element) =>
        element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[inert], [hidden]') && element.checkVisibility())
      if (!active || active === document.body) return { index: -1, name: 'body', covered: false, inDocument }
      const rect = active.getBoundingClientRect()
      const boundary = active.closest('[data-shell-scroller], [data-page-viewport] .k-scroll')
      const view = boundary?.getBoundingClientRect()
      const pinned = document.querySelector('[data-habit-page-composer]')
      const pinnedBox = pinned?.getBoundingClientRect()
      const bottom = pinnedBox && !pinned?.contains(active) && rect.right > pinnedBox.left && rect.left < pinnedBox.right
        ? Math.min(pinnedBox.top, view?.bottom ?? innerHeight)
        : view?.bottom ?? innerHeight
      return {
        index: stops.indexOf(active as HTMLElement),
        inDocument,
        name: active.getAttribute('aria-label') ?? active.textContent.trim().slice(0, 100),
        covered: rect.width > 1 && rect.height > 1 && (rect.bottom <= Math.max(0, view?.top ?? 0) || rect.top >= Math.min(innerHeight, bottom) || rect.right <= 0 || rect.left >= innerWidth),
      }
    }, FOCUS_STOPS)
    await ensureDocument(page, documentId)
    if (focus.name === 'body') {
      if (focus.inDocument) faults.push(`Focus moved to body after ${previous}`)
      break
    }
    previous = focus.name
    if (focus.covered) faults.push(`Fully obscured: ${focus.name}`)
    if (focus.index >= 0 && seen.has(focus.index)) break
    if (focus.index >= 0) seen.add(focus.index)
  }
  expect.soft(faults, `Keyboard on ${path}`).toEqual([])
}

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  test.describe(`${viewport.width} × ${viewport.height}`, () => {
    test.use({ viewport, colorScheme: 'dark', language: 'pt-BR', person: 'pro' })
    const detailRole = viewport.width >= WIDE_DESKTOP_BREAKPOINT ? 'link' : 'button'

    for (const [group, routes] of Object.entries(PAGE_GROUPS)) {
      test(`${group} pages have one main heading and work with Tab and axe`, async ({ page }) => {
        test.setTimeout(1_200_000)
        const { habit, goal } = await seed(page)
        const words = WORDS['pt-BR']
        const titles: Record<string, string> = {
          '/progress/streak': words.progressScreen.sections.streak,
          '/progress/achievements': words.progressScreen.sections.achievements,
          '/support': words.profile.support.title,
          [goal]: GOAL,
        }
        for (const route of routes) {
          const path = route === 'habit' ? habit : route === 'goal' ? goal : route
          await onStableDocument(page, path, async (documentId) => {
            if (path === '/progress/goals') {
              const lane = page.getByRole(detailRole, { name: `${GOAL}. 0 / 10 km.` })
              await expect(lane).toBeVisible()
              if (detailRole === 'link') await expect(lane).toHaveAttribute('href', goal)
            }
            if (path === '/calendar') {
              const month = page.getByTestId('calendar-grid')
              const retry = page.getByRole('button', { name: words.common.retry, exact: true })
              await expect(month.or(retry).filter({ visible: true }).first()).toBeVisible({ timeout: 120_000 })
              if (!await month.isVisible()) {
                await tabTo(page, retry)
                await page.keyboard.press('Enter')
              }
              await expect(month).toBeVisible({ timeout: 60_000 })
            }
            if (path === '/chat') {
              await expect(page.getByRole('dialog', { name: 'Orbit' })).toBeVisible()
              await expect(page).toHaveURL((url) => url.pathname === '/' && !url.search)
              await expect(page).toHaveTitle(`${words.nav.today} · Orbit`, { timeout: 30_000 })
            }
            const heading = page.getByRole('heading', { level: 1 })
            await expect.soft(heading, `Heading on ${path}`).toHaveCount(1, { timeout: 15_000 })
            if (titles[path]) await expect.soft(heading).toHaveAccessibleName(titles[path]!, { timeout: 1000 })
            expect(await scanAxe(page), `axe on ${path}`).toEqual([])
            await walkPage(page, path, documentId)
          })
        }
      })
    }

    test('the keyboard returns to the invitation button and conversation field', async ({ page }) => {
      test.setTimeout(600_000)
      const { habit } = await seed(page)
      const words = WORDS['pt-BR']

      await ready(page, '/profile')
      const invite = page.getByRole('button', { name: words.referral.drawer.title, exact: true })
      await tabTo(page, invite)
      await page.keyboard.press('Enter')
      const invitation = page.getByRole('dialog', { name: words.referral.drawer.title })
      await expect(invitation).toBeVisible()
      await expect.soft(invitation.locator(':focus'), 'Invitation takes focus').toHaveCount(1, { timeout: 2000 })
      await expect(invitation.getByRole('button', { name: words.referral.drawer.copyLink })).toBeVisible()
      await page.keyboard.press('Shift+Tab')
      await expect.soft(invitation.locator(':focus'), 'Reverse Tab stays inside the invitation').toHaveCount(1, { timeout: 1000 })
      await tab(page)
      await expect.soft(invitation.locator(':focus'), 'Tab stays inside the invitation').toHaveCount(1, { timeout: 1000 })
      await page.keyboard.press('Escape')
      await expect.soft(invitation, 'Escape closes the invitation').toHaveCount(0, { timeout: 2000 })
      await expect.soft(invite, 'Focus returns to Invite friends').toBeFocused({ timeout: 2000 })

      await ready(page, habit)
      const field = page.getByPlaceholder(words.habits.detail.askAi, { exact: true })
      const chat = page.getByRole('dialog', { name: 'Orbit' })
      await tabTo(page, field)
      await expect(chat).toHaveCount(0)
      await page.keyboard.press('a')
      await expect(chat.getByRole('textbox')).toHaveValue('a', { timeout: 60_000 })
      await page.keyboard.press('Escape')
      await expect(chat).toHaveCount(0)
      await expect(field).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(chat.getByRole('textbox')).toHaveValue('a', { timeout: 60_000 })
      await page.keyboard.press('Escape')
      await expect(chat).toHaveCount(0)
      await expect(field).toBeFocused()
      const statCard = page.locator('[data-habit-detail-stat-card]')
      const metrics = statCard.getByRole('button', { name: new RegExp(`^${words.habits.detail.history}`) })
      const retryMetrics = statCard.getByRole('button', { name: words.habits.detail.retry, exact: true })
      await expect(metrics.or(retryMetrics)).toBeVisible({ timeout: 120_000 })
      if (await retryMetrics.isVisible()) {
        await tabTo(page, retryMetrics)
        await page.keyboard.press('Enter')
      }
      await expect(metrics).toHaveAccessibleName(`${words.habits.detail.history}: ${words.habits.detail.currentStreak.toLowerCase()} 0, ${words.habits.detail.longestStreak.toLowerCase()} 0, ${words.habits.detail.monthlyRate.toLowerCase()} -`)
    })

    test('the keyboard keeps its place on the wheel, in Calendar and after sharing', async ({ page }) => {
      test.setTimeout(600_000)
      await seed(page)
      const words = WORDS['pt-BR']
      await ready(page, '/')
      const front = page.locator('.k-moon[data-front]')
      const openFront = front.locator('[data-dial-open]')
      for (const control of [front.locator('[data-habit-row-control="check"]'), front.getByRole('button', { name: words.habits.actions.skip, exact: true })]) {
        const before = await front.getAttribute('data-habit-id')
        await tabTo(page, control)
        await page.keyboard.press('Enter')
        await expect(front).not.toHaveAttribute('data-habit-id', before!)
        await expect(openFront).toBeFocused()
      }

      await ready(page, '/calendar')
      const retry = page.getByRole('button', { name: words.common.retry, exact: true })
      const panel = page.getByTestId('calendar-day-detail').filter({ visible: true })
      const namedHabit = panel.getByRole(detailRole, { name: /^Alongar, (18:00|6:00 ?[ap]m), /i })
      await expect(namedHabit.or(retry).filter({ visible: true }).first()).toBeVisible({ timeout: 120_000 })
      if (!await namedHabit.isVisible()) {
        await tabTo(page, retry)
        await page.keyboard.press('Enter')
      }
      await expect(namedHabit).toBeVisible({ timeout: 60_000 })
      const check = panel.locator('[data-habit-row-control="check"]').first()
      await tabTo(page, check)
      const before = await check.getAttribute('aria-pressed')
      await page.keyboard.press('Enter')
      await expect(check).not.toHaveAttribute('aria-pressed', before!)
      await expect(check).not.toHaveAttribute('aria-disabled', 'true')
      await expect(check).toBeFocused()

      await ready(page, '/progress')
      const share = page.getByRole('button', { name: words.shareCard.entry, exact: true })
      await tabTo(page, share)
      await page.keyboard.press('Enter')
      const sharing = page.getByRole('dialog', { name: words.shareCard.periodQuestion })
      await expect(sharing).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(sharing).toHaveCount(0)
      await expect(share).toBeFocused()
    })
  })
}

test.describe('first visit', () => {
  for (const language of ['en', 'pt-BR'] as const) {
    test.describe(language, () => {
      test.use({ language, person: 'new' })
      test('the browser names the first steps', async ({ page }) => {
        test.setTimeout(180_000)
        await page.goto('/onboarding', { timeout: 120_000, waitUntil: 'domcontentloaded' })
        await expect(page).toHaveTitle(language === 'en' ? 'Get started · Orbit' : 'Comece aqui · Orbit', { timeout: 60_000 })
      })
    })
  }
})

test.describe('Progress sun', () => {
  test.use({ viewport: { width: 390, height: 844 }, person: 'pro', colorScheme: 'dark' })
  test('touch or drag from the hub to the edge selects by angle', async ({ page }) => {
    test.setTimeout(180_000)
    const { habit } = await seed(page)
    expect((await page.request.post(`/api${habit}/log`, { data: {} })).ok()).toBe(true)
    await ready(page, '/progress')
    const sun = page.locator('.k-sun').filter({ has: page.locator('[data-scene="ray"]') })
    const rays = sun.locator('[data-scene="ray"]')
    await expect(rays).toHaveCount(30)
    await sun.scrollIntoViewIfNeeded()
    const box = (await sun.boundingBox())!
    const point = (index: number, radius: number) => {
      const angle = ((index + 1) / 30) * Math.PI * 2 - Math.PI / 2
      return { x: box.x + box.width / 2 + radius * Math.cos(angle), y: box.y + box.height / 2 + radius * Math.sin(angle) }
    }
    for (const radius of [60, 100]) {
      for (let index = 0; index < 30; index += 1) {
        const { x, y } = point(index, radius)
        await page.mouse.click(x, y)
        await expect.soft(rays.nth(index), `Ray ${index + 1} at ${radius}px`).toHaveAttribute('aria-pressed', 'true', { timeout: 350 })
      }
    }
    const start = point(4, 80)
    const end = point(9, 80)
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 12 })
    await page.mouse.up()
    await expect(rays.nth(9)).toHaveAttribute('aria-pressed', 'true')
    await tabTo(page, rays.nth(9))
    await page.keyboard.press('ArrowRight')
    await expect(rays.nth(10)).toBeFocused()
    await expect(rays.nth(10)).toHaveAttribute('aria-pressed', 'true')
  })
})
