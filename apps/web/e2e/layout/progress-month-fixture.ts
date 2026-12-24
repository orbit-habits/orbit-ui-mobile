import type { BrowserContext } from '@playwright/test'
import { API } from '@orbit/shared/api'
import { createMockRetrospectiveMetrics } from '@orbit/shared/__tests__/factories'
import { retrospectiveResponseSchema } from '@orbit/shared/types/gamification'
import { LAYOUT_ORIGIN } from '../support/env'

const retrospective = retrospectiveResponseSchema.parse({
  period: 'month', fromCache: false,
  narrative: { highlights: '', missed: '', trends: '', suggestion: '' },
  metrics: createMockRetrospectiveMetrics(),
})

export async function routeProgressMonth(context: BrowserContext) {
  await context.route((url) => url.origin === LAYOUT_ORIGIN && url.pathname === API.habits.retrospective,
    (route) => route.fulfill({ json: retrospective }))
}
