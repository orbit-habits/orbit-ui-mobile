import { expect } from '@playwright/test'
import { INTERACTION_FILL_CLEARANCE } from '@orbit/shared/theme'
import { completeInstallOnboarding } from './install-onboarding'
import { test } from './layout-test'
import { test as optionTest } from './upgrade-fixtures'
import { inspectControls } from './interaction-fill-states'
import { captureControlInventory } from './interaction-fill-inventory'
import { layoutRouteInventory } from './layout-route-inventory'
import { installInteractionFillFixtures } from './interaction-fill-fixtures'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'

test.use({ guidedFlows: true })

for (const width of [320, 360, 384, 412, 600, 1024, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    for (const mode of ['light', 'dark'] as const) {
      optionTest.describe(`option row clearance at ${width}px in ${locale} and ${mode}`, () => {
        optionTest.use({ appLocale: locale, layoutProfile: { themePreference: mode }, viewport: { width, height: 1000 }, contextOptions: { reducedMotion: 'reduce' } })
        optionTest('keeps hovered, pressed and focused options clear of selected neighbours', async ({ page }) => {
          const { form, flow } = (locale === 'en' ? en : ptBR).habits
          await page.goto('/habits/new')
          const screen = page.locator('[data-habit-create-screen]')
          const button = (name: string) => screen.getByRole('button', { name, exact: true })
          const chip = (label: string) => screen.getByRole('button', { name: new RegExp(`^${label}, `) })
          const type = screen.getByRole('radiogroup', { name: form.itemType, exact: true })
          const cards = screen.locator('[data-option-card]')
          await screen.getByRole('textbox', { name: flow.what.label, exact: true }).fill('Walk')
          await button(flow.continue).click()
          await button(flow.when.everyDay).click()
          await expect(button(flow.time.none)).toBeVisible()
          await cards.nth(1).click()
          await button(flow.reminder.no).click()
          await page.evaluate(() => document.fonts.ready)
          for (const [select, row, neighbour, selected, rowTitle] of [
            [() => chip(flow.summary.type).click(), type.getByRole('radio', { name: new RegExp(form.typeTask) }), type.getByRole('radio', { name: new RegExp(form.typeHabit) }), 'aria-checked', '[data-slot="list-row-title"]'],
            [async () => { await button(flow.back).click(); await chip(flow.summary.when).click(); await button(flow.repeat.timesIn).click() }, button(flow.repeat.everyN), button(flow.repeat.timesIn), 'aria-pressed', '[data-fit="label"]'],
            [async () => { await button(flow.back).click(); await chip(flow.summary.time).click() }, cards.nth(0), cards.nth(1), 'aria-pressed', '[data-fit="label"]'],
          ] as const) {
            await select()
            await expect(neighbour).toHaveAttribute(selected, 'true')
            await inspectControls(page, row, `option rows, ${width}px, ${locale}, ${mode}`, INTERACTION_FILL_CLEARANCE)
            await expect(page.locator('[data-interaction-fill-probe]')).toHaveCount(0)
            const bounds = (await row.boundingBox())!
            const next = (await neighbour.boundingBox())!
            const stacked = next.x === bounds.x
            if (!stacked) expect(next.y).toBe(bounds.y)
            expect(stacked ? next.y - bounds.y - bounds.height : next.x - bounds.x - bounds.width).toBeGreaterThanOrEqual(INTERACTION_FILL_CLEARANCE)
            expect(next.width).toBe(bounds.width)
            const titleFits = await row.locator(rowTitle).evaluate(element =>
              element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().height <= parseFloat(getComputedStyle(element).lineHeight) + 1)
            expect(titleFits).toBe(true)
            await expect(neighbour).toHaveAttribute(selected, 'true')
          }
        })
      })
    }
  }
}

for (const change of ['remove', 'add', 'replace'] as const) {
  test(`interaction fill inventory settles after controls ${change} during capture`, async ({ page }) => {
    await page.setContent('<button>First</button><button>Second</button>')
    const controls = page.locator('button')
    const nth = controls.nth.bind(controls)
    const failures: string[] = []
    let changed = false
    controls.nth = index => {
      const control = nth(index)
      const ariaSnapshot = control.ariaSnapshot.bind(control)
      control.ariaSnapshot = async options => {
        let snapshot: string
        try { snapshot = await ariaSnapshot(options) }
        catch (cause) { failures.push(String(cause)); throw cause }
        if (index === 0 && !changed) {
          changed = true
          await page.evaluate(change => {
            if (change === 'remove') document.body.innerHTML = '<button class="orbit-habit-rename">Replacement</button>'
            if (change === 'add') document.body.insertAdjacentHTML('beforeend', '<button>Added</button>')
            if (change === 'replace') document.body.innerHTML = '<button>Replacement</button><button>Second</button>'
          }, change)
        }
        return snapshot
      }
      return control
    }
    const expected = change === 'remove'
      ? [{ index: 0, identity: 'button "Replacement"', order: 0, title: true }]
      : [
        { index: 0, identity: `button "${change === 'replace' ? 'Replacement' : 'First'}"`, order: 0, title: false },
        { index: 1, identity: 'button "Second"', order: 0, title: false },
      ]
    if (change === 'add') expected.push({ index: 2, identity: 'button "Added"', order: 0, title: false })
    expect(await captureControlInventory(controls, '/habits/new, 320px, en')).toEqual(expected)
    await expect(controls).toHaveCount(expected.length)
    expect(failures.join('\n')).not.toContain('Timeout')
  })
}

for (const width of [320, 412, 600, 1024, 1352]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    const words = locale === 'en' ? en : ptBR
    test.describe(`interaction fill clearance at ${width}px in ${locale}`, () => {
      test.use({ viewport: { width, height: 915 }, contextOptions: { reducedMotion: 'reduce' } })
      for (const { path: route, hasControls } of layoutRouteInventory) {
        test(`${route} keeps fills clear of neighbours`, async ({ page, context }) => {
          test.setTimeout(120_000)
          await installInteractionFillFixtures(context, route, locale)
          if (route !== '/onboarding') await completeInstallOnboarding(page)
          if (route === '/login') await context.clearCookies({ name: /^(auth_token|refresh_token)$/ })
          await page.goto(route)
          await page.evaluate(() => document.fonts.ready)
          if (route === '/auth-callback') await expect(page.locator('[data-callback-failure]')).toBeVisible()
          else if (hasControls) await expect(page.locator('h1:visible').first()).toBeVisible()
          if (route === '/chat') await expect(page.getByRole('button', { name: words.common.closeConversation })).toBeVisible()
          if (route === '/habits/habit-1') {
            const detail = page.locator('[data-habit-detail-content]')
            await expect(detail.getByRole('heading', { level: 1 })).not.toBeEmpty()
            const type = detail.locator('[data-habit-detail-type]')
            await expect(type).toHaveText(new RegExp(`^(${words.habits.form.typeTask}|${words.habits.form.typeHabit})$`))
            const label = await type.textContent() === words.habits.form.typeTask ? words.habits.editTask : words.habits.editHabit
            const pencil = detail.getByRole('button', { name: label, exact: true })
            await expect(pencil).toHaveCount(1)
            await expect(pencil).toBeVisible()
          }
          if (route === '/progress') await expect(page.getByTestId('bar-chart').getByRole('radio')).toHaveCount(30)
          // WHY: The guided support flow is a modal dialog, so the page header under it takes no pointer https://base-ui.com/react/components/dialog
          const surface = route === '/support' ? page.locator('[data-flow-screen]') : page
          const controls = surface.locator(':is(button, a[href], input, textarea, select, summary, [role="button"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"], [tabindex="0"]):visible:not(:disabled):not([aria-disabled="true"])')
          const count = await controls.count()
          if (hasControls) expect(count, `${route} control inventory`).toBeGreaterThan(0)
          const counts = { inspectedControls: 0, skippedSentinels: 0 }
          try {
            await inspectControls(page, controls, `${route}, ${width}px, ${locale}`, INTERACTION_FILL_CLEARANCE, counts)
            if (route === '/calendar') {
              await page.getByRole('radio', { name: words.calendar.view.week, exact: true }).click()
              const headers = page.getByTestId('time-grid-col-header')
              await expect(headers).toHaveCount(7)
              await inspectControls(page, headers, `calendar week header, ${width}px, ${locale}`, INTERACTION_FILL_CLEARANCE, counts)
            }
            if (route === '/support') {
              await surface.getByRole('button', { name: words.profile.support.subjects.problem.option, exact: true }).click()
              await surface.getByRole('textbox').fill('The streak count is wrong.')
              await inspectControls(page, controls, `/support message step, ${width}px, ${locale}`, INTERACTION_FILL_CLEARANCE, counts)
            }
          } finally {
            test.info().annotations.push({ type: 'interaction fill inventory', description: JSON.stringify(counts) })
          }
        })
      }
    })
  }
}
