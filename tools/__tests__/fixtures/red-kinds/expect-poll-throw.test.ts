import { expect, it } from "vitest"

it("expect.poll callback TypeError", async () => {
  await expect.poll(() => (null as unknown as { width: number }).width, { timeout: 50 }).toBe(1)
})
