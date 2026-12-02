import { expect, it, vi } from "vitest"

it("toHaveBeenCalled", () => {
  const spy = vi.fn()
  expect(spy).toHaveBeenCalled()
})
