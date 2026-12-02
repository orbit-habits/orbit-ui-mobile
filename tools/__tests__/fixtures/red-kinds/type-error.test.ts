import { it } from "vitest"

it("TypeError", () => {
  const missing: null = null
  ;(missing as unknown as { run(): void }).run()
})
