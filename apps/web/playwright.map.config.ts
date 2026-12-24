import { defineConfig } from '@playwright/test'
import base from './playwright.config'

/** The fast map of the layout suite: short timeouts and a JSON file, so a red costs seconds. Run: `LAYOUT=1 MAP_JSON=<file> npx playwright test -c playwright.map.config.ts --project=layout`. */
export default defineConfig({
  ...base,
  timeout: 20_000,
  expect: { timeout: 6_000 },
  reporter: [['list'], ['json', { outputFile: process.env.MAP_JSON ?? 'e2e/.results-map.json' }]],
})
