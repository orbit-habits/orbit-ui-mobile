import { defineConfig, devices } from '@playwright/test'

/** The flows of a person on the real web app, with the real API and the real database of `factory/app.mjs`. */
export default defineConfig({
  testDir: './e2e/flows',
  outputDir: process.env.FLOW_OUTPUT ?? './e2e/.results',
  workers: 4,
  fullyParallel: true,
  forbidOnly: true,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.FLOW_BASE_URL,
    viewport: { width: 360, height: 640 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
})
