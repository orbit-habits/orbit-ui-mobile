import { expect, it } from "vitest"
import { missing } from "./source"

it("missing export", () => {
  expect(missing()).toBe(1)
})
