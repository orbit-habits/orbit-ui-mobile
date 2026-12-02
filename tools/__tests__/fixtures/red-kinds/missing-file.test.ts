import { expect, it } from "vitest"
import { missing } from "./does-not-exist"

it("missing file", () => {
  expect(missing).toBe(1)
})
