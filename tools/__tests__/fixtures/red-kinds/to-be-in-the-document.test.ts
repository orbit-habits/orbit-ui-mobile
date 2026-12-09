// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { expect, it } from "vitest"

it("toBeInTheDocument", () => {
  const node = document.createElement("div")
  document.body.appendChild(node)
  node.remove()
  expect(node).toBeInTheDocument()
})
