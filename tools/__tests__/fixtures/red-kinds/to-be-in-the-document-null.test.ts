// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest"
import { expect, it } from "vitest"

it("toBeInTheDocument on a null query", () => {
  const node = document.createElement("div")
  node.id = "removed"
  document.body.appendChild(node)
  node.remove()
  expect(document.getElementById("removed")).toBeInTheDocument()
})
