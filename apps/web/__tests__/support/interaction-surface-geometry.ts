import type { Locator } from '@playwright/test'
import { inspectInteractionFill } from '@/e2e/layout/interaction-fill-geometry'

export function evaluateInteractionSurface(control: Locator, clearance: number) {
  return control.evaluate(inspectInteractionFill, { clearance, mode: 'surface' as const })
}
