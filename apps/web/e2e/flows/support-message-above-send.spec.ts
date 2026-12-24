import { expect, test } from './support'

for (const language of ['en', 'pt-BR'] as const) {
  test.describe(language, () => {
    test.use({ language, viewport: { width: 360, height: 640 } })

    test(`the support message stays above Send when the keyboard opens on a 360 by 640 phone (${language})`, async ({ page }) => {
      const words = { en: { subject: 'A bug', send: 'Send' }, 'pt-BR': { subject: 'Um erro', send: 'Enviar' } }[language]
      await page.goto('/support')
      await page.getByRole('radio', { name: words.subject, exact: true }).click()
      const message = page.locator('textarea[name="message"]')
      await expect(message).toBeFocused()
      const send = page.getByRole('button', { name: words.send, exact: true })
      await expect(send).toBeVisible()

      const openKeyboard = () => page.setViewportSize({ width: 360, height: 360 })
      await openKeyboard()
      await expect.poll(async () => {
        const field = await message.boundingBox()
        const button = await send.boundingBox()
        return field && button ? Math.round(button.y - (field.y + field.height)) : null
      }, { message: 'the space between the end of the field and the top of Send' }).toBeGreaterThanOrEqual(0)
      const field = (await message.boundingBox())!
      expect(field.y, 'the field starts inside the window').toBeGreaterThanOrEqual(0)
      const button = (await send.boundingBox())!
      expect(button.y + button.height, 'Send ends inside the window').toBeLessThanOrEqual(360)

      await message.pressSequentially('The streak went back to zero.')
      await expect(message).toHaveValue('The streak went back to zero.')
    })
  })
}
