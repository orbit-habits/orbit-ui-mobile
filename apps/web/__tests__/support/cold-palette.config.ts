import { defineConfig } from 'vitest/config'
import webConfig from '../../vitest.config'

const delayedModule = '/components/command/command-palette-dialog.tsx'

/** Opens the real palette while its lazy dialog import costs more than the default findBy budget of 1000 ms. */
export default defineConfig({
  ...webConfig,
  plugins: [
    ...webConfig.plugins ?? [],
    {
      name: 'cold-palette-delay',
      enforce: 'pre',
      transform(source, moduleId) {
        if (!moduleId.endsWith(delayedModule)) return
        return `await new Promise((resolve) => setTimeout(resolve, 2000));\n${source}`
      },
    },
  ],
  test: {
    ...webConfig.test,
    setupFiles: ['./__tests__/setup.ts', './__tests__/support/reduced-motion-setup.ts'],
    globalSetup: ['./__tests__/support/chromium-global-setup.ts'],
    projects: undefined,
    include: [
      '__tests__/components/command/search-geometry.test.tsx',
      '__tests__/components/command/command-palette.test.tsx',
      '__tests__/components/command/command-palette-account-scope.test.tsx',
      '__tests__/components/command/command-palette-pending-modal.test.tsx',
      '__tests__/components/shell/sidebar-search-keycap-geometry.test.tsx',
      '__tests__/components/start-edge-load-errors-geometry.test.tsx',
    ],
    maxWorkers: 1,
    fileParallelism: false,
  },
})
