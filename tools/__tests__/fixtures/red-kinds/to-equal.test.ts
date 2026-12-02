import { expect, it } from "vitest"

it("toEqual", () => {
  expect({ a: 1 }).toEqual({ a: 2 })
})
