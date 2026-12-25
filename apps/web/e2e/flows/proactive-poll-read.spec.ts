import en from '@orbit/shared/i18n/en.json'
import { expect, test } from './support'

test('Today keeps reading the current item with a request that no deploy makes stale', async ({ page }) => {
  test.setTimeout(180_000)
  const answers: number[] = []
  page.on('response', (response) => {
    if (new URL(response.url()).pathname === '/api/ai/proactive/current') answers.push(response.status())
  })
  await page.goto('/')
  await expect(page.getByRole('button', { name: en.shell.astraButton.open, exact: true }).filter({ visible: true }).first()).toBeVisible()
  await expect.poll(() => answers.length, { message: 'the first read', timeout: 30_000 }).toBeGreaterThan(0)
  const reads = answers.length

  await expect.poll(() => answers.length, { message: 'the read of the next minute', timeout: 90_000 }).toBeGreaterThan(reads)

  expect(answers.filter((status) => status !== 200 && status !== 204)).toEqual([])
  await expect(page.getByRole('alert').filter({ visible: true })).toHaveCount(0)
})
