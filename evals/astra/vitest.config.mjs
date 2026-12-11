import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['__tests__/**/*.test.mjs'], maxWorkers: 1, testTimeout: 60000,
    // A child process that runs in another directory reads the path mapping of the own install from here.
    env: { TSX_TSCONFIG_PATH: fileURLToPath(new URL('./tsconfig.json', import.meta.url)) },
  },
})
