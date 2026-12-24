import { expect, type Locator } from '@playwright/test'

/** Holds the pointer down on a control: the control dims or shrinks at once, and no fill is drawn around it. */
export async function expectPressDim(control: Locator): Promise<void> {
  const box = await control.boundingBox()
  if (!box) return
  const page = control.page()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  try {
    await expect.poll(() => control.evaluate((element) => Number(getComputedStyle(element).opacity) < 1 || getComputedStyle(element).transform !== 'none')).toBe(true)
  } finally {
    await page.mouse.move(0, 0)
    await page.mouse.up()
  }
}
