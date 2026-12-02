import { expect, it } from "vitest"

it("toMatchInlineSnapshot", () => {
  expect(1).toMatchInlineSnapshot("2")
})
