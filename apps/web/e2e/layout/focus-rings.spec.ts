import { completeInstallOnboarding } from './install-onboarding'
import { expect, type Page } from '@playwright/test'
import { test } from './layout-test'
import messages from '@orbit/shared/i18n/en.json'
import { profileSchema } from '@orbit/shared/types/profile'
import { profileFixture } from '../../test-support/hermetic/mock-api/fixtures/profile'
import { setLayoutProfileSession } from './profile-session'
import { getShellConversationEntry } from './shell-conversation-entry'
import { startsWith, tileName } from './create-flow'
import { expectOneFieldIndicator, inspectFocusedControlRings as inspectFocusedRing } from './focus-indicators'

async function expectOneRing(page: Page, surface: string, stop: number) {
  const state = await inspectFocusedRing(page)
  expect(state, `${surface} Tab stop ${stop} has a focused control`).not.toBeNull()
  if (!state) return
  expect(state.focusVisible, `${surface} Tab stop ${stop}: ${state.focused} is keyboard-focused`).toBe(true)
  expect(state.indicators, `${surface} Tab stop ${stop}: ${state.focused} drew ${state.indicators.join(', ')}`).toHaveLength(1)
}

async function inspectTabStops(page: Page, surface: string) {
  const conversation = page.locator('[data-shell-conversation]')
  let focusedStops = 0
  for (let stop = 1; stop <= 45; stop += 1) {
    const conversationWasOpen = await conversation.isVisible()
    await page.keyboard.press('Tab')
    if (!conversationWasOpen && await conversation.isVisible()) {
      await expect(conversation.locator('[data-composer-input]')).toBeFocused()
      await expect(page.locator('[data-composer-input]:visible')).toHaveCount(1)
    }
    const state = await inspectFocusedRing(page)
    if (!state) continue
    focusedStops += 1
    expect(state.focusVisible, `${surface} Tab stop ${stop}: ${state.focused} is keyboard-focused`).toBe(true)
    expect(state.indicators, `${surface} Tab stop ${stop}: ${state.focused} drew ${state.indicators.join(', ')}`).toHaveLength(1)
  }
  expect(focusedStops, `${surface} must expose keyboard controls`).toBeGreaterThan(0)
}

async function focusConversationComposer(page: Page, width: number) {
  const conversation = page.locator('[data-shell-conversation="overlay"]')
  const conversationWasOpen = await conversation.isVisible()
  if (!conversationWasOpen) {
    await getShellConversationEntry(page, width, messages).click()
  }
  await expect(conversation).toBeVisible()
  await expect(page.locator('[data-shell-pinned-slot]')).toBeHidden()
  await expect(page.locator('[data-composer-input]:visible')).toHaveCount(1)
  const field = conversation.locator('[data-composer-input]')
  if (conversationWasOpen) await field.focus()
  await expect(field).toBeFocused()
  return field
}

async function openCreateForm(page: Page) {
  await page.goto('/habits/new')
  await expect(page.locator('[data-habit-create-screen]')).toBeVisible()
}

function createControls(page: Page) {
  const screen = page.locator('[data-habit-create-screen]')
  const button = (name: string | RegExp) => screen.getByRole('button', { name, exact: true })
  return {
    screen,
    phrase: screen.getByRole('textbox', { name: messages.habits.flow.what.label, exact: true }),
    time: screen.getByRole('slider', { name: messages.habits.sentence.hourLabel, exact: true }),
    button,
    next: button(messages.habits.flow.continue),
    today: screen.getByRole('radio', { name: startsWith(messages.habits.flow.when.today) }),
    noTime: screen.getByRole('radio', { name: messages.habits.flow.time.none, exact: true }),
  }
}

async function openTimeStep(page: Page) {
  const create = createControls(page)
  await create.phrase.fill('Walk')
  await create.next.click()
  await create.today.click()
  await expect(create.time).toBeVisible()
  return create
}

for (const width of [412, 1280] as const) {
  test.describe(`focus rings at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 } })

    for (const [surface, path, targetSelector] of [
      ['Hoje', '/', '[data-shell-conversation] [data-composer-input]'],
      ['Busca', '/search', '[cmdk-input]'],
      ['Suporte', '/support', '[data-question-flow] textarea'],
      ['Perfil', '/profile', null],
      ['Calendário', '/calendar', null],
      ['Progresso', '/progress', 'main a[href="/progress/goals"]'],
      ['Metas', '/progress/goals', `main button:has-text(${JSON.stringify(messages.progressScreen.goals.createAction)})`],
    ] as const) {
      test(`${surface} has one ring at each Tab stop`, async ({ page }) => {
        await page.goto(path)
        const landmark = surface === 'Suporte'
          ? page.getByRole('dialog', { name: messages.profile.support.title, exact: true })
          : page.getByRole('navigation', { name: messages.nav.mainNavigation })
        await expect(landmark).toBeVisible()
        await inspectTabStops(page, `${surface} ${width}px`)
        if (targetSelector === null) return
        const conversation = page.locator('[data-shell-conversation]')
        if (surface !== 'Hoje' && surface !== 'Suporte' && await conversation.isVisible()) {
          await conversation.getByRole('button', { name: messages.common.closeConversation }).click()
          await expect(conversation).toBeHidden()
        }
        if (surface === 'Suporte') {
          await page.getByRole('radio', { name: messages.profile.support.subjects.problem.option, exact: true }).click()
          await inspectTabStops(page, `support message step ${width}px`)
        }
        const target = surface === 'Hoje'
          ? await focusConversationComposer(page, width)
          : page.locator(targetSelector).first()
        await expect(target).toBeVisible()
        await target.focus()
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Tab')
        await expect(target).toBeFocused()
        await expectOneRing(page, `${surface} route control ${width}px`, 0)
        if (surface === 'Hoje') await expectOneFieldIndicator(page, target, '[data-composer-input-row]', `composer ${width}px`)
        if (surface === 'Busca') await expectOneFieldIndicator(page, target, 'div.relative', `search ${width}px`, { includeDescendants: true })
        if (surface === 'Suporte') await expectOneFieldIndicator(page, target, '[data-input-root]', `support message ${width}px`)
      })
    }

    test('palette field and commands have one ring', async ({ page }) => {
      await page.goto('/')
      await expect(page.getByRole('navigation', { name: messages.nav.mainNavigation })).toBeVisible()
      if (width === 1280) {
        await page.locator('[data-shell-sidebar]').getByRole('button', { name: messages.nav.search }).click()
      } else {
        await page.keyboard.press('Control+k')
      }
      const field = page.locator('[cmdk-input]')
      await expect(page.getByRole('dialog', { name: messages.command.title })).toBeVisible()
      await expect(field).toBeVisible()
      await field.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect(field).toBeFocused()
      await expectOneRing(page, `palette field ${width}px`, 0)
      await expectOneFieldIndicator(page, field, 'div.relative', `palette search ${width}px`, { includeDescendants: true })
      await inspectTabStops(page, `palette ${width}px`)
    })

    test('create habit form has one ring at each Tab stop', async ({ page }) => {
      test.slow()
      await openCreateForm(page)
      const { screen, phrase, time, button, next, today, noTime } = createControls(page)
      await expect(phrase).toBeVisible()
      await phrase.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect(phrase).toBeFocused()
      await expectOneRing(page, `create phrase ${width}px`, 0)
      await expectOneFieldIndicator(page, phrase, '[data-input-root]', `create phrase ${width}px`, { includeDescendants: true })
      await inspectTabStops(page, `create phrase step ${width}px`)
      await phrase.fill('Walk')
      await inspectTabStops(page, `create form with phrase ${width}px`)
      await next.click()
      await expect(today).toBeVisible()
      await inspectTabStops(page, `create when step ${width}px`)
      await today.click()
      await expect(time).toBeVisible()
      await time.focus()
      await page.keyboard.press('Shift+Tab')
      await page.keyboard.press('Tab')
      await expect(time).toBeFocused()
      await expectOneRing(page, `create exact time ${width}px`, 0)
      await inspectTabStops(page, `create time step ${width}px`)
      await noTime.click()
      await expect(screen.getByRole('heading', { name: messages.habits.flow.confirm.question, exact: true })).toBeVisible()
      await inspectTabStops(page, `create summary ${width}px`)
      await button(messages.habits.flow.more).click()
      await inspectTabStops(page, `create more step ${width}px`)
      await screen.getByRole('group', { name: messages.habits.flow.more, exact: true }).getByRole('button', { name: tileName(messages.habits.form.checklist) }).click()
      await inspectTabStops(page, `create reminder step ${width}px`)
    })

    for (const itemType of ['task', 'habit'] as const) {
      const subItem = itemType === 'task' ? 'subtask' : 'sub-habit'
      test(`${subItem} input and remove action each have one ring`, async ({ page, context }) => {
        const profile = profileSchema.parse({
          ...profileFixture,
          plan: 'pro',
          hasProAccess: true,
          aiMessagesLimit: 50,
        })
        await setLayoutProfileSession(context, profile)
        await openCreateForm(page)
        const { screen: steps, button, noTime } = await openTimeStep(page)
        await noTime.click()
        await button(messages.habits.flow.more).click()
        const tiles = steps.getByRole('group', { name: messages.habits.flow.more, exact: true })
        if (itemType === 'habit') {
          await tiles.getByRole('button', { name: tileName(messages.habits.flow.summary.type) }).click()
          await steps.getByRole('radio', { name: new RegExp(messages.habits.form.typeHabit) }).click()
          if (!(await tiles.isVisible())) await button(messages.habits.flow.back).click()
        }
        await tiles.getByRole('button', { name: tileName(messages.habits.detail.inside) }).click()
        const addLabel = itemType === 'task' ? messages.habits.form.addSubTask : messages.habits.form.addSubHabit
        const inputLabel = itemType === 'task' ? messages.habits.form.subTaskInputLabel : messages.habits.form.subHabitInputLabel
        const removeLabel = itemType === 'task' ? messages.habits.form.removeSubTask : messages.habits.form.removeSubHabit
        await steps.getByRole('button', { name: addLabel, exact: true }).click()
        const input = steps.getByRole('textbox', { name: inputLabel.replace('{index}', '1'), exact: true })
        await expect(input).toBeVisible()
        await input.focus()
        await page.keyboard.press('Shift+Tab')
        await page.keyboard.press('Tab')
        await expect(input).toBeFocused()
        await expectOneRing(page, `${subItem} input ${width}px`, 0)
        await page.keyboard.press('Tab')
        await expect(steps.getByRole('button', { name: removeLabel, exact: true })).toBeFocused()
        await expectOneRing(page, `${subItem} remove ${width}px`, 1)
        await expectOneFieldIndicator(page, input, '[data-focus-perimeter]', `${subItem} row ${width}px`)
        await page.emulateMedia({ forcedColors: 'active' })
        await expectOneFieldIndicator(page, input, '[data-focus-perimeter]', `${subItem} row forced colors ${width}px`, { forcedColors: true })
      })
    }

    test('fields draw one indicator in forced colors', async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' })
      await page.goto('/')
      await expect(page.getByRole('navigation', { name: messages.nav.mainNavigation })).toBeVisible()
      const composer = await focusConversationComposer(page, width)
      await expectOneFieldIndicator(page, composer, '[data-composer-input-row]', `composer forced colors ${width}px`, { forcedColors: true })

      await page.goto('/search')
      const search = page.locator('[cmdk-input]').first()
      await expectOneFieldIndicator(page, search, 'div.relative', `search forced colors ${width}px`, { forcedColors: true, includeDescendants: true })

      await page.goto('/support')
      await page.getByRole('radio', { name: messages.profile.support.subjects.problem.option, exact: true }).click()
      const message = page.locator('[data-question-flow] textarea')
      await expect(message).toBeFocused()
      await expectOneFieldIndicator(page, message, '[data-input-root]', `support forced colors ${width}px`, { forcedColors: true })

      await openCreateForm(page)
      const { phrase } = createControls(page)
      await expect(phrase).toBeVisible()
      await expectOneFieldIndicator(page, phrase, '[data-input-root]', `create phrase forced colors ${width}px`, { forcedColors: true, includeDescendants: true })
      const { time } = await openTimeStep(page)
      await expectOneRing(page, `create time forced colors ${width}px`, 0)
    })
  })

  test.describe(`login focus rings at ${width}px`, () => {
    test.use({ viewport: { width, height: 915 }, storageState: { cookies: [], origins: [] } })
    test('Entrar has one ring at each Tab stop', async ({ page }) => {
      await completeInstallOnboarding(page)
      await page.goto('/login')
      await expect(page.getByRole('textbox').first()).toBeVisible()
      await inspectTabStops(page, `Entrar ${width}px`)
      await expectOneFieldIndicator(page, page.locator('input[name="email"]'), '[data-input-root]', `sign-in email ${width}px`)
    })

    test('code entry has one ring on its active box', async ({ page }) => {
      await page.route('**/api/auth/send-code', (route) => route.fulfill({ json: {} }))
      await completeInstallOnboarding(page)
      await page.goto('/login')
      await page.locator('input[name="email"]').fill('focus@example.com')
      await page.getByRole('button', { name: messages.auth.sendCode, exact: true }).click()
      const code = page.locator('input[name="verificationCode"]')
      await expect(code).toBeVisible()
      await expectOneFieldIndicator(page, code, 'form', `sign-in code ${width}px`)
    })

    test('sign-in fields draw one indicator in forced colors', async ({ page }) => {
      await page.emulateMedia({ forcedColors: 'active' })
      await page.route('**/api/auth/send-code', (route) => route.fulfill({ json: {} }))
      await completeInstallOnboarding(page)
      await page.goto('/login')
      const email = page.locator('input[name="email"]')
      await expectOneFieldIndicator(page, email, '[data-input-root]', `sign-in email forced colors ${width}px`, { forcedColors: true })
      await email.fill('focus@example.com')
      await page.getByRole('button', { name: messages.auth.sendCode, exact: true }).click()
      const code = page.locator('input[name="verificationCode"]')
      await expect(code).toBeVisible()
      await expectOneFieldIndicator(page, code, 'form', `sign-in code forced colors ${width}px`, { forcedColors: true })
    })
  })
}
