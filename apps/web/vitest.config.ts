import { defineConfig } from 'vitest/config'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import { pathToFileURL } from 'node:url'
import { createStallDiagnostics } from './vitest/stall-diagnostics'
import { findProjectTests } from './vitest/project-tests.mjs'
import { TimedSequencer } from './vitest/timed-sequencer.mjs'
import { sourceReach } from './vitest/source-reach.mjs'

const { chromiumTests, crossAppTests } = findProjectTests(__dirname)

const stallDiagnostics = createStallDiagnostics()

// WHY: `.dockerignore` excludes `**/__tests__`, so `next build` type-checks this file without `__tests__/`. https://github.com/thomasluizon/orbit-tickets/issues/2465
const delayPaletteDialogUrl = pathToFileURL(path.resolve(__dirname, '__tests__/support/delay-palette-dialog.mjs')).href
const delayPaletteDialog = () => (import(delayPaletteDialogUrl) as Promise<{ delayPaletteDialog: () => Plugin }>)
  .then((module) => module.delayPaletteDialog())

export default defineConfig({
  plugins: [react(), sourceReach(path.resolve(__dirname, 'vitest/source-reach-graph.mjs'))],
  test: {
    environment: 'jsdom',
    ...stallDiagnostics,
    setupFiles: ['./__tests__/setup.ts'],
    globals: true,
    /** CI runs workspace suites one at a time; local suites share the host. */
    maxWorkers: process.env.CI ? '100%' : '25%',
    testTimeout: 15000,
    hookTimeout: 15000,
    sequence: { sequencer: TimedSequencer },
    // WHY: Chrome owns a process tree per suite, so CPU-based worker percentages do not bound browser contention. https://github.com/thomasluizon/orbit-tickets/issues/1451
    projects: [
      {
        extends: true,
        // WHY: the delay puts the palette dialog import past the 1000 ms findBy budget, so a palette test without waitForLazyContent fails. https://github.com/thomasluizon/orbit-tickets/issues/2465
        plugins: [delayPaletteDialog()],
        test: {
          name: 'jsdom',
          include: ['__tests__/**/*.test.{ts,tsx}'],
          exclude: [...chromiumTests, ...crossAppTests],
          sequence: { groupOrder: 1 },
        },
      },
      {
        extends: true,
        test: {
          name: 'cross-app',
          include: crossAppTests,
          sequence: { groupOrder: 1 },
        },
      },
      {
        extends: true,
        plugins: [delayPaletteDialog()],
        test: {
          name: 'chromium',
          setupFiles: ['./__tests__/setup.ts', './__tests__/support/reduced-motion-setup.ts'],
          globalSetup: ['./__tests__/support/chromium-global-setup.ts'],
          include: chromiumTests,
          maxWorkers: 1,
          fileParallelism: false,
          sequence: { groupOrder: 2 },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      allowExternal: true,
      reporter: ['text', 'lcov'],
      reportsDirectory: './coverage',
      include: [
        'app/**/*.{ts,tsx}',
        'components/**/*.{ts,tsx}',
        'hooks/**/*.{ts,tsx}',
        'stores/**/*.ts',
        'lib/**/*.{ts,tsx}',
        path.resolve(__dirname, '../desktop/src-tauri/src/*.js').replaceAll('\\', '/'),
      ],
      exclude: [
        '**/*.d.ts',
        'app/**/layout.tsx',
        'app/api/**',
        'app/(auth)/auth-callback/page.tsx',
        'app/(public)/privacy/page.tsx',
        'app/(public)/terms/page.tsx',
        'app/(public)/delete-account/page.tsx',
        'app/r/[code]/page.tsx',
        'app/(onboarding)/onboarding/page.tsx',
        'app/not-found.tsx',
        'app/(chat)/error.tsx',
        'components/motion/route-transition-shell.tsx',
        'components/navigation/navigation-history-tracker.tsx',
        'components/calendar/calendar-week-view.tsx',
        'components/onboarding/retained-onboarding-overlay.tsx',
        'stores/version-gate-store.ts',
      ],
      thresholds: {
        statements: 80,
        branches: 71,
        functions: 75,
        lines: 82,
      },
    },
  },
  resolve: {
    alias: {
      'next/dynamic': 'next/dist/shared/lib/app-dynamic',
      '@': path.resolve(__dirname),
      '@orbit/shared': path.resolve(__dirname, '../../packages/shared/src'),
      '@orbit/shared/types': path.resolve(__dirname, '../../packages/shared/src/types'),
      '@orbit/shared/types/*': path.resolve(__dirname, '../../packages/shared/src/types/*'),
      '@orbit/shared/utils': path.resolve(__dirname, '../../packages/shared/src/utils'),
      '@orbit/shared/api': path.resolve(__dirname, '../../packages/shared/src/api'),
      '@orbit/shared/query': path.resolve(__dirname, '../../packages/shared/src/query'),
      '@orbit/shared/theme': path.resolve(__dirname, '../../packages/shared/src/theme'),
      '@orbit/shared/validation': path.resolve(__dirname, '../../packages/shared/src/validation'),
    },
  },
})
