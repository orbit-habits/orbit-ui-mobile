import { expect } from '@playwright/test'
import en from '@orbit/shared/i18n/en.json'
import ptBR from '@orbit/shared/i18n/pt-BR.json'
import { LAYOUT_ORIGIN } from '../support/env'
import { expectLabelsFit, markRequiredLabels, markUserText } from './label-fit-contract'
import { expectInteractionFill } from './label-interaction-fill'
import { test } from './upgrade-fixtures'

const replyEmail = `${'W'.repeat(48)}@example.com`

for (const width of [320, 360, 384, 412]) {
  for (const locale of ['en', 'pt-BR'] as const) {
    test.describe(`support labels at ${width}px in ${locale}`, () => {
      test.use({ appLocale: locale, viewport: { width, height: 900 }, layoutProfile: { email: replyEmail }, guidedFlows: true })

      test('keeps subjects whole and discloses the full reply email', async ({ page }) => {
        const words = (locale === 'pt-BR' ? ptBR : en).profile.support
        await page.goto(`${LAYOUT_ORIGIN}/support`)
        const flow = page.locator('[data-question-flow]')
        const subjects = flow.getByRole('group', { name: words.subject, exact: true })
        await expect(subjects.getByRole('button')).toHaveCount(4)
        for (const subject of Object.values(words.subjects)) {
          await markRequiredLabels(subjects.getByRole('button', { name: subject.option, exact: true }))
        }
        await markRequiredLabels(flow.getByRole('heading', { name: words.subject, exact: true }))
        await expectLabelsFit(page, flow)

        await subjects.getByRole('button').first().click()
        await expect(flow).toHaveAttribute('data-step', 'message')
        const message = flow.getByRole('textbox', { name: words.message })
        await message.fill('Saved support message')
        const replyName = { name: `${words.email} ${replyEmail}`, exact: true }
        const reply = flow.getByRole('button', replyName)
        const replyRow = flow.locator('[data-personal-text-action]').filter({ has: page.getByRole('button', replyName) })
        const emailText = replyRow.getByText(replyEmail, { exact: true })
        await expect(emailText).toBeVisible()
        await expect(reply).toHaveAttribute('aria-expanded', 'false')
        await markRequiredLabels(flow.getByRole('heading', { name: words.message, exact: true }))
        await markUserText(page, [replyEmail])
        await expectLabelsFit(page, flow, [replyEmail])
        const geometry = await emailText.evaluate((element) => {
          const control = element.closest('[data-personal-text-content]')!
          const style = getComputedStyle(control)
          return {
            width: element.getBoundingClientRect().width,
            availableWidth: control.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight),
          }
        })
        expect(geometry.width).toBeCloseTo(geometry.availableWidth, 0)

        await reply.click()
        await expect(reply).toHaveAttribute('aria-expanded', 'true')
        expect(await replyRow.locator('[data-personal-text]').evaluate((element) => {
          const style = getComputedStyle(element)
          return style.webkitLineClamp === 'none' && element.scrollHeight <= element.clientHeight + 1
            && style.overflowX === 'auto'
        })).toBe(true)
        await expectInteractionFill(reply)
        await reply.click()
        await expect(reply).toHaveAttribute('aria-expanded', 'false')
        await expect(message).toHaveValue('Saved support message')
        await markUserText(page, [replyEmail])
        await expectLabelsFit(page, flow, [replyEmail])

        await flow.getByRole('button', { name: (locale === 'pt-BR' ? ptBR : en).common.back, exact: true }).click()
        await expect(flow).toHaveAttribute('data-step', 'subject')
        await expect(subjects.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true')
      })
    })
  }
}
