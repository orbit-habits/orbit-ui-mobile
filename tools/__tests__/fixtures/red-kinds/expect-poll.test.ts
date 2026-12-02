import { expect, it } from "vitest"

it("expect.poll timeout", async () => {
  await expect.poll(() => 1, { timeout: 50 }).toBe(2)
})
