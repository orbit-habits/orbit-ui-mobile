import { expect, type Locator } from '@playwright/test'

/**
 * Runs a measurement of one element again until the node it started on is still in the document at its end.
 * A replaced node reads "" for each computed style, so such a read must never reach a compare.
 */
export async function onLiveNode<Value>(target: Locator, measure: () => Promise<Value>, timeout = 15_000): Promise<Value> {
  let value!: Value
  await expect(async () => {
    const node = await target.elementHandle()
    value = await measure()
    expect(await node!.evaluate((element) => element.isConnected), 'the measured node stays in the document').toBe(true)
  }).toPass({ timeout })
  return value
}
